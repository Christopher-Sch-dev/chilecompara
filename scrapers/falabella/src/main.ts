// rol: arranca el scraper de Falabella y corre un ciclo cada INTERVALO_MS.
//
// Sin `.unref()`: un servicio tiene que quedarse vivo. Con .unref() el proceso
// muere al terminar el event loop y Docker lo reinicia en bucle.
//
// Falabella usa el listado /search?Ntt= con JSON-LD ItemList.
// La ficha esta detras de Cloudflare (403); el listado no, y alcanza.

import { cicloFalabella, verificarConNavegador } from './falabella.ts'
import { publicar } from '@chilecompara/shared/dist/streams.js'
import { cerrarNavegador } from './ficha-navegador.ts'

const REDIS_URL = process.env['REDIS_URL'] ?? 'redis://localhost:6379'
const INTERVALO_MS = Number(process.env['INTERVALO_MS'] ?? '600000')
const MAX_PRODUCTOS = Number(process.env['MAX_PRODUCTOS'] ?? '80')
// cuantas fichas se abren en Chromium: el navegador es caro, el listado ya trae el resto
const FICHAS_NAVEGADOR = Number(process.env['FICHAS_NAVEGADOR'] ?? '12')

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

    // El listado basta para descubrir, pero la ficha exige navegador: se
    // contrasta el precio de las primeras N con la pagina real del producto.
    const conNavegador = await verificarConNavegador(resultado.hallazgos, FICHAS_NAVEGADOR)

    const pub = await publicar('falabella', conNavegador.confirmados, { url: REDIS_URL })
    log('ciclo_ok', {
      vuelta: vueltas,
      productos: conNavegador.confirmados.length,
      fallos: resultado.fallos.length,
      fichasVerificadas: conNavegador.verificados,
      fichasNoVerificadas: conNavegador.noVerificados,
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

log('arrancando', { redis: REDIS_URL, intervaloMs: INTERVALO_MS, maxProductos: MAX_PRODUCTOS, fichasNavegador: FICHAS_NAVEGADOR })

await vuelta()
setInterval(vuelta, INTERVALO_MS)

process.on('SIGTERM', () => {
  log('deteniendo', { vueltas })
  void cerrarNavegador().finally(() => process.exit(0))
})
