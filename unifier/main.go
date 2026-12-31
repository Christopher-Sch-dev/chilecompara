// rol: punto de entrada del unificador cross-retailer
package main

import (
	"context"
	"fmt"

	"github.com/redis/go-redis/v9"
)

func main() {
	_ = context.Background()
	_ = redis.NewClient(&redis.Options{Addr: "localhost:6379"})
	fmt.Println("unifier")
}
