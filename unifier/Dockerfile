# rol: compila el unifier en Go y produce una imagen minima
# Multi-stage: el binario estatico pasa a alpine, sin toolchain en runtime.

FROM golang:1.27-alpine AS build
WORKDIR /src

# dependencias primero: la capa se cachea mientras go.mod no cambie
COPY unifier/go.mod unifier/go.sum ./
RUN go mod download

COPY unifier/ ./
# CGO_ENABLED=0 -> binario estatico, sin dependencias de libc
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/unifier .

FROM alpine:3.22
RUN apk add --no-cache ca-certificates && adduser -D -u 10001 app
WORKDIR /app
COPY --from=build /out/unifier /app/unifier
USER app
ENTRYPOINT ["/app/unifier"]
