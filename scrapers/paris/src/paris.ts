// rol: descubre celulares en Paris por sitemap y lee cada ficha del HTML crudo.
//
// Paris NO trae Product en JSON-LD, a diferencia de Falabella y Ripley.
// Lo que si trae, medido en 3 fichas:
//   - el nombre en el <h1>
//   - el precio vigente en <h2 data-testid="paris-text">
//   - el precio de lista, si hay descuento, en un <span ... line-through>
//   - el SKU en "sku":"XXXX"
//
// Por eso NO necesita navegador: el HTML crudo alcanza. El listado de busqueda
// si es SPA y exigiria Chromium, pero el sitemap lo reemplaza.

import { pedir, RitmoPorDominio } from '@chilecompara/shared/dist/http.js'
import type { Hallazgo, ResultadoCiclo } from '@chilecompara/shared/dist/http.js'
import { extraerFichaParis } from '@chilecompara/shared/dist/paris.js'
import { esCelularParis } from '@chilecompara/shared/dist/filtros.js'

const RETAILER = 'paris'
const SITEMAP = 'https://www.paris.cl/sitemaps/sitemap_products_es_cl_0.xml'

export interface OpcionesParis {
  intervaloMs?: number
  maxProductos?: number
  soloDescubrir?: boolean
}

/** Corre un ciclo de Paris. */
export async function cicloParis(opciones: OpcionesParis = {}): Promise<ResultadoCiclo> {
  const inicio = Date.now()
  const ritmo = new RitmoPorDominio(opciones.intervaloMs ?? 1500)
  const hallazgos: Hallazgo[] = []
  const fallos: Array<{ url: string; motivo: string }> = []

  let urls: string[] = []
  try {
    const xml = await pedir(SITEMAP, { ritmo })
    const todas = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)]
      .map((m) => m[1])
      .filter((u): u is string => typeof u === 'string' && u !== '')
    urls = todas.filter(esCelularParis)
    console.log(
      JSON.stringify({ retailer: RETAILER, paso: 'descubierto', total: todas.length, celulares: urls.length }),
    )
  } catch (causa) {
    const motivo = causa instanceof Error ? causa.message : String(causa)
    fallos.push({ url: SITEMAP, motivo: `descubrimiento: ${motivo}` })
    console.log(JSON.stringify({ retailer: RETAILER, paso: 'descubrimiento_fallido', motivo }))
    return { retailer: RETAILER, hallazgos, fallos, milisegundos: Date.now() - inicio }
  }

  const limite = opciones.soloDescubrir ? 0 : (opciones.maxProductos ?? urls.length)

  for (const url of urls.slice(0, limite)) {
    try {
      const html = await pedir(url, { ritmo })
      const ficha = extraerFichaParis(html)
      if (!ficha) {
        fallos.push({ url, motivo: 'ficha sin nombre, precio o sku' })
        continue
      }
      hallazgos.push({
        retailer: RETAILER,
        nombre: ficha.nombre,
        marca: ficha.marca,
        precio: ficha.precio,
        precioLista: ficha.precioLista,
        url,
      })
    } catch (causa) {
      const motivo = causa instanceof Error ? causa.message : String(causa)
      fallos.push({ url, motivo })
      if (motivo.includes('403') && fallos.length >= 3) {
        console.log(JSON.stringify({ retailer: RETAILER, paso: 'cortado', motivo: 'varios 403 seguidos' }))
        break
      }
    }
  }

  const resultado: ResultadoCiclo = {
    retailer: RETAILER,
    hallazgos,
    fallos,
    milisegundos: Date.now() - inicio,
  }
  console.log(
    JSON.stringify({
      retailer: RETAILER,
      paso: 'cierre',
      productos: hallazgos.length,
      fallos: fallos.length,
      ms: resultado.milisegundos,
    }),
  )
  return resultado
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await cicloParis({
    maxProductos: Number(process.env['MAX_PRODUCTOS'] ?? '5'),
    soloDescubrir: process.env['SOLO_DESCUBRIR'] === '1',
  })
}
