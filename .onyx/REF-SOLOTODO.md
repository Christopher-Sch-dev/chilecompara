# REFERENCIA — Modelo canónico de SoloTodo (medido en vivo 31 dic 2026)

> Fuente: `solotodo.cl/celulares` (235 resultados) y `solotodo.cl/search?search=galaxy+a56`
> (116 resultados). Leído del DOM real, no inferido.

## Cómo identifica SoloTodo un celular

Un producto SoloTodo tiene **nombre + ficha técnica estructurada**, no solo un string.
Ejemplo real:

```
Samsung Galaxy S25 Ultra (S938)          <- nombre = marca + modelo + (código interno)
  Pantalla    Dynamic LTPO AMOLED 2X 6.9" táctil (3120x1440)
  Almacenamiento   256 GB, 512 GB         <- LISTA de variantes
  RAM              12 GB
  Color            Titanium Black, Titanium Gray, Titanium Jade Green, ...
  Procesador       Qualcomm Snapdragon 8 Elite (SM8750-AB) (4470 MHz)
  Conectividad celular   5G
```

**Lo esencial:** SoloTodo **no separa un producto por color ni por capacidad**. `Color` y
`Almacenamiento` son **listas de variantes dentro del mismo producto**. Lo que identifica el
producto es **marca + modelo**, y el catálogo tiene filtros por:

- **Marcas**
- **Líneas**
- **Capacidad interna mínima**
- **Sistemas operativos**
- **Conectividad celular** ← `5G`, `4G`, `LTE`
- **Soporte eSIM**
- RAM mínima, SoC, modelo base, pantalla

## Los campos que nosotros NO estamos usando

| Campo SoloTodo | Qué resuelve | Estado en chilecompara |
|---|---|---|
| **Conectividad celular** | `A17 LTE` ≠ `A17 5G` | ❌ ausente → cruce falso |
| **Color** (separado del nombre) | Falabella lista 4 veces el mismo equipo | ❌ el color contamina la clave |
| **Almacenamiento** (lista de variantes) | 128/256/512 del mismo modelo | ⚠️ parcial, solo si el nombre lo trae |
| **RAM** | `4GB` vs `6GB` | ❌ ausente → cruce falso |
| **Código entre paréntesis** `(S938)` | modelo interno | ❌ no se extrae |

## Cómo trata el color (evidencia)

En SoloTodo el color va **al final del nombre como variante**, no como identidad:

```
1MORE ColorBuds 2 - Frost White
1MORE ColorBuds 2 - Midnight Black
1MORE ColorBuds 2 - Twilight Gold
```

Tres entradas de catálogo, pero **el modelo es `ColorBuds 2`**. En la ficha de celular el color es
una **lista dentro de una sola ficha**: `Titanium Black, Titanium Gray, Titanium Jade Green...`.

Para nuestro caso: **el color no debe romper la identidad**, porque las tiendas chilenas listan el
mismo equipo con distinto color y nosotros los contamos como productos separados.

## Cómo trata la conectividad (evidencia)

En `/celulares` hay un filtro explícito **"Conectividad celular"** con valores `5G` / `4G`. La ficha
muestra `Conectividad celular 5G` como campo propio.

Esto confirma que `LTE` y `5G` son **productos distintos** en SoloTodo, y por eso nuestros cruces
`A07 5G ↔ A07 LTE` y `A17 LTE ↔ A17 5G` son **falsos**.

## Cómo trata la capacidad (evidencia)

`Almacenamiento 256 GB, 512 GB, 1 TB` es un **rango de variantes del mismo producto**. SoloTodo tiene
un filtro **"Capacidad interna mínima"**, lo que sugiere que la capacidad es un atributo, no la
identidad.

**Consecuencia para nosotros:** es correcto que 128GB y 256GB sean canónicos distintos (el precio
cambia), pero **deben seguir siendo del mismo modelo** y agruparse bajo la misma ficha.

---

## Qué copiamos y qué no

### SÍ copiamos (está en el alcance y corrige mentiras)

1. **La conectividad como campo de identidad** (`red`: 5G/4G/LTE). Elimina 2 cruces falsos.
2. **El color fuera de la identidad**. Colapsa los duplicados de Falabella (10 registros de más).
3. **La RAM como atributo** cuando ambos lados la declaran. Elimina 1 cruce falso.
4. **El código de modelo entre paréntesis** (`(S938)`, `[SM-S938BZKJLTL]`) cuando existe: es la
   señal fuerte. Ojo: medimos que solo 3 de 160 nombres lo traen, así que es refuerzo, no base.

### NO copiamos (fuera de alcance o imposible)

- **El catálogo curado.** SoloTodo tiene 187.442 productos mapeados a mano. Nosotros scrapeamos 3
  tiendas. Construir ese catálogo no es parte del desafío ni es scrapeable.
- **`part_number` como llave primaria.** Requiere el catálogo anterior.
- **Filtros de catálogo, usuarios, favoritos, historial de precios.**

## La regla que se deriva de todo esto

> **Dos ofertas son el mismo producto si coinciden en marca, línea, generación, variante
> (Pro/Ultra/Max/FE/+/…), conectividad y —cuando ambos la declaran— RAM. El color NUNCA separa;
> el almacenamiento SÍ separa la oferta pero no el modelo.**

Es la regla de SoloTodo expresada para datos que no tenemos curados.
