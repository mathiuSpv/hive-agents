package entorno

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"gestos/internal/wsl"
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

func TestEnWindows(t *testing.T) {
	home := t.TempDir()
	t.Setenv("PATH", t.TempDir())
	t.Setenv("APPDATA", filepath.Join(home, "AppData"))
	e := Nuevo(home)
	if d := e.Detectar(""); d.Claude != "" || d.Git != "" || d.Casa != home {
		t.Errorf("sin nada instalado: %+v", d)
	}
	poner := func(p string) string {
		_ = os.MkdirAll(filepath.Dir(p), 0o755)
		_ = os.WriteFile(p, []byte("x"), 0o755)
		return p
	}
	npm := poner(filepath.Join(home, "AppData", "npm", "node_modules", "@anthropic-ai", "claude-code", "bin", "claude.exe"))
	if d := e.Detectar(""); d.Claude != npm {
		t.Errorf("npm: %+v", d)
	}
	nativo := poner(filepath.Join(home, ".local", "bin", "claude.exe"))
	if d := e.Detectar(""); d.Claude != nativo {
		t.Errorf("primero va el de siempre: %+v", d)
	}
}

func TestEnDistro(t *testing.T) {
	D := wsl.Distros()
	if len(D) == 0 {
		t.Skip("no hay distros de WSL")
	}
	e := Nuevo(t.TempDir())
	d := e.Detectar(D[0])
	if d.Falla != "" || !strings.HasPrefix(d.Home, "/") || !strings.HasPrefix(d.Casa, `\\wsl`) || d.Path == "" {
		t.Fatalf("%+v", d)
	}
	if _, err := os.Stat(d.Casa); err != nil {
		t.Error(err)
	}
	if strings.HasPrefix(d.Claude, "/mnt/") || strings.HasPrefix(d.Git, "/mnt/") {
		t.Errorf("tomó los de Windows: %+v", d)
	}
	t.Logf("claude %q, git %q", d.Claude, d.Git)
	if _, err := e.Claude("no-existe"); err == nil || !strings.Contains(err.Error(), "no-existe (WSL)") {
		t.Errorf("distro que no existe: %v", err)
	}
}
