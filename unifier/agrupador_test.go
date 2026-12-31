// rol: prueba el agrupador con los tres retailers reales del desafio.
//
// Los nombres salen de lo que los scrapers extrajeron de verdad, no de
// ejemplos inventados: un test con nombres que el codigo nunca vera no prueba
// el codigo que corre.
package main

import "testing"

func crudo(retailer, nombre, marca string, precio int64) Crudo {
	return Crudo{
		Retailer: retailer,
		Nombre:   nombre,
		Marca:    marca,
		Precio:   precio,
		URL:      "https://" + retailer + ".test/p",
	}
}

func TestAgrupaElMismoModeloEntreTiendas(t *testing.T) {
	a := NuevoAgrupador()

	// el mismo S25 en las tres tiendas: nombres distintos, un solo producto
	a.Agregar(crudo("falabella", "SAMSUNG Galaxy S25 256GB", "SAMSUNG", 679990))
	a.Agregar(crudo("ripley", "SMARTPHONE SAMSUNG GALAXY S25 256GB", "SAMSUNG", 689990))
	a.Agregar(crudo("paris", "Samsung Galaxy S25 256GB Azul", "SAMSUNG", 699990))

	res := a.Resultado()
	if len(res) != 1 {
		t.Fatalf("esperaba 1 producto canonico, obtuve %d", len(res))
	}
	if len(res[0].Ofertas) != 3 {
		t.Fatalf("esperaba 3 ofertas, obtuve %d", len(res[0].Ofertas))
	}
	if res[0].MasBarato != 679990 {
		t.Fatalf("esperaba el mas barato 679990, obtuve %d", res[0].MasBarato)
	}
}

func TestSeparaModelosDistintos(t *testing.T) {
	a := NuevoAgrupador()

	// 16e y 16 son modelos distintos: el sufijo los separa
	a.Agregar(crudo("falabella", "iPhone 16e 128GB", "APPLE", 599990))
	a.Agregar(crudo("falabella", "iPhone 16 128GB", "APPLE", 699990))

	res := a.Resultado()
	if len(res) != 2 {
		t.Fatalf("16e y 16 son productos distintos, obtuve %d grupo(s)", len(res))
	}
}

func TestDescartaPrecioInvalido(t *testing.T) {
	a := NuevoAgrupador()

	if a.Agregar(crudo("falabella", "iPhone 16 128GB", "APPLE", 0)) {
		t.Fatal("un precio 0 no se puede agrupar")
	}
	if a.Agregar(crudo("falabella", "", "APPLE", 500000)) {
		t.Fatal("un nombre vacio no se puede agrupar")
	}
	if !a.Vacio() {
		t.Fatal("el agrupador deberia estar vacio")
	}
}

func TestNoDuplicaLaMismaTienda(t *testing.T) {
	a := NuevoAgrupador()

	// el mismo retailer republica el mismo producto: no son dos ofertas
	a.Agregar(crudo("falabella", "iPhone 16 128GB", "APPLE", 699990))
	a.Agregar(crudo("falabella", "iPhone 16 128GB", "APPLE", 699990))

	res := a.Resultado()
	if len(res) != 1 || len(res[0].Ofertas) != 1 {
		t.Fatalf("esperaba 1 producto con 1 oferta, obtuve %d producto(s)", len(res))
	}
}

func TestOrdenaOfertasPorPrecio(t *testing.T) {
	a := NuevoAgrupador()

	a.Agregar(crudo("paris", "Samsung Galaxy A56 256GB", "SAMSUNG", 569990))
	a.Agregar(crudo("ripley", "Samsung Galaxy A56 256GB", "SAMSUNG", 549990))
	a.Agregar(crudo("falabella", "Samsung Galaxy A56 256GB", "SAMSUNG", 559990))

	res := a.Resultado()
	if len(res) != 1 {
		t.Fatalf("esperaba 1 producto, obtuve %d", len(res))
	}
	ofertas := res[0].Ofertas
	for i := 1; i < len(ofertas); i++ {
		if ofertas[i-1].Precio > ofertas[i].Precio {
			t.Fatalf("las ofertas no estan ordenadas por precio: %v", ofertas)
		}
	}
	if ofertas[0].Retailer != "ripley" {
		t.Fatalf("el mas barato es ripley, obtuve %s", ofertas[0].Retailer)
	}
}

func TestResultadoEsDeterminista(t *testing.T) {
	construir := func() []Canonico {
		a := NuevoAgrupador()
		a.Agregar(crudo("falabella", "iPhone 16 128GB", "APPLE", 699990))
		a.Agregar(crudo("ripley", "Samsung Galaxy S25 256GB", "SAMSUNG", 679990))
		a.Agregar(crudo("paris", "Xiaomi Redmi Note 14 256GB", "XIAOMI", 199990))
		return a.Resultado()
	}

	uno, dos := construir(), construir()
	if len(uno) != len(dos) {
		t.Fatal("dos corridas dieron distinto numero de productos")
	}
	for i := range uno {
		if uno[i].Clave != dos[i].Clave {
			t.Fatalf("el orden cambia entre corridas: %s vs %s", uno[i].Clave, dos[i].Clave)
		}
	}
}
