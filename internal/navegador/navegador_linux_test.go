package navegador

import (
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestBuscar(t *testing.T) {
	bin := t.TempDir()
	t.Setenv("PATH", bin)
	if g := Buscar(); g != "" {
		t.Errorf("sin ninguno: %s", g)
	}
	for _, n := range []string{"microsoft-edge", "chromium", "google-chrome"} {
		f := filepath.Join(bin, n)
		_ = os.WriteFile(f, nil, 0o755)
		if g := Buscar(); g != f {
			t.Errorf("%s, esperaba %s", g, f)
		}
	}
}

// TestMain hace de navegador abierto cuando lo lanza TestConTexto.
func TestMain(m *testing.M) {
	if len(os.Args) > 1 && strings.HasPrefix(os.Args[1], "--user-data-dir=") {
		time.Sleep(time.Minute)
		return
	}
	os.Exit(m.Run())
}

func TestConTexto(t *testing.T) {
	perfil := filepath.Join(t.TempDir(), "Perfil")
	yo, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	exe := filepath.Join(t.TempDir(), "chrome")
	if err := os.Symlink(yo, exe); err != nil {
		t.Fatal(err)
	}
	c := exec.Command(exe, "--user-data-dir="+perfil)
	if err := c.Start(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = c.Process.Kill(); _ = c.Wait() })
	var L []struct {
		Pid int
		Cmd string
	}
	s, err := ConTexto(perfil)
	if err != nil || json.Unmarshal([]byte(s), &L) != nil || len(L) != 1 || L[0].Pid != c.Process.Pid {
		t.Errorf("%s %v", s, err)
	}
	if s, _ := ConTexto(filepath.Join(filepath.Dir(perfil), "perfil")); s != "[]" {
		t.Errorf("en Linux las mayúsculas cuentan: %s", s)
	}
}
