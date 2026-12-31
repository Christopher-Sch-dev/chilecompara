// rol: prueba que el algoritmo de clave canónica agrupa lo mismo y separa lo distinto.
// Los casos positivos salen de nombres REALES de los 3 retailers, no inventados.
// Los negativos son los gemelos adversariales: si alguno pasa, el test no sirve.

import { describe, it, expect } from 'vitest'
import { claveCanonica, extraerCampos, normalizar } from '../src/canonico'

describe('normalizar', () => {
  it('quita tildes, mayusculas y signos', () => {
    expect(normalizar('IPHONE 16 128GB')).toEqual(['iphone', '16', '128gb'])
  })

  it('pega numero y unidad separados por espacio', () => {
    expect(normalizar('iPhone 16 128 GB')).toContain('128gb')
  })

  it('convierte comillas y guiones en separadores', () => {
    expect(normalizar('iphone-16-6.1”')).toEqual(['iphone', '16', '6', '1'])
  })
})

describe('extraerCampos con datos reales de los 3 retailers', () => {
  it('Ripley: specs en el nombre no afectan los campos', () => {
    const c = extraerCampos('IPHONE 16 128GB 48MP 6.1”')
    expect(c).toMatchObject({ marca: 'apple', linea: 'iphone', generacion: '16', almacenamiento: '128gb' })
  })

  it('Paris: el slug parte 6.1 pero los campos salen igual', () => {
    const c = extraerCampos('iphone-16-128gb-48mp-6-1')
    expect(c).toMatchObject({ marca: 'apple', linea: 'iphone', generacion: '16', almacenamiento: '128gb' })
  })

  it('Falabella: sin marca explicita, se infiere desde la linea', () => {
    const c = extraerCampos('iPhone 16 128GB')
    expect(c.marca).toBe('apple')
    expect(c.linea).toBe('iphone')
  })

  it('Paris real: iPhone 16e conserva el sufijo pegado a la generacion', () => {
    const c = extraerCampos('iPhone 16e 128GB 6.1" Negro Liberado')
    expect(c.generacion).toBe('16')
    expect(c.sufijos).toContain('e')
  })

  it('Paris real: iPhone 18 Pro Max acumula los dos sufijos ordenados', () => {
    const c = extraerCampos('iPhone 18 Pro Max 256GB Burdeo Liberado')
    expect(c.generacion).toBe('18')
    expect(c.sufijos).toEqual(['max', 'pro'])
  })
})

describe('claveCanonica agrupa el mismo producto (positivos)', () => {
  const referencia = claveCanonica('iPhone 16 128GB')

  it.each([
    ['Ripley', 'IPHONE 16 128GB 48MP 6.1”'],
    ['Paris', 'iphone-16-128gb-48mp-6-1'],
    ['Falabella', 'iPhone 16 128GB'],
    ['con stopwords', 'iPhone 16 128GB NUEVO SELLADO'],
    ['con 128 GB separado', 'APPLE IPHONE 16 128 GB NEGRO LIBERADO'],
    ['con marca explicita', 'apple iphone 16 128gb'],
    ['todo en mayusculas', 'IPHONE 16 128GB'],
  ])('%s colapsa a la misma clave', (_etiqueta, nombre) => {
    expect(claveCanonica(nombre)).toBe(referencia)
  })
})

describe('claveCanonica separa productos distintos (gemelos adversariales)', () => {
  it.each([
    ['almacenamiento', 'iPhone 16 128GB', 'iPhone 16 256GB'],
    ['marca y linea', 'iPhone 16', 'Galaxy S24'],
    ['generacion', 'iPhone 16 128GB', 'iPhone 17 128GB'],
    ['sufijo pro', 'iPhone 16 Pro', 'iPhone 16'],
    ['sufijo ultra', 'Galaxy S24', 'Galaxy S24 Ultra'],
    ['sufijo e (dato real)', 'iPhone 16e 128GB', 'iPhone 16 128GB'],
    ['linea note', 'Xiaomi Redmi Note 13', 'Xiaomi Redmi Note 14'],
  ])('separa por %s', (_etiqueta, a, b) => {
    expect(claveCanonica(a)).not.toBe(claveCanonica(b))
  })
})

describe('producto nunca visto', () => {
  it('genera una clave valida sin codigo nuevo', () => {
    const clave = claveCanonica('Pixel 99 Ultra 1TB')
    expect(clave).toContain('google')
    expect(clave).toContain('pixel')
    expect(clave).toContain('ultra')
    expect(clave).toContain('1tb')
  })

  it('un nombre sin marca ni linea no rompe: devuelve clave vacia estable', () => {
    // 5 campos -> 4 separadores. El valor no importa; importa que no explote.
    expect(claveCanonica('producto generico')).toBe('||||')
  })
})
