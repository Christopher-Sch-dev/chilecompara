// rol: decide si una URL o un nombre describen un celular.
//
// Vive en shared porque los tres scrapers hacen la misma pregunta con
// criterios distintos: Ripley y Paris filtran por slug, Falabella por nombre.
//
// Cada sitio necesita su propia regla. Unificarlas rompe: "xiaomi-" es marca
// de celular en Paris y tambien prefijo de una camara de seguridad que se coló
// de verdad al probar. La marca sola no alcanza; hay que mirar el MODELO.

/** Ripley: el slug empieza con smartphone- o celular-, y no es accesorio. */
const ACCESORIO_GENERICO =
  /(cargador|cable|funda|carcasa|l[áa]mina|protector|soporte|aud[íi]fono|parlante|adaptador|memoria|tarjeta|reloj|smartwatch|pulsera|tr[íi]pode)/i

/**
 * Un equipo reacondicionado, seminuevo u openbox NO es el mismo producto que el
 * nuevo, y compararlos cruzado seria mentir sobre el precio.
 *
 * Medido el 31 dic 2026: Falabella traia 33 de 57 reacondicionados y Paris 21
 * de 34, contra Ripley 0 de 36. Al filtrar solo Falabella, Paris metia equipos
 * usados a la comparacion, que es exactamente lo que el filtro debia evitar.
 * Por eso la regla es compartida y se aplica en las TRES tiendas.
 */
const ES_USADO =
  /(reacondicionado|seminuevo|semi\s*nuevo|open\s*box|openbox|refurbished|usado|grado\s*[abc])/i

/** Dice si un texto describe un equipo usado. Exportada para poder testearla. */
export function esUsado(texto: string): boolean {
  return ES_USADO.test(texto)
}

export function esCelular(url: string): boolean {
  return /\/(smartphone|celular)-/.test(url) && !ACCESORIO_GENERICO.test(url) && !esUsado(url)
}

/** Paris: el slug nombra un MODELO de celular, no solo la marca. */
const MODELO_PARIS =
  /\/celular-|\/(apple-iphone-|samsung-galaxy-[amsz]\d|samsung-galaxy-note|xiaomi-(redmi|poco|mi-\d|1[0-9]t?)|motorola-moto-|honor-\d|oppo-a\d|realme-(c|gt|narzo)|zte-blade)/i

export function esCelularParis(url: string): boolean {
  return MODELO_PARIS.test(url) && !ACCESORIO_GENERICO.test(url) && !esUsado(url)
}

/** Falabella: el NOMBRE trae un modelo, y no es accesorio. */
const MODELO_FALABELLA =
  /(iphone|galaxy\s*[as]\d|galaxy\s*(s|a|z|note)\s*\d|redmi|poco\s|moto\s*[gez]|infinix|tecno|honor\s*\d|oppo|realme|nokia|cubot|ulefone)/i

// Reacondicionado / seminuevo / openbox NO son el mismo producto que el nuevo,
// y compararlos cruzado seria mentir sobre el precio. Medido el 31 dic 2026: el
// listado de Falabella devuelve mayoritariamente refurbished, y por eso casi no
// cruzaba con Paris ni Ripley (que venden nuevo).
const ACCESORIO_FALABELLA =
  /(cargador|cable|funda|carcasa|l[áa]mina|protector|soporte|aud[íi]fono|parlante|adaptador|memoria|tarjeta|reloj|smartwatch|pulsera|tr[íi]pode|poder|banco)/i

export function esCelularFalabella(nombre: string): boolean {
  return MODELO_FALABELLA.test(nombre) && !ACCESORIO_FALABELLA.test(nombre) && !esUsado(nombre)
}
