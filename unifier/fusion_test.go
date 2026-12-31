package main

import "testing"

// Dos lotes distintos del mismo producto deben conservar las dos ofertas.
// Antes el segundo HSET pisaba al primero y la comparacion desaparecia.
func TestFusionEntreLotes(t *testing.T) {
	lote1 := NuevoAgrupador()
	lote1.Agregar(Crudo{Nombre: "Samsung Galaxy A56 256GB", Marca: "samsung", Retailer: "falabella", Precio: 529990})

	lote2 := NuevoAgrupador()
	lote2.Agregar(Crudo{Nombre: "Samsung Galaxy A56 256GB", Marca: "samsung", Retailer: "paris", Precio: 569990})

	c1 := lote1.Resultado()[0]
	c2 := lote2.Resultado()[0]
	if c1.Clave != c2.Clave {
		t.Fatalf("mismo producto, claves distintas: %q vs %q", c1.Clave, c2.Clave)
	}

	// lo que hace publicarCanonicos al encontrar una clave ya escrita
	unido := fusionar(c1, c2)
	if len(unido.Ofertas) != 2 {
		t.Fatalf("deberia tener 2 ofertas, tiene %d", len(unido.Ofertas))
	}
	if unido.MasBarato != 529990 {
		t.Fatalf("el mas barato deberia ser 529990, fue %d", unido.MasBarato)
	}
	// la oferta nueva de la misma tienda reemplaza a la vieja
	unido2 := fusionar(c1, c1)
	if len(unido2.Ofertas) != 1 {
		t.Fatalf("no debe duplicar la misma tienda, tiene %d", len(unido2.Ofertas))
	}
}
