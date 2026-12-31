# SPEC — ChileCompara

> Escrito antes de la primera línea de código (Mandamiento 0).

---

## Como

**Como** usuario chileno que quiere comprar un smartphone,
**quiero** ver el precio del mismo modelo en Falabella, Paris y Ripley en una sola pantalla,
**para** saber cuál tienda me conviene hoy, sin abrir tres sitios.

---

## Requisitos funcionales

### RF-1 — Extracción de Falabella (TypeScript, sin navegador)

**GIVEN** el endpoint de búsqueda de falabella.com con un término
**WHEN** se hace un GET con user-agent de navegador
**THEN** se obtiene un `<script type="application/ld+json">` con `@type: ItemList`
**AND** cada item es un `Product` con `name`, `brand.name`, `url` y `offers[]`
**AND** el JSON viene escapado y se aplica `html.unescape()` antes de parsear
**AND** el precio se toma como el mínimo de `offers[]`

**Escenarios de prueba:**
```gherkin
Scenario: Extraer productos de Falabella
  Given la URL de búsqueda de Falabella con término "iphone"
  When el scraper solicita la página
  Then obtiene al menos 10 productos
  And cada producto tiene nombre, marca y precio numérico en CLP

Scenario: Falabella trae varias ofertas por producto
  Given un producto cuyo campo offers es un array
  When se normaliza
  Then el precio final es el mínimo del array

Scenario: Falabella devuelve JSON escapado
  Given un bloque ld+json con entidades &quot;
  When se parsea
  Then el parseo no falla
```

### RF-2 — Extracción de Paris (TypeScript, **con navegador**)

**GIVEN** el sitio de Paris, que renderiza productos en cliente
**WHEN** se carga la página en un navegador headless
**THEN** tras la hidratación aparecen los cards de producto
**AND** el scraper espera a que existan links a `.html`, no a `networkidle`
**AND** extrae nombre, precio y URL de cada card

**Escenarios:**
```gherkin
Scenario: Paris requiere renderizado de navegador
  Given la URL de búsqueda de Paris
  When se solicita solo con HTTP (sin JS)
  Then el HTML no contiene productos
  And la extracción sin navegador devuelve cero resultados

Scenario: Paris con navegador obtiene productos
  Given un navegador headless apuntando a la búsqueda de Paris
  When la página termina de hidratar
  Then se obtienen al menos 10 productos con precio
  And cada producto tiene URL de detalle

Scenario: Paris no espera indefinidamente
  Given un navegador headless
  When la red no termina de estabilizarse
  Then el scraper usa timeout sobre el selector, no sobre networkidle
  And devuelve lo que haya en ese momento
```

### RF-3 — Extracción de Ripley (TypeScript, sin navegador)

**GIVEN** el endpoint de búsqueda de ripley.cl
**WHEN** se hace un GET
**THEN** se obtiene JSON-LD con `@graph` que contiene `@type: Product`
**AND** el precio actual viene en `offers.price`
**AND** el precio de lista viene en `offers.priceSpecification[].price`

```gherkin
Scenario: Extraer productos de Ripley
  Given la URL de búsqueda de Ripley con término "iphone"
  When el scraper solicita la página
  Then obtiene al menos 10 productos
  And cada producto tiene nombre, marca, precio actual y precio de lista

Scenario: Ripley trae offers como objeto, no array
  Given un producto de Ripley
  When se normaliza
  Then el precio se lee de offers.price sin tratarlo como lista
```

### RF-4 — Unificación de producto canónico (Go)

**GIVEN** productos de tres retailers con nombres distintos para el mismo celular
**WHEN** el unificador procesa un lote
**THEN** los productos del mismo modelo físico producen la **misma clave canónica**
**AND** la clave se construye desde atributos extraídos, no desde una lista de modelos
**AND** un modelo nunca antes visto también produce una clave válida
**AND** el algoritmo es **blocking + matching** (exacto primero, similitud como fallback)
**AND** los tokens de specs que varían entre retailers (`48mp`, `6.1`, `oled`) **no entran** en la clave

**Base:** la versión de clave exacta fue **refutada** por el paper arXiv:2611.19418v2 y por los datos reales de los tres sitios. Ver `referencias-auditorias/02-AUDITORIA-ADVERSARIAL.md` § REFUTACIÓN del algoritmo.

```gherkin
Scenario: Mismo celular, tres nombres distintos
  Given "Apple iPhone 16 128GB Negro" en Falabella
  And "iPhone 16 128 GB - Negro" en Paris
  And "IPHONE 16 128GB 48MP 6.1”" en Ripley
  When se unifican
  Then los tres producen la misma clave canónica
  And el resultado tiene tres precios de tres retailers

Scenario: Specs en el nombre no rompen la unificación
  Given "IPHONE 16 128GB 48MP 6.1”"    (Ripley trae specs en el nombre)
  And "iphone-16-128gb-48mp-6-1"        (Paris trae specs en el slug)
  And "iPhone 16 128GB"                 (Falabella no trae specs)
  When se unifican
  Then las tres producen la misma clave canónica
  And el token 48mp no forma parte de la clave
  And el token 6.1 no forma parte de la clave

Scenario: Producto nunca visto
  Given un celular que no aparece en ningún catálogo previo
  When se procesa por primera vez
  Then produce una clave canónica válida
  And no requiere modificar código

Scenario: Modelos distintos no se mezclan
  Given "iPhone 16 128GB"
  And "iPhone 16 256GB"
  When se unifican
  Then producen claves canónicas DISTINTAS

Scenario: Palabras de retail no afectan la clave
  Given "iPhone 16 128GB NUEVO SELLADO"
  And "iPhone 16 128GB"
  When se unifican
  Then producen la misma clave canónica

Scenario: Fallback por similitud cuando el hash no colisiona
  Given dos nombres que no producen el mismo hash exacto
  And sus tokens de modelo tienen similitud Jaccard mayor a 0.8
  When se unifican
  Then se agrupan bajo la misma clave
  And la confianza queda registrada junto al producto

Scenario: Similitud baja no agrupa
  Given dos nombres con similitud Jaccard menor a 0.8
  When se unifican
  Then quedan como productos separados
```

### RF-5 — Persistencia en Redis

**GIVEN** el unificador terminó un ciclo
**WHEN** escribe en Redis
**THEN** los datos sobreviven a un reinicio del contenedor
**AND** Redis es el único almacenamiento del sistema
**AND** la persistencia se implementa con **volumen nombrado** (`redis-data`), no bind mount
**AND** Redis corre con `appendonly yes` y `appendfsync everysec`

```gherkin
Scenario: Persistencia sobrevive reinicio
  Given el sistema corrió un ciclo de extracción
  When se reinicia el contenedor de Redis
  Then los productos siguen disponibles

Scenario: Redis es el único almacenamiento
  Given docker-compose.yml
  When se inspeccionan los servicios
  Then solo el servicio redis declara volumen de datos
  And ningún otro servicio escribe a disco persistente

Scenario: Configuración de persistencia explícita
  Given la configuración de Redis
  When se inspecciona
  Then appendonly está en yes
  And existe un volumen nombrado redis-data montado en /data

Scenario: Retailer caído no tumba el sistema
  Given los tres scrapers corriendo
  When uno de ellos falla o devuelve cero productos
  Then el unificador procesa los otros dos
  And el portal sigue mostrando productos
  And el sistema registra qué fuente falló

Scenario: Producto presente en un solo retailer
  Given un producto que solo existe en Ripley
  When se muestra en el portal
  Then aparece como una tarjeta con un precio
  And ese precio se marca como el más barato
  And no se inventan precios de los otros retailers
```

### RF-6 — Orquestación con un solo comando

**GIVEN** el repositorio clonado
**WHEN** el usuario ejecuta `docker compose up`
**THEN** levantan **7 contenedores**: falabella, paris, ripley, unifier, api, portal, redis
**AND** ningún contenedor cumple dos responsabilidades
**AND** el portal queda accesible en un puerto conocido

```gherkin
Scenario: Siete contenedores separados
  Given docker-compose.yml
  When se inspecciona el archivo
  Then define exactamente un servicio por retailer
  And define un servicio unifier
  And define un servicio api
  And define un servicio portal
  And define un servicio redis
  And ningún servicio de retailer comparte contenedor con otro

Scenario: Un solo comando levanta todo
  Given el repositorio limpio
  When se ejecuta docker compose up
  Then los siete servicios llegan a estado healthy
  And el portal responde en HTTP 200
```

### RF-7 — Portal web

**GIVEN** el sistema con datos extraídos
**WHEN** el usuario abre el portal
**THEN** ve **una tarjeta por producto canónico**
**AND** cada tarjeta muestra el precio de cada retailer
**AND** el más barato está visualmente destacado

```gherkin
Scenario: Una tarjeta por producto unificado
  Given el sistema con tres productos unificados
  When se abre el portal
  Then se muestran exactamente tres tarjetas

Scenario: El más barato se destaca
  Given una tarjeta con precios de tres retailers
  When se renderiza
  Then el retailer con menor precio tiene marca visual distinta

Scenario: Producto en un solo retailer
  Given un producto que solo tiene precio en Ripley
  When se renderiza su tarjeta
  Then muestra un solo precio
  And ese retailer se marca como el más barato
  And los otros retailers no aparecen con precio inventado
```

### RF-8 — El entregable

**GIVEN** el sistema funcionando
**WHEN** se prepara la entrega
**THEN** el repositorio está en GitHub con el código completo
**AND** si es privado, `@dietkrause` tiene acceso de lectura **antes de la hora límite**
**AND** existe un video de menos de 1 minuto
**AND** el README contiene los 5 puntos que el enunciado exige

```gherkin
Scenario: README autosuficiente
  Given el README.md del repositorio
  When alguien lo lee sin ver el código
  Then entiende qué hace el proyecto
  And ve un diagrama Mermaid con nodos y flujo de datos
  And sabe cómo levantarlo con un solo comando
  And conoce las decisiones tomadas y su porqué
  And conoce las limitaciones del sistema

Scenario: Acceso al repositorio
  Given el repositorio es privado
  When se entrega la solución
  Then el usuario dietkrause tiene permiso de lectura
  And el permiso fue otorgado antes del cierre del plazo

Scenario: Video de la solución
  Given el sistema corriendo con docker compose up
  When se graba el video
  Then dura menos de 60 segundos
  And muestra el comando de arranque
  And muestra el portal con productos unificados y precios por retailer
```

---

## Requisitos no funcionales

| ID | Requisito |
|---|---|
| RNF-1 | Cada archivo fuente ≤ 200 líneas |
| RNF-2 | El unificador tiene tests unitarios sobre el algoritmo |
| RNF-3 | Redis con `appendonly yes` |
| RNF-4 | Ningún dato hardcodeado: sin fixtures, sin mocks |
| RNF-5 | Si un retailer falla, los otros dos siguen funcionando |
| RNF-6 | README con diagrama Mermaid y limitaciones conocidas |

---

## Criterios de aceptación del enunciado

| # | Requisito | Cómo se verifica |
|---|---|---|
| 1 | Datos reales de los 3 sitios | Ejecutar y ver productos con precio real |
| 2 | Identificar cuál necesita navegador | **Paris** — documentado con la medición |
| 3 | 7 contenedores, uno por responsabilidad | `docker compose config` lista 7 servicios |
| 4 | Redis persistente, único storage | `docker compose restart redis` y los datos siguen |
| 5 | Unificación genérica | Test con producto inventado produce clave válida |
| 6 | Portal con tarjeta por producto | Abrir en navegador |
| 7 | TS en scraper, Go en backend | `package.json` + `go.mod` |
| 8 | README completo | Leerlo |

---

## Fuera de alcance

- Categorías fuera de smartphones
- Autenticación, usuarios, multi-tenancy
- Deploy a la nube
- CI/CD (opcional)
