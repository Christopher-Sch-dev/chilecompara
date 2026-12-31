// rol: unifica productos de los 3 retailers bajo una clave canonica comun.
//
// El algoritmo es de lista BLANCA: se retienen solo los campos que identifican
// el modelo (marca, linea, generacion, sufijo, almacenamiento) y todo lo demas
// se descarta por construccion. Una lista negra de tokens que varian entre
// retailers nunca esta completa — Paris parte "6.1" en "6" y "1" en su slug.
//
// Ver .onyx/CONTEXT.md D-004 v3.1 para el historial de las dos versiones que
// fueron refutadas antes de llegar a esta.
package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"flag"
	"fmt"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/redis/go-redis/v9"
)

// Las cinco claves del vocabulario cerrado. Si no esta aca, no se reconoce.

var marcas = map[string]bool{
	"apple": true, "samsung": true, "xiaomi": true, "motorola": true,
	"honor": true, "oppo": true, "realme": true, "zte": true, "tecno": true,
	"google": true, "huawei": true, "nokia": true, "sony": true,
}

var lineas = []string{
	"iphone", "galaxy", "redmi", "poco", "moto", "pixel",
	"note", "edge", "find", "reno", "magic", "nova", "xperia",
}

// lineasPorEspecificidad ordena por especificidad: cuando un nombre trae dos
// lineas ("Redmi Note 17"), gana la que distingue mejor el producto. "note"
// antes que "redmi" porque Redmi Note y Redmi son gamas distintas.
var lineasPorEspecificidad = []string{
	"iphone", "galaxy", "note", "poco", "pixel", "xperia",
	"find", "reno", "magic", "nova", "edge", "redmi", "moto",
}

// Cuando el nombre no trae la marca pero si la linea, la marca se infiere.
var lineaAMarca = map[string]string{
	"iphone": "apple", "galaxy": "samsung", "redmi": "xiaomi", "poco": "xiaomi",
	"moto": "motorola", "pixel": "google", "magic": "honor", "find": "oppo",
	// "note" es linea de Xiaomi (Redmi Note). Sin esta entrada, "Redmi Note 17"
	// perdia la marca y la clave quedaba como "|note|17|...".
	"note": "xiaomi",
	"reno": "oppo", "nova": "huawei", "xperia": "sony",
}

// Sufijos que distinguen modelos de la misma generacion.
// "iPhone 16e" y "iPhone 16" son productos distintos.
//
// NO se incluyen letras sueltas (e, s, c, x, r, t): medido, "e-SIM" y "USB-C"
// inyectaban "c-e" como sufijo del modelo y separaban productos identicos.
var sufijos = map[string]bool{
	"pro": true, "max": true, "ultra": true, "plus": true, "fe": true,
	"mini": true, "lite": true, "se": true, "air": true, "fold": true,
	"flip": true, "neo": true, "prime": true,
}

// CamposProducto son los cinco datos que identifican un modelo.
type CamposProducto struct {
	Marca          string
	Linea          string
	Generacion     string
	Sufijos        []string
	Almacenamiento string
	// Red es la conectividad celular (5g/4g/lte). SoloTodo la trata como campo
	// propio de identidad y tiene un filtro dedicado: "A17 LTE" y "A17 5G" son
	// productos distintos. Sin este campo los fusionabamos (cruce falso medido).
	Red string
	// Ram se extrae de "8GB RAM" o "12+256GB". Solo separa cuando AMBOS lados
	// la declaran: el dato faltante no puede invalidar un cruce.
	Ram string
}

// colores listados en el comercio chileno. El color NO es identidad: Falabella
// lista el mismo equipo una vez por color y sin esto se cuentan como productos
// distintos. SoloTodo lo modela igual: el color es una variante dentro de la
// ficha, no un producto aparte.
var colores = map[string]string{
	"negro": "negro", "black": "negro", "blanco": "blanco", "white": "blanco",
	"morado": "morado", "purple": "morado", "violeta": "morado", "lila": "morado",
	"azul": "azul", "blue": "azul", "gris": "gris", "gray": "gris", "grey": "gris",
	"grafito": "grafito", "graphite": "grafito", "plata": "plata", "silver": "plata",
	"verde": "verde", "green": "verde", "rosa": "rosa", "pink": "rosa",
	"dorado": "dorado", "gold": "dorado", "titanio": "titanio", "titanium": "titanio",
	"naranja": "naranja", "orange": "naranja", "amarillo": "amarillo", "yellow": "amarillo",
	"rojo": "rojo", "red": "rojo", "celeste": "celeste", "menta": "menta", "mint": "menta",
	"burdeo": "burdeo", "beige": "beige", "coral": "coral",
}

// colorDe devuelve el color declarado en el nombre, o "" si no hay ninguno.
// Se usa para MOSTRARLO en la oferta, nunca para decidir identidad.
func colorDe(nombre string) string {
	for _, t := range normalizar(nombre) {
		if c, ok := colores[t]; ok {
			return c
		}
	}
	return ""
}

// normalizar pasa a minusculas, quita tildes y signos, y pega numero con unidad.
func normalizar(texto string) []string {
	var b strings.Builder
	for _, r := range strings.ToLower(texto) {
		switch {
		case r >= 'a' && r <= 'z', r >= '0' && r <= '9':
			b.WriteRune(r)
		case r == '+':
			// "+" distingue modelos: "Galaxy S26+" no es "Galaxy S26".
			// Pero en "4+64 GB" el + separa RAM de almacenamiento, no una
			// variante. Se distingue por lo que viene antes: si es un numero
			// suelto de 1-2 digitos seguido de otro numero, es capacidad.
			previa := strings.TrimSpace(b.String())
			if i := strings.LastIndex(previa, " "); i >= 0 {
				previa = previa[i+1:]
			}
			if len(previa) >= 1 && len(previa) <= 2 && esNumero(previa) {
				b.WriteRune(' ') // capacidad, no variante
			} else {
				b.WriteString(" plus ")
			}
		default:
			b.WriteRune(' ')
		}
	}
	// "128 GB" -> "128gb": los sitios lo escriben de las dos formas
	campo := strings.Fields(b.String())
	for i := 0; i < len(campo)-1; i++ {
		u := campo[i+1]
		if u == "gb" || u == "tb" {
			if len(campo[i]) >= 2 && len(campo[i]) <= 4 && esNumero(campo[i]) {
				campo[i] = campo[i] + u
				campo = append(campo[:i+1], campo[i+2:]...)
			}
		}
	}
	return campo
}

func esNumero(s string) bool {
	for _, r := range s {
		if r < '0' || r > '9' {
			return false
		}
	}
	return s != ""
}

// esAlmacenamiento reconoce 64gb, 128gb, 256gb, 512gb, 1tb, 2tb.
func esAlmacenamiento(s string) bool {
	switch s {
	case "64gb", "128gb", "256gb", "512gb", "1tb", "2tb":
		return true
	}
	return false
}

// separarGeneracion parte "16e" en generacion "16" y sufijo "e".
// Con solo-digitos, "iPhone 16e" quedaba sin generacion y se confundia con "16".
//
// Se EXCLUYEN las redes moviles: "5G" y "4G" son conectividad, no generacion.
// Medido con datos reales: "Galaxy S24 FE 5G" producia generacion "5" y
// "Galaxy S20 FE" quedaba en "s20" -> sin generacion, asi que dos modelos
// distintos del mismo FE no colapsaban entre tiendas.
// unidadesSonMagnitud lista los sufijos que convierten un numero en una MAGNITUD
// (512gb, 50mp, 120hz), no en una generacion de linea. Medido: sin esto,
// separarGeneracion("512gb") devolvia "512gb" como generacion y HONOR 200,
// HONOR 400 y HONOR 600 con 512GB producian todos la clave honor||512gb||512gb.
var unidadesSonMagnitud = []string{"gb", "tb", "mb", "mp", "mpx", "hz", "mah", "kw", "mm", "cm", "nits"}

// esMagnitud dice si el token entero es una medida y no un modelo.
// Se comprueba ANTES de separar digitos, porque "numeros + letras" es el patron
// tanto de una generacion (s24, a56) como de una capacidad (512gb).
func esMagnitud(token string) bool {
	for _, u := range unidadesSonMagnitud {
		if strings.HasSuffix(token, u) {
			base := strings.TrimSuffix(token, u)
			if base == "" {
				return false
			}
			esNumero := true
			for _, r := range base {
				if r < '0' || r > '9' {
					esNumero = false
					break
				}
			}
			if esNumero {
				return true
			}
		}
	}
	return false
}

func separarGeneracion(token string) (gen string, sufijo string, ok bool) {
	// Una magnitud nunca es generacion. Va primero: es la guarda que mas falsos
	// positivos evitaba (el almacenamiento se colaba como generacion).
	if esMagnitud(token) {
		return "", "", false
	}
	// Se EXCLUYEN las redes moviles: "5g" y "4g" son conectividad, no generacion.
	// Medido con datos reales: "Galaxy S24 FE 5G" producia generacion "5".
	if token == "5g" || token == "4g" || token == "3g" || token == "lte" {
		return "", "", false
	}

	// Prefijo de una letra antes del numero: "s24" -> "s" + "24", "a56" -> "a" + "56".
	// Samsung y Xiaomi nombran asi. Sin esto, "Galaxy S24 FE" no extraia
	// generacion y dos modelos distintos del mismo FE daban la misma clave.
	inicio := 0
	if len(token) > 1 && token[0] >= 'a' && token[0] <= 'z' {
		inicio = 1
	}

	i := inicio
	for i < len(token) && token[i] >= '0' && token[i] <= '9' {
		i++
	}
	// Hasta 2 digitos es el caso normal (s24, a56, 14, 16). Hasta 4 cuando hay
	// sufijo pegado (600e) o cuando el numero puede ser modelo de 3 digitos
	// (HONOR 600, Moto G 300); la guarda de año filtra despues los que lo son.
	tope := 2
	if i < len(token) || i-inicio == 3 {
		tope = 4
	}
	if i == inicio || i-inicio > tope {
		return "", "", false
	}
	// el numero tiene que ir pegado al prefijo: "s24" si, "ss24" no
	if i-inicio != len(token)-inicio && i+1 < len(token) && token[i] >= '0' && token[i] <= '9' {
		return "", "", false
	}

	n := 0
	for _, d := range token[inicio:i] {
		n = n*10 + int(d-'0')
	}
	if n < 1 || n > 9999 {
		return "", "", false
	}
	// Un numero de 3+ digitos SIN sufijo puede ser año (2020) o modelo real
	// (HONOR 600, Moto G 5G). Se descarta solo si parece año: 1990-2035.
	// Medido: rechazar todo 3+ sin sufijo borraba HONOR 600 por completo.
	if n > 99 && !(i < len(token) && i > inicio) && n >= 1990 && n <= 2035 {
		return "", "", false
	}

	resto := token[i:]
	// "5g"/"4g" tambien entran como digitos+sufijo, por eso se revisa el sufijo
	if resto == "g" && (n == 3 || n == 4 || n == 5) {
		return "", "", false
	}
	// La letra de serie SE CONSERVA: "s24" y "a24" son modelos distintos.
	// Medido: sin el prefijo, Galaxy S24 y Galaxy A24 colisionaban en
	// "samsung|galaxy|24||256gb" y se fusionaban como si fueran el mismo equipo.
	//
	// El sufijo pegado tambien se conserva: "16e" != "16". Antes la "e" vivia en
	// la lista de sufijos, que ahora no tiene letras sueltas para no contaminar
	// con "e-SIM"/"USB-C".
	return token[:i+len(resto)], "", true
}

// ExtraerCampos saca los cinco campos identificadores de un nombre de producto.
func ExtraerCampos(nombre string) CamposProducto {
	tokens := normalizar(nombre)

	c := CamposProducto{}

	// La linea mas ESPECIFICA gana. "Redmi Note 17" y "Redmi 17" son gamas
	// distintas (la Note es la linea alta), y con el orden anterior ganaba
	// siempre "redmi", que colapsaba ambas en la misma clave.
	for _, l := range lineasPorEspecificidad {
		if contiene(tokens, l) {
			c.Linea = l
			break
		}
	}
	for _, t := range tokens {
		if marcas[t] {
			c.Marca = t
			break
		}
	}
	if c.Marca == "" && c.Linea != "" {
		c.Marca = lineaAMarca[c.Linea]
	}
	for _, t := range tokens {
		if esAlmacenamiento(t) {
			c.Almacenamiento = t
			break
		}
	}
	// Red y RAM: dos campos que SoloTodo tiene como propios y nosotros no.
	// Medidos como cruces falsos: "A17 LTE" fusionado con "A17 5G", y
	// "Note 17 4GB" fusionado con "Note 17 6GB".
	for i, t := range tokens {
		if c.Red == "" && (t == "5g" || t == "4g" || t == "3g" || t == "lte") {
			c.Red = t
		}
		// "12+256gb" declara RAM y almacenamiento a la vez
		if c.Ram == "" && strings.Contains(t, "+") {
			partes := strings.SplitN(t, "+", 2)
			if esAlmacenamiento(partes[1]) {
				c.Ram = partes[0]
			}
		}
		// "8gb ram" declara RAM explicita
		if c.Ram == "" && t == "ram" && i > 0 && strings.HasSuffix(tokens[i-1], "gb") {
			c.Ram = tokens[i-1]
		}
	}

	sufijoPegado := ""
	desde := 0
	if c.Linea != "" {
		desde = indice(tokens, c.Linea) + 1
	}
	// La generacion se busca haya o no linea conocida. Antes solo se buscaba
	// dentro del `if c.Linea != ""`, asi que cualquier marca fuera de la lista
	// cerrada (HONOR, VIVO, INFINIX, TECNO, RAZR...) quedaba sin generacion y
	// colisionaba con sus hermanos. Medido: "HONOR 600" y "HONOR 600E" daban
	// la misma clave "honor||||512gb"; 41 de 141 productos caian ahi.
	for _, t := range tokens[desde:min(desde+5, len(tokens))] {
		if gen, suf, ok := separarGeneracion(t); ok {
			c.Generacion = gen
			sufijoPegado = suf
			break
		}
	}

	vistos := map[string]bool{}
	if sufijos[sufijoPegado] {
		c.Sufijos = append(c.Sufijos, sufijoPegado)
		vistos[sufijoPegado] = true
	}
	for _, t := range tokens {
		if sufijos[t] && !vistos[t] {
			c.Sufijos = append(c.Sufijos, t)
			vistos[t] = true
		}
	}
	ordenar(c.Sufijos)

	return c
}

// ClaveCanonica devuelve la parte estable de la clave, sin hashear.
// Se expone aparte del hash para poder testearla y leerla en los logs.
//
// Devuelve "" cuando el nombre no permite identificar un modelo, para que el
// llamador lo descarte. Sin esto, un nombre irreconocible producia "||||", que
// NO es igual a "" y por lo tanto pasaba la guarda: todos los productos no
// reconocidos colisionaban en una sola entrada (medido: 41 de 141 productos).
func ClaveCanonica(nombre string) string {
	c := ExtraerCampos(nombre)
	// Sin generacion no hay modelo identificable: una marca sola no distingue
	// un equipo de otro. Antes la guarda usaba && y dejaba pasar claves como
	// "honor|magic|512gb||512gb", donde la "generacion" era el almacenamiento.
	if c.Generacion == "" {
		return ""
	}
	return strings.Join([]string{
		// La RAM NO entra en la clave: si una tienda la declara y otra no, el
		// cruce se rompe aunque sea el mismo equipo. Se usa como confirmacion
		// en el agrupador, donde si ambos lados la traen y difieren, no cruza.
		c.Marca, c.Linea, c.Generacion, strings.Join(c.Sufijos, "-"), c.Almacenamiento, c.Red,
	}, "|")
}

// HashCanonico devuelve los primeros 16 hex del sha256 de la clave canonica.
func HashCanonico(nombre string) string {
	suma := sha256.Sum256([]byte(ClaveCanonica(nombre)))
	return hex.EncodeToString(suma[:])[:16]
}

func contiene(xs []string, buscado string) bool { return indice(xs, buscado) >= 0 }

func indice(xs []string, buscado string) int {
	for i, x := range xs {
		if x == buscado {
			return i
		}
	}
	return -1
}

func ordenar(xs []string) {
	for i := 1; i < len(xs); i++ {
		for j := i; j > 0 && xs[j] < xs[j-1]; j-- {
			xs[j], xs[j-1] = xs[j-1], xs[j]
		}
	}
}

func min(a, b int) int {
	if a < b {
		return a
	}
	return b
}

// log emite una linea JSON al stdout.
func log(msg string, extra map[string]any) {
	campos := `"ts":"` + time.Now().UTC().Format(time.RFC3339) + `","servicio":"unifier","msg":"` + msg + `"`
	for k, v := range extra {
		campos += fmt.Sprintf(`,"%s":%q`, k, fmt.Sprint(v))
	}
	fmt.Println("{" + campos + "}")
}

func main() {
	soloSalud := flag.Bool("health", false, "verifica que el proceso responde y sale")
	flag.Parse()

	if *soloSalud {
		fmt.Println(`{"status":"ok"}`)
		return
	}

	inicio := time.Now()

	url := os.Getenv("REDIS_URL")
	if url == "" {
		url = "redis://localhost:6379"
	}
	opts, err := redis.ParseURL(url)
	if err != nil {
		log("redis_url_invalida", map[string]any{"error": err.Error()})
		os.Exit(1)
	}
	rdb := redis.NewClient(opts)
	ctx := context.Background()

	if err := rdb.Ping(ctx).Err(); err != nil {
		log("redis_sin_respuesta", map[string]any{"error": err.Error()})
		os.Exit(1)
	}
	log("conectado", map[string]any{"redis": url})

	// El bucle corre en su propia goroutine y el latido sigue en el main: si el
	// consumidor se cae, el latido lo delata en vez de morir en silencio.
	salir := make(chan os.Signal, 1)
	signal.Notify(salir, syscall.SIGINT, syscall.SIGTERM)

	consumido := make(chan int, 1)
	go bucleConsumo(ctx, rdb, consumido)

	tick := time.NewTicker(30 * time.Second)
	defer tick.Stop()
	for {
		select {
		case <-tick.C:
			select {
			case n := <-consumido:
				log("latido", map[string]any{
					"uptime":     time.Since(inicio).Round(time.Second).String(),
					"consumidos": n,
				})
			default:
				log("latido", map[string]any{"uptime": time.Since(inicio).Round(time.Second).String()})
			}
		case <-salir:
			log("deteniendo", nil)
			return
		}
	}
}

// bucleConsumo lee el stream crudo, agrupa y publica los canonicos.
//
// Un error de lectura no mata el bucle: se registra y se reintenta. Redis
// puede caerse y volver, y el unificador tiene que seguir cuando vuelva.
func bucleConsumo(ctx context.Context, rdb *redis.Client, consumido chan<- int) {
	const grupo = grupoDefault
	const consumidor = "unifier-1"

	if err := asegurarGrupo(ctx, rdb, grupo); err != nil {
		log("grupo_fallido", map[string]any{"error": err.Error()})
		return
	}
	log("grupo_listo", map[string]any{"grupo": grupo})

	acumulado := 0
	for {
		msgs, err := leerLote(ctx, rdb, grupo, consumidor)
		if err != nil {
			log("lectura_fallida", map[string]any{"error": err.Error()})
			time.Sleep(time.Second)
			continue
		}
		if len(msgs) == 0 {
			continue
		}

		lote := NuevoAgrupador()
		for _, m := range msgs {
			lote.Agregar(aCrudo(m))
		}

		canonicos := lote.Resultado()
		// El ACK solo se hace si la publicacion funciono. Antes se confirmaba
		// igual tras un fallo de escritura, y el mensaje se perdia para siempre:
		// Redis lo daba por entregado y nadie lo volvia a procesar.
		falloPublicacion := false
		if n, err := publicarCanonicos(ctx, rdb, canonicos); err != nil {
			log("publicacion_fallida", map[string]any{"error": err.Error()})
			falloPublicacion = true
		} else {
			acumulado += n
			log("lote", map[string]any{
				"leidos":     len(msgs),
				"canonicos":  len(canonicos),
				"publicados": n,
			})
		}

		if falloPublicacion {
			// se deja sin ACK: queda pendiente y se reintenta en la proxima vuelta
			time.Sleep(time.Second)
			continue
		}

		ids := make([]string, 0, len(msgs))
		for _, m := range msgs {
			ids = append(ids, m.ID)
		}
		if err := rdb.XAck(ctx, streamCrudo, grupo, ids...).Err(); err != nil {
			log("ack_fallido", map[string]any{"error": err.Error()})
		}

		select {
		case consumido <- acumulado:
		default:
		}
	}
}
