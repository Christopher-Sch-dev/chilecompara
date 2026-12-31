// rol: extrae productos desde bloques JSON-LD, que es la fuente mas estable
//       cuando el sitio la trae. Falabella y Ripley lo usan; Paris no.
//
// Los tres errores que rompen un parser ingenuo, y que el recon midio:
//   1. `offers` puede ser objeto O array con el mismo estandar
//   2. el bloque puede venir con entidades HTML escapadas (&quot;)
//   3. puede haber dos precios: vigente y de lista

/** Un producto ya extraido, con lo minimo para unificar. */
export interface ProductoCrudo {
  nombre: string
  marca: string
  precio: number
  precioLista: number | null
  url: string
}

/** Lo que un bloque ld+json puede contener sin que importe su forma exacta. */
type Json = Record<string, unknown>

/** Devuelve el texto de todos los bloques ld+json del HTML. */
export function bloquesLdJson(html: string): string[] {
  const salida: string[] = []
  const re = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(html)) !== null) {
    if (m[1]) salida.push(m[1])
  }
  return salida
}

/** Desescapa entidades HTML sin depender de un DOM. */
export function desescapar(texto: string): string {
  return texto
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
}

/** Convierte un precio en texto a entero. Descarta lo que no sea numero positivo. */
export function aPrecio(valor: unknown): number | null {
  if (typeof valor === 'string') {
    const digitos = valor.replace(/[^\d]/g, '')
    if (digitos === '') return null
    const n = Number(digitos)
    return Number.isFinite(n) && n > 0 ? n : null
  }
  if (typeof valor === 'number' && Number.isFinite(valor) && valor > 0) return Math.round(valor)
  // cero y negativos no son precios: un producto sin precio no se unifica
  return null
}

/**
 * Normaliza `offers` a lista.
 *
 * Ripley lo manda como OBJETO y Falabella como ARRAY, con el mismo estandar.
 * Leerlo con una forma fija lanza a mitad del lote y tumba el ciclo entero.
 */
export function normalizarOffers(offers: unknown): Json[] {
  if (Array.isArray(offers)) return offers.filter((o): o is Json => !!o && typeof o === 'object')
  if (offers && typeof offers === 'object') return [offers as Json]
  return []
}

/**
 * Saca el precio vigente y el de lista de un conjunto de offers.
 *
 * Vigente = el minimo de `price` (lo que el cliente paga).
 * Lista   = el `price` de una `priceSpecification` de tipo ListPrice, si existe.
 */
export function preciosDe(offers: Json[]): { vigente: number; lista: number | null } {
  const vigentes: number[] = []
  let lista: number | null = null

  for (const oferta of offers) {
    const p = aPrecio(oferta['price'])
    if (p !== null) vigentes.push(p)

    const specs = oferta['priceSpecification']
    const listaSpecs = Array.isArray(specs) ? specs : specs ? [specs] : []
    for (const spec of listaSpecs) {
      if (!spec || typeof spec !== 'object') continue
      const tipo = String((spec as Json)['priceType'] ?? '')
      if (!tipo.includes('ListPrice')) continue
      const pl = aPrecio((spec as Json)['price'])
      if (pl !== null && (lista === null || pl > lista)) lista = pl
    }
  }

  return { vigente: vigentes.length ? Math.min(...vigentes) : 0, lista }
}

/** Extrae el nombre de marca, que puede venir como string o como objeto Brand. */
export function nombreDeMarca(brand: unknown): string {
  if (typeof brand === 'string') return brand
  if (brand && typeof brand === 'object') {
    const n = (brand as Json)['name']
    if (typeof n === 'string') return n
  }
  return ''
}

/**
 * Recorre un valor JSON y devuelve todos los nodos con @type Product.
 *
 * Cubre las tres formas medidas: el nodo suelto, dentro de @graph, y dentro de
 * itemListElement (que es como Falabella envuelve cada item del listado).
 */
export function nodosProducto(valor: unknown): Json[] {
  const salida: Json[] = []
  const visitados = new Set<unknown>()

  function visitar(nodo: unknown): void {
    if (!nodo || typeof nodo !== 'object' || visitados.has(nodo)) return
    visitados.add(nodo)

    if (Array.isArray(nodo)) {
      for (const hijo of nodo) visitar(hijo)
      return
    }

    const obj = nodo as Json
    const tipo = obj['@type']
    const tipos = Array.isArray(tipo) ? tipo : [tipo]
    if (tipos.includes('Product')) {
      salida.push(obj)
      return
    }

    for (const clave of ['@graph', 'itemListElement', 'item']) {
      if (clave in obj) visitar(obj[clave])
    }
  }

  visitar(valor)
  return salida
}

/** Convierte un nodo Product de schema.org en un ProductoCrudo. */
export function productoDeNodo(nodo: Json): ProductoCrudo | null {
  const nombre = typeof nodo['name'] === 'string' ? nodo['name'].trim() : ''
  if (nombre === '') return null

  const { vigente, lista } = preciosDe(normalizarOffers(nodo['offers']))
  if (vigente <= 0) return null

  return {
    nombre,
    marca: nombreDeMarca(nodo['brand']),
    precio: vigente,
    precioLista: lista,
    url: typeof nodo['url'] === 'string' ? nodo['url'] : '',
  }
}

/**
 * Extrae todos los productos de un HTML con JSON-LD.
 * Un bloque roto no cancela los demas: se salta y sigue.
 */
export function extraerDeLdJson(html: string): ProductoCrudo[] {
  const salida: ProductoCrudo[] = []

  for (const bloque of bloquesLdJson(html)) {
    let datos: unknown
    try {
      datos = JSON.parse(desescapar(bloque))
    } catch {
      continue
    }
    for (const nodo of nodosProducto(datos)) {
      const producto = productoDeNodo(nodo)
      if (producto) salida.push(producto)
    }
  }

  return salida
}
