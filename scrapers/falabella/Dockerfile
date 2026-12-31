# rol: imagen del scraper de Falabella (curl para el listado + Chromium para la ficha).
#
# POR QUE LLEVA NAVEGADOR — requisito 1 del desafio ("al menos uno requiere
# renderizado de navegador"). Medido el 31 dic 2026 contra la ficha real:
#
#   curl 8.24 (alpine)  ->  HTTP 403 x3, 292 KB de challenge, 0 bloques ld+json
#   Chromium headless   ->  HTTP 200, <title>APPLE Apple iPhone 18 Pro Max</title>
#                           y ld+json con @type Product
#
# El LISTADO de Falabella si responde a curl, asi que se lee barato y solo las
# primeras N fichas se abren en el navegador para confirmar el precio.
#
# Se usa la imagen oficial de Playwright y NO el chromium de apt: el binario de
# Debian aborta con SIGTRAP (RC=133) dentro del contenedor incluso con
# --no-sandbox --disable-breakpad --disable-crash-reporter. Medido, no supuesto.
# La oficial pesa mas pero es la unica que arranca.

# --- base: pnpm + Chromium ya instalado y verificado por Playwright
FROM mcr.microsoft.com/playwright:v1.65.2-noble AS base
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
RUN npm install -g pnpm@12

WORKDIR /src
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY scrapers/shared/package.json ./scrapers/shared/
COPY scrapers/falabella/package.json ./scrapers/falabella/
RUN --mount=type=cache,id=pnpm-store,target=/var/cache/pnpm \
    pnpm install --store-dir /var/cache/pnpm --frozen-lockfile --filter @chilecompara/falabella...

COPY scrapers/shared ./scrapers/shared
COPY scrapers/falabella ./scrapers/falabella
# shared se compila a JS: Node no puede stripear tipos bajo node_modules
RUN pnpm --filter @chilecompara/shared build \
 && pnpm deploy --filter @chilecompara/falabella --prod --legacy /out

# --- runtime: misma base, sin las capas de compilacion
FROM mcr.microsoft.com/playwright:v1.65.2-noble AS runtime
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
ENV NODE_ENV=production

RUN apt-get update && apt-get install -y --no-install-recommends curl \
 && rm -rf /var/lib/apt/lists/* \
 && useradd -u 10001 -M -s /usr/sbin/nologin app \
 && mkdir -p /home/app/.cache /app \
 && chown -R 10001:10001 /home/app /app

WORKDIR /app
COPY --from=base --chown=10001:10001 /out ./

USER 10001
ENV HOME=/home/app

CMD ["node", "--experimental-strip-types", "src/main.ts"]
