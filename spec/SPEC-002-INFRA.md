# SPEC-002 — Infraestructura (Fase 1)

> **Cómo:** Chris, ingeniero fundador de ChileCompara.
> **Quiero:** levantar el sistema completo con un comando y que los datos sobrevivan a un reinicio.
> **Para:** que el portal y los scrapers tengan una base sólida sobre la que correr, sin depender de la nube.

**Alcance:** 7 contenedores con límites de recursos medidos, Redis con persistencia real, y health checks que garanticen orden de arranque.

---

## RF-1 — Un comando levanta todo

**GIVEN** el repo clonado y Docker corriendo
**WHEN** ejecuto `docker compose up -d`
**THEN** los 7 contenedores arrancan
**AND** todos llegan a estado `healthy`
**AND** no requiero ningún paso manual intermedio

```gherkin
Scenario: Arranque limpio desde cero
  Given el repo sin contenedores previos
  When ejecuto docker compose up -d
  Then en menos de 90 segundos los 7 contenedores estan healthy
  And docker compose ps no muestra ninguno en estado "unhealthy" o "restarting"
```

---

## RF-2 — Exactamente 7 contenedores, uno por responsabilidad

**GIVEN** el enunciado exige un nodo por retailer y un nodo por servicio
**WHEN** inspecciono los servicios del compose
**THEN** hay exactamente 7: `redis`, `falabella`, `paris`, `ripley`, `unifier`, `api`, `portal`
**AND** ningún retailer comparte contenedor con otro
**AND** ningún servicio comparte contenedor con otro

```gherkin
Scenario: Conteo exacto de servicios
  When ejecuto docker compose config --services
  Then la salida tiene 7 lineas
  And contiene redis, falabella, paris, ripley, unifier, api y portal
```

---

## RF-3 — Redis persiste los datos

**GIVEN** Redis corriendo con datos escritos
**WHEN** reinicio el contenedor de Redis
**THEN** los datos siguen ahí
**AND** la persistencia es AOF con fsync cada segundo

```gherkin
Scenario: Los datos sobreviven un reinicio
  Given redis con la clave "prueba" en valor "persiste123"
  When ejecuto docker compose restart redis
  And espero a que este healthy
  Then GET prueba devuelve "persiste123"

Scenario: Los datos sobreviven un reinicio completo
  Given redis con la clave "prueba" en valor "persiste123"
  When ejecuto docker compose down
  And ejecuto docker compose up -d
  Then GET prueba sigue devolviendo "persiste123"

Scenario: El volumen es nombrado, no un bind mount
  When inspecciono el servicio redis en el compose
  Then el volumen aparece en la seccion volumes de nivel superior
  And esta montado en /data dentro del contenedor
```

---

## RF-4 — Cada contenedor tiene límite de recursos

**GIVEN** la máquina tiene 13 GB libres y ya corre 8 contenedores ajenos
**WHEN** un contenedor intenta consumir más de su cuota
**THEN** Docker lo limita
**AND** el resto del sistema no se degrada

```gherkin
Scenario: Los limites estan declarados
  When inspecciono cada servicio del compose
  Then cada uno tiene mem_limit y cpus declarados
  And la suma de mem_limit no supera 3 GB
  And la suma de cpus no supera 5

Scenario: Un contenedor no puede comerse la maquina
  Given el contenedor de paris con limite de 1536 MB
  When intento consumir 2 GB de RAM
  Then el proceso es terminado por el limite
  And el resto de los contenedores sigue sano
```

---

## RF-5 — El orden de arranque está garantizado

**GIVEN** el unifier necesita Redis para escribir
**WHEN** `docker compose up` arranca todo junto
**THEN** el unifier **no** arranca hasta que Redis esté `healthy`
**AND** lo mismo para la api

```gherkin
Scenario: El unifier espera a Redis
  When ejecuto docker compose up -d
  Then el unifier no inicia su primer ciclo antes de que redis reporte healthy
  And no hay errores de conexion rechazada en los logs del unifier
```

---

## RF-6 — Redis Streams como cola entre scrapers y unifier

**GIVEN** el unifier no puede pedir todo de golpe sin saturar los sitios
**WHEN** los scrapers publican productos
**THEN** cada retailer tiene su propio stream
**AND** cada stream tiene su consumer group
**AND** los mensajes procesados se confirman con `XACK`

```gherkin
Scenario: Un stream por retailer
  When inspecciono las claves de Redis
  Then existen jobs:falabella, jobs:paris y jobs:ripley
  And cada uno tiene un consumer group propio

Scenario: Un mensaje confirmado no se re-entrega
  Given un mensaje publicado en jobs:ripley
  When el consumidor lo procesa y ejecuta XACK
  Then el mensaje no aparece en la lista de pendientes
```

---

## RF-7 — Todo se apaga limpio

**GIVEN** el sistema corriendo
**WHEN** ejecuto `docker compose down`
**THEN** los 7 contenedores se detienen
**AND** el volumen de datos **no** se borra
**AND** un `up` posterior recupera el estado

```gherkin
Scenario: Down no destruye datos
  Given datos en redis
  When ejecuto docker compose down
  Then docker volume ls sigue mostrando el volumen de datos
  And un docker compose up -d posterior recupera los datos
```

---

## Fuera de alcance de esta fase

- Lógica real de scraping (Fase 2-4)
- Unificación (Fase 5)
- API con datos (Fase 6)
- Portal con tarjetas (Fase 7)

**Esta fase entrega infraestructura vacía pero sana.** Los contenedores de los scrapers arrancan y responden a `/health`, sin scrapear todavía.

---

## Decisiones

| ID | Decisión | Base |
|---|---|---|
| D-101 | `redis:8-alpine` | Local ya tiene 8.12.1. AOF + idempotencia disponibles |
| D-102 | AOF `appendfsync everysec` | Balance entre durabilidad y performance |
| D-103 | Volumen **nombrado** `redis-data` | El enunciado pide persistencia; bind mount depende del host |
| D-104 | Health check en Redis con `redis-cli ping` | Es el único que bloquea el arranque de los demás |
| D-105 | Límites de RAM y CPU por servicio | Medido: 13 GB libres pero 8 contenedores ajenos |
| D-106 | Red interna `chilecompara-net` | Los servicios se resuelven por nombre |
| D-107 | Sin `latest` en ninguna imagen | Reproducibilidad |
