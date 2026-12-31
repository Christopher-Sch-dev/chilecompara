// rol: arranca el scraper de Falabella y corre un ciclo cada INTERVALO_MS.
//
// Sin `.unref()`: un servicio tiene que quedarse vivo. Con .unref() el proceso
// muere al terminar el event loop y Docker lo reinicia en bucle.
//
// Falabella usa el listado /search?Ntt= con JSON-LD ItemList.
// La ficha esta detras de Cloudflare (403); el listado no, y alcanza.

import { cicloFalabella } from './falabella.ts'
import { publicar } from '@chilecompara/shared/dist/streams.js'

const REDIS_URL = process.env['REDIS_URL'] ?? 'redis://localhost:6379'
const INTERVALO_MS = Number(process.env['INTERVALO_MS'] ?? '600000')
const MAX_PRODUCTOS = Number(process.env['MAX_PRODUCTOS'] ?? '80')

function log(msg: string, extra: Record<string, unknown> = {}): void {
  process.stdout.write(`${JSON.stringify({ ts: new Date().toISOString(), retailer: 'falabella', msg, ...extra })}\n`)
}

let corriendo = false
let vueltas = 0

async function vuelta(): Promise<void> {
  if (corriendo) {
    log('ciclo_anterior_en_curso')
    return
  }
  corriendo = true
  vueltas++
  try {
    const resultado = await cicloFalabella({ maxProductos: MAX_PRODUCTOS })
    const pub = await publicar('falabella', resultado.hallazgos, { url: REDIS_URL })
    log('ciclo_ok', {
      vuelta: vueltas,
      productos: resultado.hallazgos.length,
      fallos: resultado.fallos.length,
      publicados: pub.publicados,
      duplicados: pub.duplicados,
      erroresRedis: pub.errores.length,
      ms: resultado.milisegundos,
    })
  } catch (causa) {
    log('ciclo_error', { vuelta: vueltas, motivo: causa instanceof Error ? causa.message : String(causa) })
  } finally {
    corriendo = false
  }
}

log('arrancando', { redis: REDIS_URL, intervaloMs: INTERVALO_MS, maxProductos: MAX_PRODUCTOS })

await vuelta()
setInterval(vuelta, INTERVALO_MS)

process.on('SIGTERM', () => {
  log('deteniendo', { vueltas })
  process.exit(0)
})
