// rol: publica los hallazgos de un ciclo a Redis Streams y deduplica por URL.
//
// Redis es el unico storage del desafio. Sin esto, lo extraido se pierde al
// terminar el ciclo: solo quedaria el log.
//
// Dos reglas que definen el diseno:
//   - Redis caido NO aborta la extraccion. La extraccion es lo caro; el
//     storage se puede reintentar. Al reves se pierde trabajo real.
//   - El stream tiene tope. Sin MAXLEN crece sin limite y Redis termina
//     comiendo memoria del host.

import { createClient } from 'redis'
import type { Hallazgo } from './http.ts'

const STREAM = 'productos:crudo'
const VISTOS = 'productos:vistos'
const TOPE = 5000

export interface OpcionesPublicacion {
  url?: string
  tope?: number
}

export interface ResultadoPublicacion {
  publicados: number
  duplicados: number
  errores: string[]
}

/** Cliente conectado, o null si Redis no responde. Nunca lanza. */
async function conectar(url: string): Promise<ReturnType<typeof createClient> | null> {
  const cliente = createClient({
    url,
    // un corte breve no debe dejar el cliente muerto para siempre
    socket: { reconnectStrategy: (intentos) => (intentos > 5 ? false : Math.min(intentos * 200, 2000)) },
  })
  cliente.on('error', () => {
    // el error se reporta por el resultado del ciclo, no por un throw global
  })
  try {
    await cliente.connect()
    return cliente
  } catch {
    return null
  }
}

/** Publica los hallazgos. Devuelve cuantos entraron y cuantos ya estaban. */
export async function publicar(
  retailer: string,
  hallazgos: Hallazgo[],
  opciones: OpcionesPublicacion = {},
): Promise<ResultadoPublicacion> {
  const resultado: ResultadoPublicacion = { publicados: 0, duplicados: 0, errores: [] }
  if (hallazgos.length === 0) return resultado

  const url = opciones.url ?? process.env['REDIS_URL'] ?? 'redis://localhost:6379'
  const tope = opciones.tope ?? TOPE
  const cliente = await conectar(url)

  if (!cliente) {
    resultado.errores.push(`sin conexion a ${url}`)
    return resultado
  }

  try {
    const { createHash } = await import('node:crypto')
    // La huella incluye el PRECIO. Antes era solo retailer|url, asi que un
    // producto que bajaba o subia de precio se marcaba como duplicado y no se
    // volvia a publicar: el precio quedaba congelado desde el primer scrape.
    const huella = (h: Hallazgo): string =>
      createHash('sha256')
        .update(`${h.retailer}|${h.url}|${h.precio}`)
        .digest('hex')
        .slice(0, 16)

    for (const h of hallazgos) {
      const clave = huella(h)
      // SADD devuelve 1 si era nuevo, 0 si ya estaba: ahi se corta el duplicado
      const nuevo = await cliente.sAdd(VISTOS, clave)
      if (nuevo === 0) {
        resultado.duplicados++
        continue
      }

      try {
        await cliente.xAdd(
          STREAM,
          '*',
          {
            retailer: h.retailer,
            nombre: h.nombre,
            marca: h.marca,
            precio: String(h.precio),
            precioLista: String(h.precioLista ?? ''),
            url: h.url,
          },
          // `=` y no `~`: medido, el recorte aproximado con umbral chico no
          // recorta NADA (12 entradas con tope 5). El exacto respeta el tope.
          // El costo de un recorte exacto cada 5000 entradas es despreciable.
          { TRIM: { strategy: 'MAXLEN', strategyModifier: '=', threshold: tope } },
        )
        resultado.publicados++
      } catch (causa) {
        // si falla el XADD, la marca de visto se revierte para reintentar despues
        await cliente.sRem(VISTOS, clave).catch(() => 0)
        resultado.errores.push(causa instanceof Error ? causa.message : String(causa))
      }
    }
  } finally {
    await cliente.quit().catch(() => undefined)
  }

  return resultado
}
