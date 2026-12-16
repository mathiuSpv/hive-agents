package entorno

import (
	"os"
	"path/filepath"
	"testing"
)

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
