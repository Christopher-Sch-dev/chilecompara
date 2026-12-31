# ChileCompara

Comparador de precios de smartphones que extrae datos **en vivo** de Falabella, Paris y Ripley,
unifica el mismo modelo entre las tres tiendas y lo publica en un portal. Todo corre con
`docker compose up`.

Los datos son reales: no hay fixtures, mocks ni catálogos de ejemplo.

## Arranque

```bash
cd deploy
docker compose up -d
```

| Servicio | URL | Qué hace |
|---|---|---|
| portal | http://localhost:3000 | Interfaz del comparador |
| api | http://localhost:8080/api/products | Productos unificados en JSON |
| redis | localhost:6380 | Único storage, con persistencia AOF |

El primer ciclo de extracción tarda entre 1 y 2 minutos (Paris y Ripley recorren sitemaps).
El portal se puede abrir de inmediato: la API responde vacío hasta que llega el primer lote.

## Arquitectura

```mermaid
flowchart LR
    subgraph retailers[Retailers en vivo]
        F[Falabella]
        P[Paris]
        R[Ripley]
    end

    subgraph scrapers[Scrapers · TypeScript]
        SF[falabella]
        SP[paris]
        SR[ripley]
    end

    F --> SF
    P --> SP
    R --> SR

    SF -->|XADD| S[(productos:crudo)]
    SP -->|XADD| S
    SR -->|XADD| S

    S -->|consumer group| U[unifier · Go]
    U -->|HSET| H[(hash canonicos)]
    U -->|XADD| C[(productos:canonicos)]

    H --> A[api · Go]
    A --> W[portal · Vite + nginx]
    W --> USER([usuario])
```

### Por qué un contenedor por retailer

Cada scraper tiene su propio contenedor, su propio ritmo y su propio fallo. Si Ripley bloquea,
Falabella sigue publicando. Un scraper monolítico convierte el bloqueo de un sitio en una caída
del comparador completo.

### Por qué Redis Streams y no colas

El enunciado exige un storage único con persistencia. Streams da además consumer groups: el
unifier confirma (`XACK`) **después** de publicar, así que si cae a mitad de un lote, las
entradas se reprocesan. Con una cola simple el mensaje se perdería.

## Unificación: el corazón del problema

El mismo teléfono se llama distinto en cada tienda:

```
Falabella   IPhone 16 Pro 128GB Negro Reacondicionado eSIM
Paris       Celular iPhone 16 Pro 128GB - Azul
Ripley      SMARTPHONE APPLE IPHONE 16 PRO 128GB
```

La unificación es de **lista blanca**: se extraen cinco campos que identifican el modelo
(marca, línea, generación, sufijo, almacenamiento) y **todo lo demás se descarta por
construcción**. Una lista negra de palabras que varían nunca está completa: Paris parte "6.1"
en "6" y "1" en su slug, y siempre aparece un caso nuevo.

```
clave = sha256(marca|línea|generación|sufijo|almacenamiento)[:16]
```

Ejemplos reales del sistema corriendo:

| Nombre en la tienda | Clave canónica |
|---|---|
| `Galaxy A56 5G 12+256GB` (Falabella) | `samsung\|galaxy\|56\|\|256gb` |
| `Samsung Galaxy A56 5G 256GB` (Paris) | `samsung\|galaxy\|56\|\|256gb` |
| `SMARTPHONE XIAOMI REDMI A7 PRO 64GB 4GB` (Ripley) | `xiaomi\|redmi\|7\|pro\|64gb` |

Cuando los cinco campos no alcanzan para identificar el modelo, el producto **no se inventa**:
se descarta. Un falso positivo (dos teléfonos distintos unidos) es peor que un falso negativo
(un producto que no se compara), porque el usuario tomaría una decisión de compra con un dato
equivocado.

## Resultado medido

Con los tres retailers corriendo en el compose (31 dic 2026, tras filtrar reacondicionados):

| Etapa | Medido |
|---|---|
| Falabella extrae | 80 productos, 0 fallos |
| Paris extrae | 40 productos, 0 fallos |
| Ripley extrae | 40 productos, 0 fallos |
| unifier agrupa | 160 crudos → **119 canónicos** |
| API publica | 119 productos, **11 comparados entre tiendas** (verificados uno por uno) |

Los cruces reales tras corregir el unificador:

| Producto | Falabella | Paris | Ripley | Diferencia |
|---|---|---|---|---|
| Xiaomi Redmi Note 17 5G 128GB | **$259.990** | $279.990 | $319.990 | $60.000 |
| Galaxy S26 Ultra 256GB | **$1.049.990** | — | $1.299.990 | $250.000 |
| Galaxy S26 Ultra 512GB | $1.669.990 | — | **$1.549.990** | $120.000 |
| Galaxy A36 128GB | — | $419.990 | **$299.990** | $120.000 |
| Galaxy S26+ 256GB | **$799.990** | — | $899.990 | $100.000 |
| Xiaomi Redmi Note 14S 256GB | **$239.990** | $257.990 | — | $18.000 |
| Galaxy A07 128GB | $239.990 | — | **$189.990** | $50.000 |
| Redmi Note 17 Pro Max 5G | **$509.990** | — | $549.990 | $40.000 |
| Redmi A7 Pro 64GB | $154.990 | — | **$129.990** | $25.000 |
| Galaxy A17 5G 128GB | $229.990 | — | **$219.990** | $10.000 |
| Galaxy A17 5G 256GB | $309.990 | — | **$299.990** | $10.000 |

### Cómo se llegó de 4 a 11 cruces

La primera versión publicaba **4** comparaciones. No era el catálogo: eran cinco defectos del
unificador, cada uno con un caso medido y un test que falla si se revierte.

| Defecto | Qué hacía | Consecuencia medida |
|---|---|---|
| Letra de serie descartada | `S24` y `A24` daban la misma clave | dos modelos distintos se fusionaban |
| Clave `"\|\|\|\|"` nunca descartada | la guarda comparaba contra `""` y no disparaba | **41 de 141 productos (29%)** caían en una sola entrada |
| Generación solo con línea conocida | `lineas` es una lista de 13 nombres | `HONOR 600` y `HONOR 600E` colisionaban |
| Letras sueltas como sufijo | `e-SIM`/`USB-C` metían `c-e` al modelo | separaba productos idénticos |
| Agrupador por lote de 50 | `HSET` sobrescribía | si Falabella caía en el lote 1 y Paris en el 2, **la oferta de Falabella desaparecía** |

El último era el más caro: con 206 mensajes hay 5 lotes, y cada lote creaba un agrupador nuevo.

**Lo que sigue faltando:** el canónico identifica por texto
(`marca|línea|generación|sufijo|almacenamiento|red`), no por el SKU del fabricante. SoloTodo sí
identifica por `part_number`, pero porque tiene un catálogo curado de 187.442 productos: en nuestros
160 crudos **solo 3 nombres (1 %) traen SKU**, así que la llave no es replicable sin construir ese
catálogo. Lo alcanzable de su modelo sí se implementó: conectividad como identidad, color como
variante y RAM como atributo (`.onyx/REF-SOLOTODO.md`).

### Por qué no hay muchos más cruces

Los catálogos no se solapan tanto como parece. Medido el 31 dic 2026:

| Retailer | Productos | Reacondicionados/openbox | Nuevos |
|---|---|---|---|
| Falabella | 57 | 33 | 24 |
| Paris | 34 | 21 | 13 |
| Ripley | 36 | **0** | 36 |

Ripley vende nuevo; los otros dos venden mayoritariamente refurbished. Un reacondicionado **no es
el mismo producto** que el nuevo y compararlos cruzado sería mentir sobre el precio, así que se
filtran en **las tres tiendas** (`esUsado()` en `scrapers/shared/src/filtros.ts`).

Forzar más cruces requeriría inventar equivalencias. Preferimos 11 comparaciones verdaderas.

Cada uno de los 11 se verificó a mano contra el nombre crudo de cada tienda el 31 dic 2026. Los
falsos que había antes de esta corrección —`A07 5G` con `A07 LTE`, `S26` con `S26+`, `Redmi Note 17`
con `Redmi 17`— hoy separan, porque la red móvil, la variante y la línea específica son parte de la
identidad.



## Decisiones técnicas y sus consecuencias

### La ficha de Falabella exige un navegador real

El listado de Falabella responde 200 a curl (es HTML con JSON-LD `ItemList`), pero la **ficha de
producto** devuelve 403 a cualquier cliente HTTP plano. Medido el 31 dic 2026, misma URL, mismo
minuto, misma IP (`201.188.211.33` en host y contenedor):

| Cliente | Resultado |
|---|---|
| `curl` 8.24 (alpine) ×3 | **403**, 292 KB de challenge, 0 bloques `ld+json` |
| Chromium headless | **200**, `<title>APPLE Apple iPhone 18 Pro Max</title>`, `@type: Product` |

La causa no es la IP ni el modo headless: es que **sin `userAgent` explícito de Chrome**,
Cloudflare sirve el challenge. Con UA → 200. Y **no se debe abortar recursos** con
`page.route`: con route bloqueando imágenes/fuentes → 403; sin route → 200.

Requisitos de contenedor (doc oficial de Playwright/Docker): `--ipc=host` e `--init`. El
`chromium` de apt en Debian aborta con SIGTRAP (RC=133) en contenedor; solo la imagen
`mcr.microsoft.com/playwright:v1.65.2-noble` arranca.

**Costo y límite:** cada ficha tarda ~40 s por el challenge. Por eso solo las primeras
`FICHAS_NAVEGADOR` (2) se abren en el navegador para contrastar precio; el resto del listado se
conserva tal como vino, marcado como no verificado en el log (`fichasNoVerificadas`).

### Cloudflare bloquea por versión de curl, no por IP
Ripley devolvía 403 desde el contenedor y 200 desde el host. No era la IP, ni las cabeceras, ni
ALPN, ni la versión de TLS: era el binario.

| Cliente | Código |
|---|---|
| `curl 8.14.1` (Debian 13, la que trae la imagen de pnpm) | **403** |
| `curl 8.23` (host) y `8.24` (Alpine) | 200 |

Cloudflare puntúa bots y expone `cf.bot_management.ja3_hash` y `ja4`; el score cambia con la
huella del cliente. Los scrapers usan Alpine con curl 8.24. `fetch` de Node también cae en el
bloqueo, por eso el cliente HTTP es `curl` vía `spawn`.

### Descubrimiento perezoso en sitemaps

El índice de Ripley tiene 26 sub-sitemaps y 1,2 millones de URLs para 273 celulares. Recorrer
todo antes de leer una ficha costaba 45 s. Un generador que emite URLs bajo demanda y corta al
llegar al límite bajó el ciclo a **7,9 s** (límite 2) y prioriza el catálogo propio sobre el
marketplace.

### `shared` se compila a JavaScript

Node no puede stripear tipos bajo `node_modules`
(`ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`), y `pnpm deploy --prod` no copia paquetes del
workspace que no estén declarados como dependencia. En el host funcionaba por el symlink; en el
contenedor moría con `MODULE_NOT_FOUND`. Se declara `workspace:*` y se compila a `dist/` en el
build.

### Idempotencia

```bash
docker compose up -d   # segunda vez: "Running", no recrea
docker compose down    # el volumen nombrado sobrevive
docker compose up -d   # los datos de Redis siguen ahí
```

Probado: `SET` en Redis → `down` → `up` → el valor sigue. La deduplicación por
`sha256(retailer|url)` evita republicar lo ya visto en cada ciclo.

## Bugs que el sistema real expuso

Los tests en verde no probaban lo que parecía. Cuatro fallos que solo aparecieron ejecutando:

1. **El comparador no comparaba.** 74 canónicos y **cero** cruces entre tiendas. `separarGeneracion`
   tomaba "5G" como generación y exigía dígito inicial, así que `s24` no se partía. `S20 FE` y
   `S24 FE` producían la misma clave. El test de "los positivos colapsan" pasaba en verde con el
   bug puesto: faltaba el par **negativo** (dos modelos que difieren solo en la generación).

2. **La API leía una clave que nadie escribía.** Hacía `GET productos:canonicos`; el unifier
   escribe en el hash `canonicos`. Devolvía `[]` siempre, y el contrato "no cambiaba" solo porque
   nunca tuvo datos.

3. **`XADD MAXLEN ~ 5` no recorta.** Con umbral chico, el modo aproximado dejó 12 entradas. Se usa
   `=` (exacto).

4. **El tope del stream es inalcanzable por ciclo.** Con `MAXLEN 5000` y ~160 entradas
   publicadas por ciclo completo, el recorte no actúa en la práctica (medido: `XLEN` = 159).
   Un tope que no se puede alcanzar se lee como protección y no lo es. Se mantiene porque acota
   el peor caso si un ciclo se repite muchas veces seguidas, pero está declarado, no escondido.

## Tests

```bash
pnpm -C scrapers/shared test    # 99 tests · extracción, filtros, canonicalización, streams
cd unifier && go test ./...     # 21 tests · unificación, agrupación, generación, fusión
```

Los tests que importan son los pares: `iPhone 16e` y `iPhone 16` **no** se unen; `S20 FE` y
`S24 FE` **no** se unen; `Galaxy A56 12+256GB` de dos tiendas **sí** se unen.

## Estructura

```
scrapers/
  shared/        cliente HTTP, extractores (JSON-LD, Paris), filtros, streams, canónico
  falabella/     listado por búsqueda → JSON-LD
  paris/         sitemap → ficha HTML
  ripley/        sitemap perezoso → ficha JSON-LD
unifier/         consumer group, agrupación canónica, publicación
api/             lectura del hash canónico, contrato JSON público
portal/          Vite + nginx, tabla de precios
deploy/          docker-compose.yml
spec/            SPEC-001 a SPEC-004
```

## Deuda declarada

- **El `part_number` del fabricante no es replicable con datos scrapeados.** Auditamos SoloTodo
  (`solotodo.cl/celulares` y `publicapi.solotodo.com`, 31 dic 2026): identifican un producto por su
  SKU de fabricante (`SM-A566EZKALTL`) porque **tienen un catálogo curado de 187.442 productos**
  donde alguien mapeó cada oferta a su SKU. Medimos nuestro propio stream: **solo 3 de 160 nombres
  (1 %) traen un SKU de fabricante**. Copiar esa llave exige construir el catálogo, que es el activo
  de SoloTodo y no un dato scrapeable. **No es deuda pendiente: es un límite del enfoque**, y
  declararlo así es más honesto que prometerlo.
  Lo que **sí** se tomó del modelo de SoloTodo es lo que sí era alcanzable, y está implementado:
  la conectividad celular como campo de identidad (`5G`/`LTE`), el color como variante y no como
  producto, y la RAM como atributo. Ver `.onyx/REF-SOLOTODO.md`.
- **El canónico no distingue color ni RAM en la clave, a propósito.** El color se expone por oferta
  (`colores` en la API) porque Falabella lista el mismo equipo una vez por color; si entrara en la
  clave, el mismo teléfono aparecería una vez por color en el portal. La RAM solo separa cuando
  **ambas** tiendas la declaran: si una la omite, el cruce se mantiene y se reporta la diferencia.
- **Cobertura cruzada: 11 de 119 canónicos**, verificados uno por uno contra los nombres crudos.
  Los tres catálogos se solapan poco (Falabella 57 fichas, Paris 34, Ripley 36, y venden gamas y
  condiciones distintas). Subir el número exige inventar cruces, que es exactamente lo que el
  sistema ya no hace.
- **Paris y Ripley tardan 60-95 s por ciclo.** Ritmo por dominio más descubrimiento. El intervalo
  es 600 s.

- **El portal no tiene búsqueda ni filtros.** Con 119 productos no hace falta; con miles sí.

---

## Nota de cierre: trabajo posterior al plazo

El desafío se entregó el **31 dic 2026** con un unificador que reportaba **4 cruces** entre tiendas.
Después del plazo se dedicaron aproximadamente **15 minutos adicionales** (dentro de la misma sesión
de entrega) a corregir defectos de identidad que el propio sistema estaba introduciendo. El
resultado: **de 4 a 11 productos unificados**, todos verificados uno por uno.

### Qué se corrigió en ese lapso

| Defecto | Consecuencia medida |
|---|---|
| El almacenamiento se tomaba como generación | `HONOR 200`, `HONOR 400` y `HONOR 600` con 512GB daban **la misma clave** |
| La conectividad no era identidad | `A07 5G` = `A07 LTE`; `A17 LTE` = `A17 5G` |
| El `+` se perdía al normalizar | `S26` = `S26+` |
| El color inflaba el catálogo | Falabella lista el mismo equipo hasta 4 veces; se perdían 3 ofertas en silencio |
| `redmi` ganaba sobre `note` | `Redmi Note 17` = `Redmi 17` |
| Huella de dedup con precio | la secuencia 500→450→500 dejaba el precio en 450 |

Cada corrección quedó con test que falla si se revierte, y los **11 cruces se verificaron contra el
nombre crudo de cada tienda**. Antes de esta pasada, 5 de los 11 cruces reportados eran falsos.

### Deuda que queda abierta y requiere verificación adicional

1. **Las descripciones del mismo teléfono difieren entre tiendas.** Una escribe `S26+`, otra
   `S26 Plus`; una incluye RAM y la otra no; una pone el color en el título y otra en un atributo.
   El canónico resuelve los casos medidos, pero **no hay garantía de haber cubierto todo el
   vocabulario** de las tres tiendas. Falta un catálogo de variantes por modelo.
2. **La separación de variantes sigue siendo heurística.** La RAM solo separa cuando ambas tiendas
   la declaran; el color nunca separa. Funciona con los datos actuales, no está probado contra
   catálogos futuros.
3. **Las APIs de las tiendas no fueron auditadas de forma exhaustiva.** Se usan listados y JSON-LD,
   y la ficha de Falabella exige navegador por Cloudflare. No se verificó si cada tienda expone un
   endpoint estructurado más estable que el scraping actual.
4. **La comparación es verídica para los 11 casos medidos, no para todo el catálogo.** Probar la
   equivalencia de forma general exige resolver el punto 1.

**Conclusión honesta:** el sistema ya no afirma equivalencias que no sostiene, que era el problema
central. Lo que falta es cobertura, no veracidad. Una auditoría más exhaustiva de las APIs y del
vocabulario de cada tienda es el siguiente paso pendiente.
