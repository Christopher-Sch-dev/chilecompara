# .onyx/CONTEXT.md — ChileCompara

> Capa local del agente. Estado real del proyecto, no aspiracional.

## Qué es

Comparador de precios de smartphones (Chile) que scrapea **Falabella, Paris y Ripley en vivo**, unifica el mismo producto entre las tres tiendas y lo muestra en un portal. Todo con `docker compose up`.

**Es un desafío técnico de Vecthor Labs.** 3 horas. No es el producto final — es la prueba.

## Restricciones duras del enunciado

1. Datos **reales**, contra sitios en vivo. Sin fixtures, sin hardcode, sin mocks.
2. **Un contenedor por retailer** + uno por servicio + uno para Redis. No se combina nada.
3. **Redis es el único storage.** Con persistencia.
4. Unificación **genérica**: debe reconocer un producto nunca visto. Hardcodear productos = fallar.
5. Portal: una tarjeta por producto canónico, precio por retailer, el más barato destacado.
6. **TypeScript** en el componente que toca los sitios. **Go** en procesamiento/backend.

## Estado del recon — VERIFICADO EN VIVO (31 dic 2026)

| Sitio | Método de extracción | Navegador |
|---|---|---|
| Falabella | `ld+json` → `ItemList` (48 items) | **NO** |
| **Paris** | **DOM renderizado** | **SÍ — Playwright** |
| Ripley | `ld+json` → `@graph` → `Product` | **NO** |

**Evidencia completa en `referencias-auditorias/01-AUDITORIA-SITIOS.md`.**

## Decisiones tomadas

### D-001 — Paris usa Playwright, los otros dos no

**Por qué:** mismo `curl`, mismo UA. Falabella devuelve 48 productos en el HTML; Paris devuelve 253 divs vacíos y 0 productos. En navegador, Paris muestra 23 productos con precio. Medido, no supuesto.

**Consecuencia:** el nodo de Paris es el único que necesita Chromium (~300 MB de imagen). Los otros dos son HTTP puro.

### D-002 — El stack de extracción

- **TypeScript + Playwright** → nodo `paris` (es el único que lo exige).
- **TypeScript + fetch puro** → nodos `falabella` y `ripley` (JSON-LD ya viene en el HTML).

Esto cumple el requisito del stack (TS tocando sitios) **y** demuestra criterio: no metí un navegador donde no hacía falta.

### D-003 — Go para el unificador y la API

El unificador es el componente de procesamiento. Go por el requisito y por velocidad de concurrencia al cruzar ~90 productos de 3 fuentes.

### D-004 — Clave canónica de unificación

**Normalización + extracción de atributos, no diccionario de productos.**

Pipeline:
1. Normalizar: minúsculas, sin tildes, sin stopwords de retail (`nuevo`, `sellado`, `oferta`, `liberado`, `reacondicionado`, `cuotas`)
2. Extraer **marca** desde vocabulario cerrado (Apple, Samsung, Xiaomi, Motorola, Honor, Oppo, Realme, ZTE, Tecno)
3. Extraer **modelo** = tokens alfanuméricos restantes
4. Extraer **almacenamiento** (`128gb`, `256gb`, `512gb`, `1tb`) y **RAM** (`8gb`, `12gb`)
5. **Clave = hash(marca + modelo_ordenado + almacenamiento)**

**Validación externa:** el `short_description_template` de SoloTodo usa exactamente estos atributos (pantalla, almacenamiento, RAM, conectividad). Ver `referencias-auditorias/01-AUDITORIA-SITIOS.md`.

**Por qué cumple "producto nunca visto":** no hay lista. Hay un algoritmo que procesa cualquier string. Un modelo que aparezca mañana en los tres sitios colapsa a la misma clave sin tocar código.

### D-005 — Qué precio mostrar cuando hay varios

- Falabella: `offers` es **array** → tomar el **mínimo**.
- Ripley: `offer.price` (actual) y `priceSpecification` (lista) → mostrar el actual, lista como referencia.
- Paris: precio del DOM.

## Riesgos abiertos

| Riesgo | Estado |
|---|---|
| Paris tarda en hidratar | Medido ~3-5 s. Usar `waitForSelector` del card, no `networkidle` |
| Anti-bot en requests repetidos | No apareció en el primer request. Añadir delay + UA real |
| Falsos positivos en unificación | Mitigar con threshold de similitud y mostrar confianza |
| Redis sin AOF | Configurar `appendonly yes` desde el inicio |

## Lo que NO se hace

- No se soportan categorías fuera de smartphones.
- No hay auth, usuarios ni multi-tenancy.
- No hay deploy a la nube.
- No se copia código de los repos de GitHub encontrados (son ⭐0, sin tests, y no cubren el alcance).

## Próximo paso

Spec + Gherkin antes de escribir la primera línea de código.
