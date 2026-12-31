// rol: extrae la ficha de Falabella con un navegador real.
//
// POR QUE ESTE RETAILER NECESITA NAVEGADOR (requisito 1 del desafio):
// la ficha de producto de Falabella devuelve 403 a cualquier cliente HTTP
// plano (curl 8.24 incluido) y solo entrega el JSON-LD `Product` cuando la
// pagina se ejecuta en un navegador. Medido el 31 dic 2026:
//
//   curl -A <chrome> https://www.falabella.com/.../product/17776877  -> 403
//   Chromium headless -> titulo "APPLE Apple iPhone 18 Pro Max" + ld+json Product
//
// Ripley y Paris si sirven HTML estatico con JSON-LD: se leen con curl y no
// pagan el costo de un navegador. Ese es el criterio: el navegador solo donde
// es la unica via, no como default.

import { chromium, type Browser } from 'playwright'
import type { Hallazgo } from '@chilecompara/shared/dist/http.js'

// Un navegador por proceso, reutilizado entre fichas: lanzarlo cuesta ~1 s y
// hacerlo por producto convertiria 80 fichas en 80 lanzamientos.
let navegador: Browser | null = null

async function obtenerNavegador(): Promise<Browser> {
  if (navegador && navegador.isConnected()) return navegador
  // En la imagen no se baja el Chromium de Playwright: se usa el del sistema
  // (apt), que ocupa una fraccion de la imagen oficial de Playwright.
  const ejecutable = process.env['PLAYWRIGHT_CHROMIUM_EXECUTABLE']
  navegador = await chromium.launch({
    headless: true,
    ...(ejecutable ? { executablePath: ejecutable } : {}),
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-gpu',
      '--disable-breakpad',
      '--disable-crash-reporter',
    ],
  })
  return navegador
}

/** Cierra el navegador. Se llama al terminar el ciclo, no en cada ficha. */
export async function cerrarNavegador(): Promise<void> {
  if (navegador) {
    await navegador.close().catch(() => undefined)
    navegador = null
  }
}

/** Forma minima del JSON-LD Product que interesa. */
interface ProductoLd {
  '@type'?: string
  name?: string
  brand?: { name?: string } | string
  offers?: { price?: string | number; listPrice?: string | number }
}

/** Busca el bloque schema.org/Product entre todos los ld+json de la pagina. */
function extraerProducto(bloques: string[]): ProductoLd | null {
  for (const bruto of bloques) {
    try {
      const datos = JSON.parse(bruto) as ProductoLd | ProductoLd[]
      const lista = Array.isArray(datos) ? datos : [datos]
      for (const item of lista) {
        if (item['@type'] === 'Product') return item
      }
    } catch {
      // un bloque malformado no invalida los demas
    }
  }
  return null
}

/** Convierte precio de JSON-LD a entero de pesos. 0 si no es legible. */
function aPeso(valor: string | number | undefined): number {
  if (valor === undefined) return 0
  const limpio = String(valor).replace(/[^\d]/g, '')
  const n = Number.parseInt(limpio, 10)
  return Number.isFinite(n) ? n : 0
}

/**
 * Lee una ficha de Falabella abriendo la pagina en Chromium.
 *
 * Devuelve null cuando la pagina no expone un Product: el producto se declara
 * como fallo en el ciclo, no se inventa.
 */
export async function extraerFichaFalabellaNavegador(url: string): Promise<Hallazgo | null> {
  const browser = await obtenerNavegador()
  const contexto = await browser.newContext({
    locale: 'es-CL',
    userAgent:
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    viewport: { width: 1366, height: 900 },
  })

  const pagina = await contexto.newPage()

  // NO se aborted recursos: Cloudflare evalua la carga completa de la pagina.
  // Medido: con route abortando imagenes/fuentes -> 403; sin route -> 200.
  try {
    // Cloudflare tarda: el probe medido necesito ~40 s para devolver 200 con
    // el challenge resuelto. Con 15 s se rendia antes de tener el ld+json.
    await pagina.goto(url, { waitUntil: 'domcontentloaded', timeout: 45_000 })

    // el ld+json se inyecta despues del DOM inicial
    await pagina
      .waitForFunction(
        () => document.querySelectorAll('script[type="application/ld+json"]').length > 0,
        { timeout: 20_000 },
      )
      .catch(() => undefined)

    const bloques = await pagina.$$eval('script[type="application/ld+json"]', (nodos) =>
      (nodos as Array<{ textContent: string | null }>).map((n) => n.textContent ?? ''),
    )

    const producto = extraerProducto(bloques)
    if (!producto?.name) return null

    const marca =
      typeof producto.brand === 'string' ? producto.brand : (producto.brand?.name ?? '')
    const precio = aPeso(producto.offers?.price)
    if (precio <= 0) return null

    return {
      retailer: 'falabella',
      nombre: producto.name.trim(),
      marca: marca.trim().toUpperCase(),
      precio,
      precioLista: aPeso(producto.offers?.listPrice) || null,
      url,
    }
  } catch {
    return null
  } finally {
    await contexto.close().catch(() => undefined)
  }
}
