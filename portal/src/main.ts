// rol: pide los productos a la API y los agrupa entre los que COMPARAN y los que no.
//
// El portal tiene 121 productos y solo 4 comparan. Mostrarlos en una lista plana
// esconde justo lo que el usuario vino a buscar: el diseno no puede tratar igual
// un producto con precio en una tienda que uno con precio en tres.
//
// Reglas de esta capa:
//   - El ahorro se CALCULA aca y se muestra en pesos; el usuario no resta.
//   - Un producto de una sola tienda no finge ser comparable.

import './dna.css'
import './estilos.css'

interface Producto {
  id: string
  name: string
  brand: string
  prices: Record<string, number>
  urls?: Record<string, string>
  cheapest: number
  confidence: number
  // variantes de color del mismo modelo, por tienda
  colores?: Record<string, { color: string; precio: number; url: string }[]>
  ofertas?: number
}

const formatoCLP = new Intl.NumberFormat('es-CL', {
  style: 'currency',
  currency: 'CLP',
  maximumFractionDigits: 0,
})

/** Cuantas tiendas tienen precio. Es la medida de si el producto compara. */
function tiendas(p: Producto): number {
  return Object.keys(p.prices).length
}

/** Precios ordenados de menor a mayor, con su tienda. */
function preciosOrdenados(p: Producto): Array<[string, number]> {
  return Object.entries(p.prices).sort((a, b) => a[1] - b[1])
}

/** Diferencia entre el mas caro y el mas barato. 0 si hay una sola tienda. */
function ahorro(p: Producto): number {
  const orden = preciosOrdenados(p)
  if (orden.length < 2) return 0
  const barato = orden[0]?.[1] ?? 0
  const caro = orden[orden.length - 1]?.[1] ?? 0
  return caro - barato
}

/** Escapa texto antes de meterlo en innerHTML. */
function esc(texto: string): string {
  return texto
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** El retailer llega en minusculas desde la clave; en prosa va capitalizado. */
function nombreTienda(retailer: string): string {
  return retailer.charAt(0).toUpperCase() + retailer.slice(1)
}

/** Una fila de precio: tienda, monto enlazado y marca si es el mas barato. */
function filaPrecio(retailer: string, precio: number, esBarato: boolean, url?: string): string {
  const monto = url
    ? `<a class="monto" href="${esc(url)}" target="_blank" rel="noopener">${formatoCLP.format(precio)}</a>`
    : `<span class="monto">${formatoCLP.format(precio)}</span>`

  return `<li class="precio${esBarato ? ' barato' : ''}">
    <span class="tienda">${esc(nombreTienda(retailer))}</span>
    ${monto}
    ${esBarato ? '<span class="chip">mejor precio</span>' : ''}
  </li>`
}

/** Tarjeta de un producto que SI compara: destaca y explica el ahorro. */
function tarjetaComparable(p: Producto): string {
  const orden = preciosOrdenados(p)
  const tiendaBarata = orden[0]?.[0] ?? ''
  const precioBarato = orden[0]?.[1] ?? 0
  const diferencia = ahorro(p)

  const filas = orden
    .map(([retailer, precio], i) => filaPrecio(retailer, precio, i === 0, p.urls?.[retailer]))
    .join('')

  const ahorroHtml =
    diferencia > 0
      ? `<p class="ahorro">Ahorras <strong>${formatoCLP.format(diferencia)}</strong> comprando en ${esc(nombreTienda(tiendaBarata))}</p>`
      : ''

  // Colores disponibles: es dato real del catalogo, no decoracion. Sin esto el
  // usuario ve un solo precio por tienda y no sabe que hay variantes.
  const colores = Object.entries(p.colores ?? {})
    .flatMap(([retailer, lista]) => lista.map((c) => `${esc(c.color)} (${esc(nombreTienda(retailer))})`))
  const coloresHtml =
    colores.length > 1 ? `<p class="colores">Colores: ${colores.join(' · ')}</p>` : ''

  return `<article class="card comparable">
    <div class="card-cabecera">
      <h3>${esc(p.name)}</h3>
      ${p.brand ? `<span class="marca">${esc(p.brand)}</span>` : ''}
    </div>
    <p class="mejor">${formatoCLP.format(precioBarato)}</p>
    ${ahorroHtml}
    ${coloresHtml}
    <ul class="precios">${filas}</ul>
  </article>`
}

/** Tarjeta de un producto de una sola tienda: sobria, sin fingir comparacion. */
function tarjetaSimple(p: Producto): string {
  const orden = preciosOrdenados(p)
  const retailer = orden[0]?.[0] ?? ''
  const precio = orden[0]?.[1] ?? 0
  const url = p.urls?.[retailer]

  const monto = url
    ? `<a class="monto-simple" href="${esc(url)}" target="_blank" rel="noopener">${formatoCLP.format(precio)}</a>`
    : `<span class="monto-simple">${formatoCLP.format(precio)}</span>`

  return `<article class="card simple">
    <div class="card-cabecera">
      <h3>${esc(p.name)}</h3>
      ${p.brand ? `<span class="marca">${esc(p.brand)}</span>` : ''}
    </div>
    <div class="pie">
      <span class="tienda">${esc(nombreTienda(retailer))}</span>
      ${monto}
    </div>
  </article>`
}

async function cargar(): Promise<void> {
  const app = document.querySelector<HTMLDivElement>('#app')
  if (!app) return

  app.innerHTML = '<p class="estado">Cargando productos…</p>'

  try {
    const respuesta = await fetch('/api/products')
    // La API responde 503 cuando Redis no esta disponible. Sin esta guarda,
    // respuesta.json() devolvia {error:...} y el .filter() de abajo reventaba
    // con un TypeError que el catch mostraba como error de red. El usuario
    // veia lo mismo, pero el diagnostico era falso.
    if (!respuesta.ok) {
      throw new Error(`la API respondio ${respuesta.status}`)
    }
    const productos: Producto[] = await respuesta.json()

    if (productos.length === 0) {
      app.innerHTML = '<p class="estado">Todavía no hay productos unificados.</p>'
      return
    }

    // el de mayor diferencia primero: es el que mas le importa al usuario
    const comparables = productos.filter((p) => tiendas(p) > 1).sort((a, b) => ahorro(b) - ahorro(a))
    const simples = productos.filter((p) => tiendas(p) === 1)

    const cabecera = `<header class="cabecera">
      <p class="etiqueta">chilecompara · datos en vivo</p>
      <h1>El mismo teléfono,<br>tres precios distintos</h1>
      <p class="bajada">
        <strong>${productos.length}</strong> productos unificados desde Falabella, Paris y Ripley ·
        <strong>${comparables.length}</strong> comparados entre tiendas
      </p>
    </header>`

    const seccionComparables =
      comparables.length > 0
        ? `<section class="seccion">
            <h2>Comparados entre tiendas <span class="cuenta">${comparables.length}</span></h2>
            <div class="grilla">${comparables.map(tarjetaComparable).join('')}</div>
          </section>`
        : ''

    // el resto no compite por la atencion: va colapsado
    const seccionSimples =
      simples.length > 0
        ? `<section class="seccion">
            <details>
              <summary>
                <h2>Un solo retailer <span class="cuenta">${simples.length}</span></h2>
                <span class="pista">desplegar</span>
              </summary>
              <div class="grilla compacta">${simples.map(tarjetaSimple).join('')}</div>
            </details>
          </section>`
        : ''

    app.innerHTML = `${cabecera}<main>${seccionComparables}${seccionSimples}</main>
      <footer class="pie-pagina">
        <p>Precios extraídos de los sitios públicos de cada retailer. Cada precio enlaza a su ficha original.</p>
      </footer>`
  } catch {
    app.innerHTML = '<p class="estado error">No se pudo conectar con la API.</p>'
  }
}

void cargar()
