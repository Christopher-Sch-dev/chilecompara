package main

import "testing"

// Una marca sin generacion no identifica un equipo: descartar la clave evita
// que todo lo que la extraccion no entendio caiga en un mismo balde.
func TestMarcaSinGeneracionNoAgrupa(t *testing.T) {
	for _, nombre := range []string{"producto generico", "celular", "Samsung", "smartphone varios"} {
		if k := ClaveCanonica(nombre); k != "" {
			t.Errorf("%q no tiene generacion y genero clave %q", nombre, k)
		}
	}
}

// "+" distingue modelos: S26+ no es S26. Pero en "4+64 GB" es capacidad.
func TestMasDistingueVariante(t *testing.T) {
	mas := ClaveCanonica("Samsung Galaxy S26+ 256GB")
	base := ClaveCanonica("Samsung Galaxy S26 256GB")
	if mas == base {
		t.Fatalf("S26+ y S26 dieron la misma clave: %q", mas)
	}
	// capacidad, no variante: 4+64 no puede generar sufijo plus
	cap1 := ClaveCanonica("Xiaomi Redmi A7 4+64 GB")
	cap2 := ClaveCanonica("Xiaomi Redmi A7 64GB")
	if cap1 != cap2 {
		t.Errorf("4+64 GB es capacidad y no debe separar:\n  %q\n  %q", cap1, cap2)
	}
}
