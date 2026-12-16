// Package wslprueba da una distro de WSL para los tests.
package wslprueba

import (
	"os"
	"path/filepath"
	"testing"
)

// guionWsl contesta como wsl.exe con una sola distro, que es este mismo sistema. Le saca al programa la marca que hereda
// de Lanzar: en Windows las variables no pasan a la distro, y la única que llega es la que va en la línea de comando.
const guionWsl = `#!/bin/sh
if [ "$1" != -d ] || [ "$2" != prueba ] || [ "$3" != --exec ]; then echo "no hay una distro $2"; exit 255; fi
shift 3
exec env -u HIVEAGENTS_ID "$@"
`

const guionWslpath = `#!/bin/sh
printf '%s\n' "\\\\wsl.localhost\\prueba$(printf %s "$2" | tr / '\\')"
`

// Distro pone en el PATH un wsl.exe de mentira. Así los scripts que corren dentro de una distro se prueban también donde
// no hay WSL. Lo que no prueba es el paso de Windows a Linux: para eso están los mismos tests en Windows.
func Distro(t *testing.T) string {
	t.Helper()
	bin := t.TempDir()
	for nombre, guion := range map[string]string{"wsl.exe": guionWsl, "wslpath": guionWslpath} {
		if err := os.WriteFile(filepath.Join(bin, nombre), []byte(guion), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	t.Setenv("PATH", bin+":"+os.Getenv("PATH"))
	return "prueba"
}
