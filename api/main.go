// rol: sirve los productos unificados como JSON y expone /health.
// En esta fase el endpoint devuelve una lista vacia: el unifier empieza a
// escribir en la Fase 5. La forma del JSON es el contrato y no cambia.

package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/redis/go-redis/v9"
)

// Producto es un producto canonico con el precio de cada retailer.
type Producto struct {
	ID        string           `json:"id"`
	Nombre    string           `json:"name"`
	Marca     string           `json:"brand"`
	Precios   map[string]int64 `json:"prices"`
	MasBarato string           `json:"cheapest"`
	Confianza float64          `json:"confidence"`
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

	// Contrato fijo: array de productos. Vacio hasta que el unifier escriba.
	mux.HandleFunc("/api/products", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		ctx, cancelar := context.WithTimeout(r.Context(), 3*time.Second)
		defer cancelar()

		productos := []Producto{}

		// Si Redis no responde se devuelve la lista vacia igual:
		// el portal no debe romperse porque el backend este arrancando.
		if err := rdb.Ping(ctx).Err(); err == nil {
			if datos, err := rdb.Get(ctx, "productos:canonicos").Bytes(); err == nil {
				_ = json.Unmarshal(datos, &productos)
			}
		}
		_ = json.NewEncoder(w).Encode(productos)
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
