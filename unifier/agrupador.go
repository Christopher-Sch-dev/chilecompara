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

	if g.vistos[c.Retailer] {
		return true // ya hay oferta de esta tienda para este producto
	}
	g.vistos[c.Retailer] = true
	g.Ofertas = append(g.Ofertas, Oferta{Retailer: c.Retailer, Precio: c.Precio, URL: c.URL})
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
func publicarCanonicos(ctx context.Context, rdb *redis.Client, lista []Canonico) (int, error) {
	publicados := 0

	for _, c := range lista {
		cuerpo, err := json.Marshal(c)
		if err != nil {
			continue
		}

		if err := rdb.HSet(ctx, "canonicos", c.Clave, string(cuerpo)).Err(); err != nil {
			return publicados, err
		}

		if err := rdb.XAdd(ctx, &redis.XAddArgs{
			Stream: streamCanon,
			Values: map[string]any{"clave": c.Clave, "json": string(cuerpo)},
		}).Err(); err != nil {
			return publicados, err
		}
		publicados++
	}

	return publicados, nil
}
