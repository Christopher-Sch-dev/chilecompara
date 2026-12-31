// rol: pide los productos a la api y pinta una tarjeta por producto canonico.
// En esta fase la lista viene vacia: el unifier empieza a escribir en la Fase 5.
// La estructura y el estado vacio ya estan, para que la Fase 7 solo agregue estilo.

interface Producto {
  id: string
  name: string
  brand: string
  prices: Record<string, number>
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
  const filas = Object.entries(p.prices)
    .sort((a, b) => a[1] - b[1])
    .map(([retailer, precio]) => {
      const esBarato = retailer === barato
      return `<li class="precio${esBarato ? ' barato' : ''}">
        <span class="retailer">${retailer}</span>
        <span class="monto">${formatoCLP.format(precio)}</span>
        ${esBarato ? '<span class="badge">mas barato</span>' : ''}
      </li>`
    })
    .join('')

  return `<article class="tarjeta">
    <h2>${p.name}</h2>
    <p class="marca">${p.brand}</p>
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

    app.innerHTML = `<main class="grilla">${productos.map(tarjeta).join('')}</main>`
  } catch {
    app.innerHTML = '<p class="error">No se pudo conectar con la API.</p>'
  }
}

void cargar()
