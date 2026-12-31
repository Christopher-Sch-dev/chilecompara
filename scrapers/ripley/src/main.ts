// rol: arranca el scraper de Ripley y corre un ciclo cada INTERVALO_MS.
//
// El proceso vive mientras el contenedor viva: un setInterval dispara el ciclo
// y el event loop queda activo solo. SIN `.unref()` — con el, el loop termina
// y Docker reinicia el contenedor en bucle.
//
// Ripley NO usa /search/ (prohibido por robots.txt). La via es sitemap -> ficha.

import { cicloRipley } from './ripley.ts'
import { publicar } from '@chilecompara/shared/dist/streams.js'

const REDIS_URL = process.env['REDIS_URL'] ?? 'redis://localhost:6379'
const INTERVALO_MS = Number(process.env['INTERVALO_MS'] ?? '600000')
const MAX_PRODUCTOS = Number(process.env['MAX_PRODUCTOS'] ?? '40')

function log(msg: string, extra: Record<string, unknown> = {}): void {
  process.stdout.write(`${JSON.stringify({ ts: new Date().toISOString(), retailer: 'ripley', msg, ...extra })}\n`)
}

let corriendo = false
let vueltas = 0

async function vuelta(): Promise<void> {
  // un ciclo puede tardar mas que el intervalo: no se solapan
  if (corriendo) {
    log('ciclo_anterior_en_curso')
    return
  }
  corriendo = true
  vueltas++
  try {
    const resultado = await cicloRipley({ maxProductos: MAX_PRODUCTOS })
    const pub = await publicar('ripley', resultado.hallazgos, { url: REDIS_URL })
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
