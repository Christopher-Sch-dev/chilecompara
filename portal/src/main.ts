import './estilos.css'

// rol: pide los productos a la api y pinta una tarjeta por producto canonico.
// En esta fase la lista viene vacia: el unifier empieza a escribir en la Fase 5.
// La estructura y el estado vacio ya estan, para que la Fase 7 solo agregue estilo.

interface Producto {
  id: string
  name: string
  brand: string
  prices: Record<string, number>
  urls?: Record<string, string>
  cheapest: string
  confidence: number
}

const formatoCLP = new Intl.NumberFormat('es-CL', {
  style: 'currency',
  currency: 'CLP',
  maximumFractionDigits: 0,
})

/** Devuelve el retailer mas barato de un producto, o cadena vacia si no hay precios. */
function masBarato(precios: Record<string, number>): string {
  const entries = Object.entries(precios)
  if (entries.length === 0) return ''
  return entries.reduce((a, b) => (b[1] < a[1] ? b : a))[0] ?? ''
}

function tarjeta(p: Producto): string {
  const barato = masBarato(p.prices)
  const tiendas = Object.keys(p.prices).length
  // 2+ tiendas es lo que hace la tarjeta comparable: se marca entera
  const comparable = tiendas > 1 ? ' comparable' : ''

  const filas = Object.entries(p.prices)
    .sort((a, b) => a[1] - b[1])
    .map(([retailer, precio]) => {
      const esBarato = retailer === barato
      const url = p.urls?.[retailer]
      // el precio enlaza a la ficha real de la tienda: el usuario verifica
      const monto = url
        ? `<a class="monto" href="${url}" target="_blank" rel="noopener">${formatoCLP.format(precio)}</a>`
        : `<span class="monto">${formatoCLP.format(precio)}</span>`

      return `<li class="precio${esBarato ? ' barato' : ''}">
        <span class="retailer">${retailer}</span>
        ${monto}
        ${esBarato ? '<span class="badge">mas barato</span>' : ''}
      </li>`
    })
    .join('')

  const marca = p.brand ? `<p class="marca">${p.brand}</p>` : ''

  return `<article class="tarjeta${comparable}">
    <h2>${p.name}</h2>
    ${marca}
    <ul class="precios">${filas}</ul>
  </article>`
}

async function cargar(): Promise<void> {
  const app = document.querySelector<HTMLDivElement>('#app')
  if (!app) return

  app.innerHTML = '<p class="cargando">Cargando productos...</p>'

  try {
    const respuesta = await fetch('/api/products')
    const productos: Producto[] = await respuesta.json()

    if (productos.length === 0) {
      app.innerHTML = '<p class="vacio">Todavia no hay productos unificados.</p>'
      return
    }

    // el portal dice cuantos productos compara de verdad, no solo cuantos tiene
    const comparables = productos.filter((p) => Object.keys(p.prices).length > 1).length
    const cabecera = `<header>
      <h1>ChileCompara</h1>
      <p><span class="contador">${productos.length}</span> productos unificados ·
         <span class="contador">${comparables}</span> comparados entre tiendas</p>
    </header>`

    // los comparables primero: son los que resuelven la pregunta del usuario
    const ordenados = [...productos].sort(
      (a, b) => Object.keys(b.prices).length - Object.keys(a.prices).length,
    )

    app.innerHTML = `${cabecera}<main class="grilla">${ordenados.map(tarjeta).join('')}</main>`
  } catch {
    app.innerHTML = '<p class="error">No se pudo conectar con la API.</p>'
  }
}

void cargar()
