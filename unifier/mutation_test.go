//go:build mutation

// rol: corre mutation testing nativo con ooze
package main_test

import (
	"testing"

	"github.com/gtramontina/ooze"
)

func TestMutation(t *testing.T) {
	ooze.Release(t)
}
