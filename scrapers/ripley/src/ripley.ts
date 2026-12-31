// rol: descubre celulares en Ripley por sitemap y lee cada ficha.
//
// Ripley NO se puede buscar: robots.txt prohibe /search/ bajo User-agent: *.
// La via permitida es la que el propio sitio declara en su sitemap_index.
//
// El sitemap tiene DOS niveles: el index apunta a otros indices, y recien
// esos traen las URLs de producto. Un parser que asuma un solo nivel encuentra
// 2 URLs en vez de 50.000.
//
// Las fichas son server-side: el HTML crudo ya trae el JSON-LD con el precio.
// Medido: la SPA solo pide analytics, cero llamadas de catalogo.

import { pedir, RitmoPorDominio, esperar } from '@chilecompara/shared/dist/http.js'
import type { Hallazgo, ResultadoCiclo } from '@chilecompara/shared/dist/http.js'
import { extraerDeLdJson } from '@chilecompara/shared/dist/jsonld.js'
import { esCelular } from '@chilecompara/shared/dist/filtros.js'

const RETAILER = 'ripley'
const INDICE = 'https://simple.ripley.cl/sitemap_ripley_index.xml'

export interface OpcionesRipley {
  intervaloMs?: number
  maxProductos?: number
  soloDescubrir?: boolean
}

/** Junta las URLs de producto de todos los sitemaps hijos. */
async function* urlsCelulares(urlIndice: string, ritmo: RitmoPorDominio): AsyncGenerator<string> {
  const xmlIndice = await pedir(urlIndice, { ritmo })
  const hijos = locsDe(xmlIndice)

  // Se prioriza el catalogo PROPIO (1P). Medido: 1P aporta ~124 celulares en
  // 2 sub-sitemaps, mientras 3P son 24 sub-sitemaps de marketplace que inflan
  // el recorrido a 1.2M URLs sin aportar densidad de celulares.
  const propios = hijos.filter((h) => h.includes('productos_1P'))
  const resto = hijos.filter((h) => h.includes('productos') && !h.includes('productos_1P'))

  for (const hijo of [...propios, ...resto]) {
    const locs = locsDe(await pedir(hijo, { ritmo }))

    // un hijo puede ser otro indice (sus <loc> terminan en .xml): se baja un nivel
    const esIndice = locs.length > 0 && locs.every((u) => u.endsWith('.xml'))
    const hojas = esIndice ? locs : [hijo]

    for (const hoja of hojas) {
      for (const u of locsDe(await pedir(hoja, { ritmo }))) {
        if (esCelular(u)) yield u
      }
    }
  }
}

/** Saca los <loc> de un XML, sin undefined. */
function locsDe(xml: string): string[] {
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)]
    .map((m) => m[1])
    .filter((u): u is string => typeof u === 'string' && u !== '')
}

/** Corre un ciclo completo de Ripley. */
export async function cicloRipley(opciones: OpcionesRipley = {}): Promise<ResultadoCiclo> {
  const inicio = Date.now()
  const ritmo = new RitmoPorDominio(opciones.intervaloMs ?? 1500)
  const hallazgos: Hallazgo[] = []
  const fallos: Array<{ url: string; motivo: string }> = []

  const limiteCiclo = opciones.soloDescubrir ? 0 : (opciones.maxProductos ?? Infinity)

  // Descubrimiento PEREZOSO: se leen fichas a medida que aparecen URLs, en vez
  // de recorrer los 26 sitemaps enteros antes de tocar una. Medido: recorrer
  // todo cuesta 45 s y no mejora el resultado cuando solo se piden N productos.
  let urls: string[] = []
  try {
    for await (const url of urlsCelulares(INDICE, ritmo)) {
      urls.push(url)
      if (hallazgos.length + urls.length >= limiteCiclo) break
    }
    console.log(
      JSON.stringify({ retailer: RETAILER, paso: 'descubierto', celulares: urls.length, limite: limiteCiclo }),
    )
  } catch (causa) {
    const motivo = causa instanceof Error ? causa.message : String(causa)
    fallos.push({ url: INDICE, motivo: `descubrimiento: ${motivo}` })
    console.log(JSON.stringify({ retailer: RETAILER, paso: 'descubrimiento_fallido', motivo }))
    if (urls.length === 0) return { retailer: RETAILER, hallazgos, fallos, milisegundos: Date.now() - inicio }
  }

  const limite = Math.min(urls.length, limiteCiclo)

  for (const url of urls.slice(0, limite)) {
    try {
      const html = await pedir(url, { ritmo })
      const productos = extraerDeLdJson(html)
      // una ficha trae un producto; si trae varios, se toma el primero con precio
      const producto = productos[0]
      if (!producto) {
        fallos.push({ url, motivo: 'sin producto con precio en el JSON-LD' })
        continue
      }
      hallazgos.push({
        retailer: RETAILER,
        nombre: producto.nombre,
        marca: producto.marca,
        precio: producto.precio,
        precioLista: producto.precioLista,
        url,
      })
    } catch (causa) {
      const motivo = causa instanceof Error ? causa.message : String(causa)
      fallos.push({ url, motivo })
      // si el sitio esta bloqueando, seguir golpeando empeora: se corta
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

// ejecutable directo: node --experimental-strip-types src/main.ts
if (import.meta.url === `file://${process.argv[1]}`) {
  const max = Number(process.env['MAX_PRODUCTOS'] ?? '5')
  const soloDescubrir = process.env['SOLO_DESCUBRIR'] === '1'
  await cicloRipley({ maxProductos: max, soloDescubrir })
  await esperar(0)
}
