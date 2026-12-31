# rol: imagen del scraper de Ripley (TS + fetch nativo, sin navegador).
#
# Contexto de build: la RAIZ del repo. pnpm necesita pnpm-workspace.yaml y el
# lockfile en el contexto; con context=scrapers/ no los veia y el build fallaba.
#
# Patron oficial de pnpm para monorepos: pnpm deploy --filter --prod copia solo
# lo que ese paquete necesita, en vez de copiar el workspace entero.

# --- base: pnpm standalone, sin Node atado a la imagen base
FROM ghcr.io/pnpm/pnpm:12 AS base
RUN pnpm runtime set node 26 -g
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH

# --- build: instala con cache mount y despliega solo ripley
FROM base AS build
WORKDIR /src
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY scrapers/shared/package.json ./scrapers/shared/
COPY scrapers/falabella/package.json ./scrapers/falabella/
RUN --mount=type=cache,id=pnpm-store,target=/var/cache/pnpm \
    pnpm install --store-dir /var/cache/pnpm --frozen-lockfile --filter @chilecompara/falabella...
COPY scrapers/shared ./scrapers/shared
COPY scrapers/falabella ./scrapers/falabella
# shared se compila a JS: Node no puede stripear tipos bajo node_modules
RUN pnpm --filter @chilecompara/shared build
RUN pnpm deploy --filter @chilecompara/falabella --prod --legacy /out

# --- runtime: alpine, porque el curl importa
#
# Ripley responde 403 a curl 8.14 (el de Debian 13) y 200 con 8.24, en la misma
# red y con la misma URL. Alpine trae 8.24 sin repos extra. Medido, no supuesto.
# La etapa base es Debian, asi que el runtime arranca de alpine y copia el Node
# que ya fijo `pnpm runtime set node 26`.
FROM alpine:3 AS runtime
RUN apk add --no-cache curl nodejs \
 && adduser -S -u 10001 app
WORKDIR /app
COPY --from=build --chown=10001:10001 /out ./
USER 10001
ENV NODE_ENV=production
CMD ["node", "--experimental-strip-types", "src/main.ts"]
