# AUDITORÍA DE SITIOS — ChileCompara

> Ejecutada en vivo el 31 dic 2026, ~01:30. **Todo lo que sigue fue medido, no supuesto.**

---

## RESULTADO EN UNA TABLA

| Sitio | ¿Precios en HTML crudo? | ¿Necesita navegador? | Fuente de datos real |
|---|---|---|---|
| **Falabella** | ✅ **SÍ** | ❌ **NO** | `<script type="application/ld+json">` — ItemList con 48 productos |
| **Paris** | ❌ **NO** | ✅ **SÍ** | SPA React. 253 divs vacíos, 44 scripts. Productos solo tras hidratación |
| **Ripley** | ✅ **SÍ** | ❌ **NO** | JSON-LD `@graph` con Product + Offer + brand |

**El sitio que requiere navegador es PARIS.** Con evidencia.

---

## 1. FALABELLA — sin navegador

**Comando:**
```bash
curl -sS -L --max-time 25 \
  -A "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 ... Chrome/131.0.0.0 Safari/537.36" \
  -H "Accept-Language: es-CL,es;q=0.9" \
  "https://www.falabella.com/falabella-cl/search?Ntt=iphone+15"
```

**Respuesta:** `HTTP 200`, 2.301.427 bytes.

**Dato verificable:** un `<script type="application/ld+json">` con `@type: ItemList` y **48 items**.

**Estructura exacta de un producto (copiada literal):**
```json
{
  "@type": "Product",
  "name": "IPhone 15 128GB Reacondicionado eSim",
  "url": "https://www.falabella.com/falabella-cl/product/153879970/iphone-15-128gb-negro-reacondicionado",
  "image": "https://media.falabella.com/falabellaCL/153879971_01/public",
  "brand": { "@type": "Brand", "name": "APPLE" },
  "offers": [
    { "@type": "Offer", "price": "489990", "priceCurrency": "CLP" },
    { "@type": "Offer", "price": "509990", "priceCurrency": "CLP" },
    { "@type": "Offer", "price": "799990", "priceCurrency": "CLP" }
  ]
}
```

⚠️ **`offers` es un ARRAY, no un objeto.** Contiene varias ofertas del mismo producto (distintos vendedores/precios). Para el comparador hay que tomar **la menor** o todas.

⚠️ El JSON-LD viene con entidades HTML escapadas (`&quot;`). **Hay que aplicar `html.unescape()` antes de parsear.**

También trae `__NEXT_DATA__` (710.317 chars) con `displayName` por producto, como fuente secundaria.

---

## 2. PARIS — **SÍ necesita navegador**

**Mismo `curl`, mismo user-agent:** `HTTP 200`, 4.712.057 bytes.

**Pero el HTML NO tiene productos.** Lo que se midió:

| Métrica | Valor | Qué significa |
|---|---|---|
| `<div></div>` vacíos | **253** | Contenedores sin hidratar |
| `<script src>` | **44** | Carga diferida de la app |
| JSON-LD con productos | **0 bloques** | No hay datos estructurados |
| `data-product-name` | **0** | No hay atributos de producto |
| Endpoints con `/api` en HTML | 0 en dominio propio | La API no está en el HTML |

**Y en el navegador real (Chrome DevTools), la misma URL:**

| Métrica | Valor |
|---|---|
| Links a producto (`a[href$=".html"]`) | **23** |
| Precios visible en pantalla | **23+** (`$694.990`, `$1.439.990`, `$1.549.990`…) |

**Prueba concluyente:** mismo request, mismo sitio. Sin JS → 0 productos. Con JS → 23 productos con precio.

**Nombres reales extraídos del DOM renderizado:**
```
/apple-iphone-16-plus-128gb-negro-reacondicionado-MKWHRFRRDF.html
/apple-iphone-18-pro-256gb-plata-liberado-605572999.html
/iphone-18-pro-max-256gb-burdeo-liberado-605592999.html
/iphone-16e-128gb-61-negro-liberado-979236999.html
/iphone-16-128gb-ultramarino-liberado-837980999.html
```

### Lo que se descartó de Paris

| Intento | Resultado |
|---|---|
| `/api/catalog_system/pub/products/search` (VTEX) | **404** |
| `/api/io/_v/api/intelligent-search/...` (VTEX IO) | **404** |
| `ac.cnstrc.com/search?...` (Constructor) | **400** — falta index name |
| `cnstrc.com/search/...` | **403** |
| `be-paris-backend-cl-ms-api.ccom.paris.cl/products/search` | **404** `ProductNotFound` |

**Sí existe una API propia:** `be-paris-backend-cl-ms-api.ccom.paris.cl` (responde `session-data`, `products/categories/ecommerce-root`). Pero el endpoint de búsqueda **no es público ni obvio**, y encontrar su firma requeriría ingeniería inversa del bundle.

**Decisión: Playwright.** Es más honesto y cabe en el tiempo.

---

## 3. RIPLEY — sin navegador

`HTTP 200`, 2.792.363 bytes.

JSON-LD `@graph` con `OnlineStore`, `BreadcrumbList` e `ItemList`.

**Producto literal:**
```json
{
  "@type": "Product",
  "name": "IPHONE 18 PRO 256GB 48MP 6.3”",
  "image": "https://rimage.ripley.cl/home.ripley/Attachment/WOP/1/2000412932430/full_image-2000412932430",
  "brand": { "@type": "Brand", "name": "APPLE" },
  "url": "https://simple.ripley.cl/tecno/apple/2000412932430",
  "offers": {
    "@type": "Offer",
    "priceCurrency": "CLP",
    "price": "1439990",
    "availability": "https://schema.org/InStock",
    "priceSpecification": [{
      "@type": "UnitPriceSpecification",
      "priceType": "https://schema.org/ListPrice",
      "price": "1549990",
      "priceCurrency": "CLP"
    }]
  }
}
```

⚠️ **Ripley sí trae objeto, no array.** Y trae `price` (actual) + `priceSpecification` (precio lista). **Dos precios distintos por producto** → hay que decidir cuál se muestra. Lo correcto: el `price` (oferta), y el de lista como referencia de descuento.

⚠️ También tiene `__NEXT_DATA__` (1.190.584 chars) pero **sin nodos de producto** — el JSON-LD es la fuente buena.

---

## TABLA COMPARATIVA DE EXTRACCIÓN

| | Falabella | Paris | Ripley |
|---|---|---|---|
| Método | `ld+json` → ItemList | **Playwright DOM** | `ld+json` → @graph |
| Nombre | `name` | texto del card | `name` |
| Marca | `brand.name` | texto/inferir | `brand.name` |
| Precio | `offers[].price` (array) | texto `$X.XXX` | `offers.price` |
| URL | `url` | `href` del card | `url` |
| Precio lista | ✗ | ✗ | `priceSpecification` |
| Años de unescape | **SÍ** | n/a | NO |

---

## HALLAZGO EXTRA — SoloTodo tiene API pública

`https://publicapi.solotodo.com` responde **sin autenticación**:

```bash
curl "https://publicapi.solotodo.com/categories/6/"     # Celulares
curl "https://publicapi.solotodo.com/products/browse/?category=6"
```

**40.615 celulares catalogados.** Y lo más valioso, su `short_description_template` (copiado literal):

```
{{screen_s_type_unicode}} {{screen_size_unicode}} {{screen_resolution_commercial_name}}
/ {{ internal_storage_unicode }} almacenamiento / {{ ram_unicode }} RAM
/ Conectividad {{ network_generation_unicode }}
```

**Eso es el modelo de dominio de un celular, escrito por quien ya resolvió este problema en Chile:**
`pantalla (tipo, tamaño, resolución)` · `almacenamiento` · `RAM` · `conectividad (generación de red)`

**Uso:** no es para copiar código. Es la **validación externa de qué atributos identifican un celular** — y confirma que la clave canónica debe incluir marca + modelo + almacenamiento + RAM, no solo el nombre.

---

## LO QUE NO FUNCIONÓ EN GITHUB

Búsqueda con `gh` autenticado, 12 queries distintas:

| Query | Resultados útiles |
|---|---|
| `falabella scraper` | 2, ambos ⭐0, sin código de valor |
| `paris.cl scraper` | **0** |
| `ripley scraper` | 1, ⭐0, JS sin docs |
| `retail chile scraper precios` | **0** |
| `chile precio comparador` | **0** |
| `product matching cross retailer` | **0** |
| `scraper ecommerce chile` | 0 relevantes |
| `product deduplication title normalization` | 1, en ruso, notebook |
| `ecommerce price comparison scraper` | 0 relevantes |

**Conclusión honesta: no existe código público chileno reutilizable para esto.** Los scrapers de Falabella y Ripley que están en GitHub son de 0 estrellas, sin pruebas, y no cubren lo que pide el desafío.

**Eso es bueno para el ejercicio:** la solución tiene que ser propia. Y el recon de arriba reemplaza cualquier repo que se pudiera haber reutilizado.

---

## REFERENCIAS ÚTILES (no código, criterio)

| Fuente | Qué aporta |
|---|---|
| **SoloTodo** (`solotodo.cl`) | Modelo de dominio de celulares + 40.615 productos catalogados. Comparador chileno funcionando |
| **Knasta** (`knasta.cl`) | Comparador de precios chileno. Responde 200 |
| JSON-LD schema.org | Estándar público: `Product`, `Offer`, `ItemList`, `Brand` |

---

## TIEMPOS MEDIDOS

| Sitio | curl | Bytes | Productos |
|---|---|---|---|
| Falabella | 200 | 2,3 MB | 48 |
| Paris | 200 | 4,7 MB | **0** (23 en navegador) |
| Ripley | 200 | 2,8 MB | ~20 en `@graph` |

Ninguno bloqueó con captcha en el request inicial. **Paris sí requiere espera de hidratación** (~3-5 s).
