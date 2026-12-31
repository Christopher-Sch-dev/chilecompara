package main

import "testing"

// El almacenamiento es una MAGNITUD, no una generacion. Medido: sin esta guarda,
// separarGeneracion("512gb") devolvia "512gb" y HONOR 200, 400 y 600 con 512GB
// producian todos la misma clave honor||512gb||512gb.
func TestAlmacenamientoNoEsGeneracion(t *testing.T) {
	for _, tok := range []string{"512gb", "256gb", "128gb", "1tb", "64gb"} {
		if gen, _, ok := separarGeneracion(tok); ok {
			t.Errorf("separarGeneracion(%q) acepto una magnitud como generacion: %q", tok, gen)
		}
	}
	// y los modelos reales siguen pasando
	for _, tok := range []string{"s24", "a56", "14", "16e", "600e"} {
		if _, _, ok := separarGeneracion(tok); !ok {
			t.Errorf("separarGeneracion(%q) deberia ser generacion valida", tok)
		}
	}
}

func TestModelosDeTresDigitosNoColisionan(t *testing.T) {
	a := ClaveCanonica("HONOR 200 512GB")
	b := ClaveCanonica("HONOR 400 512GB")
	c := ClaveCanonica("HONOR 600 512GB")

	if a == "" || b == "" || c == "" {
		t.Fatalf("los modelos de 3 digitos no deben descartarse: %q %q %q", a, b, c)
	}
	if a == b || b == c || a == c {
		t.Fatalf("modelos distintos con la misma clave: %q %q %q", a, b, c)
	}
}

// Un año no es una generacion.
func TestAnioNoEsGeneracion(t *testing.T) {
	if gen, _, ok := separarGeneracion("2020"); ok {
		t.Errorf("2020 parecia año y se acepto como generacion: %q", gen)
	}
}
