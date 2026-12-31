// rol: extrae nombre, precio y sku del HTML crudo de una ficha de Paris.
//
// Paris NO trae Product en JSON-LD (medido en 3 fichas). Lo que si trae es:
//   - el nombre en el <h1>
//   - el precio vigente en <h2 data-testid="paris-text">
//   - el precio de lista, si hay descuento, en un <span ... line-through>
//   - el SKU en un "sku":"XXXX"

import type { ProductoCrudo } from './jsonld'

/** Resultado de intentar extraer una ficha de Paris. */
export interface FichaParis extends ProductoCrudo {
  sku: string
}

/** Saca el texto de la primera coincidencia, sin etiquetas. */
function primerTexto(html: string, patron: RegExp): string {
  const m = patron.exec(html)
  if (!m || m[1] === undefined) return ''
  return m[1]
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
}

/** Convierte "569.990" (formato chileno) a 569990. */
export function precioChileno(texto: string): number | null {
  const digitos = texto.replace(/[^\d]/g, '')
  if (digitos === '') return null
  const n = Number(digitos)
  return Number.isFinite(n) && n > 0 ? n : null
}

/** Devuelve el nombre del producto: el del <h1>. */
export function nombreParis(html: string): string {
  const nombre = primerTexto(html, /<h1[^>]*>([\s\S]*?)<\/h1>/i)
  if (nombre !== '') return nombre
  return nombreDesdeTitulo(primerTexto(html, /<title[^>]*>([\s\S]*?)<\/title>/i))
}

/**
 * Limpia el <title> de Paris para que quede igual que el <h1>.
 *
 * Medido en 3 fichas: el title repite la marca al final.
 *   h1:    "Samsung Galaxy A56 256GB Grafito Increíble"
 *   title: "Samsung Galaxy A56 256GB Grafito Increíble Samsung | Paris.cl"
 * Si no se quita la marca repetida, el mismo producto da dos nombres distintos
 * y la clave canonica cambia sin motivo.
 */
export function nombreDesdeTitulo(titulo: string): string {
  const sinSitio = titulo.replace(/\s*\|\s*Paris\.cl\s*$/i, '').trim()
  const palabras = sinSitio.split(/\s+/)
  if (palabras.length >= 2) {
    const ultima = palabras[palabras.length - 1] ?? ''
    const primera = palabras[0] ?? ''
    // la marca repetida coincide con la primera palabra del nombre
    if (ultima.toLowerCase() === primera.toLowerCase()) {
      return palabras.slice(0, -1).join(' ')
    }
  }
  return sinSitio
}

/**
 * Saca el precio vigente y el de lista.
 *
 * El vigente esta en el <h2 data-testid="paris-text">. Cuando hay descuento,
 * el de lista va en un <span data-testid="paris-text"> con la clase
 * `line-through`. Ese detalle es el que distingue uno del otro: sin el,
 * el de tachar el precio seria tomar el precio equivocado.
 */
export function preciosParis(html: string): { vigente: number | null; lista: number | null } {
  let vigente: number | null = null
  let lista: number | null = null

  const etiquetas = /<(h2|span)([^>]*data-testid=["']paris-text["'][^>]*)>\s*\$\s?([\d.]+)\s*<\//gi
  let m: RegExpExecArray | null
  while ((m = etiquetas.exec(html)) !== null) {
    const atributos = m[2] ?? ''
    const precio = precioChileno(m[3] ?? '')
    if (precio === null) continue

    const esTachado = /line-through/i.test(atributos)
    if (esTachado) {
      if (lista === null || precio > lista) lista = precio
    } else if (vigente === null) {
      vigente = precio
    }
  }

  return { vigente, lista }
}

/** Devuelve el SKU del JSON embebido, que Paris usa como id estable. */
export function skuParis(html: string): string {
  const m = /"sku"\s*:\s*"([^"]+)"/.exec(html)
  return m?.[1] ?? ''
}

/**
 * Extrae una ficha de Paris.
 *
 * Devuelve null si falta el nombre, el precio o el SKU: una ficha a medias
 * contamina la unificacion, y es mejor reportarla como fallida.
 */
export function extraerFichaParis(html: string): FichaParis | null {
  const nombre = nombreParis(html)
  const { vigente, lista } = preciosParis(html)
  const sku = skuParis(html)

  if (nombre === '' || vigente === null || sku === '') return null

  return {
    nombre,
    marca: '',
    precio: vigente,
    precioLista: lista,
    url: '',
    sku,
  }
}
