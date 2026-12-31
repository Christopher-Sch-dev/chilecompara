// rol: prueba el algoritmo de clave canonica contra nombres REALES de los 3 retailers.
// Los positivos deben colapsar; los negativos son los gemelos adversariales que
// fallan si el algoritmo se vuelve demasiado laxo.

package main

import "testing"

func TestNormalizar(t *testing.T) {
	got := normalizar("IPHONE 16 128GB")
	if len(got) != 3 || got[0] != "iphone" || got[1] != "16" || got[2] != "128gb" {
		t.Fatalf("normalizar devolvio %v", got)
	}
}

func TestNormalizarPegaUnidadSeparada(t *testing.T) {
	got := normalizar("iPhone 16 128 GB")
	if !contiene(got, "128gb") {
		t.Fatalf("128 GB deberia pegarse a 128gb, devolvio %v", got)
	}
}

func TestExtraerCamposRipley(t *testing.T) {
	c := ExtraerCampos("IPHONE 16 128GB 48MP 6.1”")
	if c.Marca != "apple" || c.Linea != "iphone" || c.Generacion != "16" || c.Almacenamiento != "128gb" {
		t.Fatalf("campos incorrectos: %+v", c)
	}
}

func TestExtraerCamposParisSlug(t *testing.T) {
	// el slug parte "6.1" en "6" y "1": los campos deben salir igual
	c := ExtraerCampos("iphone-16-128gb-48mp-6-1")
	if c.Generacion != "16" || c.Almacenamiento != "128gb" {
		t.Fatalf("campos incorrectos: %+v", c)
	}
}

func TestMarcaInferidaDesdeLinea(t *testing.T) {
	c := ExtraerCampos("iPhone 16 128GB")
	if c.Marca != "apple" {
		t.Fatalf("la marca deberia inferirse como apple, fue %q", c.Marca)
	}
}

func TestGeneracionPegadaASufijo(t *testing.T) {
	// Paris vende "iPhone 16e" Y "iPhone 16": son modelos distintos
	c := ExtraerCampos(`iPhone 16e 128GB 6.1" Negro Liberado`)
	// La generacion conserva la letra de serie: "16e" da generacion "16e".
	if c.Generacion != "16e" {
		t.Fatalf("generacion deberia ser 16e, fue %q", c.Generacion)
	}
}

func TestSufijosAcumulados(t *testing.T) {
	c := ExtraerCampos("iPhone 18 Pro Max 256GB Burdeo Liberado")
	if c.Generacion != "18" {
		t.Fatalf("generacion deberia ser 18, fue %q", c.Generacion)
	}
	if len(c.Sufijos) != 2 || c.Sufijos[0] != "max" || c.Sufijos[1] != "pro" {
		t.Fatalf("sufijos deberian ser [max pro], fueron %v", c.Sufijos)
	}
}

func TestPositivosColapsan(t *testing.T) {
	referencia := ClaveCanonica("iPhone 16 128GB")
	casos := map[string]string{
		"Ripley":             "IPHONE 16 128GB 48MP 6.1”",
		"Paris":              "iphone-16-128gb-48mp-6-1",
		"Falabella":          "iPhone 16 128GB",
		"stopwords":          "iPhone 16 128GB NUEVO SELLADO",
		"128 GB separado":    "APPLE IPHONE 16 128 GB NEGRO LIBERADO",
		"marca explicita":    "apple iphone 16 128gb",
		"todo en mayusculas": "IPHONE 16 128GB",
	}
	for etiqueta, nombre := range casos {
		if got := ClaveCanonica(nombre); got != referencia {
			t.Errorf("%s: %q dio %q, se esperaba %q", etiqueta, nombre, got, referencia)
		}
	}
}

func TestNegativosSeSepararan(t *testing.T) {
	casos := []struct{ etiqueta, a, b string }{
		{"almacenamiento", "iPhone 16 128GB", "iPhone 16 256GB"},
		{"marca y linea", "iPhone 16", "Galaxy S24"},
		{"generacion", "iPhone 16 128GB", "iPhone 17 128GB"},
		{"sufijo pro", "iPhone 16 Pro", "iPhone 16"},
		{"sufijo ultra", "Galaxy S24", "Galaxy S24 Ultra"},
		{"sufijo e real", "iPhone 16e 128GB", "iPhone 16 128GB"},
		{"linea note", "Xiaomi Redmi Note 13", "Xiaomi Redmi Note 14"},
	}
	for _, c := range casos {
		if ClaveCanonica(c.a) == ClaveCanonica(c.b) {
			t.Errorf("%s: %q y %q NO deberian colapsar", c.etiqueta, c.a, c.b)
		}
	}
}

func TestProductoNuncaVisto(t *testing.T) {
	clave := ClaveCanonica("Pixel 99 Ultra 1TB")
	for _, esperado := range []string{"google", "pixel", "ultra", "1tb"} {
		if !contains(clave, esperado) {
			t.Errorf("la clave %q deberia contener %q", clave, esperado)
		}
	}
}

func contains(s, sub string) bool {
	for i := 0; i+len(sub) <= len(s); i++ {
		if s[i:i+len(sub)] == sub {
			return true
		}
	}
	return false
}

func TestSinMarcaNiLinea(t *testing.T) {
	// Contrato nuevo: sin marca ni generacion no se identifica un modelo y la
	// clave es "" para que el llamador lo descarte. Antes daba "||||", que pasa
	// la guarda `clave == ""` y hacia colisionar todo lo no reconocido.
	if got := ClaveCanonica("producto generico"); got != "" {
		t.Fatalf("deberia descartarse con clave vacia, fue %q", got)
	}
}
