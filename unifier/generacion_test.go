// rol: prueba que la generacion se lea del numero de modelo y no de la red movil.
//
// Los cuatro casos salen de datos reales del compose: nombres que la primera
// version del algoritmo unificaba mal.
package main

import "testing"

func TestGeneracionNoEsLaRedMovil(t *testing.T) {
	casos := []struct {
		nombre string
		gen    string
	}{
		// La generacion conserva la letra de serie ("s24" != "a24"), pero
		// NUNCA toma el "5g"/"4g", que es red movil y no generacion.
		{"Samsung Galaxy S24 FE 5G 256 GB Dual SIM", "s24"},
		{"Samsung Galaxy S20 FE 256GB - Reacondicionado", "s20"},
		{"Xiaomi POCO M6 PRO 4G 8GB+256GB Morado", "m6"},
		{"iPhone 16e 128GB", "16e"},
		{"Galaxy A56 5G 256GB", "a56"},
	}

	for _, c := range casos {
		campos := ExtraerCampos(c.nombre)
		if campos.Generacion != c.gen {
			t.Errorf("%q -> generacion %q, esperaba %q", c.nombre, campos.Generacion, c.gen)
		}
	}
}

func TestRedEsParteDeLaIdentidad(t *testing.T) {
	// SoloTodo trata la conectividad celular como campo propio de identidad y
	// le dedica un filtro ("Conectividad celular: 5G / 4G"). Medido: "A17 LTE"
	// y "A17 5G" se fusionaban, y son equipos distintos.
	a := ClaveCanonica("Samsung Galaxy A17 5G 256GB")
	b := ClaveCanonica("Samsung Galaxy A17 LTE 256GB")

	if a == b {
		t.Fatalf("5G y LTE son productos distintos y dieron la misma clave: %q", a)
	}
}

func TestMismaRedColapsa(t *testing.T) {
	// si ambos declaran la misma red, tiene que cruzar
	a := ClaveCanonica("Samsung Galaxy A17 5G 256GB")
	b := ClaveCanonica("SMARTPHONE SAMSUNG GALAXY A17 5G 256GB")

	if a != b {
		t.Fatalf("el mismo modelo con la misma red dio claves distintas:\n  %q\n  %q", a, b)
	}
}

func TestModelosDistintosNoColapsan(t *testing.T) {
	// S20 FE y S24 FE son productos distintos y no pueden unirse
	a := ClaveCanonica("Samsung Galaxy S20 FE 256GB")
	b := ClaveCanonica("Samsung Galaxy S24 FE 256GB")

	if a == b {
		t.Fatalf("S20 FE y S24 FE no son el mismo producto, ambas dieron %q", a)
	}
}
