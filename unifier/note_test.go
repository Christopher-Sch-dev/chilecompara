package main

import "testing"

// "Redmi Note 17" y "Redmi 17" son gamas distintas. Con "redmi" ganando sobre
// "note", tres tiendas fusionaban dos telefonos diferentes en un mismo cruce.
func TestRedmiNoteNoEsRedmi(t *testing.T) {
	note := ClaveCanonica("Celular Redmi Note 17 5G 128GB")
	base := ClaveCanonica("Xiaomi Redmi 17 5G 128GB")

	if note == base {
		t.Fatalf("Redmi Note y Redmi dieron la misma clave: %q", note)
	}
	if note == "" || base == "" {
		t.Fatalf("ninguna puede descartarse: %q %q", note, base)
	}
}

// La linea mas especifica tiene que conservar la marca inferida.
func TestLineaNoteConservaMarca(t *testing.T) {
	k := ClaveCanonica("Celular Redmi Note 17 5G 128GB")
	if len(k) < 6 || k[:6] != "xiaomi" {
		t.Errorf("perdio la marca: %q", k)
	}
}

// Y la misma Note en dos tiendas sigue cruzando.
func TestMismaNoteCruza(t *testing.T) {
	a := ClaveCanonica("Celular Redmi Note 17 5G 128GB")
	b := ClaveCanonica("SMARTPHONE XIAOMI REDMI NOTE 17 5G 128GB 6GB RAM 50MP 6.9\u201d")
	if a != b {
		t.Fatalf("la misma Redmi Note no cruzo:\n  %q\n  %q", a, b)
	}
}
