import { describe, it, expect } from 'vitest'
import { esUsado, esCelularFalabella, esCelularParis, esCelular } from '../src/filtros.ts'

// Un reacondicionado no es comparable contra el nuevo. Medido: Falabella 33/57
// y Paris 21/34 usados contra Ripley 0/36. El filtro debe ser SIMETRICO: si
// solo lo aplica una tienda, la comparacion vuelve a mentir.
describe('filtro de condicion', () => {
  it('reconoce un equipo usado', () => {
    expect(esUsado('Xiaomi Redmi Note 12 Openbox')).toBe(true)
    expect(esUsado('iPhone SE 2020 Seminuevo')).toBe(true)
    expect(esUsado('Galaxy A12 Reacondicionado')).toBe(true)
  })

  it('no confunde un equipo nuevo con usado', () => {
    expect(esUsado('Samsung Galaxy A56 5G 256GB')).toBe(false)
    expect(esUsado('Xiaomi Redmi Note 14 128GB')).toBe(false)
  })

  it('las tres tiendas descartan el usado', () => {
    const nombre = 'Xiaomi Redmi Note 12 128GB Openbox'
    expect(esCelularFalabella(nombre)).toBe(false)
    expect(esCelularParis('/celular-xiaomi-redmi-note-12-openbox-128gb-MK123.html')).toBe(false)
    expect(esCelular('/celular-xiaomi-redmi-note-12-openbox-128gb')).toBe(false)
  })

  it('las tres tiendas conservan el nuevo', () => {
    expect(esCelularFalabella('Samsung Galaxy A56 5G 256GB')).toBe(true)
    expect(esCelularParis('/celular-samsung-galaxy-a56-256gb-MK999.html')).toBe(true)
    expect(esCelular('/celular-samsung-galaxy-a56-256gb')).toBe(true)
  })
})
