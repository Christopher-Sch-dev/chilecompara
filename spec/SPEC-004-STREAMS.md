# SPEC-004 — Publicación a Redis Streams

## Como / quiero / para

**Como** sistema que extrae productos de tres retailers,
**quiero** publicar cada hallazgo a un stream de Redis en vez de mantenerlo en memoria del proceso,
**para** que el unificador consuma de una fuente durable y un scraper caído no pierda lo ya extraído.

## Contexto

Los tres scrapers ya extraen datos reales (Fase 2). Hoy esos hallazgos **se pierden**: el ciclo
termina y solo queda un log. Redis es el único storage del enunciado y ya corre con AOF.

## Requisitos

### RF-1 — Un stream compartido

Los tres scrapers escriben al mismo stream `productos:crudo`. Cada entrada lleva el retailer en
un campo propio, así el unificador distingue la fuente sin separar streams.

### RF-2 — Tope del stream

El stream no puede crecer sin límite. Se recorta con `MAXLEN ~ 5000` en cada `XADD`: aproximado para
que Redis no recorra entradas exactas en cada escritura.

### RF-3 — Deduplicación por URL

El mismo producto aparece en varios ciclos. La clave de deduplicación es `sha256(retailer|url)`, y se
guarda en un SET `productos:vistos` para no re-publicar lo ya visto. Un ciclo repetido con el mismo
catálogo no debe inflar el stream.

### RF-4 — El scraper no muere si Redis cae

Si Redis no responde, el ciclo de extracción **no se aborta**: se registra el fallo y se sigue
extrayendo. El siguiente ciclo reintenta. Un storage caído no puede tumbar la extracción.

### RF-5 — Reconexión

El cliente de Redis se conecta con reintentos. Un corte breve no debe dejar el proceso con un cliente
muerto para siempre.

## Escenarios (Gherkin)

```gherkin
Escenario: un ciclo publica lo extraído
  Dado tres hallazgos de Falabella
  Cuando el ciclo termina
  Entonces el stream tiene tres entradas nuevas
  Y cada una lleva retailer, nombre, precio y url

Escenario: el mismo producto dos veces no se duplica
  Dado un producto ya publicado con su url
  Cuando el ciclo vuelve a verlo
  Entonces no se agrega una segunda entrada
  Y el tope del stream no cambia

Escenario: Redis caído no corta la extracción
  Dado que Redis no responde
  Cuando el ciclo corre
  Entonces la extracción igual devuelve sus productos
  Y el fallo se reporta sin excepción

Escenario: el stream no crece sin límite
  Dado que se publicaron más de 5000 entradas
  Cuando se agrega una más
  Entonces el largo se mantiene acotado
```

## Fuera de alcance

- Consumo desde Go (es la Fase 4).
- Unificación de claves (Fase 4).
