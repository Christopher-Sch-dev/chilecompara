// rol: prueba la extraccion contra la forma REAL de los datos de cada sitio.
// El HTML de ejemplo es el que los sitios devolvieron, no uno inventado.
// Cada caso negativo existe para que el test falle si la extraccion se afloja.

import { describe, it, expect } from 'vitest'
import {
  bloquesLdJson,
  desescapar,
  aPrecio,
  normalizarOffers,
  preciosDe,
  nodosProducto,
  extraerDeLdJson,
} from '../src/jsonld'
import { extraerFichaParis, precioChileno, preciosParis } from '../src/paris'

describe('desescapar', () => {
  it('convierte las entidades que rompen el parser', () => {
    expect(desescapar('&quot;price&quot;: &quot;569990&quot;')).toBe('"price": "569990"')
  })

  it('no toca texto sin entidades', () => {
    expect(desescapar('iPhone 16 128GB')).toBe('iPhone 16 128GB')
  })
})

describe('aPrecio', () => {
  it.each([
    ['569990', 569990],
    ['569.990', 569990],
    ['$569.990', 569990],
    [569990, 569990],
  ])('convierte %s', (entrada, esperado) => {
    expect(aPrecio(entrada)).toBe(esperado)
  })

  it.each([[null], [''], ['sin precio'], [0], [-5]])('descarta %s', (entrada) => {
    expect(aPrecio(entrada)).toBeNull()
  })
})

describe('normalizarOffers cubre las dos formas del mismo estandar', () => {
  it('Ripley manda un objeto', () => {
    const offers = normalizarOffers({ '@type': 'Offer', price: '679990' })
    expect(offers).toHaveLength(1)
  })

  it('Falabella manda un array', () => {
    const offers = normalizarOffers([
      { '@type': 'Offer', price: '489990' },
      { '@type': 'Offer', price: '509990' },
    ])
    expect(offers).toHaveLength(2)
  })

  it('un producto sin offers da lista vacia, no explota', () => {
    expect(normalizarOffers(undefined)).toEqual([])
    expect(normalizarOffers(null)).toEqual([])
  })
})

describe('preciosDe', () => {
  it('toma el minimo cuando hay varios vendedores', () => {
    const offers = normalizarOffers([
      { price: '489990' },
      { price: '509990' },
      { price: '799990' },
    ])
    expect(preciosDe(offers).vigente).toBe(489990)
  })

  it('separa el precio de lista del vigente (forma de Ripley)', () => {
    const offers = normalizarOffers({
      price: '1439990',
      priceSpecification: [{ priceType: 'https://schema.org/ListPrice', price: '1549990' }],
    })
    const { vigente, lista } = preciosDe(offers)
    expect(vigente).toBe(1439990)
    expect(lista).toBe(1549990)
  })

  it('sin priceSpecification, el precio de lista queda nulo', () => {
    expect(preciosDe(normalizarOffers({ price: '679990' })).lista).toBeNull()
  })
})

describe('nodosProducto encuentra Product en las tres formas medidas', () => {
  it('nodo suelto', () => {
    expect(nodosProducto({ '@type': 'Product', name: 'X' })).toHaveLength(1)
  })

  it('dentro de @graph (Ripley)', () => {
    const dato = { '@graph': [{ '@type': 'OnlineStore' }, { '@type': 'Product', name: 'X' }] }
    expect(nodosProducto(dato)).toHaveLength(1)
  })

  it('dentro de itemListElement (Falabella)', () => {
    const dato = {
      '@type': 'ItemList',
      itemListElement: [{ '@type': 'ListItem', item: { '@type': 'Product', name: 'X' } }],
    }
    expect(nodosProducto(dato)).toHaveLength(1)
  })

  it('@type puede ser un array', () => {
    expect(nodosProducto({ '@type': ['Product', 'Thing'], name: 'X' })).toHaveLength(1)
  })
})

describe('extraerDeLdJson con HTML real', () => {
  it('Falabella: 3 offers colapsan al minimo', () => {
    const html = `<script type="application/ld+json">{
      "@type": "ItemList",
      "itemListElement": [{"@type":"ListItem","item":{
        "@type":"Product",
        "name":"IPhone 15 128GB Reacondicionado eSim",
        "brand":{"@type":"Brand","name":"APPLE"},
        "offers":[{"price":"489990"},{"price":"509990"},{"price":"799990"}],
        "url":"https://www.falabella.com/falabella-cl/product/153879970/x"
      }}]
    }</script>`
    const [p] = extraerDeLdJson(html)
    expect(p).toBeDefined()
    expect(p?.precio).toBe(489990)
    expect(p?.marca).toBe('APPLE')
    expect(p?.nombre).toContain('IPhone 15')
  })

  it('Ripley: offers objeto con precio de lista', () => {
    const html = `<script type="application/ld+json">{
      "@graph":[
        {"@type":"OnlineStore","name":"Ripley"},
        {"@type":"Product",
         "name":"SMARTPHONE SAMSUNG GALAXY S25 256GB",
         "brand":{"@type":"Brand","name":"SAMSUNG"},
         "offers":{"price":"679990","priceSpecification":[{"priceType":"https://schema.org/ListPrice","price":"779990"}]}}
      ]
    }</script>`
    const [p] = extraerDeLdJson(html)
    expect(p?.precio).toBe(679990)
    expect(p?.precioLista).toBe(779990)
    expect(p?.marca).toBe('SAMSUNG')
  })

  it('el JSON escapado con &quot; se parsea igual', () => {
    const html = `<script type="application/ld+json">{&quot;@type&quot;:&quot;Product&quot;,&quot;name&quot;:&quot;X&quot;,&quot;offers&quot;:{&quot;price&quot;:&quot;1000&quot;}}</script>`
    const [p] = extraerDeLdJson(html)
    expect(p?.precio).toBe(1000)
  })

  it('un item sin precio no aparece', () => {
    const html = `<script type="application/ld+json">{"@type":"ItemList","itemListElement":[
      {"item":{"@type":"Product","name":"Sin precio"}},
      {"item":{"@type":"Product","name":"Con precio","offers":{"price":"5000"}}}
    ]}</script>`
    const salida = extraerDeLdJson(html)
    expect(salida).toHaveLength(1)
    expect(salida[0]?.nombre).toBe('Con precio')
  })

  it('un bloque JSON roto no cancela los demas', () => {
    const html = `
      <script type="application/ld+json">{roto</script>
      <script type="application/ld+json">{"@type":"Product","name":"Bueno","offers":{"price":"7000"}}</script>`
    expect(extraerDeLdJson(html)).toHaveLength(1)
  })

  it('HTML sin ld+json devuelve lista vacia', () => {
    expect(extraerDeLdJson('<html><body>nada</body></html>')).toEqual([])
  })

  it('cuenta los bloques del HTML', () => {
    const html = `<script type="application/ld+json">{}</script><script type="application/ld+json">{}</script>`
    expect(bloquesLdJson(html)).toHaveLength(2)
  })
})

describe('Paris: precio chileno', () => {
  it.each([
    ['569.990', 569990],
    ['1.599.990', 1599990],
    ['9.990', 9990],
  ])('%s -> %i', (entrada, esperado) => {
    expect(precioChileno(entrada)).toBe(esperado)
  })

  it('sin digitos devuelve null', () => {
    expect(precioChileno('—')).toBeNull()
  })
})

describe('Paris: el precio vigente es el del h2, no el tachado', () => {
  it('con descuento: toma el h2 y guarda el tachado como lista', () => {
    // forma real de la ficha del iPhone 12 medida en el sitio
    const html = `
      <div><div class="x">-36%</div>
      <h2 data-testid="paris-text" class="ui-font-semibold">$259.990</h2>
      <span data-testid="paris-text" class="ui-font-regular line-through w-full">$405.990</span>
      </div>`
    const { vigente, lista } = preciosParis(html)
    expect(vigente).toBe(259990)
    expect(lista).toBe(405990)
  })

  it('sin descuento: un solo precio y lista nula', () => {
    const html = `<h2 data-testid="paris-text" class="ui-font-semibold">$569.990</h2>`
    const { vigente, lista } = preciosParis(html)
    expect(vigente).toBe(569990)
    expect(lista).toBeNull()
  })

  it('un precio de tarjeta recomendada no confunde al vigente', () => {
    const html = `
      <h2 data-testid="paris-text">$259.990</h2>
      <span data-testid="paris-text" class="line-through">$405.990</span>
      <h2 data-testid="paris-text">$899.990</h2>`
    // el primero es el del producto; los siguientes son recomendados
    expect(preciosParis(html).vigente).toBe(259990)
  })
})

describe('Paris: ficha completa', () => {
  const ficha = `
    <html><head><title>Samsung Galaxy A56 256GB Grafito Increíble Samsung | Paris.cl</title></head>
    <body>
      <h1 class="nombre">Samsung Galaxy A56 256GB Grafito Increíble</h1>
      <h2 data-testid="paris-text">$569.990</h2>
      <script>var p = {"sku":"MKFAE4VDLD","price":569990}</script>
    </body></html>`

  it('saca nombre, precio y sku juntos', () => {
    const f = extraerFichaParis(ficha)
    expect(f?.nombre).toBe('Samsung Galaxy A56 256GB Grafito Increíble')
    expect(f?.precio).toBe(569990)
    expect(f?.sku).toBe('MKFAE4VDLD')
  })

  it('sin h1 cae al title, quitando el sufijo del sitio', () => {
    const sinH1 = ficha.replace(/<h1[\s\S]*?<\/h1>/, '')
    expect(extraerFichaParis(sinH1)?.nombre).toBe('Samsung Galaxy A56 256GB Grafito Increíble')
  })

  it('sin sku la ficha se descarta', () => {
    const sinSku = ficha.replace('"sku":"MKFAE4VDLD",', '')
    expect(extraerFichaParis(sinSku)).toBeNull()
  })

  it('sin precio la ficha se descarta', () => {
    const sinPrecio = ficha.replace(/\$569\.990/g, '—')
    expect(extraerFichaParis(sinPrecio)).toBeNull()
  })
})
