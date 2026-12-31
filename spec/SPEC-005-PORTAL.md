# SPEC-005 — Rediseño del portal con el DNA visual de Vecthor Labs

## Como / quiero / para

**Como** usuario que abre el portal para decidir qué celular comprar,
**quiero** ver los comparables primero, con la diferencia de precio explicada, y el resto agrupado sin ruido,
**para** no tener que escanear 121 tarjetas iguales para encontrar los 4 productos que realmente comparan.

## Contexto

El portal funciona y muestra datos reales, pero **los 4 productos que comparan se pierden entre 117 que no**. Chris lo dijo directo: "hay mucha información y me vuelvo loco".

Y la rúbrica valora dos cosas que hoy no se pueden ver de un golpe:
- que el usuario entienda **cuál conviene comprar hoy**
- que el portal se vea como un producto, no como una tabla de debug

El DNA visual se extrajo de la página del desafío (Vecthor Labs), no se inventó.

## DNA extraído (medido con `getComputedStyle`)

| Token | Valor real |
|---|---|
| fondo | `#0a0a0b` |
| texto | `#f6f6f6` |
| apagado | `#71717a` |
| fuente UI | `Inter, -apple-system, …` |
| fuente label | `Fira Code` (mono) |
| radio botón | `999px` |
| h1 | 40px / 600 / tracking `-0.6px` |
| label | 12px mono / tracking `2.16px` / uppercase |
| canvas | 0 · animaciones CSS | 0 |

Lectura del estilo: **oscuro, plano, sin sombras**, jerarquía por tamaño y color, no por elevación. Los labels van en monoespaciado con tracking amplio. Las cards tienen borde sutil, no sombra.

## Requisitos

### RF-1 — Los comparables mandan

Los productos con 2+ tiendas van en una sección propia arriba, con nombre visible: **"Comparados entre tiendas"**. El resto va después, en una sección colapsable o con scroll, para que no compitan por la atención.

### RF-2 — La diferencia de precio se explica, no se calcula

Cada comparable muestra **cuánto te ahorras** comprando en la tienda más barata, en pesos. El usuario no debería restar de cabeza. Si el ahorro es 0 (misma tienda, sin duplicados) no se muestra.

### RF-3 — Cada precio es verificable

Cada precio enlaza a la ficha real de la tienda, con `rel="noopener"`. El portal es un mapa, la decisión se toma en la tienda.

### RF-4 — Un token de diseño, una fuente

Todos los colores salen de variables CSS. Cambiar el DNA es cambiar un bloque, no buscar hex por el archivo.

### RF-5 — Sin framework ni dependencia nueva

El portal ya es Vite + TS vanilla. El rediseño no agrega React ni Tailwind: son ~250 líneas de CSS y la misma lógica de render.

### RF-6 — El DNA vive en un archivo

`portal/src/dna.css` con el bloque de tokens y su comentario de procedencia. Si se quiere re-extraer el DNA, se reemplaza ese archivo.

## Escenarios (Gherkin)

```gherkin
Escenario: los comparables van primero
  Dado 121 productos de los cuales 4 tienen 2 tiendas
  Cuando el usuario abre el portal
  Entonces ve primero una seccion "Comparados entre tiendas" con 4
  Y el resto aparece despues, sin competir por la atencion

Escenario: el ahorro se muestra en pesos
  Dado un Galaxy A56 a $529.990 en Falabella y $569.990 en Paris
  Cuando el usuario lee la tarjeta
  Entonces ve que se ahorra $40.000 comprando en Falabella
  Y el precio de Paris aparece tachado

Escenario: un producto de una sola tienda no finge comparacion
  Dado un producto que solo esta en Paris
  Cuando se renderiza su tarjeta
  Entonces no dice "comparado" ni muestra ahorro
  Y no se destaca sobre los demas

Escenario: el portal se ve como el producto, no como debug
  Dado el portal abierto
  Cuando se inspecciona el fondo y las fuentes
  Entonces el fondo es #0a0a0b y el texto #f6f6f6
  Y las etiquetas usan una fuente monoespaciada con tracking amplio
```

## Fuera de alcance

- Búsqueda y filtros (con 121 productos no hacen falta; queda declarado).
- Cambiar la fuente de datos o la API.
- Dark/light toggle: el DNA es oscuro.
