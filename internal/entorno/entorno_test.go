package entorno

import (
	"os"
	"runtime"
	"strings"
	"testing"

	"gestos/internal/wsl/wslprueba"
)

func TestLeer(t *testing.T) {
	d := leer("hola\n\x1egit=/usr/bin/git\x1e\n\x1eclaude=\x1e\nruido=1\n\x1epath=/a:/b c=d\x1e\n\x1ehome=/home/x\x1e\n\x1ecasa=\\\\wsl.localhost\\U\\home\\x\x1e\n")
	if d != (Deteccion{Git: "/usr/bin/git", Path: "/a:/b c=d", Home: "/home/x", Casa: `\\wsl.localhost\U\home\x`}) {
		t.Errorf("%+v", d)
	}
	if leer("").Falla == "" {
		t.Error("sin datos tiene que avisar")
	}
}

func TestEnDistro(t *testing.T) {
	distro := wslprueba.Distro(t)
	e := Nuevo(t.TempDir())
	d := e.Detectar(distro)
	if d.Falla != "" || !strings.HasPrefix(d.Home, "/") || !strings.HasPrefix(d.Casa, `\\wsl`) || d.Path == "" {
		t.Fatalf("%+v", d)
	}
	if runtime.GOOS == "windows" {
		if _, err := os.Stat(d.Casa); err != nil {
			t.Error(err)
		}
	}
	if strings.HasPrefix(d.Claude, "/mnt/") || strings.HasPrefix(d.Git, "/mnt/") {
		t.Errorf("tomó los de Windows: %+v", d)
	}
	t.Logf("claude %q, git %q", d.Claude, d.Git)
	if _, err := e.Claude("no-existe"); err == nil || !strings.Contains(err.Error(), "no-existe (WSL)") {
		t.Errorf("distro que no existe: %v", err)
	}
}
