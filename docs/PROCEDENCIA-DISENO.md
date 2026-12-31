# Procedencia del diseño visual

## Qué se tomó y de dónde

El sistema de diseño del portal **no fue inventado**. Se extrajo midiendo, con `getComputedStyle`, la página pública del desafío: `https://vecthorlabs.com/es/trabaja-con-nosotros`, el 31 de diciembre de 2026.

Los valores medidos se guardan en `portal/src/dna.css`, con su procedencia escrita en el encabezado del archivo. Ese archivo es el único lugar del portal con colores y tipografías; el resto usa variables.

| Token | Valor medido en la página |
|---|---|
| Fondo | `rgb(10,10,11)` → `#0a0a0b` |
| Texto | `rgb(246,246,246)` → `#f6f6f6` |
| Texto apagado | `rgb(113,113,122)` → `#71717a` |
| Titular | 40.575 px · peso 600 · tracking −0.6 px |
| Etiqueta | 12 px monoespaciada · tracking 2.16 px · mayúsculas |
| Botón | 14 px · peso 600 · radio 999 px |
| Fuentes | Inter + Fira Code |

## Qué se decidió por nuestra cuenta

Dos cosas **no** salen de esa página y están marcadas como decisión propia en `dna.css`:

- El **verde de acento** (`#3ddc97`). La página de referencia no lo usa; se eligió un verde legible sobre `#0a0a0b` para marcar el precio que conviene.
- El **ámbar** (`#f5c451`) para la diferencia de precio.

## Cómo se usó

Se tomó la **arquitectura visual** —paleta oscura, superficies planas sin sombras, jerarquía por tamaño y color, etiquetas monoespaciadas con tracking amplio, radios suaves— y se aplicó a la información del comparador. El contenido, la estructura y las decisiones de qué mostrar son del proyecto.

No se copió código, marcado ni assets de ese sitio: se midieron propiedades CSS computadas y se reconstruyó el sistema como tokens propios.

## Cómo re-extraerlo

Si la referencia cambia, se reemplaza el bloque de `:root` en `portal/src/dna.css`. Ningún otro archivo del portal tiene colores escritos a mano, así que el cambio se propaga solo.
