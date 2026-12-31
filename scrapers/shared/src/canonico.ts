// rol: normaliza el texto de un nombre de producto para poder compararlo entre retailers.
// La regla es de lista BLANCA: no intentamos excluir lo que varía (specs, colores, marketing),
// porque esa lista nunca termina. Extraemos solo los campos que identifican el modelo.
//
// Por qué lista blanca y no negra (verificado con datos reales de Paris y Ripley):
//   "IPHONE 16 128GB 48MP 6.1”"  y  "iPhone 16 128GB"  deben ser el MISMO producto.
//   El slug de Paris "iphone-16-128gb-48mp-6-1" parte "6.1" en dos tokens ("6" y "1"),
//   así que excluir el token "6.1" no los elimina. Retener solo 5 campos sí.

/** Marcas reconocidas. Vocabulario cerrado: si no está acá, no se reconoce. */
export const MARCAS = [
  'apple', 'samsung', 'xiaomi', 'motorola', 'honor',
  'oppo', 'realme', 'zte', 'tecno', 'google', 'huawei', 'nokia', 'sony',
] as const

/** Líneas comerciales. Es lo que va justo antes de la generación en el nombre. */
export const LINEAS = [
  'iphone', 'galaxy', 'redmi', 'poco', 'moto', 'pixel',
  'note', 'edge', 'find', 'reno', 'magic', 'nova', 'xperia',
] as const

/**
 * Cuando el nombre no trae la marca pero sí la línea, la marca se infiere.
 * "iPhone 16 128GB" no dice "Apple" en ningún lado, pero es un Apple.
 */
export const LINEA_A_MARCA: Readonly<Record<string, string>> = {
  iphone: 'apple',
  galaxy: 'samsung',
  redmi: 'xiaomi',
  poco: 'xiaomi',
  moto: 'motorola',
  pixel: 'google',
  magic: 'honor',
  find: 'oppo',
  reno: 'oppo',
  nova: 'huawei',
  xperia: 'sony',
}

/**
 * Sufijos que distinguen modelos distintos de la misma generación.
 * "iPhone 16e" y "iPhone 16" son productos diferentes (Paris vende ambos).
 * "iPhone 16 Pro Max" y "iPhone 16" también.
 */
export const SUFIJOS = new Set([
  'pro', 'max', 'ultra', 'plus', 'fe', 'mini', 'lite', 'se',
  'e', 's', 'c', 'x', 'r', 't', 'air', 'fold', 'flip', 'neo', 'prime',
])

/** Capacidades de almacenamiento que distinguen SKUs. */
const ALMACENAMIENTO_RE = /\b(64|128|256|512)gb\b|\b(1|2)tb\b/

/**
 * Generación pegada a su sufijo: "16e", "16s", "5c", "24ultra".
 * El primer grupo es la generación, el segundo el sufijo (si lo hay).
 * Con un regex de solo-dígitos, "iPhone 16e" quedaba sin generación
 * y se confundía con "iPhone 16".
 */
const GENERACION_RE = /^(\d{1,2})([a-z]{1,6})?$/

/**
 * Normaliza un texto: minúsculas, sin tildes, sin signos, espacios simples.
 * Además pega número y unidad separados por espacio ("128 GB" -> "128gb"),
 * porque los sitios escriben de las dos formas.
 */
export function normalizar(texto: string): string[] {
  const plano = texto
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')

  return plano
    .replace(/\b(\d{2,4})\s+(gb|tb)\b/g, '$1$2')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
}

/** Los cinco campos que identifican un producto. */
export interface CamposProducto {
  readonly marca: string
  readonly linea: string
  readonly generacion: string
  readonly sufijos: readonly string[]
  readonly almacenamiento: string
}

/**
 * Extrae los campos identificadores de un nombre de producto.
 * Todo lo que no cae en uno de los cinco campos se descarta por construcción.
 */
export function extraerCampos(nombre: string): CamposProducto {
  const tokens = normalizar(nombre)

  const linea = LINEAS.find((l) => tokens.includes(l)) ?? ''
  const marcaDirecta = MARCAS.find((m) => tokens.includes(m))
  const marca = marcaDirecta ?? LINEA_A_MARCA[linea] ?? ''

  const almacenamiento = ALMACENAMIENTO_RE.exec(tokens.join(' '))?.[0] ?? ''

  let generacion = ''
  let sufijoPegado = ''
  if (linea) {
    const desde = tokens.indexOf(linea) + 1
    for (const token of tokens.slice(desde, desde + 5)) {
      const match = GENERACION_RE.exec(token)
      if (match && Number(match[1]) >= 1 && Number(match[1]) <= 99) {
        generacion = match[1] ?? ''
        sufijoPegado = match[2] ?? ''
        break
      }
    }
  }

  const sufijos = new Set<string>()
  if (sufijoPegado && SUFIJOS.has(sufijoPegado)) sufijos.add(sufijoPegado)
  for (const token of tokens) {
    if (SUFIJOS.has(token) && token !== sufijoPegado) sufijos.add(token)
  }

  return {
    marca,
    linea,
    generacion,
    sufijos: [...sufijos].sort(),
    almacenamiento,
  }
}

/**
 * Construye la parte canónica de la clave: los cinco campos unidos.
 * Es determinista y estable entre retailers.
 */
export function claveCanonica(nombre: string): string {
  const c = extraerCampos(nombre)
  return [c.marca, c.linea, c.generacion, c.sufijos.join('-'), c.almacenamiento].join('|')
}
