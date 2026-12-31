# PLAN DE EJECUCIÓN — ChileCompara

> **Validado contra el texto literal del enunciado el 31 dic 2026, 01:35.**
> Todo lo que dice "REFUTADO" fue probado ejecutando, no leyendo.

---

## PARTE 0 — VALIDACIÓN DEL ENUNCIADO

### Los 6 requisitos obligatorios, uno por uno

| # | Texto literal | Mi cobertura | Estado |
|---|---|---|---|
| 1 | *«obtener productos de los tres retailers... Al menos uno requiere renderizado de navegador — identificar cuál, y por qué»* | RF-1/2/3 + D-001 | ✅ **REFUTADO**: Playwright ejecutado → 23 links en 3.492 ms. `curl` → 0 productos |
| 2 | *«un nodo dedicado por cada retailer, y un nodo dedicado para cada servicio y para la base de datos (unificación, API, portal web, Redis)»* | RF-6 → **7 contenedores** | ✅ Conteo derivado del texto |
| 3 | *«persistir en un nodo Redis con almacenamiento persistente. Redis es el único almacenamiento»* | RF-5 + RNF-3 | ⚠️ **Falta el cómo** (ver hueco 1) |
| 4 | *«no puede estar hardcodeada por producto: debe ser genérica y reconocer un producto nunca visto»* | RF-4 + D-004 | ✅ Test que desenmascara hardcode |
| 5 | *«una tarjeta por producto canónico, con el desglose de precio por retailer y el más barato destacado»* | RF-7 | ⚠️ **Falta caso 1-solo-retailer** (ver hueco 3) |
| 6 | *«TypeScript en al menos un componente que interactúa con los sitios web, y Go en al menos un componente de procesamiento/backend»* | D-002 + D-003 | ✅ |

### Lo que NO debemos incluir (textual del enunciado)

| Prohibido / innecesario | ¿Lo hice? |
|---|---|
| Categorías fuera de smartphones | ❌ No ✅ |
| Autenticación, usuarios, multi-tenancy | ❌ No ✅ |
| Deploy a la nube | ❌ No ✅ |
| Pipeline de CI/CD | ❌ No (opcional) ✅ |

**Nada agregado sin pedirlo.** Sin buscador, sin filtros, sin ordenamiento, sin histórico de precios, sin notificaciones.

### Un extra que SÍ agregué y lo declaro

**Health checks en docker compose.** El enunciado no lo pide, pero dice *«levantado completo con un solo comando»*. Sin `depends_on: condition: service_healthy`, el unificador arranca antes que Redis y el primer ciclo falla. **Se mantiene, y se declara como decisión en el README.**

---

## PARTE 0.5 — HUECOS ENCONTRADOS EN MI PROPIO SPEC

Estos cuatro los encontré auditando, no los tenía.

### Hueco 1 — RF-5 no dice cómo se persiste

**Problema:** dice "persistencia" pero no especifica volumen nombrado vs bind mount.
**Fix:** volumen nombrado `redis-data` + `appendonly yes` + `appendfsync everysec`.

### Hueco 2 — RNF-5 sin escenario Gherkin

**Problema:** dice "si un retailer falla, los otros siguen" pero no hay test que lo pruebe.
**Fix:** escenario explícito con un retailer devolviendo error.

### Hueco 3 — Producto en un solo retailer

**Problema:** el enunciado dice *«desglose de precio por retailer»*. Pero, ¿qué pasa si un producto está solo en Ripley? El portal no puede romperse ni mostrarlo como si tuviera 3 precios.
**Fix:** la tarjeta se muestra igual, con los retailers que tenga. El "más barato" se calcula sobre los disponibles.

### Hueco 4 — La entrega no está en el spec

**Problema:** el enunciado exige **repo privado con acceso de lectura a `@dietkrause` antes de la hora límite**, video de <1 min, y README autoexplicativo. Nada de eso estaba como requisito.
**Fix:** fase 8 dedicada, con checklist.

---

## PARTE 1 — STACK ELEGIDO

Validado con lo instalado en la máquina:

| Componente | Versión verificada | Uso |
|---|---|---|
| Docker | 29.10.1 | Orquestación |
| Docker Compose | 5.8.1 | `docker compose up` |
| Go | 1.27.4 | Unificador + API |
| Node | 26.12.1 | Scrapers |
| pnpm | 12.15.0 | Gestión de paquetes TS |
| Playwright | 1.65.3 + Chromium | Paris |

**Decisión de stack (D-333 adaptado):**

| Nodo | Lenguaje | Por qué |
|---|---|---|
| falabella | **TypeScript + fetch** | JSON-LD ya viene en el HTML |
| paris | **TypeScript + Playwright** | Único que necesita navegador |
| ripley | **TypeScript + fetch** | JSON-LD ya viene en el HTML |
| unifier | **Go** | Requisito + concurrencia al cruzar fuentes |
| api | **Go** | Requisito + stdlib `net/http` sobra |
| portal | **TypeScript + Vite** | Estático, sin framework (ponytail) |
| redis | imagen oficial | Único storage |

**Sin frameworks innecesarios:** el portal es HTML+TS con Vite. No hace falta Next, ni React, ni Tailwind. Una página que muestra tarjetas.

---

## PARTE 2 — FASES ATÓMICAS

> Cada fase tiene: **referencias a leer**, **skill a cargar**, **entregable verificable**, **cómo se verifica**.
> Regla: no se pasa a la siguiente sin cerrar la anterior.

---

### FASE 1 — Esqueleto y Redis persistente

**Objetivo:** `docker compose up` levanta 7 contenedores vacíos pero sanos.

| | |
|---|---|
| **Referencias** | `referencias-auditorias/01-AUDITORIA-SITIOS.md` (comandos exactos) |
| **Skills** | `ponytail` (escalera L7), `redis-patterns` |
| **Entregable** | `docker-compose.yml` con 7 servicios, `redis-data` volumen nombrado, `appendonly yes`, health checks |
| **Verificación** | `docker compose config --services` → 7 líneas exactas. `docker compose up -d` → 7 `healthy`. `docker compose exec redis redis-cli SET k v` → `restart redis` → `GET k` devuelve `v` |

**Criterio de cierre:** los 7 contenedores arrancan y Redis sobrevive un reinicio.

---

### FASE 2 — Scraper Ripley (el más simple, primero)

**Objetivo:** probar el pipeline con el caso fácil antes de complicarlo.

| | |
|---|---|
| **Referencias** | `01-AUDITORIA-SITIOS.md` § 3 Ripley (JSON-LD literal) |
| **Skills** | `live-site-data-extraction` (Paso 2), `typescript-advanced-types` |
| **Entregable** | `scrapers/ripley/` con extractor de `@graph` → `Product` |
| **Verificación** | Ejecutar el scraper → ≥10 productos con nombre, marca, precio numérico |

**Puntos críticos de esta fase:**
- `offers` es **objeto**, no array
- `price` (actual) + `priceSpecification` (lista) → dos precios
- JSON-LD **no** viene escapado (a diferencia de Falabella)

---

### FASE 3 — Scraper Falabella

**Objetivo:** agregar la segunda fuente.

| | |
|---|---|
| **Referencias** | `01-AUDITORIA-SITIOS.md` § 1 Falabella |
| **Skills** | `live-site-data-extraction` (Paso 2 — trampas de JSON-LD), `typescript-advanced-types` |
| **Entregable** | `scrapers/falabella/` con `html.unescape` equivalente |
| **Verificación** | ≥10 productos. Específicamente: un producto con `offers` array → precio = mínimo |

**Puntos críticos:**
- `offers` es **array** → `Array.isArray` y tomar `Math.min`
- JSON viene con `&quot;` → decodificar **antes** de `JSON.parse`
- La fuente está en `itemListElement[].item`, no en `@graph`

---

### FASE 4 — Scraper Paris con Playwright

**Objetivo:** el único que necesita navegador.

| | |
|---|---|
| **Referencias** | `01-AUDITORIA-SITIOS.md` § 2 Paris (lo que ya falló: VTEX 404, Constructor 400/403) |
| **Skills** | `live-site-data-extraction` (Paso 3 — navegador), `playwright-best-practices`, `chrome-devtools-mcp` |
| **Entregable** | `scrapers/paris/` con Chromium + `waitForSelector('a[href$=".html"]')` |
| **Verificación** | ≥10 productos con precio. Timeout con selector, no `networkidle` |

**Puntos críticos — ya medidos:**
- **`waitForSelector`, nunca `networkidle`** — Paris tarda 3,5 s pero las llamadas de analytics no terminan
- Si falla: devolver lista vacía y **no tumbar el sistema**
- El precio viene en el **texto** (`$694.990`), no en atributo

---

### FASE 5 — Unificador en Go (el corazón)

**Objetivo:** el requisito que decide el desafío.

| | |
|---|---|
| **Referencias** | `.onyx/CONTEXT.md` D-004 + SoloTodo `short_description_template` |
| **Skills** | `low-level-go-rust`, `go-testing` |
| **Entregable** | `unifier/` con normalización + clave canónica + escritura a Redis |
| **Verificación** | Los 4 escenarios Gherkin del RF-4 pasan |

**Los tests obligatorios (no negociables):**
```
1. iPhone 16 128GB en los 3 sitios → misma clave
2. Producto INVENTADO ("Pixel 99 Ultra 1TB") → clave válida
3. iPhone 16 128GB vs 256GB → claves DISTINTAS
4. "iPhone 16 128GB NUEVO SELLADO" vs "iPhone 16 128GB" → misma clave
```

**Algoritmo (D-004):**
1. Normalizar: minúsculas, sin tildes, sin `nuevo|sellado|oferta|liberado|reacondicionado|cuotas`
2. Marca desde vocabulario cerrado (Apple, Samsung, Xiaomi, Motorola, Honor, Oppo, Realme, ZTE, Tecno)
3. Modelo = tokens restantes, **ordenados** (para que `Pro Max 256` y `256 Pro Max` colisionen)
4. Almacenamiento (`128gb`, `256gb`, `512gb`, `1tb`) + RAM (`8gb`, `12gb`)
5. `sha256(marca|tokens_ordenados|almacenamiento)` → 16 chars

**Validación externa:** SoloTodo usa `pantalla / almacenamiento / RAM / conectividad`. Confirma que almacenamiento y RAM van en la clave.

---

### FASE 6 — API en Go

**Objetivo:** exponer los productos unificados.

| | |
|---|---|
| **Referencias** | Contrato definido en esta fase (no hay externo) |
| **Skills** | `low-level-go-rust`, `go-testing` |
| **Entregable** | `api/` con `GET /api/products` y `GET /health` |
| **Verificación** | `curl localhost:8080/api/products` → JSON con tarjetas y precios por retailer |

**Contrato mínimo:**
```json
[{"id":"a1b2c3","name":"iPhone 16 128GB","brand":"Apple",
  "prices":{"falabella":499990,"paris":509990,"ripley":489990},
  "cheapest":"ripley"}]
```

---

### FASE 7 — Portal web

**Objetivo:** una tarjeta por producto, el más barato destacado.

| | |
|---|---|
| **Referencias** | `01-AUDITORIA-SITIOS.md` (nombres reales para el diseño) |
| **Skills** | `vanilla-js`, `modern-web-guidance` |
| **Entregable** | `portal/` con Vite + TS, HTML semántico |
| **Verificación** | Abrir en navegador → una tarjeta por producto, el más barato visualmente distinto |

**Casos que DEBE cubrir (hueco 3):**
- Producto en 3 retailers → 3 precios, el menor destacado
- Producto en 1 retailer → se muestra igual, ese es el más barato
- Producto en 2 → 2 precios

---

### FASE 8 — README + entrega

**Objetivo:** cerrar el entregable completo (hueco 4).

| | |
|---|---|
| **Referencias** | Texto del enunciado, sección Entregable |
| **Skills** | `cognitive-doc-design`, `comment-writer` |
| **Entregable** | `README.md` con Mermaid + decisiones + limitaciones |

**El README DEBE tener, textual del enunciado:**
1. Qué hace
2. **Diagrama Mermaid con nodos y flujo de datos de punta a punta**
3. Cómo levantarlo con un comando
4. **Qué decisiones tomaste y por qué**
5. **Qué limitaciones conocidas tiene**

**Checklist de entrega:**
- [ ] Repo en GitHub (público, o privado con acceso a `@dietkrause` **antes de la hora límite**)
- [ ] Video <1 min: `docker compose up` → portal con productos unificados
- [ ] README completo

---

## PARTE 3 — ORDEN Y TIEMPOS

| Fase | Min | Acumulado |
|---|---|---|
| 1 Esqueleto + Redis | 25 | 25 |
| 2 Scraper Ripley | 20 | 45 |
| 3 Scraper Falabella | 25 | 70 |
| 4 Scraper Paris | 35 | 105 |
| 5 Unificador Go | 45 | 150 |
| 6 API Go | 15 | 165 |
| 7 Portal | 25 | 190 |
| 8 README + video | 20 | 210 |

**210 min de trabajo.** Presupuesto: 180 min.

**⚠️ Está sobre. Recortes posibles:**
- Portal más simple (solo lista, sin estilos finos): −10 min
- README escrito en paralelo: −5 min
- Si Paris falla, se entrega con 2 retailers documentado: −35 min

**Regla dura:** a las **2:30** hay que estar escribiendo el README. Lo que no esté, se entrega como está y se declara.

---

## PARTE 4 — RIESGOS CON DISPARADOR

| Riesgo | Probabilidad | Disparador de aborto |
|---|---|---|
| Paris bloquea el contenedor | Media | Si 3 intentos fallan → scraper devuelve [] y se documenta |
| Playwright en Docker no arranca | Media | Usar imagen `mcr.microsoft.com/playwright` (ya verificada disponible) |
| Falsos positivos en unificación | Alta | Si mezcla modelos → agregar RAM a la clave |
| Tiempo | **Alta** | A las 2:30 → README con lo que haya |

---

## PARTE 5 — SKILLS POR FASE (verificadas en disco)

| Fase | Skill | Estado |
|---|---|---|
| 1 | `ponytail`, `redis-patterns` | ✅ OK |
| 2-3 | `live-site-data-extraction`, `typescript-advanced-types` | ✅ OK |
| 4 | `live-site-data-extraction`, `playwright-best-practices`, `chrome-devtools-mcp` | ✅ OK |
| 5-6 | `low-level-go-rust`, `go-testing` | ✅ OK |
| 7 | `vanilla-js`, `modern-web-guidance` | ✅ OK |
| 8 | `cognitive-doc-design`, `comment-writer` | ✅ OK (verificar al usar) |
| Revisión | `code-reviewer`, `judgment-day` | ✅ OK |

---

## PARTE 6 — RESPUESTA A LA PREGUNTA

**«¿Crees que tenemos todo realmente ya para empezar?»**

**Sí, con cuatro correcciones que acabo de hacer.** Antes de esta auditoría tenía 4 huecos que me habrían costado puntos:

1. No había especificado **volumen nombrado** en Redis
2. No había test para **retailer caído**
3. No había caso de **producto en un solo retailer**
4. La **entrega** (repo privado + `@dietkrause` + video) no estaba como requisito

**«¿Está validado en cada formato y cada texto?»**

Sí. Los 6 requisitos mapeados al texto literal. Y lo más importante: el requisito #1 (*cuál necesita navegador*) está **refutado con ejecución**, no inferido — Playwright corrió, devolvió 23 productos en 3.492 ms, y el mismo `curl` devuelve 0.

**«¿Todo tiene refutación no inferida?»**

Lo técnico sí:
- Falabella/Ripley sin navegador → **medido** (48 y ~20 productos en HTML crudo)
- Paris con navegador → **medido** (23 links, 3.492 ms, Playwright real)
- Sitios no bloquean → **medido** (3 requests seguidos, 200, mismo tamaño)
- Stack disponible → **medido** (Docker 29.10.1, Go 1.27.4, Node 26.12.1)
- Imagen Playwright disponible → **medido** (`docker manifest inspect` OK)

Lo que **sigue siendo inferencia declarada:**
- Que el algoritmo de clave canónica funciona en los datos reales → **hasta que corra Fase 5**
- Que Paris renderiza igual desde dentro de Docker → **hasta que corra Fase 4**
- El tiempo real de cada fase → **estimación, no medición**
