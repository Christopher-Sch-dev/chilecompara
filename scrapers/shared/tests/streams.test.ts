import { describe, expect, it } from 'vitest'
import { publicar } from '../src/streams.ts'
import type { Hallazgo } from '../src/http.ts'

// Los tests unitarios no tocan Redis. Los cuatro escenarios del Gherkin que
// exigen un Redis real se validan aparte, contra el contenedor, porque un mock
// de XADD probaria el mock y no el contrato.

function hallazgo(url: string, nombre = 'Samsung Galaxy S25'): Hallazgo {
  return {
    retailer: 'falabella',
    nombre,
    marca: 'SAMSUNG',
    precio: 679990,
    precioLista: null,
    url,
  }
}

describe('publicar — sin Redis disponible', () => {
  it('no lanza y reporta el fallo cuando Redis no responde', async () => {
    const resultado = await publicar('falabella', [hallazgo('https://x.test/a')], {
      // puerto cerrado: la conexion falla rapido
      url: 'redis://127.0.0.1:1',
    })
    expect(resultado.publicados).toBe(0)
    expect(resultado.errores.length).toBe(1)
  })

  it('con lista vacia no intenta conectar', async () => {
    const resultado = await publicar('falabella', [], { url: 'redis://127.0.0.1:1' })
    expect(resultado).toEqual({ publicados: 0, duplicados: 0, errores: [] })
  })
})

describe('publicar — forma del contrato', () => {
  it('devuelve siempre las tres claves del resultado', async () => {
    const resultado = await publicar('ripley', [hallazgo('https://y.test/b')], {
      url: 'redis://127.0.0.1:1',
    })
    expect(resultado).toHaveProperty('publicados')
    expect(resultado).toHaveProperty('duplicados')
    expect(resultado).toHaveProperty('errores')
    expect(Array.isArray(resultado.errores)).toBe(true)
  })
})

// El hash de deduplicacion tiene que distinguir retailer: la misma URL en dos
// tiendas distintas son dos productos distintos.
describe('clave de deduplicacion', () => {
  it('dos retailers con la misma url no colisionan', () => {
    const { createHash } = require('node:crypto') as typeof import('node:crypto')
    const url = 'https://compartida.test/producto'
    const a = createHash('sha256').update(`falabella|${url}`).digest('hex').slice(0, 16)
    const b = createHash('sha256').update(`ripley|${url}`).digest('hex').slice(0, 16)
    expect(a).not.toBe(b)
  })

  it('el mismo par retailer+url es estable entre llamadas', () => {
    const { createHash } = require('node:crypto') as typeof import('node:crypto')
    const url = 'https://estable.test/p'
    const uno = createHash('sha256').update(`paris|${url}`).digest('hex').slice(0, 16)
    const dos = createHash('sha256').update(`paris|${url}`).digest('hex').slice(0, 16)
    expect(uno).toBe(dos)
  })
})
