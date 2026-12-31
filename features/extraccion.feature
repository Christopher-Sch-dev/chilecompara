# language: es
# rol: los escenarios de extraccion de SPEC-003, en el formato que vitest ejecuta.
# La fuente de verdad es spec/SPEC-003-EXTRACCION.md; esto es su espejo ejecutable.

Característica: Extracción por retailer

  Escenario: Falabella normaliza offers array al mínimo
    Dado un bloque ld+json de Falabella con 3 offers
    Cuando extraigo los productos
    Entonces queda un producto con el precio mínimo

  Escenario: Falabella ignora items sin precio
    Dado un bloque ld+json con un item sin offers
    Cuando extraigo los productos
    Entonces ese item no aparece en el resultado

  Escenario: Ripley filtra solo celulares
    Dado las URLs del sitemap de Ripley
    Cuando aplico el filtro de celular
    Entonces una URL de smartphone pasa
    Y una URL de cargador de celular no pasa

  Escenario: Ripley lee el Product del @graph
    Dado un bloque ld+json de Ripley con @graph
    Cuando extraigo el producto
    Entonces el nombre es el del nodo Product
    Y el precio es offers.price, no priceSpecification

  Escenario: Paris lee el precio del h2
    Dado el HTML de una ficha de Paris con oferta y precio de lista
    Cuando extraigo el precio
    Entonces tomo el del h2
    Y el del span line-through queda como precio de lista

  Escenario: Paris necesita nombre, sku y precio juntos
    Dado el HTML de una ficha de Paris
    Cuando falte cualquiera de los tres
    Entonces la ficha se descarta y se reporta

  Escenario: el ritmo es uno por dominio
    Dado un limitador con 1500 ms
    Cuando pido tres veces al mismo dominio
    Entonces la tercera espera al menos dos intervalos
