// rol: piezas que los tres scrapers comparten: ritmo por dominio, cliente HTTP
//       con reintentos, y el filtro que separa un celular de un accesorio.

/** Pausa sin bloquear el event loop. */
export function esperar(ms: number): Promise<void> {
  return new Promise((resolver) => setTimeout(resolver, ms))
}

/**
 * Limita el ritmo por dominio.
 *
 * Nunca dos requests al mismo host en paralelo, y un minimo entre una y la
 * siguiente. El dominio se deduce de la URL, asi que un limitador puede servir
 * a varios hosts sin mezclarlos.
 */
export class RitmoPorDominio {
  private readonly ultimo = new Map<string, number>()
  private readonly enCurso = new Map<string, Promise<void>>()
  private readonly intervaloMs: number

  // Sin parameter properties: Node con --experimental-strip-types las rechaza,
  // y es como corre el proceso dentro del contenedor.
  constructor(intervaloMs: number = 1500) {
    this.intervaloMs = intervaloMs
  }

  /** Espera a que sea el turno de este dominio. */
  async turno(url: string): Promise<void> {
    const dominio = new URL(url).host

    // serializa: si ya hay una espera en curso para este dominio, va detras
    const anterior = this.enCurso.get(dominio) ?? Promise.resolve()
    const actual = anterior.then(async () => {
      const previo = this.ultimo.get(dominio) ?? 0
      const desde = Date.now() - previo
      if (desde < this.intervaloMs) await esperar(this.intervaloMs - desde)
      this.ultimo.set(dominio, Date.now())
    })

    this.enCurso.set(dominio, actual)
    await actual
  }
}

/** Cabeceras de un navegador real. Sin esto, varios sitios devuelven 403. */
export const CABECERAS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Accept-Language': 'es-CL,es;q=0.9,en;q=0.8',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
}

/** Error de una request que fallo, con el motivo y si vale reintentar. */
export class ErrorHttp extends Error {
  readonly url: string
  readonly estado: number

  constructor(url: string, estado: number, mensaje: string) {
    super(mensaje)
    this.name = 'ErrorHttp'
    this.url = url
    this.estado = estado
  }

  /** 429 y 5xx se reintentan; un 404 no. */
  get valeReintentar(): boolean {
    return this.estado === 429 || this.estado >= 500
  }
}

export interface OpcionesFetch {
  ritmo?: RitmoPorDominio
  timeoutMs?: number
  intentos?: number
  esperaBaseMs?: number
}

/**
 * Pide una URL respetando el ritmo y reintentando lo que vale la pena.
 *
 * Usa `curl` en vez de `fetch` a proposito: medido contra Ripley, `fetch` de
 * Node recibe 403 y `curl` recibe 200 con la misma URL y el mismo user-agent.
 * La diferencia esta en el ClientHello de TLS — el sitio filtra por huella
 * (JA3/JA4) y la de Node no pasa. `curl` ya esta en la imagen base, asi que
 * no agrega dependencias.
 */
export async function pedir(url: string, opciones: OpcionesFetch = {}): Promise<string> {
  const {
    ritmo = new RitmoPorDominio(),
    timeoutMs = 25_000,
    intentos = 3,
    esperaBaseMs = 1_000,
  } = opciones

  let ultimoError: Error | null = null

  for (let intento = 1; intento <= intentos; intento++) {
    await ritmo.turno(url)

    try {
      const { stdout, codigo } = await ejecutarCurl(url, timeoutMs)
      if (codigo === 200) return stdout

      const error = new ErrorHttp(url, codigo, `HTTP ${codigo}`)
      if (!error.valeReintentar) throw error
      ultimoError = error
    } catch (causa) {
      const error = causa instanceof Error ? causa : new Error(String(causa))
      ultimoError = error
      if (error instanceof ErrorHttp && !error.valeReintentar) throw error
    }

    if (intento < intentos) await esperar(esperaBaseMs * 2 ** (intento - 1))
  }

  throw ultimoError ?? new ErrorHttp(url, 0, 'sin respuesta')
}

/** Corre curl y devuelve el cuerpo junto al codigo de estado. */
async function ejecutarCurl(url: string, timeoutMs: number): Promise<{ stdout: string; codigo: number }> {
  const { spawn } = await import('node:child_process')

  return new Promise((resolver, rechazar) => {
    // --compressed: acepta gzip; -sS: silencioso pero con errores
    const args = [
      '-sS',
      '-L',
      '--compressed',
      '--max-time',
      String(Math.ceil(timeoutMs / 1000)),
      '-A',
      CABECERAS['User-Agent'] ?? '',
      '-H',
      `Accept-Language: ${CABECERAS['Accept-Language'] ?? 'es-CL'}`,
      '-H',
      `Accept: ${CABECERAS['Accept'] ?? '*/*'}`,
      '-w',
      '\n__CODIGO__%{http_code}',
      url,
    ]

    const proceso = spawn('curl', args, { stdio: ['ignore', 'pipe', 'pipe'] })
    let salida = ''
    let errores = ''

    proceso.stdout.on('data', (d: Buffer) => {
      salida += d.toString('utf8')
    })
    proceso.stderr.on('data', (d: Buffer) => {
      errores += d.toString('utf8')
    })

    const corte = setTimeout(() => {
      proceso.kill('SIGKILL')
      rechazar(new Error(`curl sin responder en ${timeoutMs}ms`))
    }, timeoutMs + 5_000)

    proceso.on('close', () => {
      clearTimeout(corte)
      const marca = salida.lastIndexOf('\n__CODIGO__')
      if (marca === -1) {
        rechazar(new Error(`curl sin codigo de estado: ${errores.trim().slice(0, 120)}`))
        return
      }
      const codigo = Number(salida.slice(marca + '\n__CODIGO__'.length).trim())
      resolver({ stdout: salida.slice(0, marca), codigo: Number.isFinite(codigo) ? codigo : 0 })
    })

    proceso.on('error', (e: Error) => {
      clearTimeout(corte)
      rechazar(new Error(`no se pudo ejecutar curl: ${e.message}`))
    })
  })
}

/** Un producto crudo y el retailer que lo entrego. */
export interface Hallazgo {
  retailer: string
  nombre: string
  marca: string
  precio: number
  precioLista: number | null
  url: string
}

/** Lo que un retailer reporta tras un ciclo: sus hallazgos y sus fallos. */
export interface ResultadoCiclo {
  retailer: string
  hallazgos: Hallazgo[]
  fallos: Array<{ url: string; motivo: string }>
  milisegundos: number
}
