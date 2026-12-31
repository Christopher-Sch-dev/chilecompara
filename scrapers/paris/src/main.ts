// rol: entrypoint del scraper de Ripley. En esta fase solo arranca y reporta salud;
// el scraping real llega en la Fase 2. Existe para que el contenedor sea sano
// y el compose pueda levantarse completo.
//
// Paris es el UNICO que exige navegador: su listado es SPA React sin JSON en crudo.
// Usa Playwright con waitForSelector, nunca networkidle.

const REDIS_URL = process.env['REDIS_URL'] ?? 'redis://localhost:6379'
const RATE_LIMIT_MS = Number(process.env['RATE_LIMIT_MS'] ?? '1500')

function log(msg: string, extra: Record<string, unknown> = {}): void {
  process.stdout.write(`${JSON.stringify({ ts: new Date().toISOString(), retailer: 'paris', msg, ...extra })}\n`)
}

log('arrancando', { redis: REDIS_URL, rateLimitMs: RATE_LIMIT_MS })

// En Fase 2 esto pasa a ser el ciclo real: sitemap -> filtrar celulares -> PDP -> JSON-LD.
setInterval(() => {
  log('latido', { up: Math.floor(process.uptime()) })
}, 30_000)
// SIN .unref(): un servicio tiene que quedarse vivo. Con .unref() el proceso
// muere al terminar el event loop y Docker lo reinicia en bucle.

process.on('SIGTERM', () => {
  log('deteniendo')
  process.exit(0)
})
