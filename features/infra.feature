# Generado desde spec/SPEC-002-INFRA.md — la fuente es el spec, no este archivo
Scenario: Arranque limpio desde cero
  Given el repo sin contenedores previos
  When ejecuto docker compose up -d
  Then en menos de 90 segundos los 7 contenedores estan healthy
  And docker compose ps no muestra ninguno en estado "unhealthy" o "restarting"

Scenario: Conteo exacto de servicios
  When ejecuto docker compose config --services
  Then la salida tiene 7 lineas
  And contiene redis, falabella, paris, ripley, unifier, api y portal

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

Scenario: El unifier espera a Redis
  When ejecuto docker compose up -d
  Then el unifier no inicia su primer ciclo antes de que redis reporte healthy
  And no hay errores de conexion rechazada en los logs del unifier

Scenario: Un stream por retailer
  When inspecciono las claves de Redis
  Then existen jobs:falabella, jobs:paris y jobs:ripley
  And cada uno tiene un consumer group propio

Scenario: Un mensaje confirmado no se re-entrega
  Given un mensaje publicado en jobs:ripley
  When el consumidor lo procesa y ejecuta XACK
  Then el mensaje no aparece en la lista de pendientes

Scenario: Down no destruye datos
  Given datos en redis
  When ejecuto docker compose down
  Then docker volume ls sigue mostrando el volumen de datos
  And un docker compose up -d posterior recupera los datos
