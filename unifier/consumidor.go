// rol: consume el stream de productos crudos y agrupa por clave canonica.
//
// Un consumer group por retailer no sirve aca: los tres escriben al MISMO
// stream, así que hay un solo group y cada entrada se lee una vez.
//
// La lectura es por bloques con BLOCK, no por polling con sleep: el sleep
// gasta CPU y ademas agrega latencia fija al procesamiento.
package main

import (
	"context"
	"strconv"
	"time"

	"github.com/redis/go-redis/v9"
)

const (
	streamCrudo   = "productos:crudo"
	streamCanon   = "productos:canonicos"
	grupoDefault  = "unifier"
	// El stream de canonicos no puede crecer sin tope: cada republicacion anade
	// una entrada y Redis terminaria comiendo memoria del host.
	topeCanon = 5000
	bloqueoLectMs = 5000
	loteLectura   = 50
)

// Crudo es un hallazgo tal como lo publico un scraper.
type Crudo struct {
	Retailer    string
	Nombre      string
	Marca       string
	Precio      int64
	PrecioLista int64
	URL         string
}

// Oferta es el precio de un retailer para un producto canonico.
type Oferta struct {
	Retailer string `json:"retailer"`
	Precio   int64  `json:"precio"`
	URL      string `json:"url"`
	// Color distingue variantes del MISMO modelo. SoloTodo lo guarda como
	// lista de variantes dentro de una sola ficha, no como producto aparte.
	// Nosotros lo exponemos por oferta para no perder el dato al agrupar.
	Color string `json:"color,omitempty"`
}

// Canonico es un producto unificado entre tiendas.
type Canonico struct {
	Clave     string   `json:"clave"`
	Nombre    string   `json:"nombre"`
	Marca     string   `json:"marca"`
	Ofertas   []Oferta `json:"ofertas"`
	MasBarato int64    `json:"masBarato"`
}

// asegurarGrupo crea el consumer group si no existe. BUSYGROUP no es error:
// significa que otro proceso ya lo creo, que es el caso normal al reiniciar.
func asegurarGrupo(ctx context.Context, rdb *redis.Client, grupo string) error {
	err := rdb.XGroupCreateMkStream(ctx, streamCrudo, grupo, "0").Err()
	if err != nil && err.Error() != "BUSYGROUP Consumer Group name already exists" {
		return err
	}
	return nil
}

// leerLote trae hasta n entradas nuevas, esperando BLOCK si no hay.
func leerLote(ctx context.Context, rdb *redis.Client, grupo, consumidor string) ([]redis.XMessage, error) {
	res, err := rdb.XReadGroup(ctx, &redis.XReadGroupArgs{
		Group:    grupo,
		Consumer: consumidor,
		Streams:  []string{streamCrudo, ">"},
		Count:    loteLectura,
		Block:    bloqueoLectMs * time.Millisecond,
	}).Result()

	if err == redis.Nil {
		return nil, nil // sin novedades: no es error
	}
	if err != nil {
		return nil, err
	}
	if len(res) == 0 {
		return nil, nil
	}
	return res[0].Messages, nil
}

// aCrudo convierte una entrada del stream en la estructura tipada.
// Un precio ilegible se vuelve 0, que el unificador descarta despues.
func aCrudo(m redis.XMessage) Crudo {
	txt := func(k string) string {
		if v, ok := m.Values[k]; ok {
			if s, ok := v.(string); ok {
				return s
			}
		}
		return ""
	}
	num := func(k string) int64 {
		n, err := strconv.ParseInt(txt(k), 10, 64)
		if err != nil {
			return 0
		}
		return n
	}
	return Crudo{
		Retailer:    txt("retailer"),
		Nombre:      txt("nombre"),
		Marca:       txt("marca"),
		Precio:      num("precio"),
		PrecioLista: num("precioLista"),
		URL:         txt("url"),
	}
}
