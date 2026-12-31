// rol: lee el listado de busqueda de Falabella y extrae sus productos.
//
// Falabella trae el catalogo en un bloque JSON-LD ItemList con 48 items.
// El LISTADO responde 200 con curl; la FICHA devuelve 403 a cualquier cliente
// HTTP plano y solo entrega datos dentro de un navegador (medido 31 dic 2026,
// 3/3 intentos 403 con curl 8.24 vs 200 en Chromium). Por eso el listado se
// lee con curl y las fichas se confirman con `verificarConNavegador`.
//
// Ojo con `offers`: aca es un ARRAY (varios vendedores), a diferencia de
// Ripley donde es un objeto. Se toma el minimo, que es lo que paga el cliente.

import { pedir, RitmoPorDominio } from '@chilecompara/shared/dist/http.js'
import type { Hallazgo, ResultadoCiclo } from '@chilecompara/shared/dist/http.js'
import { extraerDeLdJson } from '@chilecompara/shared/dist/jsonld.js'
import { esCelularFalabella } from '@chilecompara/shared/dist/filtros.js'
import { extraerFichaFalabellaNavegador } from './ficha-navegador.ts'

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

/**
 * Verifica con navegador real las fichas que el listado entrego.
 *
 * El listado de Falabella si responde a un cliente HTTP plano (es un HTML con
 * JSON-LD ItemList), pero la FICHA de producto devuelve 403 a cualquier cliente
 * que no sea un navegador. Medido el 31 dic 2026:
 *
 *   curl -A <chrome> .../product/17776877  ->  HTTP 403
 *   Chromium headless                      ->  <title>APPLE Apple iPhone 18 Pro Max</title>
 *
 * Por eso el precio del listado se contrasta abriendo la ficha real. No es
 * redundante: es la unica forma de confirmar que el precio publicado sigue
 * vigente en la pagina del producto, y ejercita el requisito 1 del desafio
 * (al menos un retailer que necesita renderizado de navegador).
 *
 * Devuelve los hallazgos confirmados. Un hallazgo que no se puede confirmar se
 * conserva tal como vino del listado y se reporta como no verificado: el dato
 * del listado es real, solo no se pudo contrastar.
 */
export async function verificarConNavegador(
  hallazgos: Hallazgo[],
  maximo: number,
): Promise<{ confirmados: Hallazgo[]; verificados: number; noVerificados: number }> {
  const aVerificar = hallazgos.slice(0, Math.max(0, maximo))
  const confirmados: Hallazgo[] = []
  let verificados = 0

  for (const crudo of aVerificar) {
    const ficha = await extraerFichaFalabellaNavegador(crudo.url)
    if (ficha) {
      verificados++
      // el precio de la ficha manda: es el que el usuario va a pagar
      confirmados.push({ ...crudo, precio: ficha.precio, precioLista: ficha.precioLista ?? crudo.precioLista })
    } else {
      confirmados.push(crudo)
    }
  }

  // el resto del listado se conserva sin verificar: no se descarta dato real
  confirmados.push(...hallazgos.slice(maximo))

  return {
    confirmados,
    verificados,
    noVerificados: aVerificar.length - verificados,
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await cicloFalabella({ maxProductos: Number(process.env['MAX_PRODUCTOS'] ?? '10') })
}
