# STACK VERIFICADO — ChileCompara

> Todo lo de este archivo fue **probado ejecutando**, no consultado en documentación.
> Fecha: 31 dic 2026.

## Herramientas instaladas y operativas

| Herramienta | Versión | Cómo se verificó |
|---|---|---|
| Node.js | 26.12.1 | `node --version` |
| pnpm | 12.26.0 | `pnpm --version` |
| Go | 1.27.4 | `go version` |
| Docker | 29.10.1 | `docker --version` |
| Docker Compose | 5.8.1 | `docker compose version --short` |
| TypeScript | 5.9.3 | `tsc --version` |
| Vitest | 5.1.2 | `vitest --version` **y** un test real ejecutado |
| Vite | 7.3.8 | `vite --version` |
| Stryker | 10.3.0 | `stryker run` → **2 mutantes, 2 muertos, score 100%** |
| fast-check | 4.11.1 | `require('fast-check/package.json').version` |
| tsx | 4.21.0 | `tsx --version` |
| ooze | v0.2.0 | `go test -tags=mutation` → **4 mutantes, 4 muertos, score 1.00** |
| Playwright (Node) | 1.65.3 | Chromium lanzado + **scrape real de Paris, 5 productos** |
| Playwright (Python) | 1.65.3 | Instancia separada, con Chromium 1255 |
| go-redis | v9.24.1 | `go build` del unifier y del api |

## Navegadores instalados

```
~/.cache/ms-playwright/
  chromium-1255              (Python, ya existía)
  chromium_headless_shell-1255
  chromium-1260              (Node, instalado hoy — 131.6 MiB)
  chromium_headless_shell-1260
  ffmpeg-1013
```

**Dos versiones conviven sin conflicto.** Python usa 1255, Node usa 1260. Cada uno resuelve la suya.

---

## Lo que NO funcionó, y por qué

### `go-mutesting` (zimmski) — descartado

**Instalado, pero crashea.** Depende de `golang.org/x/tools v0.0.0-20191018212557` (octubre 2019), incompatible con Go 1.27.

```
panic: ... golang.org/x/tools/go/packages.(*loader).loadRecursive
```

**Reemplazado por `ooze`**, que sí soporta Go 1.25+ y se integra como test nativo.

Se dejaba instalado en `~/go/bin/go-mutesting` sin usar. **Borrado el 31 dic 2026** (regla: nada instalado que no se use).

### `playwright-core` — insuficiente

`playwright-core` es solo la librería: **no trae el CLI que descarga navegadores**. `pnpm exec playwright install chromium` devolvía `rc=0` sin descargar nada.

**Corregido** cambiando a `playwright` completo.

### `pnpm` 12 y los build scripts

pnpm 12 **bloquea postinstall por defecto** (`ERR_PNPM_IGNORED_BUILDS`). `esbuild` lo necesita.

- El campo `pnpm.onlyBuiltDependencies` en `package.json` **ya no se lee** en pnpm 12.
- La clave correcta es **`allowBuilds`** en `pnpm-workspace.yaml`.
- Se generó con `pnpm approve-builds esbuild`.

```yaml
# pnpm-workspace.yaml
packages:
  - 'scrapers/*'
  - 'portal'

allowBuilds:
  esbuild: true
```

---

## Medición: Playwright Node vs Python en Paris

Ambos funcionan. **Node es más lento en esta máquina:**

| Runtime | Tiempo | Productos |
|---|---|---|
| Python (medido antes) | 3.492 ms | 23 links |
| **Node (medido hoy)** | **10.278 ms** | 5 links (`.slice(0,5)`) |

**Causa probable:** el navegador en Node es Chromium 1260 (build nuevo, primera ejecución sin caché de perfil). No se concluye cuál es mejor con una sola medición.

**Lo que sí importa:** Paris **funciona desde Node**, que es lo que el componente necesita (TypeScript obligatorio).

**Datos reales extraídos del scrape:**

| Producto | Precio |
|---|---|
| Apple iPhone 16 Plus 128GB Negro Reacondicionado | (31% dcto) |
| iPhone 18 Pro Max 256GB Burdeo Liberado | $1.599.990 |
| iPhone 16e 128GB 6.1" Negro Liberado | $549.990 |
| iPhone 16 128GB Ultramarino Liberado | $819.990 |
| Apple iPhone 18 Pro 256GB Plata Liberado | $1.439.990 |

**Observación para el unificador:** Paris nombra `iPhone 16e` y `iPhone 16` — **son modelos distintos**. El algoritmo v3 los separa porque `gen` = `16` en ambos pero el sufijo `e` no está en la lista. **Hay que agregar `e` a los sufijos.** Detectado con datos reales, no en el papel.

---

## Docker verificado (Fase 1)

| Elemento | Verificación real |
|---|---|
| Los 7 servicios | `docker compose ps` → **7/7 `healthy`** con un solo `up -d` |
| Redis AOF | `CONFIG GET appendonly` → `yes`; `appendfsync` → `everysec` |
| Persistencia RF-3 | `SET` → `restart redis` → dato presente → **`down` completo → `up`** → dato presente |
| Volumen | `docker volume ls` → `chilecompara-redis-data` sobrevive al `down` |
| Redis Streams | `XADD` → `XLEN 1` → `XRANGE` devuelve el campo. **redis 8.12.2** |
| Portal sirviendo | `curl :3000` → `200`, 219 B |
| Proxy del portal | `curl :3000/api/products` → `[]` (llega al api por `http://api:8080`) |
| Usuario de los scrapers | `id` dentro del contenedor → `uid=10001(app)`, **no root** |
| Imagen de paris | `v1.65.2-noble` confirmado contra la API de tags de mcr (v1.65.3 **no existe**) |

---

## Cómo correr cada cosa

```bash
# tests TypeScript
pnpm -C scrapers/shared exec vitest run

# mutación TypeScript (con límite de CPU para no saturar)
nice -n 19 pnpm -C scrapers/ripley exec stryker run

# tests Go
cd unifier && go test ./...

# mutación Go
cd unifier && nice -n 19 go test -tags=mutation

# build de todo
cd unifier && go build ./... && cd ../api && go build ./...
pnpm -r exec tsc
```

---

## Estructura del repo

```
chilecompara/
├── scrapers/
│   ├── shared/       # normalización común (TS)
│   ├── falabella/    # TS + fetch
│   ├── ripley/       # TS + fetch (sitemap → PDP)
│   └── paris/        # TS + Playwright
├── unifier/          # Go — blocking + matching
├── api/              # Go — HTTP
├── portal/           # TS + Vite
├── deploy/           # docker-compose
├── tests/e2e/        # Playwright
├── spec/             # SPEC-001.md
├── .onyx/            # capa del agente
└── referencias-auditorias/
```
