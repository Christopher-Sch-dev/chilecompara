// rol: lee el listado de busqueda de Falabella y extrae sus productos.
//
// Falabella trae el catalogo en un bloque JSON-LD ItemList con 48 items.
// No necesita navegador: el listado responde 200 con curl desde cualquier IP.
// La FICHA si esta detras de Cloudflare (403), pero no hace falta: el listado
// ya trae nombre, marca, precio y URL.
//
// Ojo con `offers`: aca es un ARRAY (varios vendedores), a diferencia de
// Ripley donde es un objeto. Se toma el minimo, que es lo que paga el cliente.

import { pedir, RitmoPorDominio } from '@chilecompara/shared/dist/http.js'
import type { Hallazgo, ResultadoCiclo } from '@chilecompara/shared/dist/http.js'
import { extraerDeLdJson } from '@chilecompara/shared/dist/jsonld.js'
import { esCelularFalabella } from '@chilecompara/shared/dist/filtros.js'

const RETAILER = 'falabella'
const BASE = 'https://www.falabella.com/falabella-cl/search'

// Terminos que se piden al listado. Cada uno devuelve hasta 48 productos.
const BUSQUEDAS = ['iphone', 'samsung galaxy', 'xiaomi redmi', 'motorola moto']

export interface OpcionesFalabella {
  intervaloMs?: number
  maxProductos?: number
  busquedas?: string[]
}

/** Corre un ciclo de Falabella. */
export async function cicloFalabella(opciones: OpcionesFalabella = {}): Promise<ResultadoCiclo> {
  const inicio = Date.now()
  const ritmo = new RitmoPorDominio(opciones.intervaloMs ?? 1500)
  const hallazgos: Hallazgo[] = []
  const fallos: Array<{ url: string; motivo: string }> = []
  const vistos = new Set<string>()

  const busquedas = opciones.busquedas ?? BUSQUEDAS
  const limpieza = new RegExp(String.raw`[^\w\s]`, 'g')

  for (const termino of busquedas) {
    const url = `${BASE}?Ntt=${encodeURIComponent(termino)}`
    try {
      const html = await pedir(url, { ritmo })
      const productos = extraerDeLdJson(html)
      let utiles = 0

      for (const p of productos) {
        if (!esCelularFalabella(p.nombre)) continue
        // el mismo producto aparece en varias busquedas
        const clave = p.nombre.toLowerCase().replace(limpieza, '').trim()
        if (vistos.has(clave)) continue
        vistos.add(clave)

        hallazgos.push({
          retailer: RETAILER,
          nombre: p.nombre,
          marca: p.marca,
          precio: p.precio,
          precioLista: p.precioLista,
          url: p.url,
        })
        utiles++
      }

      console.log(
        JSON.stringify({ retailer: RETAILER, paso: 'busqueda', termino, total: productos.length, celulares: utiles }),
      )
    } catch (causa) {
      const motivo = causa instanceof Error ? causa.message : String(causa)
      fallos.push({ url, motivo })
      console.log(JSON.stringify({ retailer: RETAILER, paso: 'busqueda_fallida', termino, motivo }))
    }

    if (opciones.maxProductos && hallazgos.length >= opciones.maxProductos) break
  }

  const limite = opciones.maxProductos ?? hallazgos.length
  const resultado: ResultadoCiclo = {
    retailer: RETAILER,
    hallazgos: hallazgos.slice(0, limite),
    fallos,
    milisegundos: Date.now() - inicio,
  }
  console.log(
    JSON.stringify({
      retailer: RETAILER,
      paso: 'cierre',
      productos: resultado.hallazgos.length,
      fallos: fallos.length,
      ms: resultado.milisegundos,
    }),
  )
  return resultado
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await cicloFalabella({ maxProductos: Number(process.env['MAX_PRODUCTOS'] ?? '10') })
}
