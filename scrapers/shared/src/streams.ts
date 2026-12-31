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
// ULTIMO_PRECIO guarda el ultimo precio publicado por oferta. Sin esto no hay
// forma de detectar que un precio VOLVIO a un valor anterior (500->450->500),
// porque la huella con precio chocaba con el primer scrape.
const ULTIMO_PRECIO = 'productos:ultimo_precio'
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
    // La huella NO incluye el precio: compara contra el ULTIMO precio publicado.
    // Con el precio dentro de la huella, la secuencia 500000 -> 450000 -> 500000
    // republicaba la primera y la segunda, pero la tercera chocaba con la huella
    // del primer scrape y el portal se quedaba mostrando 450000. Guardando el
    // ultimo precio por oferta, cada cambio real se detecta y ningun retroceso
    // se pierde.
    const huella = (h: Hallazgo): string =>
      createHash('sha256')
        .update(`${h.retailer}|${h.url}`)
        .digest('hex')
        .slice(0, 16)

    for (const h of hallazgos) {
      const clave = huella(h)
      const precioPrevio = await cliente.hGet(ULTIMO_PRECIO, clave)

      // Sin cambio de precio: es un duplicado y se corta aca.
      if (precioPrevio === String(h.precio)) {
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
        // Solo se registra el precio DESPUES de publicar: si el XADD falla,
        // el proximo scrape vuelve a intentarlo con el precio real.
        await cliente.hSet(ULTIMO_PRECIO, clave, String(h.precio))
        resultado.publicados++
      } catch (causa) {
        resultado.errores.push(causa instanceof Error ? causa.message : String(causa))
      }
    }
  } finally {
    await cliente.quit().catch(() => undefined)
  }

  return resultado
}
