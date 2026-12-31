package main

import "testing"

// Camino real: Agregar() cuatro colores del mismo equipo. Deben quedar las
// cuatro ofertas, cada una con su color, y sin deduplicar por retailer.
func TestAgregarConservaTodosLosColores(t *testing.T) {
	a := NuevoAgrupador()
	colores := []string{"Negro", "Morado", "Blanco", "Verde"}
	for i, color := range colores {
		c := Crudo{
			Retailer: "falabella",
			Nombre:   "Samsung Galaxy S23 Ultra 256GB " + color,
			Precio:   int64(500000 + i*1000),
			URL:      "https://falabella.cl/p/" + color,
		}
		if !a.Agregar(c) {
			t.Fatalf("no se pudo agregar %q", c.Nombre)
		}
	}

	res := a.Resultado()
	if len(res) != 1 {
		t.Fatalf("los cuatro colores deben ser UN canonico, hay %d", len(res))
	}
	if n := len(res[0].Ofertas); n != 4 {
		t.Errorf("se perdieron ofertas: hay %d, esperaba 4", n)
	}
	// el color tiene que sobrevivir hasta la oferta
	vistos := map[string]bool{}
	for _, o := range res[0].Ofertas {
		if o.Color == "" {
			t.Errorf("oferta sin color: %+v", o)
		}
		vistos[o.Color] = true
	}
	if len(vistos) != 4 {
		t.Errorf("se esperaban 4 colores distintos, hay %d: %v", len(vistos), vistos)
	}
}

// La MISMA url dos veces si es duplicado real y no debe duplicarse.
func TestMismaUrlNoDuplica(t *testing.T) {
	a := NuevoAgrupador()
	c := Crudo{Retailer: "falabella", Nombre: "Samsung Galaxy S23 Ultra 256GB Negro",
		Precio: 500000, URL: "https://falabella.cl/p/x"}
	a.Agregar(c)
	a.Agregar(c)
	if n := len(a.Resultado()[0].Ofertas); n != 1 {
		t.Errorf("la misma url se duplico: %d ofertas", n)
	}
}
