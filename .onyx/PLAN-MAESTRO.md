# PLAN MAESTRO — Cerrar TODAS las deudas de ChileCompara

> Repo `chilecompara` · rama `develop` · gitflow: commits en `develop` → PR a `main`.
> Regla: **cada fix con test que falla si se revierte.** Nada se declara sin medir.

## Estado de partida (medido 31 dic 2026, commit `18bcbd4`)

| Hecho | Medición |
|---|---|
| `origin/main` = `786914d` | **versión rota** (4 cruces, bug de lotes, `S24`=`A24`) |
| `origin/develop` = `18bcbd4` | 3 commits sin mergear. PR #9 abierto, MERGEABLE |
| Cruces reportados | **11** — de esos, **5 son falsos** (ver F1) |
| `separarGeneracion("512gb")` | devuelve `("512gb","",true)` → **bug nuevo** |
| HONOR 200/400/600 con 512GB | los tres → `honor\|\|512gb\|\|512gb` (colisión) |
| SKU de fabricante en los nombres | **3 de 160 (1%)** → la llave `part_number` NO es viable |
| Productos repetidos por color en Falabella | 6 grupos, 10 registros de más |
| README | cifras contradictorias: 116/11 vs 4 de 141 vs 121 vs 23 vs 21 tests |
| `.engram/config.json` | modificado sin commitear |

## Los cruces falsos que hay que eliminar

| Clave actual | Por qué es falso |
|---|---|
| `samsung\|galaxy\|a07\|\|128gb` | `A07 5G` ↔ `A07 LTE` — redes distintas |
| `samsung\|galaxy\|a17\|\|128gb` | `A17 LTE` ↔ `A17 5G` — redes distintas |
| `xiaomi\|redmi\|17\|\|128gb` | `Note 17 4G 4GB` / `Redmi 17 5G 4GB` / `Note 17 5G 6GB` — 3 modelos |
| `samsung\|galaxy\|s26\|\|256gb` | `S26` ↔ `S26+` — modelos distintos |
| `xiaomi\|redmi\|14s\|\|256gb` | variante 8+256 vs LILA 8GB — a confirmar |

**Reales: 6.** El sistema debe reportar 6 después de F1, no 11.

---

## F0 — Mergear a main AHORA

Antes de tocar nada más: `origin/main` está mostrando la versión rota. Un evaluador que abra el repo
por defecto ve 4 cruces y el bug de lotes.

- Mergear PR #9 (`develop → main`).
- Verificar que `origin/main` = `18bcbd4`.

**Criterio:** `git log origin/main -1` muestra el commit de `develop`.

---

## F1 — Identidad estricta: dejar de fusionar modelos distintos

### F1.1 — El almacenamiento no es una generación (BUG CRÍTICO)

`separarGeneracion("512gb")` devuelve `("512gb","",true)`. Medido: HONOR 200, 400 y 600 con 512GB
producen la MISMA clave `honor||512gb||512gb`.

- **Fix:** rechazar el token si `esAlmacenamiento(token)`, o si empieza con dígitos seguidos de
  `gb|tb|mp|hz|mah|w`.
- **Test:** `TestAlmacenamientoNoEsGeneracion` — los tres HONOR deben dar claves distintas.

### F1.2 — La guarda de clave vacía exige generación

`if c.Marca == "" && c.Generacion == ""` deja pasar `honor|magic|512gb||512gb` (marca presente,
generación basura). Con F1.1 arreglado esto se reduce, pero la guarda debe exigir que
**marca Y generación** describan un modelo real.

- **Fix:** descartar cuando `c.Generacion == ""` (una marca sola no identifica un equipo).
- **Cuidado:** verificar que esto no descarte productos legítimos con generación válida.

### F1.3 — La red móvil es parte de la identidad

`A17 LTE` y `A17 5G` son equipos distintos y hoy se fusionan.

- **Fix:** capturar `5g`/`4g`/`lte` como campo `red` de la clave.
- **Regla de rechazo:** si un lado declara red y el otro no, **no cruzar** (evidencia insuficiente).

### F1.4 — La variante es parte de la identidad

`S26` y `S26+` se fusionan hoy.

- **Fix:** `+` y variantes (`ultra|pro|max|fe|plus|mini|lite|se`) deben distinguir. Verificar que
  `S26+` genere sufijo `plus` y que `S26` no lo genere.
- **Test:** `TestVarianteDistingue` — `S26` ≠ `S26+` ≠ `S26 Ultra`.

### F1.5 — RAM cuando ambos lados la declaran

`Note 17 4GB` vs `Note 17 6GB`.

- **Fix:** extraer RAM de `X+Y GB` y de `GB RAM`. Si ambos lados la traen y difieren → **no cruzar**.
  Si uno no la trae → cruzar (no penalizar el dato faltante).

**Criterio de F1:** los 5 cruces falsos desaparecen; los 6 reales sobreviven. El reporte baja de
11 a 6 y **cada número se sostiene**.

---

## F2 — Colapsar variantes de color (honestidad del catálogo)

Falabella lista `Galaxy S23 Ultra 256GB` en Negro, Morado, Blanco y Verde como 4 productos.

- Las 4 ofertas se agrupan en UN canónico (mismo modelo, mismo almacenamiento).
- El canónico guarda las variantes de color como ofertas; el portal muestra la más barata.
- **No** se descarta ningún dato: el color queda expuesto.

**Test:** `TestColorNoDuplica` — 4 nombres que solo cambian color → 1 canónico con 4 ofertas.
**Criterio:** canónicos bajan de 116 a ~90 sin perder productos.

---

## F3 — Datos honestos y frescos

### F3.1 — Dedup sin el borde 500→450→500

`sha256(retailer|url|precio)` no republica si el precio vuelve al valor anterior.

- **Fix:** `HSET productos:ultimo_precio <huella> <precio>` y comparar contra el último visto.
- **Test:** secuencia 500→450→500 republica las 3 veces.

### F3.2 — `Approx: true` contradice la lección del propio README

`agrupador.go:127` usa `Approx: true` (`~`), pero el README bug #3 dice que el modo aproximado no
recorta. Usar `Approx: false` (exacto).

### F3.3 — `fusionar` pisa el nombre visible

`fusionar` toma `Nombre`/`Marca` del último que llegó, así que el título cambia entre corridas.

- **Fix:** conservar el primero, o elegir por criterio estable (más largo / más descriptivo).
- **Test:** dos fusiones en orden distinto dan el mismo nombre.

### F3.4 — El portal no valida `respuesta.ok`

`main.ts:134` hace `respuesta.json()` sin comprobar el status. Con un `503` de la API, revienta.

- **Fix:** validar `respuesta.ok`, mostrar mensaje de error al usuario.
- **Test manual:** API caída → el portal muestra error, no pantalla vacía.

### F3.5 — `<meta name="viewport">` ausente en `portal/index.html`

### F3.6 — `pgrep -f node` puede matchearse a sí mismo

Usar `[n]ode` o una ruta más específica en los healthchecks.

---

## F4 — Docs que dicen la verdad

- **README:** unificar CIFRAS. Hoy mezcla 116/11 (nuevo) con 4 de 141, 121 productos, 23 pruebas.
  Todas las referencias deben salir de una medición única al final de F1.
- **README:** la sección "Por qué no se corrigió" sobre `part_number` debe **reescribirse**: medimos
  que solo 1% de los productos trae SKU, así que la llave de SoloTodo **no es replicable** sin su
  catálogo curado. Eso no es una deuda pendiente: es un límite del enfoque, y hay que decirlo así.
- **`.onyx/CONTEXT.md`:** ya corregido en D-001. Añadir D-020+ con F1–F3.
- **`SPEC-001.md`:** si sigue diciendo que Paris necesita navegador, corregirlo o marcarlo obsoleto.
- **`.engram/config.json`:** commitear el archivo (hoy está en el working tree).

---

## F5 — Cierre

1. Tests: `go test` + `vitest` + `tsc` + `go vet` + build de portal y api.
2. `docker compose down -v && up -d` → 7/7 healthy.
3. Medir cruces reales y **verificar uno por uno** que no hay fusiones falsas.
4. README con las cifras finales.
5. Commit por fase con `.onyx` actualizado. Push `develop`. PR a `main`. **Mergear.**
6. Guardar en Engram (`engram save`, proyecto `chilecompara`).

---

## Orden y dependencias

```
F0 (main)  ──> F1 (identidad) ──> F2 (color) ──> F3 (datos) ──> F4 (docs) ──> F5 (cierre)
```

F0 primero porque el repo público está mintiendo ahora mismo.
F1 antes que F2 porque la identidad es la base de todo lo demás.

## Lo que NO se hará, y por qué

- **No** migrar a `part_number`: medido, solo 3 de 160 nombres traen SKU. Requiere el catálogo
  curado de SoloTodo, que es su activo, no un dato scrapeable.
- **No** inventar cruces para subir el número. Bajar de 11 a 6 con la razón escrita vale más.
- **No** copiar features de SoloTodo que el desafío no pide (usuarios, favoritos, historial de
  precios completo, ratings de tienda).
