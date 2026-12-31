# SPEC-003 — Extracción por retailer

> **Como** sistema que compara precios, **quiero** leer el catálogo de celulares de cada retailer en vivo,
> **para** tener los datos reales con los que unificar.

## Contexto medido (31 dic 2026)

| Retailer | Descubrimiento | Ficha | Navegador |
|---|---|---|---|
| **Falabella** | `/search?Ntt=` → JSON-LD `ItemList` | — (el listado ya trae nombre, marca, precio, URL) | ❌ |
| **Ripley** | `sitemap_ripley_productos_1P_1.xml` (50.000 URLs) | JSON-LD `@graph` → `Product` | ❌ |
| **Paris** | `sitemap_products_es_cl_0.xml` (50.000 URLs) | `<h1>` nombre + `paris-text` precio + `"sku"` | ❌ |

**Paris no necesita navegador.** Medido en 3 fichas: el nombre sale del `<h1>`, el precio del `<h2 data-testid="paris-text">` y el SKU de `"sku"`. El recon anterior decía lo mismo; se re-midió y sigue valiendo.

**El precio vigente de Paris es el del `<h2>`.** Cuando hay dos, el segundo es un `<span>` con `line-through` (precio de lista). Es la misma semántica que `offers.price` vs `priceSpecification` de Ripley.

## RF-1 — Falabella: listado con JSON-LD

**Como** scraper de Falabella, **quiero** leer el `ItemList` del listado de búsqueda, **para** obtener nombre, marca, precio y URL sin navegador.

```gherkin
Escenario: el listado devuelve productos con precio
  Dado que pido /falabella-cl/search?Ntt=<termino>
  Cuando la respuesta es 200 y trae un bloque ld+json con @type ItemList
  Entonces por cada item extraigo name, brand, el mínimo de offers.price y url
  Y descarto los items sin nombre o sin precio

Escenario: offers viene como array
  Dado un producto con 3 offers de precios distintos
  Cuando lo normalizo
  Entonces tomo el mínimo, porque es lo que el cliente puede pagar

Escenario: el JSON viene escapado
  Dado un bloque con &quot; en vez de comillas
  Cuando lo parseo
  Entonces aplico html.unescape antes de json.loads
```

## RF-2 — Ripley: sitemap a ficha

**Como** scraper de Ripley, **quiero** descubrir celulares por sitemap y leer cada ficha, **para** no usar `/search/` que robots.txt prohíbe.

```gherkin
Escenario: el índice tiene dos niveles
  Dado el sitemap_ripley_index.xml
  Cuando lo leo
  Entonces sus hijos son otros índices, no URLs de producto
  Y bajo dos niveles para llegar a las 50.000 URLs

Escenario: filtro solo celulares
  Dado las 50.000 URLs del sitemap
  Cuando aplico el patrón de celular
  Entonces me quedo con las que son teléfonos, no tablets ni cargadores
  Y una URL de cargador de celular NO pasa el filtro

Escenario: la ficha trae el producto
  Dado una URL de ficha permitida
  Cuando leo su ld+json
  Entonces busco el nodo @graph con @type Product
  Y tomo name, brand, offers.price (vigente) y priceSpecification (lista)
```

## RF-3 — Paris: ficha sin JSON-LD de producto

**Como** scraper de Paris, **quiero** leer nombre, precio y SKU del HTML crudo, **para** evitar Chromium en todo el ciclo.

```gherkin
Escenario: la ficha no tiene Product en ld+json
  Dado una URL de ficha de Paris
  Cuando busco un nodo @type Product
  Entonces no lo encuentro
  Y leo el nombre del <h1> y el precio de paris-text

Escenario: hay dos precios
  Dado una ficha con oferta y precio de lista
  Cuando extraigo el precio
  Entonces tomo el del <h2>, que es el vigente
  Y el del <span line-through> es el de lista, solo referencia

Escenario: el precio de la ficha es único
  Dado una ficha sin descuento
  Cuando cuento las apariciones del precio en el HTML
  Entonces aparece una sola vez
```

## RF-4 — Ritmo y robots

**Como** operador, **quiero** respetar los sitios, **para** no ser bloqueado ni violar sus reglas.

```gherkin
Escenario: un request a la vez por dominio
  Dado un scraper con varios productos por recorrer
  Cuando hace las requests
  Entonces espera 1500 ms entre una y la siguiente del mismo dominio
  Y nunca lanza dos en paralelo al mismo host

Escenario: no se toca una ruta prohibida
  Dado que Ripley prohíbe /search/
  Cuando el scraper de Ripley corre
  Entonces sus URLs de descubrimiento son del sitemap
  Y ninguna contiene /search/
```

## RF-5 — Aislamiento del fallo

**Como** operador, **quiero** que un sitio caído no tumbe el ciclo, **para** que el sistema siga con los otros.

```gherkin
Escenario: un retailer falla
  Dado que Paris devuelve error
  Cuando corre el ciclo
  Entonces Ripley y Falabella publican sus productos igual
  Y el fallo de Paris queda registrado con su motivo

Escenario: una ficha falla
  Dado un sitemap con 118 celulares y una URL rota
  Cuando recorro las fichas
  Entonces sigo con las demás
  Y reporto cuántas fallaron
```

## Lo que NO se hace

- No se scrapea ninguna ruta prohibida por `robots.txt`.
- No se usan mocks ni fixtures: todo sale de los sitios en vivo.
- No se pelea el anti-bot con proxies rotativos.
