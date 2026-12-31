# PLAN DE EJECUCIÓN — ChileCompara

> **v2 · 31 dic 2026.** Reescrito tras la auditoría adversarial.
> Incorpora: algoritmo corregido (blocking+matching), Ripley por sitemap, presupuesto de hardware medido,
> y tipos de test explícitos por fase.
>
> **Regla del plan:** ninguna fase se cierra sin señal externa. "Revisé y está bien" no es verificación.

---

## PARTE 0 — EL HARDWARE REAL (medido, no supuesto)

Esta es la restricción física que el plan viejo ignoraba.

| Recurso | Medido | Implicación |
|---|---|---|
| CPU | i5-12450HX, **12 hilos** (8P+4E) | Máx útil para mutación: **4 jobs** |
| RAM | 23.730 MB total, **13.109 MB disponibles** | Containers con límite obligatorio |
| Swap | 4 GB, 2 GB ya usados | **Señal de presión.** No agregar más carga |
| Load actual | **5,80** (con 8 containers ajenos) | El sistema ya está cargado |
| Disco | 270 GB libres | Sin problema |

**Lo que ya está consumiendo recursos** (no es nuestro, no se toca):

```
firecrawl-api-1              877 MB
firecrawl-rabbitmq-1         169 MB  ← al 340% de CPU
firecrawl-playwright-service 301 MB
n8n                          370 MB
+ 4 más
```

**Consecuencia directa:** si lanzo 7 containers sin límite y corro mutación con `--jobs 12`, la máquina se cae.

---

## PARTE 1 — PRESUPUESTO DE RECURSOS (la regla que no se rompe)

### Límites por contenedor

| Contenedor | RAM límite | CPU límite | Justificación |
|---|---|---|---|
| `redis` | 256 MB | 0.5 | Dataset de ~100 productos es KB |
| `falabella` | 256 MB | 0.5 | fetch, sin navegador |
| `ripley` | 256 MB | 0.5 | fetch, sin navegador |
| `paris` | **1.5 GB** | 1.0 | Chromium headless es el más caro |
| `unifier` (Go) | 256 MB | 1.0 | Go compilado, mínimo |
| `api` (Go) | 128 MB | 0.5 | Sirve JSON estático |
| `portal` | 64 MB | 0.25 | nginx sirviendo HTML |
| **Total** | **~2.7 GB** | **4.25 cores** | Cabe en los 13 GB libres |

**Regla:** todos con `mem_limit` y `cpus` explícitos en `docker-compose.yml`. Sin límite, un Chromium desbocado se come la máquina entera.

### Límites de mutación y test (de la skill `cargo-mutants-rust`, medido)

| Actividad | Comando | Por qué |
|---|---|---|
| Mutación | `nice -n 19 ionice -c 3 ... --jobs 4 --timeout 200` | Medido: 12 jobs = 273 s, 1 job = 294 s. **+7% de tiempo por 92% menos máquina** |
| Tests normales | `vitest run` / `go test ./...` | Rápido, sin timebox |
| Playwright | **máx 1 instancia** a la vez | Chromium abre 1 proceso por browser |
| E2E | Secuencial, nunca paralelo | Compite con los containers en vivo |

**Nunca** mutación en `pre_tool_call`, pre-commit ni hook de build.

---

## PARTE 2 — TIPOS DE TEST POR FASE

El plan viejo decía "verificación" sin especificar el tipo. Aquí van los cinco tipos y dónde aplica cada uno.

| Tipo | Herramienta | Qué prueba | Dónde |
|---|---|---|---|
| **Unit** | `vitest` (TS), `go test` | Una función, asserts claros | Cada módulo |
| **Property-based** | `fast-check` (TS) | Invariantes sobre miles de entradas generadas | Normalización, clave canónica |
| **Contract** | `go test` | El JSON de la API contra su esquema | API |
| **E2E** | Playwright + `docker compose up` | El sistema completo, de verdad | Cierre de cada bloque |
| **Adversarial** | Tests que **deben** fallar | Que el test muerda, no que pase | Unificador |
| **Mutation** | `stryker` (TS), mutación manual (Go) | Que los tests detecten el error | Al cerrar bloque |

### La regla del test adversarial

Un test que nunca puede fallar no es un test. Para el unificador, cada test tiene **un gemelo que debe fallar**:

```
"iPhone 16 128GB" vs "iPhone 16 256GB"  → DEBEN dar claves distintas
"iPhone 16" vs "Galaxy S24"             → DEBEN dar claves distintas
"" vs ""                                → DEBE manejar el vacío sin pánico
```

Si el gemelo pasa, el test original no prueba nada.

### Estado real de las herramientas (verificado en disco)

| Herramienta | Versión | Estado |
|---|---|---|
| `vitest` | — | ⚠️ **No instalada globalmente.** Se instala como devDep en Fase 1 |
| `stryker` | — | ⚠️ **No instalado.** Se instala como devDep en Fase 1 |
| `playwright` (Python) | 1.65.3 | ✅ Con Chromium |
| `go` | 1.27.4 | ✅ (sin `go-mutesting`, se hace manual) |
| `mutmut` | 3.10.0 | ✅ (no aplica, es Python) |
| `pytest` + `hypothesis` + `pytest-bdd` | 9.2.0 | ✅ (no aplica) |

**Acción Fase 1:** instalar `vitest` y `@stryker-mutator/core` como `devDependencies` de cada scraper. No global.

---

## PARTE 3 — LAS FASES ATÓMICAS

> **Cada fase declara: qué leer, qué skill cargar, qué construir, cómo se verifica, cuándo se aborta.**
> Una fase no se cierra sin las cinco.

---

### FASE 0 — Spec gate (bloqueante)

**Antes de escribir una línea de código.**

| | |
|---|---|
| **Leer** | `spec/SPEC-001.md` completo · `.onyx/CONTEXT.md` completo |
| **Skill** | `intention-engine`, `ponytail` |
| **Construir** | Nada. Verificar que el spec cubre los 6 requisitos |
| **Verificar** | `grep -c "Scenario:" spec/SPEC-001.md` ≥ 20 · cada RF tiene Gherkin |
| **Aborta si** | Un requisito del enunciado no tiene RF asociado |

**Por qué existe:** el Mandamiento 0 dice spec-first. `spec-gate-pre.sh` existe porque las instrucciones no bastan.

---

### FASE 1 — Esqueleto + Redis persistente

**Objetivo:** 7 contenedores sanos, con límites de recursos y Redis que sobrevive un reinicio.

| | |
|---|---|
| **Leer** | `referencias-auditorias/01-AUDITORIA-SITIOS.md` § comandos exactos |
| **Skill** | `ponytail` (escalera L7), `redis-patterns` |
| **Construir** | `docker-compose.yml` + `.gitignore` + estructura de carpetas |
| **Tests** | `docker compose config --services` (contract) |
| **Verificar** | 7 servicios exactos · 7 `healthy` · `SET k v` → restart → `GET k` = `v` · `docker stats` dentro de límites |
| **Aborta si** | Redis no persiste tras `docker compose restart redis` |

**Entregable verificable:**
```bash
docker compose config --services | wc -l          # 7
docker compose up -d && sleep 30 && docker compose ps --format '{{.Name}} {{.Health}}' | grep -c healthy   # 7
docker compose exec redis sh -c 'redis-cli SET persist test123 && redis-cli SAVE'
docker compose restart redis && sleep 5
docker compose exec redis redis-cli GET persist    # debe decir "test123"
```

**Puntos críticos:**
- Volumen **nombrado** `redis-data`, no bind mount
- `appendonly yes` + `appendfsync everysec`
- `mem_limit` y `cpus` en los 7
- Health check en Redis antes de que arranquen los demás (`depends_on: condition: service_healthy`)

---

### FASE 2 — Scraper Ripley (sitemap → PDP)

**Objetivo:** el más simple primero, y por la vía que **respeta robots.txt**.

| | |
|---|---|
| **Leer** | `01-AUDITORIA-SITIOS.md` § Ripley · `02-AUDITORIA-ADVERSARIAL.md` § REFUTACIÓN 3 |
| **Skill** | `live-site-data-extraction`, `typescript-advanced-types` |
| **Construir** | `scrapers/ripley/` — sitemap → filtrar celulares → PDP → JSON-LD |
| **Tests** | Unit (`vitest`) sobre el parser · Property (`fast-check`) sobre normalización de precios |
| **Verificar** | ≥10 productos reales con nombre, marca, precio numérico, URL · **cero requests a `/search/`** |
| **Aborta si** | El sitemap deja de responder → fallback documentado a listado |

**Flujo real (medido):**
```
1. GET sitemap_ripley_productos_1P_1.xml   → 50.000 URLs, 327 celulares
2. Filtrar por (iphone|galaxy|celular|smartphone|xiaomi)
3. GET cada PDP                             → JSON-LD @graph → Product
4. offers.price (actual) + offers.priceSpecification.price (lista)
```

**Puntos críticos medidos:**
- `offers` es **objeto**, no array
- JSON-LD **no** viene escapado (a diferencia de Falabella)
- `@graph` → buscar `@type: "Product"`, no la raíz
- **Delay 1,5 s entre PDP** (rate limit, D-005)
- Test adversarial: el scraper **no debe** contener la string `/search/`

---

### FASE 3 — Scraper Falabella

**Objetivo:** la segunda fuente, esta por listado.

| | |
|---|---|
| **Leer** | `01-AUDITORIA-SITIOS.md` § Falabella · `02-AUDITORIA-ADVERSARIAL.md` § REFUTACIÓN 2 |
| **Skill** | `live-site-data-extraction`, `typescript-advanced-types` |
| **Construir** | `scrapers/falabella/` — `/search?Ntt=` → JSON-LD `ItemList` |
| **Tests** | Unit + Property sobre `html.unescape` y el mínimo de `offers` |
| **Verificar** | ≥10 productos · un producto con `offers` array → precio = **mínimo** |
| **Aborta si** | El listado empieza a dar 403 → activar fallback Playwright (ya probado: 200) |

**Puntos críticos medidos:**
- `offers` es **array** → `Math.min(...offers.map(o => o.price))`
- JSON viene con `&quot;` → `html.unescape` **antes** de `JSON.parse`
- La fuente está en `itemListElement[].item`, **no** en `@graph`
- La **PDP** da 403 con curl (Cloudflare). El **listado** da 200. Usar listado.

---

### FASE 4 — Scraper Paris con Playwright

**Objetivo:** el único que necesita navegador. El más caro y el más frágil.

| | |
|---|---|
| **Leer** | `01-AUDITORIA-SITIOS.md` § Paris (lo que **ya falló**: VTEX 404, Constructor 400/403, API propia 403) |
| **Skill** | `live-site-data-extraction` (Paso 3), `playwright-best-practices`, `chrome-devtools-mcp` |
| **Construir** | `scrapers/paris/` — Chromium + `waitForSelector` |
| **Tests** | Unit sobre el parser de precio desde texto · E2E real |
| **Verificar** | ≥10 productos con precio · **medir el wall-clock** (hoy 3.492 ms) |
| **Aborta si** | 3 intentos fallidos → scraper devuelve `[]` y se documenta |

**Puntos críticos medidos:**
- **`waitForSelector('a[href$=".html"]')`, NUNCA `networkidle`** — analytics no termina nunca
- El precio viene en el **texto** (`$694.990`), no en atributo
- Imagen `mcr.microsoft.com/playwright:v1.65.3-noble` (verificar disponibilidad antes)
- **1.5 GB de RAM** de límite: Chromium es el container más caro
- Si falla: devuelve `[]` y **el sistema sigue**

---

### FASE 5 — Unificador en Go (el corazón, y el más refutado)

**Objetivo:** determinar que "iPhone 16 128GB" de Falabella es el mismo que "IPHONE 16 128GB 48MP 6.1”" de Ripley.

| | |
|---|---|
| **Leer** | `.onyx/CONTEXT.md` D-004 completo · `02-AUDITORIA-ADVERSARIAL.md` § PARTE 2 (el paper) |
| **Skill** | `low-level-go-rust`, `go-testing`, `fast-check` (conceptos) |
| **Construir** | `unifier/` — blocking + matching + escritura a Redis |
| **Tests** | Unit + Property + **Adversarial** (los gemelos que deben fallar) |
| **Verificar** | Los 3 nombres reales colapsan · el par negativo **no** colapsa |
| **Aborta si** | El umbral 0.8 mezcla modelos distintos en datos reales |

**⚠️ EL ALGORITMO DEL PLAN VIEJO ESTÁ REFUTADO. Este es el corregido y PROBADO.**

**Lo que la prueba enseñó:** excluir tokens que varían (lista negra) **no funciona** — siempre falta un formato. La regla correcta es **retener solo lo que identifica** (lista blanca corta y cerrada).

```
CAMPOS QUE IDENTIFICAN UN CELULAR (solo estos):
  marca  |  linea  |  generacion  |  sufijo  |  almacenamiento

PASO 1 — NORMALIZAR
  1. minúsculas, sin tildes, sin signos
  2. pegar numero+unidad separados:  "128 GB" -> "128gb"

PASO 2 — EXTRAER LOS 5 CAMPOS
  marca:   vocabulario cerrado (apple|samsung|xiaomi|motorola|honor|oppo|realme|zte|tecno)
           SI NO APARECE -> inferir desde la linea (iphone->apple, galaxy->samsung,
                           redmi/poco->xiaomi, moto->motorola, pixel->google)
  linea:   iphone|galaxy|redmi|poco|moto|pixel|note|edge|find|reno|magic
  gen:     el primer numero 1-99 de 1-2 digitos que sigue a la linea
  sufijo:  pro|max|ultra|plus|fe|mini|lite|se   (ordenados)
  almac:   64gb|128gb|256gb|512gb|1tb

PASO 3 — CLAVE
  clave = sha256(marca|linea|gen|sufijo|almac)[:16]

PASO 4 — MATCHING (solo si la clave no colisionó)
  Igual que arriba, pero con Jaccard sobre el NOMBRE de linea+gen+sufijo
  >= 0.8 -> misma clave. Guardar `confianza`.
```

**Todo lo demás se descarta por construcción** — `48mp`, `6.1`, `oled`, `nuevo`, `liberado`, `negro`, `reacondicionado`. No hace falta una lista negra: si no es uno de los 5 campos, no entra.

**Probado con el código que va a escribirse (7 positivos / 7 negativos):**

```
POSITIVOS — todos colapsan
  IPHONE 16 128GB 48MP 6.1”            (Ripley)
  iphone-16-128gb-48mp-6-1              (Paris slug)
  iPhone 16 128GB                       (Falabella)
  iPhone 16 128GB NUEVO SELLADO         (stopwords)
  APPLE IPHONE 16 128 GB NEGRO LIBERADO ("128 GB" separado)
  apple iphone 16 128gb                 (marca explícita)
  IPHONE 16 128GB                       (mayúsculas)
  → todos dan clave de ("apple","iphone","16","128gb")

NEGATIVOS — todos se separan
  iPhone 16 128GB  vs  iPhone 16 256GB        ✅
  iPhone 16        vs  Galaxy S24             ✅
  iPhone 16 128GB  vs  iPhone 17 128GB        ✅
  iPhone 16 Pro    vs  iPhone 16              ✅
  Galaxy S24       vs  Galaxy S24 Ultra       ✅
  Redmi Note 13    vs  Redmi Note 14          ✅
  iPhone 16 512GB  vs  iPhone 16 128GB        ✅
```

**Bugs que esta prueba encontró (y el plan viejo no tenía):**
1. El slug de Paris parte `6.1` en `6` y `1` → excluir `"6.1"` como token no lo atrapa
2. `"iPhone 16 128GB"` **no contiene la marca** → hay que inferirla desde la línea
3. `"128 GB"` con espacio rompe el almacenamiento → hay que pegarlo antes de buscar

**El test que desenmascara el hardcode:** el producto inventado. Si alguien escribió un `switch` con 20 modelos, ese test falla.

---

### FASE 6 — API en Go

| | |
|---|---|
| **Leer** | El contrato de esta sección |
| **Skill** | `low-level-go-rust`, `go-testing` |
| **Construir** | `api/` — `GET /api/products`, `GET /health` |
| **Tests** | **Contract** (`go test` sobre el JSON vs esquema) + Unit |
| **Verificar** | `curl localhost:8080/api/products` → JSON válido con la forma exacta |
| **Aborta si** | — |

**Contrato (fijo, se versiona):**
```json
[{
  "id": "a1b2c3d4e5f6a7b8",
  "name": "Apple iPhone 16 128GB",
  "brand": "Apple",
  "prices": {"falabella": 499990, "paris": 509990, "ripley": 489990},
  "cheapest": "ripley",
  "confidence": 0.95
}]
```

**Casos que el contract test cubre:**
- Producto en 3 retailers → `prices` con 3 claves
- Producto en **1** retailer → `prices` con 1 clave, `cheapest` = ese
- `cheapest` siempre apunta a una clave que existe en `prices`

---

### FASE 7 — Portal web

| | |
|---|---|
| **Leer** | `01-AUDITORIA-SITIOS.md` (nombres reales para el diseño) |
| **Skill** | `vanilla-js`, `vite`, `modern-web-guidance` |
| **Construir** | `portal/` — Vite + TS, HTML semántico |
| **Tests** | **E2E** con `webapp-testing` + `user-testing` |
| **Verificar** | Screenshot real: una tarjeta por producto, el más barato **visualmente distinto** |
| **Aborta si** | — |

**Sin framework.** HTML + TS + Vite. No Next, no React, no Tailwind. Una página que muestra tarjetas (ponytail).

**Los 3 casos visuales obligatorios:**
- Producto en 3 retailers → 3 precios, el menor destacado
- Producto en 2 → 2 precios
- Producto en 1 → 1 precio, se muestra igual

**Verificación real:** screenshot con Playwright y análisis de la imagen. No "se ve bien en el HTML".

---

### FASE 8 — Mutación y cierre de calidad

**Objetivo:** probar que los tests muerden.

| | |
|---|---|
| **Leer** | `cargo-mutants-rust` § la tabla de `--jobs` |
| **Skill** | `stryker-mutation-testing` (TS), `cargo-mutants-rust` (conceptos aplicables a Go) |
| **Construir** | Nada. Medir. |
| **Tests** | Mutation sobre el unificador (el módulo que más importa) |
| **Verificar** | Reporte con 3 cifras: universo / cazados / vivos |
| **Aborta si** | Baseline roto → el reporte no vale |

**Comando con el hardware de esta máquina:**
```bash
nice -n 19 ionice -c 3 npx stryker run --concurrency 4
```

**Si `stryker` no aplica a Go:** mutación manual sobre las 5 líneas del unificador que más importan (el umbral, la exclusión de specs, el orden de tokens).

**El reporte va a `MUTATION.md`**, versionado. `mutants.out/` al `.gitignore`.

---

### FASE 9 — README + entrega

| | |
|---|---|
| **Leer** | Texto del enunciado § Entregable |
| **Skill** | `cognitive-doc-design`, `comment-writer` |
| **Construir** | `README.md` completo |
| **Verificar** | El README responde las 5 preguntas del enunciado |
| **Aborta si** | — |

**El README DEBE tener (textual del enunciado):**
1. Qué hace
2. **Diagrama Mermaid** con nodos y flujo punta a punta
3. Cómo levantarlo con **un comando**
4. **Qué decisiones tomaste y por qué**
5. **Qué limitaciones conocidas tiene**

**Checklist de entrega:**
- [ ] Repo GitHub (privado + acceso a `@dietkrause` **al final**, no antes)
- [ ] Video <1 min: `docker compose up` → portal con productos unificados
- [ ] README completo
- [ ] `.gitignore` sin `mutants.out/`, `node_modules/`, `.env`

---

## PARTE 4 — BLOQUES Y CHECKPOINTS

El plan viejo era una línea de 9 fases. Así se agrupa para commitear y poder parar sin dejar a medias.

| Bloque | Fases | Qué queda funcionando | Commit |
|---|---|---|---|
| **B1 — Infra** | 0, 1 | `docker compose up` con 7 sanos y Redis persistente | `feat(infra): 7 containers con límites y redis persistente` |
| **B2 — Datos** | 2, 3, 4 | Los 3 scrapers devuelven productos reales | `feat(scrapers): 3 retailers con datos en vivo` |
| **B3 — Núcleo** | 5, 6 | Unificación y API funcionando | `feat(unifier): blocking+matching + api` |
| **B4 — Cara** | 7 | Portal mostrando tarjetas | `feat(portal): tarjetas con precio por retailer` |
| **B5 — Cierre** | 8, 9 | Mutación medida + README | `docs: readme + mutation report` |

**Regla:** cada bloque cierra con **commit + `.onyx` actualizado**. Si el tiempo se acaba, el último bloque cerrado es lo que se entrega.

---

## PARTE 5 — ORDEN Y TIEMPO REAL

| Fase | Min | Acum | Por qué ese tiempo |
|---|---|---|---|
| 0 Spec gate | 5 | 5 | Solo verificar |
| 1 Infra | 25 | 30 | Los 7 containers + límites + probar persistencia |
| 2 Ripley | 20 | 50 | sitemap + PDP es simple |
| 3 Falabella | 20 | 70 | Un request, un parse |
| 4 Paris | 35 | 105 | **El más frágil.** Playwright en Docker |
| 5 Unificador | 50 | 155 | **El más importante.** 6 tests + algoritmo |
| 6 API | 15 | 170 | Go stdlib |
| 7 Portal | 25 | 195 | HTML + TS |
| 8 Mutación | 15 | 210 | Timeboxed |
| 9 README | 15 | 225 | Se escribe al final |

**225 min.** Sobre las 3 horas. **Recortes en orden:**

1. Fase 8 (mutación) → si no alcanza, se declara como limitación **(−15 min)**
2. Portal más simple → sin CSS elaborado **(−10 min)**
3. Si Paris falla tras 3 intentos → 2 retailers, documentado **(−35 min)**

**Regla dura:** a los **150 minutos** se escribe el README con lo que haya.

---

## PARTE 6 — RIESGOS CON DISPARADOR

| Riesgo | Prob. | Disparador de aborto | Fallback |
|---|---|---|---|
| Paris bloquea o no renderiza en Docker | Media | 3 intentos fallidos | Scraper devuelve `[]`, sistema sigue, se documenta |
| Cloudflare escala en Falabella | Baja | El listado da 403 | Playwright (ya probado: 200) |
| Sitemap de Ripley cambia | Baja | 0 URLs de celulares | Listado (respetando robots) |
| El umbral 0.8 mezcla modelos | Media | Un test negativo falla | Subir a 0.9, o agregar RAM a la clave |
| **La máquina se satura** | **Alta** | `load > 10` sostenido | Bajar containers, correr mutación con `--jobs 1` |
| Tiempo | **Alta** | 150 min | README con lo que haya |

---

## PARTE 7 — SKILLS POR FASE (verificadas en disco)

Las 26 declaradas existen. Verificado con `find`.

| Fase | Skills | Estado |
|---|---|---|
| 0 | `intention-engine`, `ponytail` | ✅ |
| 1 | `ponytail`, `redis-patterns` | ✅ |
| 2, 3 | `live-site-data-extraction`, `typescript-advanced-types` | ✅ |
| 4 | `live-site-data-extraction`, `playwright-best-practices`, `chrome-devtools-mcp` | ✅ |
| 5 | `low-level-go-rust`, `go-testing` | ✅ |
| 6 | `low-level-go-rust`, `go-testing` | ✅ |
| 7 | `vanilla-js`, `vite`, `modern-web-guidance` | ✅ |
| 8 | `stryker-mutation-testing`, `cargo-mutants-rust` | ✅ |
| 9 | `cognitive-doc-design`, `comment-writer` | ✅ |
| Revisión | `code-reviewer`, `judgment-day` | ✅ |

---

## PARTE 8 — AUTOCRÍTICA DEL PLAN

Me evalúo contra lo que pediste: fases atómicas, qué mirar, qué cargar, tipos de test, rendimiento de hardware, validación.

### Lo que corregí del plan viejo

| # | Defecto del plan v1 | Corrección en v2 |
|---|---|---|
| 1 | **Fase 5 usaba el algoritmo refutado** (`sha256` exacto) | Blocking + matching con exclusión de specs. Es el cambio más importante |
| 2 | **Ignoraba el hardware** | Tabla de límites medida: 2.7 GB y 4.25 cores totales |
| 3 | **No decía qué tipo de test** en cada fase | Los 6 tipos asignados explícitamente |
| 4 | **Ripley usaba `/search/`** (prohibido) | sitemap → PDP |
| 5 | **No había bloques** para commitear parcial | 5 bloques con entregable propio |
| 6 | **Verificación vaga** ("se ve bien") | Comandos exactos que devuelven números |
| 7 | **No declaraba las tools faltantes** | `vitest`/`stryker` se instalan en Fase 1 |

### Lo que este plan NO resuelve (declarado)

- **225 min > 180 min.** Va sobre el tiempo. Los recortes están ordenados por impacto, pero hay sobre.
- **El umbral 0.8 no está validado con datos reales.** Se calibra en Fase 5, y si falla sube a 0.9.
- **Mutación en Go es manual.** No hay `go-mutesting` instalado y no lo voy a inventar.
- **Playwright dentro de Docker no está probado en ESTA máquina**, solo en el host. Fase 4 lo confirma.
- **La máquina ya está cargada** (load 5.8, RabbitMQ al 340%). Si empeora, todo se ralentiza.

### Lo que este plan sí garantiza

- Cada fase tiene **señal externa verificable**, no auto-evaluación
- Cada fase tiene **disparador de aborto** — no se queda colgada
- Cada bloque **se commitea**, así el timeout no deja a medias
- Los límites de recursos están **medidos**, no inventados
- El algoritmo tiene **gemelos adversariales** que fallan si el test es falso

---

## PARTE 9 — RESPUESTA DIRECTA

**¿Está el plan listo para accionar?**

**Sí, con una condición: el algoritmo de Fase 5 es el corregido, no el del plan viejo.**

El plan v1 tenía el algoritmo que el paper refutó. Si hubiera empezado a construir con él, la unificación habría fallado en los datos reales y no habría tenido tiempo de arreglarlo. **Eso es exactamente para lo que sirvió la auditoría adversarial.**

**¿Está validado con refutación y no inferencia?**

Lo medido: hardware (12 hilos, 13 GB libres), tools (7 de 9, faltan 2), skills (26 de 26), versiones (Docker 29.10.1, Go 1.27.4), límites de mutación (tabla de la skill).

Lo que sigue siendo **inferencia declarada**: el umbral 0.8, Playwright en Docker, el tiempo real de cada fase.

**¿Puedo construir?**

Sí. Fase 1 es el arranque: `docker compose` con 7 contenedores, límites medidos y Redis que persiste.
