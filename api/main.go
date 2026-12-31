// rol: sirve los productos unificados como JSON y expone /health.
// En esta fase el endpoint devuelve una lista vacia: el unifier empieza a
// escribir en la Fase 5. La forma del JSON es el contrato y no cambia.

package main

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"os"
	"os/signal"
	"sort"
	"strings"
	"syscall"
	"time"

	"github.com/redis/go-redis/v9"
)

// Producto es un producto canonico con el precio de cada retailer.
// ColorOferta es una variante de color concreta de un canonico.
type ColorOferta struct {
	Color  string `json:"color"`
	Precio int64  `json:"precio"`
	URL    string `json:"url"`
}

type Producto struct {
	ID      string           `json:"id"`
	Nombre  string           `json:"name"`
	Marca   string           `json:"brand"`
	Precios map[string]int64 `json:"prices"`
	// Colores declara las variantes del mismo modelo, agrupadas por tienda.
	Colores map[string][]ColorOferta `json:"colores,omitempty"`
	// Ofertas es cuantas ofertas concretas sostienen este canonico.
	Ofertas   int               `json:"ofertas"`
	URLs      map[string]string `json:"urls"`
	MasBarato int64             `json:"cheapest"`
	Confianza float64           `json:"confidence"`
}

// Canonic guarda la forma que escribe el unifier en el hash `canonicos`.
type Canonic struct {
	Clave   string `json:"clave"`
	Nombre  string `json:"nombre"`
	Marca   string `json:"marca"`
	Ofertas []struct {
		Retailer string `json:"retailer"`
		Precio   int64  `json:"precio"`
		URL      string `json:"url"`
		// Color llega del unifier. Sin este campo el JSON lo descartaba en
		// silencio y el portal no podia distinguir variantes del mismo modelo.
		Color string `json:"color"`
	} `json:"ofertas"`
	MasBarato int64 `json:"masBarato"`
}

// aProducto traduce la forma del unifier a la del contrato publico.
//
// `confidence` no es un numero inventado: es cuantas tiendas confirman el
// producto sobre el total. Un producto en las 3 tiendas vale 1.0; uno en una
// sola vale 0.33. Es la unica medida de confianza que los datos sostienen.
func aProducto(c Canonic) Producto {
	// Un retailer puede tener VARIAS ofertas del mismo modelo (una por color).
	// El mapa por retailer conserva la mas barata de cada tienda, y colores
	// expone el resto para no perder el dato. Medido: Falabella lista el mismo
	// equipo hasta 4 veces y antes solo sobrevivia la ultima leida.
	precios := make(map[string]int64, len(c.Ofertas))
	urls := make(map[string]string, len(c.Ofertas))
	colores := make(map[string][]ColorOferta)
	for _, o := range c.Ofertas {
		anterior, yaHay := precios[o.Retailer]
		if !yaHay || o.Precio < anterior {
			precios[o.Retailer] = o.Precio
			urls[o.Retailer] = o.URL
		}
		if o.Color != "" {
			colores[o.Retailer] = append(colores[o.Retailer], ColorOferta{Color: o.Color, Precio: o.Precio, URL: o.URL})
		}
	}
	confianza := 0.0
	if len(c.Ofertas) > 0 {
		confianza = float64(len(c.Ofertas)) / 3.0
	}

	return Producto{
		ID:        c.Clave,
		Nombre:    c.Nombre,
		Marca:     c.Marca,
		Precios:   precios,
		URLs:      urls,
		MasBarato: c.MasBarato,
		Confianza: math.Round(confianza*100) / 100,
		Ofertas:   len(c.Ofertas),
		Colores:   colores,
	}
}

func logJSON(msg string, extra map[string]any) {
	campos := `"ts":"` + time.Now().UTC().Format(time.RFC3339) + `","servicio":"api","msg":"` + msg + `"`
	for k, v := range extra {
		campos += fmt.Sprintf(`,"%s":%q`, k, fmt.Sprint(v))
	}
	fmt.Println("{" + campos + "}")
}

func main() {
	puerto := os.Getenv("PORT")
	if puerto == "" {
		puerto = "8080"
	}
	url := os.Getenv("REDIS_URL")
	if url == "" {
		url = "redis://localhost:6379"
	}

	opts, err := redis.ParseURL(url)
	if err != nil {
		logJSON("redis_url_invalida", map[string]any{"error": err.Error()})
		os.Exit(1)
	}
	rdb := redis.NewClient(opts)

	mux := http.NewServeMux()

	mux.HandleFunc("/health", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]string{"status": "ok"})
	})

	// El contrato es un array de productos, pero el unifier escribe en un HASH
	// (clave -> json), no en una clave string. Se recorre el hash y se traduce.
	mux.HandleFunc("/api/products", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		ctx, cancelar := context.WithTimeout(r.Context(), 3*time.Second)
		defer cancelar()

		productos := []Producto{}

		// Si Redis no responde se responde 503. Antes se devolvia 200 con una
		// lista vacia, que es peor: el cliente no distingue "no hay productos"
		// de "el backend esta caido" y el fallo pasa inadvertido.
		if err := rdb.Ping(ctx).Err(); err != nil {
			logJSON("redis_caido", map[string]any{"error": err.Error()})
			w.WriteHeader(http.StatusServiceUnavailable)
			_ = json.NewEncoder(w).Encode(map[string]string{"error": "redis no disponible"})
			return
		}

		plano, err := rdb.HGetAll(ctx, "canonicos").Result()
		if err != nil {
			logJSON("lectura_fallida", map[string]any{"error": err.Error()})
			w.WriteHeader(http.StatusServiceUnavailable)
			_ = json.NewEncoder(w).Encode(map[string]string{"error": "no se pudo leer el catalogo"})
			return
		}

		for _, cuerpo := range plano {
			var c Canonic
			if err := json.Unmarshal([]byte(cuerpo), &c); err != nil {
				continue // una entrada corrupta no tumba el resto
			}
			productos = append(productos, aProducto(c))
		}

		// orden estable por precio ascendente: el mas barato primero
		sort.Slice(productos, func(i, j int) bool {
			return productos[i].MasBarato < productos[j].MasBarato
		})

		_ = json.NewEncoder(w).Encode(productos)
	})

	// Un producto por clave, para la ficha del portal.
	mux.HandleFunc("/api/products/", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		clave := strings.TrimPrefix(r.URL.Path, "/api/products/")
		if clave == "" {
			http.NotFound(w, r)
			return
		}

		ctx, cancelar := context.WithTimeout(r.Context(), 3*time.Second)
		defer cancelar()

		cuerpo, err := rdb.HGet(ctx, "canonicos", clave).Result()
		if err != nil {
			http.NotFound(w, r)
			return
		}
		var c Canonic
		if err := json.Unmarshal([]byte(cuerpo), &c); err != nil {
			http.Error(w, `{"error":"entrada corrupta"}`, http.StatusInternalServerError)
			return
		}
		_ = json.NewEncoder(w).Encode(aProducto(c))
	})

	srv := &http.Server{
		Addr:              ":" + puerto,
		Handler:           mux,
		ReadHeaderTimeout: 5 * time.Second,
	}

	go func() {
		logJSON("escuchando", map[string]any{"puerto": puerto})
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			logJSON("servidor_caido", map[string]any{"error": err.Error()})
		}
	}()

	salir := make(chan os.Signal, 1)
	signal.Notify(salir, syscall.SIGINT, syscall.SIGTERM)
	<-salir

	ctx, cancelar := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancelar()
	_ = srv.Shutdown(ctx)
	logJSON("deteniendo", nil)
}
