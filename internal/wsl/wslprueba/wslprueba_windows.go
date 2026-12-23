// Package wslprueba da una distro de WSL para los tests.
package wslprueba

import (
	"testing"

	"gestos/internal/wsl"
)

// Distro devuelve la distro predeterminada de esta máquina. Si no hay ninguna, saltea el test.
func Distro(t *testing.T) string {
	t.Helper()
	D := wsl.Distros()
	if len(D) == 0 {
		t.Skip("no hay distros de WSL")
	}
	return D[0]
}
