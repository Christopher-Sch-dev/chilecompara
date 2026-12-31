import { describe, expect, it } from 'vitest'
import { esCelular, esCelularFalabella, esCelularParis } from '../src/filtros.ts'

// Los casos salen de slugs y nombres REALES bajados de los tres sitios.
// Los negativos son los que de verdad se colaron al probar: una camara de
// seguridad Xiaomi paso el primer filtro porque empezaba con "xiaomi-".

describe('filtro de celulares Paris (por slug)', () => {
  const positivos = [
    'https://www.paris.cl/samsung-galaxy-a56-256gb-grafito-increible-MKP1.html',
    'https://www.paris.cl/apple-iphone-16-128gb-negro-MKX.html',
    'https://www.paris.cl/celular-cubot-p80-256gb-MKX.html',
    'https://www.paris.cl/xiaomi-redmi-note-14-256gb-MKX.html',
    'https://www.paris.cl/motorola-moto-g85-256gb-MKX.html',
  ]
  const negativos = [
    // el que se colo de verdad: camara de seguridad con marca de celular
    'https://www.paris.cl/xiaomi-outdoor-camera-c500-pro-MK8OP9LU1F.html',
    'https://www.paris.cl/carcasa-samsung-galaxy-a56-MKX.html',
    'https://www.paris.cl/soporte-con-ventosa-ajustable-para-camara-s10-MK2.html',
    'https://www.paris.cl/mini-drone-quadcopter-u61-con-camara-wifi-MKX.html',
    'https://www.paris.cl/lamina-protectora-samsung-galaxy-MKX.html',
  ]

  for (const url of positivos) {
    it(`acepta ${url.split('/').pop()?.slice(0, 40)}`, () => {
      expect(esCelularParis(url)).toBe(true)
    })
  }

  for (const url of negativos) {
    it(`rechaza ${url.split('/').pop()?.slice(0, 40)}`, () => {
      expect(esCelularParis(url)).toBe(false)
    })
  }
})

describe('filtro de celulares Falabella (por nombre)', () => {
  const positivos = [
    'IPhone 18 Pro Max',
    'SAMSUNG Galaxy S25 Ultra 256GB',
    'Xiaomi Redmi Note 14 128GB',
    'MOTOROLA Moto G85 5G',
    'INFINIX Note 50S 256GB',
  ]
  const negativos = [
    'Adaptador Cargador iPhone USB-C 20W',
    'Funda Silicona Samsung Galaxy S25',
    'Lámina Protectora para iPhone 16',
    'Audífonos Bluetooth Xiaomi',
    'Soporte Celular para Auto',
  ]

  for (const nombre of positivos) {
    it(`acepta ${nombre.slice(0, 32)}`, () => {
      expect(esCelularFalabella(nombre)).toBe(true)
    })
  }

  for (const nombre of negativos) {
    it(`rechaza ${nombre.slice(0, 32)}`, () => {
      expect(esCelularFalabella(nombre)).toBe(false)
    })
  }
})

describe('filtro de celulares Ripley (por slug)', () => {
  const positivos = [
    'https://simple.ripley.cl/smartphone-samsung-galaxy-s25-256gb-2000404810548',
    'https://simple.ripley.cl/smartphone-infinix-note-50s-256gb-2000407719954',
    'https://simple.ripley.cl/celular-motorola-moto-g85-256gb-2000412932430',
  ]
  const negativos = [
    'https://simple.ripley.cl/cargador-celular-usb-c-20w-200040999',
    'https://simple.ripley.cl/funda-celular-samsung-200041111',
    'https://simple.ripley.cl/smartwatch-samsung-galaxy-watch-200042222',
  ]

  for (const url of positivos) {
    it(`acepta ${url.split('/').pop()?.slice(0, 40)}`, () => {
      expect(esCelular(url)).toBe(true)
    })
  }

  for (const url of negativos) {
    it(`rechaza ${url.split('/').pop()?.slice(0, 40)}`, () => {
      expect(esCelular(url)).toBe(false)
    })
  }
})
