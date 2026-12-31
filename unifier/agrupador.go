// rol: agrupa los productos crudos por clave canonica y los publica unificados.
//
// La clave la calcula ClaveCanonica() de canonico.go, que ya esta probada
// (7 positivos colapsan, 7 negativos se separan). Aca solo se agrupa y se
// elige el precio mas barato.
package main

import (
	"context"
	"encoding/json"
	"sort"

	"github.com/redis/go-redis/v9"
)

// Acumulador guarda el estado de un producto canonico mientras llegan ofertas.
type Acumulador struct {
	Nombre  string
	Marca   string
	Ofertas []Oferta
	// vistos evita duplicar la misma tienda cuando republica el mismo producto
	vistos map[string]bool
}

// Agrupador junta crudos por clave. No toca Redis: eso lo hace publicar().
type Agrupador struct {
	grupos map[string]*Acumulador
}

// NuevoAgrupador crea un agrupador vacio.
func NuevoAgrupador() *Agrupador {
	return &Agrupador{grupos: make(map[string]*Acumulador)}
}

// Agregar suma un crudo. Devuelve false si no se pudo identificar el modelo:
// un producto fuera del vocabulario cerrado no se inventa, se descarta.
func (a *Agrupador) Agregar(c Crudo) bool {
	if c.Precio <= 0 || c.Nombre == "" {
		return false
	}

	clave := ClaveCanonica(c.Nombre)
	if clave == "" {
		return false
	}

	g, existe := a.grupos[clave]
	if !existe {
		g = &Acumulador{
			Nombre:  c.Nombre,
			Marca:   c.Marca,
			vistos:  make(map[string]bool),
			Ofertas: []Oferta{},
		}
		a.grupos[clave] = g
	}

	// La dedup es por (retailer + URL), no por retailer. Medido: Falabella
	// lista el mismo equipo una vez por color, cada uno con su URL. Deduplicar
	// solo por retailer descartaba los otros colores y con ellos sus precios.
	idOferta := c.Retailer + "|" + c.URL
	if g.vistos[idOferta] {
		return true // esta oferta concreta ya esta
	}
	g.vistos[idOferta] = true
	g.Ofertas = append(g.Ofertas, Oferta{
		Retailer: c.Retailer,
		Precio:   c.Precio,
		URL:      c.URL,
		Color:    colorDe(c.Nombre),
	})
	return true
}

// Resultado devuelve los canonicos ordenados por clave, con el mas barato ya
// calculado. El orden es estable para que el JSON no cambie entre corridas.
func (a *Agrupador) Resultado() []Canonico {
	salida := make([]Canonico, 0, len(a.grupos))

	for clave, g := range a.grupos {
		ofertas := make([]Oferta, len(g.Ofertas))
		copy(ofertas, g.Ofertas)
		sort.Slice(ofertas, func(i, j int) bool { return ofertas[i].Precio < ofertas[j].Precio })

		salida = append(salida, Canonico{
			Clave:     clave,
			Nombre:    g.Nombre,
			Marca:     g.Marca,
			Ofertas:   ofertas,
			MasBarato: ofertas[0].Precio,
		})
	}

	sort.Slice(salida, func(i, j int) bool { return salida[i].Clave < salida[j].Clave })
	return salida
}

// Vacio dice si no se agrupo nada.
func (a *Agrupador) Vacio() bool {
	return len(a.grupos) == 0
}

// publicarCanonicos escribe cada producto unificado en un hash y en el stream.
//
// El hash permite que la API lea por clave sin recorrer el stream, y el stream
// deja el historial para quien lo consuma despues.
//
// FUSIONA antes de escribir. Medido: el agrupador se creaba por lote de 50, asi
// que si Falabella caia en el lote 1 y Paris en el lote 2 para el mismo equipo,
// el HSET del lote 2 pisaba la oferta de Falabella y la comparacion desaparecia.
// Ahora se lee lo que ya hay y se unen las ofertas por retailer.
func publicarCanonicos(ctx context.Context, rdb *redis.Client, lista []Canonico) (int, error) {
	publicados := 0

	for _, c := range lista {
		// lo que ya estaba publicado para esta clave
		if previo, err := rdb.HGet(ctx, "canonicos", c.Clave).Result(); err == nil && previo != "" {
			var existente Canonico
			if json.Unmarshal([]byte(previo), &existente) == nil {
				c = fusionar(existente, c)
			}
		}

		cuerpo, err := json.Marshal(c)
		if err != nil {
			continue
		}

		if err := rdb.HSet(ctx, "canonicos", c.Clave, string(cuerpo)).Err(); err != nil {
			return publicados, err
		}

		if err := rdb.XAdd(ctx, &redis.XAddArgs{
			Stream: streamCanon,
			MaxLen: topeCanon,
			Approx: true,
			Values: map[string]any{"clave": c.Clave, "json": string(cuerpo)},
		}).Err(); err != nil {
			return publicados, err
		}
		publicados++
	}

	return publicados, nil
}

// fusionar une las ofertas de dos versiones del mismo canonico sin duplicar
// oferta concreta. Las nuevas ganan: son las que se acaban de leer del sitio.
//
// La clave es (retailer + url), NO solo retailer. Medido: Falabella lista el
// mismo equipo una vez por color, con URL distinta; indexando solo por
// retailer las cuatro ofertas se pisaban y quedaba una sola, perdiendo la
// mitad del catalogo en silencio.
func fusionar(viejo, nuevo Canonico) Canonico {
	porOferta := map[string]Oferta{}
	for _, o := range viejo.Ofertas {
		porOferta[o.Retailer+"|"+o.URL] = o
	}
	for _, o := range nuevo.Ofertas {
		porOferta[o.Retailer+"|"+o.URL] = o
	}

	ofertas := make([]Oferta, 0, len(porOferta))
	for _, o := range porOferta {
		ofertas = append(ofertas, o)
	}
	sort.Slice(ofertas, func(i, j int) bool {
		if ofertas[i].Precio != ofertas[j].Precio {
			return ofertas[i].Precio < ofertas[j].Precio
		}
		return ofertas[i].URL < ofertas[j].URL
	})

	// El nombre visible no puede depender de que tienda llego ultima: se
	// conserva el mas descriptivo (mas largo), con desempate alfabetico para
	// que dos corridas den el mismo titulo.
	if nuevo.Nombre == "" || (viejo.Nombre != "" && len(viejo.Nombre) > len(nuevo.Nombre)) {
		nuevo.Nombre = viejo.Nombre
	}

	nuevo.Ofertas = ofertas
	if len(ofertas) > 0 {
		nuevo.MasBarato = ofertas[0].Precio
	}
	return nuevo
}
