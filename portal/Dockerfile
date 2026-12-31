# rol: compila el portal con Vite y lo sirve con nginx.
# Contexto de build: la RAIZ del repo (pnpm necesita el workspace y el lockfile).

FROM ghcr.io/pnpm/pnpm:12 AS build
RUN pnpm runtime set node 26 -g
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
WORKDIR /src

COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY portal/package.json ./portal/
RUN --mount=type=cache,id=pnpm-store,target=/var/cache/pnpm \
    pnpm install --store-dir /var/cache/pnpm --frozen-lockfile --filter @chilecompara/portal

COPY portal ./portal
WORKDIR /src/portal
RUN pnpm exec vite build

# nginx sirve solo estaticos: no necesita Node en runtime
FROM nginx:1.29-alpine AS runtime
COPY --from=build /src/portal/dist /usr/share/nginx/html
COPY portal/nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
