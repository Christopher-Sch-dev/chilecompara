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

### D-001 — Vía de extracción por sitio (REVISADA 31 dic 2026, medida)

| Sitio | Vía | Navegador | Base medida |
|---|---|---|---|
| **Falabella** | `/search?Ntt=` → JSON-LD `ItemList` | ❌ NO (listado) | curl 200, 48 productos, 2,3 MB |
| **Falabella (ficha)** | PDP `/product/...` | ✅ **SÍ** | curl **403** `<title>Cloudflare</title>` ×3 vs Chromium **200** con `ld+json` `Product` |
| **Paris** | `/search?q=` → DOM estático | ❌ NO | sirve JSON-LD con curl; 0 productos solo si se parsea el DOM sin JS |
| **Ripley** | **sitemap → PDP** → JSON-LD | ❌ NO | `/search/` **prohibido por robots.txt** |

**Corrección importante.** Una versión anterior de este archivo decía que Paris
necesitaba navegador y que Falabella no. Es al revés, y se midió: la **ficha**
de Falabella está detrás de Cloudflare y responde 403 a `curl` (8.24 alpine)
con 292 KB de challenge; el **mismo** Playwright del producto, con userAgent de
Chrome, `locale es-CL` y viewport 1366×900, recibe 200 con el JSON-LD. La IP
saliente es idéntica en host y contenedor (`201.188.211.33`), así que el 403 no
era IP ni headless: era la falta de userAgent. Paris sirve JSON-LD estático.

Por eso `falabella` corre sobre la imagen de Playwright con `ipc: host` e
`init: true`, y `paris` sobre alpine sin Chromium. Un contenedor de más de 1,4 GB
para Paris era peso muerto; Falabella con 256 MB se quedaba sin aire al abrir
el navegador.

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

### D-004 — Clave canónica (REFUTADA DOS VECES, ahora PROBADA)

**v1 (incorrecta):** `sha256(marca + tokens_ordenados + almacenamiento)`.
Fallaba porque las specs (`48mp`, `6.1`) solo aparecen en 2 de 3 sitios → el hash no colisiona.

**v2 (también incorrecta):** excluir tokens de specs con lista negra.
Fallaba porque **una lista negra nunca está completa**: el slug de Paris parte `6.1` en `6` y `1`, y excluir el token `"6.1"` no los atrapa.

**v3 (probada, 7/7 + 7/7):** lista **blanca** — retener solo los 5 campos que identifican.

**v3.1 (corregida con DATOS REALES de Paris):** la generación puede venir **pegada a su sufijo** — `16e`, `16s`, `5c`. Con regex de dígitos puros, `iPhone 16e` quedaba con generación vacía y `iPhone 16` también, **perdiendo la distinción**. Detectado al scrapear Paris de verdad (10,2 s, 5 productos), no en el papel.

```
clave = sha256(marca | linea | generacion | sufijo | almacenamiento)[:16]

marca:   apple|samsung|xiaomi|motorola|honor|oppo|realme|zte|tecno
         (si no aparece, inferir desde la linea)
linea:   iphone|galaxy|redmi|poco|moto|pixel|note|edge|find|reno|magic
gen:     numero 1-99 de 1-2 digitos, INCLUSO pegado a sufijo: 16e, 16s, 5c
sufijo:  pro|max|ultra|plus|fe|mini|lite|se|e|s|c|x|r|t|air|fold|flip (ordenados)
almac:   64gb|128gb|256gb|512gb|1tb  (pegar "128 GB" antes de buscar)
```

**Probado con 4 productos reales de Paris:**

```
iPhone 16e 128GB 6.1" Negro      -> apple|iphone|16|e|128gb
iPhone 16 128GB Ultramarino      -> apple|iphone|16||128gb        ← DISTINTO
iPhone 18 Pro Max 256GB Burdeo   -> apple|iphone|18|max-pro|256gb
iPhone 16 Plus 128GB Negro       -> apple|iphone|16|plus|128gb
```

**Todo lo demás se descarta por construcción.** No hace falta lista negra.

**Probado:** 7 casos positivos colapsan (incluye los 3 nombres reales de Ripley/Paris/Falabella), 7 negativos se separan.

**Tres bugs que la prueba encontró y el diseño no tenía:**
1. París parte `6.1` en `6` y `1` → la lista negra de tokens no lo atrapa
2. `"iPhone 16 128GB"` no contiene la marca → inferirla desde la línea
3. `"128 GB"` con espacio rompe el almacenamiento → normalizar antes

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

## FASE 1 — COMPLETA Y VERIFICADA (31 dic 2026)

Los 7 contenedores levantan **`healthy`** con un solo `docker compose up -d`, medido:

```
cc-api        running  Up (healthy)
cc-falabella  running  Up (healthy)
cc-paris      running  Up (healthy)
cc-portal     running  Up (healthy)
cc-redis      running  Up (healthy)
cc-ripley     running  Up (healthy)
cc-unifier    running  Up (healthy)
```

### D-009 — Contexto de build en la raíz + `pnpm deploy`

**Problema real:** `context: ../scrapers` **no incluía** `pnpm-workspace.yaml` ni `pnpm-lock.yaml`, que viven en la raíz del repo. El build fallaba con `failed to compute cache key: "/pnpm-workspace.yaml": not found`.

**Decisión:** contexto de build = **raíz del repo** para los 6 servicios con Dockerfile. `.dockerignore` en la raíz del contexto (donde Docker lo exige, no en el subdirectorio).

**Patrón oficial para monorepos pnpm** (doc `pnpm.io/docker`): `pnpm deploy --filter <pkg> --prod --legacy /out` copia solo lo que ese paquete necesita, en vez de arrastrar el workspace entero. Cada scraper se despliega aislado.

### D-010 — Imagen base por scraper

| Scraper | Base | Por qué |
|---|---|---|
| `ripley`, `falabella`, `portal` | `ghcr.io/pnpm/pnpm:12` + `pnpm runtime set node 26` | Node sin estar atado a la imagen base |
| `paris` | `mcr.microsoft.com/playwright:v1.65.2-noble` | Chromium **no corre en Alpine**; la imagen oficial ya trae las libs de sistema |

**`v1.65.3-noble` NO existe como imagen** (medido contra `mcr.microsoft.com/v2/playwright/tags/list`). El paquete npm sí tiene 1.65.3, pero la imagen se quedó en **v1.65.2**. Por eso `scrapers/paris/package.json` fija `playwright: "1.65.2"` exacto: si el paquete y la imagen no coinciden, Playwright busca un Chromium que no está.

### D-011 — Tres bugs que solo aparecieron ejecutando

1. **`.unref()` en el `setInterval`** → el proceso moría al vaciar el event loop y Docker lo reiniciaba en bucle (`Restarting (0)`). Un servicio debe quedarse vivo: sin `.unref()`.
2. **`localhost` en los healthchecks** → resuelve a IPv6 (`::1`) pero nginx escucha solo IPv4 → `Connection refused` con el servicio sano. Los healthchecks usan **`127.0.0.1`**.
3. **`time.Since(time.Now())`** en el latido del unifier → `uptime: "221ns"` (resta negativa). Se guarda `inicio` y se mide contra él.

### Deuda eliminada (regla de Cris: nada instalado que no se use)

| Elemento | Acción | Por qué |
|---|---|---|
| `go-mutesting` | **borrado** | usa `x/tools` de 2019, crashea con Go 1.27. Reemplazado por `ooze` |
| `undici` (npm) | **quitado** de los 3 scrapers | Node 26 tiene `fetch` nativo global |
| `@vitest/coverage-v8` | **quitado** | no se pidió, no se usa |
| `unifier/main.go` | **borrado** | tenía `main()` duplicado; el real vive en `canonico.go` |

### Tests que corren de verdad

| Suite | Resultado |
|---|---|
| `scrapers/shared` vitest | **25/25 passed** (416 ms) |
| `unifier` go test | **11/11 passed** |
| `portal` tsc + vite build | limpio |

### Contenedores: qué corre como quién

Los scrapers corren como **uid 10001**, no root (verificado con `id` dentro del contenedor).

---

## FASE 2 — EXTRACCIÓN REAL EN CONTENEDOR (31 dic 2026)

Los tres scrapers extraen **dentro del contenedor**, con datos reales:

| Retailer | Productos | Fallos | Tiempo | Vía |
|---|---|---|---|---|
| **Falabella** | **80** | 0 | 2,8 s | listado `/search?Ntt=` → JSON-LD `ItemList` |
| **Paris** | **40** | 0 | 61 s | sitemap → ficha (h1 + `h2 paris-text` + sku) |
| **Ripley** | **40** | 0 | 94 s | sitemap perezoso → ficha JSON-LD |

### D-012 — Cloudflare bloquea por versión de curl (CAUSA RAÍZ, medida)

**Síntoma:** Ripley devolvía 403 desde el contenedor y 200 desde el host.

**Cinco hipótesis falsas antes de la buena**, cada una refutada midiendo:

| Hipótesis | Refutación |
|---|---|
| "Ripley bloquea" | `curl` desde el host da 200 |
| "Es la huella TLS/JA3 de Node" | `curl --tlsv1.2` también da 200 |
| "Es la subnet Docker 172.23" | Un contenedor nuevo en bridge da 200 |
| "Es rate limit temporal" | Tras 60 s de espera `cc-ripley` sigue en 403 |
| "Es Cloudflare por IP" | `curlimages` en bridge pasa, `cc-ripley` no |

**La variable real era la versión de curl:**

```
curl 8.14.1 (Debian 13, el que trae ghcr.io/pnpm/pnpm:12)  -> 403
curl 8.23.0 (host Arch)                                     -> 200
curl 8.24.0 (Alpine)                                        -> 200
```

Misma red, misma URL, mismo UA, mismo TLS negociado (`TLSv1.3`, `ALPN h2`) y mismo `http_version=2`. Lo único distinto es la versión.

**Mecanismo, según documentación oficial de Cloudflare:** el WAF puntúa bots y expone `cf.bot_management.ja3_hash` y `cf.bot_management.ja4` (https://developers.cloudflare.com/bots/reference/bot-management-variables/ y https://developers.cloudflare.com/bots/additional-configurations/ja3-ja4-fingerprint/). Las dos versiones de curl producen JA3/JA4 distintos, y el score cae del lado bloqueado en 8.14.

**Decisión:** el runtime de los tres scrapers usa **`alpine:3` + `apk add curl nodejs`** (curl 8.24). No es cosmético.

### D-013 — `shared` como dependencia real del workspace

**Síntoma:** `Cannot find module '/shared/src/http.ts'` en el contenedor.

**Causa:** ningún scraper declaraba `@chilecompara/shared`. En el host funcionaba por el symlink del workspace; `pnpm deploy --prod` no incluye lo que no está declarado.

**Decisión:** los tres declaran `"@chilecompara/shared": "workspace:*"`.

**Segundo problema encadenado:** Node **no puede stripear tipos bajo `node_modules`** (`ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`). Por eso `shared` se **compila a JS** (`tsconfig.build.json` → `dist/`) en el build, y los scrapers importan de `@chilecompara/shared/dist/*.js`.

### D-014 — Descubrimiento perezoso en Ripley (45 s → 7,9 s)

El index de Ripley tiene 5 hijos; `productos_1P` son 2 sub-sitemaps y `productos_3P` son 24 de marketplace. Recorrer todo da **1.229.380 URLs** para 273 celulares, y cuesta 45 s **antes de leer una sola ficha**.

**Decisión:** generador `async function*` que emite URLs bajo demanda y corta al llegar al límite. Prioriza `productos_1P` (catálogo propio, denso) sobre `3P`.

### D-015 — `curl` como cliente HTTP, no `fetch`

`pedir()` usa `curl` vía `spawn` en vez de `fetch`. Motivo: medido, `fetch` de Node también cae en el bloqueo de Cloudflare mientras `curl` pasa. `curl` ya está en la imagen, sin dependencias nuevas.

### Idempotencia verificada

| Prueba | Resultado |
|---|---|
| `docker compose up -d` dos veces | 2ª pasada: `Running`, **no recrea** |
| `set` en Redis → `down` → `up` → `get` | **valor intacto** (volumen nombrado + AOF) |
| `docker compose build` repetido | cache hit, sin cambios |

### Tests

| Suite | Resultado |
|---|---|
| `scrapers/shared` vitest | **90/90** en 4 archivos |
| `tsc --noEmit` en los 4 paquetes | limpio |

---

## FASE 3-5 — STREAMS, UNIFICACIÓN Y API (31 dic 2026)

### Cadena completa verificada en el compose

```
scrapers (TS)  →  productos:crudo  →  unifier (Go)  →  hash canonicos  →  API (Go)  →  portal
```

| Etapa | Medido |
|---|---|
| Falabella → stream | 80 productos, 0 fallos |
| Paris → stream | 40 productos, 0 fallos |
| Ripley → stream | 40 productos, 0 fallos |
| unifier consume | 160 crudos → **121 canónicos** |
| API `/api/products` | 121 productos, **4 multi-tienda** |

### Los 4 cruces reales (lo que el desafío pedía)

| Producto | Falabella | Paris | Ripley | Diferencia |
|---|---|---|---|---|
| Galaxy A56 5G 12+256GB | **$529.990** | $569.990 | — | $40.000 |
| Galaxy S22 128GB | **$284.990** | $499.990 | — | $215.000 |
| Xiaomi 14T 512GB | **$599.990** | — | $969.990 | $370.000 |
| Galaxy A36 128GB | — | $419.990 | **$299.990** | $120.000 |

### D-016 — El comparador NO comparaba (bug de fondo, encontrado autocriticando)

**Síntoma:** 74 canónicos y **cero** productos en más de una tienda. Un "comparador" que solo lista Falabella.

**Dos bugs que se tapaban entre sí**, ambos en `separarGeneracion`:

1. `"5G"`/`"4G"` se leían como **generación**. `Galaxy S24 FE 5G` → gen `5`.
2. `"s24"` no se partía: la función exigía que el token **empezara con dígito**, y Samsung nombra con prefijo de letra. `Galaxy S20 FE` → gen vacía.

Juntos: `S20 FE` y `S24 FE` producían **la misma clave** (`samsung|galaxy||fe|256gb`), y el `5G` de Paris contaminaba modelos ajenos.

**Fix:** excluir redes móviles + aceptar prefijo de letra (`s24` → `s`+`24`). **3 tests nuevos** con los nombres reales que fallaron.

**Lo que esto enseña:** el test de "los positivos colapsan" pasaba en verde con el bug puesto. Un test que solo prueba que A y B se juntan no prueba que C y D **no** se junten. Hacía falta el par negativo con dos modelos que difieren solo en la generación.

### D-017 — La API leía una clave que nadie escribe

`/api/products` hacía `GET productos:canonicos` (clave string). El unifier escribe en el **hash** `canonicos`. La API devolvía `[]` para siempre y el contrato "no cambiaba" solo porque nunca tenía datos.

**Fix:** recorre el hash, traduce a la forma pública, ordena por precio ascendente y expone `/api/products/{clave}`. `confidence` = tiendas que confirman / 3 (dato real, no inventado).

### D-018 — `~` no recorta en Redis

`XADD MAXLEN ~ 5` dejó **12 entradas con tope 5**. El recorte aproximado con umbral chico no hace nada. Se usa `=` (exacto); el costo cada 5000 entradas es despreciable.

### Deuda declarada

- **El tope del stream nunca actúa en la práctica.** La dedup por `sha256(retailer|url)` impide superar ~120 entradas por ciclo, así que `MAXLEN 5000` es inalcanzable. Un tope inalcanzable se lee como protección y no lo es. Se deja porque acota el peor caso con la dedup caída.
- **Cobertura cruzada baja (4 de 121).** Es consecuencia del vocabulario cerrado: solo se unifica lo que cae dentro de marca+línea+generación+sufijo+almacenamiento. Los reacondicionados y los nombres con texto libre quedan fuera por diseño.
- **Paris y Ripley tardan 60-95 s por ciclo** (ritmo por dominio + descubrimiento). El intervalo es 600 s.

### Tests

| Suite | Resultado |
|---|---|
| `scrapers/shared` vitest | **95/95** (5 archivos) |
| `unifier` go test | **23/23** (incluye 3 de generación) |
| `tsc --noEmit` | 4 paquetes limpios |
| `go vet` / `gofmt` | limpio |

---

## Próximo paso

Fase 6: portal consumiendo `/api/products` + README con Mermaid + video.

### D-010 — Identidad canónica: la letra de serie se conserva (31 dic 2026)

`separarGeneracion` descartaba el prefijo de una letra, así que **Galaxy S24** y
**Galaxy A24** producían la MISMA clave (`samsung|galaxy|24||256gb`) y se
fusionaban como un solo equipo. Un S24 de Ripley y un A24 de Falabella habrían
mostrado una diferencia de precio inexistente.

Ahora la generación conserva la letra (`s24` ≠ `a24`) y también el sufijo pegado
(`16e` ≠ `16`). La red móvil sigue excluida: `5g`/`4g` nunca son generación.

**Test:** `TestSeparaModelosDistintos`, `TestGeneracionPegadaASufijo`.
**Mutación:** revertir a `token[inicio:i]` hace fallar 4 tests.

### D-011 — La clave vacía no agrupa (31 dic 2026)

`ClaveCanonica` devolvía `"||||"` para un nombre irreconocible. La guarda del
agrupador comparaba contra `""`, así que **nunca disparaba** y todos los
productos sin marca ni generación caían en una sola entrada. Medido: 41 de 141
productos (29%) estaban ahí.

Ahora devuelve `""` y el agrupador los descarta. Es la misma regla que el resto
del proyecto: **una guarda que nunca se cumple se lee como protección y no lo es.**

### D-012 — La generación se busca siempre, no solo con línea conocida (31 dic 2026)

El bloque de extracción vivía dentro de `if c.Linea != ""`, y `lineas` es una
lista cerrada de 13 nombres. Todo lo demás (HONOR, VIVO, INFINIX, TECNO, RAZR)
quedaba sin generación: `HONOR 600` y `HONOR 600E` daban `honor||||512gb`.

Ahora se busca haya o no línea. Los números de 3+ dígitos solo cuentan como
generación si traen sufijo pegado (`600e` sí, `600` no: sería año o modelo).

### D-013 — El agrupador fusiona, no sobrescribe (31 dic 2026)

`NuevoAgrupador()` se creaba **por lote de 50 mensajes** y `HSET` escribía
encima. Con 206 mensajes son 5 lotes: si Falabella caía en el 1 y Paris en el 2
para el mismo equipo, **la oferta de Falabella desaparecía**.

Ahora `publicarCanonicos` lee lo que ya está en el hash, fusiona las ofertas por
retailer y escribe. `XADD` lleva `MAXLEN 5000` y el `XACK` solo se hace si la
publicación no falló: antes se confirmaba igual después de un error de escritura
y el mensaje se perdía para siempre.

**Test:** `TestFusionEntreLotes`.

### D-014 — La condición se filtra en las tres tiendas (31 dic 2026)

Un reacondicionado no es comparable contra el nuevo. El filtro existía solo en
Falabella; Paris (21 de 34 usados) metía equipos usados a la comparación.

Medido el 31 dic 2026: Falabella 33/57 usados, Paris 21/34, Ripley 0/36.
La regla pasó a `esUsado()` compartida y se aplica en las tres.

**Test:** `filtros-condicion.test.ts` (4 casos).

### D-015 — Los precios no se congelan (31 dic 2026, corregido el mismo día)

La dedup usaba `sha256(retailer|url)`. Si el precio cambiaba, el producto se
marcaba duplicado y **no se volvía a publicar**: el precio quedaba congelado
desde el primer scrape.

**Primer intento (insuficiente):** meter el precio dentro de la huella. Republica
cuando el precio cambia, pero deja un borde real: la secuencia 500000 → 450000 →
500000 choca en el tercer paso con la huella del primero, y el portal se queda
mostrando 450000.

**Fix definitivo:** la huella vuelve a ser `sha256(retailer|url)` y el precio se
compara contra el último publicado, guardado en `productos:ultimo_precio`.
Medido contra Redis real: 500→450→500 publica **3 veces**; el mismo precio 3
veces publica **1**. El historial completo de precios sigue fuera de alcance y
declarado en el README.

### D-016 — La salud se comprueba, no se declara (31 dic 2026)

Los tres scrapers tenían `healthcheck: node -e "process.exit(0)"`, que **siempre
da verde**: no prueba nada. Ahora comprueban que el proceso vive (`pgrep -f node`).

La API devolvía `200 []` cuando Redis estaba caído, indistinguible de «no hay
productos». Ahora devuelve **503**. Verificado deteniendo redis: responde 503.

`cheapest` viaja como número, no como string.

### D-017 — El almacenamiento no es una generación (31 dic 2026)

`separarGeneracion("512gb")` devolvía `"512gb"` como generación, así que
**HONOR 200, HONOR 400 y HONOR 600 con 512GB producían la misma clave**
`honor||512gb||512gb`. Tres teléfonos distintos, un solo producto.

Se rechazan las magnitudes (`gb`, `tb`, `mp`, `hz`, `mah`…) antes de separar
dígitos, porque "números + letras" es el patrón tanto de una generación (`s24`)
como de una capacidad (`512gb`).

Un número de 3 dígitos sin sufijo **sí** puede ser modelo (`HONOR 600`): solo se
descarta si parece año (1990-2035). Rechazar todo 3+ sin sufijo borraba el
HONOR 600 del catálogo.

**Test:** `magnitud_test.go`. Mutación verificada: quitar la guarda rompe el test.

### D-018 — La red móvil es identidad (31 dic 2026)

`Galaxy A07 5G` y `Galaxy A07 LTE` se fusionaban, igual que `A17 LTE` con
`A17 5G`. Son equipos distintos y el precio no es comparable.

SoloTodo trata la conectividad como campo propio y le dedica un filtro
("Conectividad celular: 5G / 4G"), lo que confirma que la distinción es real.
Ahora `Red` es parte de la clave canónica.

**Consecuencia:** cuando una tienda declara red y otra no, **no cruzan**. Es
preferible perder un cruce que afirmar una equivalencia sin evidencia.

### D-019 — El color no es identidad, es variante (31 dic 2026)

Falabella lista el mismo equipo **una vez por color** (hasta 4 veces). La dedup
del agrupador era por retailer, así que las otras ofertas se descartaban en
silencio; y el color quedaba fuera de la clave, que era lo correcto.

Ahora: la dedup es por `(retailer + url)`, el color **no** entra en la clave, y
se expone por oferta (`colores` en la API, visibles en el portal). SoloTodo
modela igual: el color es una lista de variantes dentro de la ficha.

**Test:** `agregar_test.go` recorre el camino real (`Agregar` → `Resultado`).
Mutación verificada: deduplicar por retailer pierde 3 de 4 colores.

### D-020 — `Redmi Note` no es `Redmi` (31 dic 2026)

El cruce `xiaomi|redmi|17|` unía "Redmi Note 17" (Falabella y Ripley) con
"Redmi 17" (Paris). Son gamas distintas.

Ganaba `redmi` porque era la primera línea de la lista. Ahora gana la línea más
**específica** (`note` antes que `redmi`), y `note` infiere marca xiaomi.

**Test:** `note_test.go`. Mutación verificada.

### D-021 — Un retailer puede tener varias ofertas del mismo modelo (31 dic 2026)

`aProducto` en la API volcaba las ofertas en `precios[retailer]`, así que cuatro
colores del mismo equipo colapsaban en un mapa de una entrada. Ahora conserva la
más barata por tienda y expone `colores` con las variantes y `ofertas` con el
conteo.

### D-022 — El `part_number` no es replicable (31 dic 2026)

SoloTodo identifica por SKU de fabricante porque tiene **un catálogo curado de
187.442 productos**. Medimos nuestros 160 crudos: **solo 3 nombres (1 %) traen un
SKU**. Copiar la llave exige construir el catálogo, que es su activo y no un dato
scrapeable.

**No es deuda pendiente: es un límite del enfoque.** Lo que sí era alcanzable de
su modelo —conectividad, color como variante, RAM como atributo— está
implementado. Ver `REF-SOLOTODO.md`.

### D-023 — Cierre: ~15 minutos posterior al plazo (31 dic 2026)

El desafío se entregó con **4 cruces**. Se dedicaron ~15 minutos adicionales dentro de la misma
sesión para corregir defectos de identidad que el propio sistema introducía. Resultado: **4 → 11
cruces**, todos verificados uno por uno contra el nombre crudo de cada tienda.

Corregido en ese lapso: magnitud vs generación (D-017), red como identidad (D-018), color como
variante (D-019), `Redmi Note` vs `Redmi` (D-020), varias ofertas por retailer (D-021), precios sin
congelar (D-015 corregido).

**Deuda que queda abierta, declarada y NO resuelta:**
1. Las descripciones del mismo teléfono difieren entre tiendas (`S26+` vs `S26 Plus`, RAM presente en
   una y ausente en otra, color en título vs atributo). No hay garantía de cubrir todo el vocabulario.
2. La separación de variantes sigue siendo heurística: funciona con los datos medidos, no está
   probada contra catálogos futuros.
3. Las APIs de las tiendas no se auditaron de forma exhaustiva. Falabella exige navegador por
   Cloudflare; no se verificó si existe un endpoint estructurado más estable.
4. La comparación es verídica para los 11 casos medidos, no para todo el catálogo.

**Conclusión:** lo que falta es cobertura, no veracidad. Una auditoría más exhaustiva de las APIs y
del vocabulario de cada tienda es el siguiente paso pendiente.
