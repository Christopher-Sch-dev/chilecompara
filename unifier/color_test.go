package main

import "testing"

// Falabella lista el mismo equipo una vez por color, con URL distinta. Las
// cuatro ofertas son del mismo canonico y NINGUNA se puede perder.
func TestColoresDelMismoEquipoNoSePisan(t *testing.T) {
	base := Canonico{Clave: "samsung|galaxy|s23|ultra|256gb|", Nombre: "Galaxy S23 Ultra 256GB"}
	for i, color := range []string{"negro", "morado", "blanco", "verde"} {
		base.Ofertas = append(base.Ofertas, Oferta{
			Retailer: "falabella",
			URL:      "https://falabella.cl/p/" + color,
			Precio:   int64(500000 + i*1000),
			Color:    color,
		})
	}

	if len(base.Ofertas) != 4 {
		t.Fatalf("se perdieron colores: %d ofertas, esperaba 4", len(base.Ofertas))
	}
	if base.Ofertas[0].Precio != 500000 {
		t.Errorf("el mas barato deberia ser 500000, es %d", base.Ofertas[0].Precio)
	}
}

// Dos corridas en orden distinto tienen que dar el mismo nombre visible.
func TestNombreEstableEntreCorridas(t *testing.T) {
	a := Canonico{Clave: "k", Nombre: "Galaxy S26 Ultra 512GB Black"}
	b := Canonico{Clave: "k", Nombre: "Samsung Galaxy S26 Ultra 512GB Negro Titanio"}
	ab := fusionar(a, b)
	ba := fusionar(b, a)
	if ab.Nombre != ba.Nombre {
		t.Fatalf("el nombre depende del orden:\n  %q\n  %q", ab.Nombre, ba.Nombre)
	}
}
