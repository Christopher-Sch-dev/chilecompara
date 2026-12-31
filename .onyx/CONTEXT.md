# .onyx/CONTEXT.md — ChileCompara

> Capa local del agente. Estado real, no aspiracional.
> **Actualizado tras la auditoría adversarial del 31 dic 2026.**

## Qué es

Comparador de precios de smartphones (Chile) que scrapea **Falabella, Paris y Ripley en vivo**, unifica el mismo producto entre las tres tiendas y lo muestra en un portal. Todo con `docker compose up`.

**Desafío técnico de Vecthor Labs.** El producto real, no un prototipo.

## Restricciones duras del enunciado

1. Datos **reales**, contra sitios en vivo. Sin fixtures, sin hardcode, sin mocks.
2. **Un contenedor por retailer** + uno por servicio + uno para Redis.
3. **Redis es el único storage.** Con persistencia.
4. Unificación **genérica**: debe reconocer un producto nunca visto.
5. Portal: una tarjeta por producto canónico, precio por retailer, el más barato destacado.
6. **TypeScript** en el componente que toca sitios. **Go** en procesamiento/backend.

---

## DECISIONES VIGENTES

### D-001 — Vía de extracción por sitio (REVISADA tras auditoría)

| Sitio | Vía | Navegador | Base |
|---|---|---|---|
| **Falabella** | `/search?Ntt=` → JSON-LD `ItemList` | ❌ NO | curl 200, 48 productos, 2,3 MB |
| **Paris** | `/search?q=` → DOM renderizado | ✅ **SÍ** | 0 productos sin JS vs 23 con JS |
| **Ripley** | **sitemap → PDP** → JSON-LD | ❌ NO | `/search/` **prohibido por robots.txt** |

**Por qué Ripley cambió:** `simple.ripley.cl/robots.txt` dice `Disallow: /search/` bajo `User-agent: *`. El diseño original violaba robots.txt. La PDP (`/iphone-16-128gb-...`) no está bajo `/search/` y devuelve JSON-LD con precio `949990`.

**Descubrimiento de productos en Ripley:** `sitemap_ripley_productos_1P_1.xml` → 50.000 URLs, 327 celulares, ruta permitida.

### D-002 — Stack de extracción

- **TypeScript + fetch** → `falabella`, `ripley`
- **TypeScript + Playwright** → `paris` (único que lo exige)
- **Go** → `unifier`, `api`
- **TypeScript + Vite** → `portal`

### D-003 — Cloudflare en Falabella (RIESGO VIVO)

**Medido:** la PDP de Falabella devuelve **403 con curl** (título `Cloudflare`, señales `captcha`/`blocked`). Con Playwright: **200, precio 1479990**.

**Pero el listado (`/search`)** sí funciona con curl. **Por eso no necesitamos Playwright en Falabella.**

**Riesgo declarado:** si Cloudflare sube a challenge interactivo, el listado también cae. Mitigación: fallback a Playwright (ya probado que pasa el challenge pasivo).

### D-004 — Clave canónica (REFUTADA Y CORREGIDA)

**Versión original (incorrecta):** `sha256(marca + tokens_ordenados + almacenamiento)`.

**Por qué falla:** el paper arXiv:2611.19418v2 documenta el modo de falla exacto. Los nombres reales de nuestros 3 sitios lo confirman:

```
Ripley:    "IPHONE 16 128GB 48MP 6.1”"
Paris:     "iphone-16-128gb-48mp-6-1"
Falabella: "iPhone 16 128GB"
```

Los tokens `48mp` y `6.1”` están en dos sitios y **no en el tercero**. Un hash exacto **no colisiona**.

**Versión corregida — blocking + matching (estructura del paper):**

**Paso 1 — BLOCKING (exacto)**
1. Normalizar: minúsculas, sin tildes, sin signos
2. **Excluir tokens de specs que varían entre retailers**: `48mp`, `12mp`, `6.1`, `6.7`, `oled`, `amoled`, `5g`, `4g`
3. Eliminar stopwords de retail: `nuevo|sellado|oferta|liberado|reacondicionado|cuotas`
4. Extraer **marca** desde vocabulario cerrado (Apple, Samsung, Xiaomi, Motorola, Honor, Oppo, Realme, ZTE, Tecno)
5. Extraer **almacenamiento** (`128gb`, `256gb`, `512gb`, `1tb`) y **RAM** (`8gb`, `12gb`)
6. Extraer **modelo** = tokens restantes, **ordenados alfabéticamente**
7. `clave = sha256(marca|modelo_ordenado|almacenamiento)`

**Paso 2 — MATCHING (similitud, cuando el hash no colisiona)**
- Jaccard sobre tokens del modelo, **umbral 0.8**
- Si supera el umbral → misma clave
- Guardar `confianza` junto al registro

**Validación externa:** SoloTodo usa `pantalla / almacenamiento / RAM / conectividad` en su plantilla de ficha. Confirma que almacenamiento y RAM son discriminantes.

**Test que desenmascara el error (obligatorio):**
```
"IPHONE 16 128GB 48MP 6.1”"  (Ripley)
"iphone 16 128 GB"            (Paris)
"iPhone 16 128GB"             (Falabella)
→ las tres DEBEN colapsar en la misma clave
```

### D-005 — Colas con Redis Streams

**Requisito:** no pedir todo de golpe ni saturar los sitios.

| Elemento | Decisión | Base |
|---|---|---|
| Mecanismo | **Redis Streams** (`XADD`/`XREADGROUP`/`XACK`) | Doc oficial Redis |
| Consumers | Un consumer group **por retailer** | Doc: múltiples consumers ven el mismo stream |
| Rate limit | **1 request cada 1,5 s por dominio** | SparkProxy: 1-2 s es seguro en producción |
| Concurrencia | **1 por dominio** | Nunca 3 retailers en paralelo al mismo host |
| Backoff | 2 s → 4 s → 8 s, **máx 3 intentos** en `429`/`503` | RFC 9110 §15.5 |
| Stream size | `MAXLEN ~ 1000` | Evita crecimiento sin límite |
| Timeout request | 25 s | Medido: sitios responden en 0,2-2 s |

**No usar `Crawl-delay`** de robots.txt: WebScrapingAPI documenta que no está en el estándar y Google lo ignora. El delay lo implementamos nosotros.

### D-006 — Persistencia

Volumen **nombrado** `redis-data` (no bind mount) + `appendonly yes` + `appendfsync everysec`.

### D-007 — Health checks (extra declarado)

El enunciado no lo pide, pero dice *«levantado completo con un solo comando»*. Sin `depends_on: condition: service_healthy`, el unifier arranca antes que Redis y el primer ciclo falla.

### D-008 — Qué precio mostrar cuando hay varios

- Falabella: `offers` es **array** → tomar el **mínimo**.
- Ripley: `offers.price` (actual) y `priceSpecification` (lista) → mostrar actual, lista como referencia.
- Paris: precio del texto de la PDP.

---

## robots.txt — VERIFICADO EN VIVO

| Sitio | Regla | Estado |
|---|---|---|
| **falabella.com** | `User-agent: * Disallow:` (vacío) | ✅ Todo permitido. 8 sitemaps declarados |
| **paris.cl** | `User-agent: * Disallow:` (vacío) | ✅ Todo permitido |
| **simple.ripley.cl** | `Disallow: /search/` | ⚠️ **Búsqueda prohibida.** Sitemap permitido |

**Consecuencia legal:** ningún scraper usa una ruta prohibida.

---

## Riesgos abiertos

| Riesgo | Estado |
|---|---|
| Cloudflare escala a challenge interactivo en Falabella | **VIVO.** Fallback: Playwright (probado) |
| Paris tarda en hidratar | Medido 3,5 s. `waitForSelector`, nunca `networkidle` |
| Umbral Jaccard 0.8 no validado con datos reales | **INFERENCIA.** Se ajusta en Fase 5 |
| Sitemaps cambian de estructura | Riesgo bajo. Fallback: listado |
| Falsos positivos en unificación | Mitigado con confianza guardada |

---

## Lo que NO se hace

- No se soportan categorías fuera de smartphones
- No hay auth, usuarios ni multi-tenancy
- No hay deploy a la nube
- No hay CI/CD
- No se copia código de repos ⭐0 encontrados en GitHub
- **No se scrapea ninguna ruta prohibida por robots.txt**

---

## Próximo paso

Construir Fase 1 (esqueleto + Redis), siguiendo `PLAN.md`.
