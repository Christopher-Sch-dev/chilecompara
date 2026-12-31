# PLAN — Cierre de deuda técnica y corrección del unificador

> Repo: `chilecompara` · rama `develop` (gitflow: commits SOLO en develop → PR a main).
> Origen: auditoría propia (código leído y ejecutado) + auditoría externa (Gemini) validada 1:1.
> Regla de oro: **cada afirmación se verifica ejecutando antes de aceptarla.**

## Alcance

Solo lo que la rúbrica exige y lo que rompe la veracidad del cruce. Nada de features nuevas
deliberadas (búsqueda, filtros, historial de precios quedan FUERA: no los pide la rúbrica).

## Hechos verificados (no inferidos)

| # | Hallazgo | Cómo se verificó | Estado |
|---|---|---|---|
| H1 | `Agrupador` se crea por lote de 50 y `HSET` sobrescribe → ofertas de tiendas distintas se pisan | 206 mensajes ÷ 50 = 5 lotes; `canonico.go:348` + `agrupador.go:107` | **CIERTO** |
| H2 | `S24` y `A24` colisionan | `go test`: ambos → `samsung\|galaxy\|24\|\|256gb` | **CIERTO** |
| H3 | Bucket basura es `"||||"`, no `""`; la guarda nunca dispara | `go test`: `ClaveCanonica("producto generico")` = `"||||"` | **CIERTO** |
| H4 | `e-SIM`/`USB-C` contaminan sufijos | `go test`: clave = `samsung\|galaxy\|24\|c-e\|256gb` | **CIERTO** |
| H5 | Canonico degenerado al 29%: sin línea conocida no se extrae generación | `HONOR 600` y `HONOR 600E` → misma clave `honor\|\|\|\|512gb`; 41/141 degenerados | **CIERTO (hallazgo propio, Gemini no lo vio)** |
| H6 | `XACK` se ejecuta aunque `publicarCanonicos` falle | `canonico.go:354-372` | **CIERTO** |
| H7 | Filtro de reacondicionados solo en Falabella | `filtros.ts`: `USADO_FALABELLA` solo dentro de `esCelularFalabella` | **CIERTO** |
| H8 | `falabella` con Chromium limitado a 256m; `paris` sin Chromium con 1536m | `docker stats`: falabella 76/256, paris 26/1536 | **CIERTO** |
| H9 | Healthchecks de scrapers son `process.exit(0)` | `docker-compose.yml` | **CIERTO** |
| H10 | `XADD` a `productos:canonicos` sin MAXLEN | `agrupador.go:111` | **CIERTO** |
| H11 | Precios congelados: dedup por URL sin comparar precio | `streams.ts:68-78` | **CIERTO** |
| H12 | `canonico.go` 379 líneas (rompe RNF-1 ≤200) | `wc -l` | **CIERTO** |

### Refutado (Gemini se equivocó)

| Afirmación | Por qué es falsa |
|---|---|
| "El repo se contradice sobre qué retailer usa navegador" | Medido: Falabella 403 con curl → 200 con Chromium; Paris sirve JSON-LD estático. README, código y Dockerfile dicen **Falabella** de forma consistente. `.onyx/CONTEXT.md` y `SPEC-001` son registros históricos de versiones refutadas, no contradicción vigente. |

## Fases

### F1 — Identidad canónica (el corazón del cruce)

- **F1.1** Conservar la letra de serie: `s24` ≠ `a24`. Hoy se descarta el prefijo.
- **F1.2** Extraer generación **sin depender de `lineas`**: si no hay línea conocida pero hay
  marca + número de modelo, usarlo. Ataca H5 (29% degenerado).
- **F1.3** Rechazar clave degenerada: si `Marca=="" && Generacion==""` → no agrupar. Ataca H3.
- **F1.4** Sacar `e, s, c, x, r, t` de `sufijos`: son letras sueltas, no sufijos de modelo. Ataca H4.
- **F1.5** Partir `canonico.go` (379 líneas) en `normalizacion.go` + `extraccion.go` + `canonico.go`
  ≤200 líneas cada uno. Ataca H12.

**Test de aceptación (Gherkin):**
```gherkin
Dado el par "Galaxy S24 256GB" y "Galaxy A24 256GB"
Cuando calculo su clave canónica
Entonces las claves son distintas

Dado "SMARTPHONE HONOR 600 512GB" y "SMARTPHONE HONOR 600E 512GB"
Cuando calculo sus claves
Entonces las claves son distintas

Dado "producto generico sin marca"
Cuando intento agruparlo
Entonces se descarta y no crea entrada

Dado "Samsung Galaxy S24 256GB e-SIM USB-C"
Cuando extraigo sufijos
Entonces la clave no contiene "c" ni "e" sueltos
```

### F2 — Agrupación sin pérdida entre lotes

- **F2.1** Un solo `Agrupador` para todo el proceso (vive en `bucleConsumo`, no por lote).
- **F2.2** Fusionar con lo existente en Redis antes de `HSET`: leer `HGET`, unir ofertas, escribir.
- **F2.3** `XACK` **solo si** `publicarCanonicos` no devolvió error. Ataca H6.
- **F2.4** `XADD` a `productos:canonicos` con `MAXLEN`. Ataca H10.

**Gherkin:**
```gherkin
Dado que Falabella publica un producto en el lote 1
Y Paris publica el mismo producto en el lote 2
Cuando el unificador procesa ambos lotes
Entonces el canónico final tiene las dos ofertas

Dado que la escritura en Redis falla
Cuando el unificador procesa el lote
Entonces NO hace XACK y el mensaje se reprocesa
```

### F3 — Filtro de condición simétrico

- **F3.1** Extraer `esUsado(nombre)` a `filtros.ts` como función compartida.
- **F3.2** Aplicarla en `esCelularFalabella`, `esCelularParis`, `esCelularRipley`. Ataca H7.

**Gherkin:**
```gherkin
Dado "Xiaomi Redmi Note 12 Openbox"
Cuando aplico el filtro de Paris
Entonces se descarta igual que en Falabella
```

### F4 — Infra y contrato de salud

- **F4.1** `falabella` mem_limit 1024m; `paris` 256m sin `PLAYWRIGHT_BROWSERS_PATH` ni `shm_size`. Ataca H8.
- **F4.2** Healthcheck real en los 3 scrapers: verificar que el proceso responde, no `exit 0`. Ataca H9.
- **F4.3** Corregir comentario "scraper de Ripley" en `paris/Dockerfile`.
- **F4.4** Quitar `UMBRAL_JACCARD` (variable muerta, no hay Jaccard en el código).

### F5 — Datos honestos

- **F5.1** Dedup que republique si cambió el precio: guardar hash de `retailer|url|precio` en vez de
  `retailer|url`. Ataca H11.
- **F5.2** `api/main.go`: `cheapest` como número, y Redis caído devuelve 503, no `200 []`.

### F6 — Cierre

- Tests verdes (shared + unifier + `tsc`), `go vet`, `gofmt`.
- Actualizar `.onyx/CONTEXT.md` con cada decisión.
- README: corregir la deuda declarada (varios puntos dejan de aplicar).
- Verificar end-to-end: `docker compose down && up`, cruces reales medidos.
- Commit por fase + `.onyx` juntos. PR a `main` al final.

## Orden y dependencias

```
F1 (identidad) ──> F2 (lotes) ──> F5.1 (dedup) ──> verificación e2e
F3, F4 independientes (pueden ir en cualquier momento)
F6 al final
```

## Criterio de éxito

- Cero claves degeneradas agrupando.
- Productos de tiendas distintas en lotes distintos **conservan** sus ofertas.
- `HONOR 600` ≠ `HONOR 600E`; `S24` ≠ `A24`.
- Todos los tests verdes, y los nuevos tests **fallan** si se revierte el fix.
- Cruces medidos post-fix, comparados contra los 4 de hoy.
