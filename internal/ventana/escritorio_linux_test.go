package ventana

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/godbus/dbus/v5"
)

func TestUnicaInstancia(t *testing.T) {
	d := t.TempDir()
	_ = os.Chmod(d, 0o755)
	if !UnicaInstancia(d) {
		t.Fatal("la primera tiene que abrir")
	}
	if fi, err := os.Stat(d); err != nil || fi.Mode().Perm() != 0o700 {
		t.Errorf("otros usuarios pueden leer el estado y las sesiones: %v %v", fi, err)
	}
	t.Cleanup(func() { instancia.Close(); candado.Close(); instancia, candado = nil, nil })
	if fi, err := os.Stat(filepath.Join(d, "instancia.sock")); err != nil || fi.Mode().Perm() != 0o600 {
		t.Errorf("%v %v", fi, err)
	}
	if UnicaInstancia(d) {
		t.Error("la segunda no tiene que abrir")
	}
}

func TestLanzador(t *testing.T) {
	if s := lanzador("/opt/mis cosas/hive"); !strings.Contains(s, "\nExec=\"/opt/mis cosas/hive\"\n") {
		t.Error(s)
	}
	if s := lanzador(`/a$b%c`); !strings.Contains(s, "\nExec=\"/a\\\\$b%%c\"\n") {
		t.Error(s)
	}
}

func TestRegistrarApp(t *testing.T) {
	d := t.TempDir()
	t.Setenv("XDG_DATA_HOME", d)
	registrarApp([]byte("uno"))
	if b, _ := os.ReadFile(filepath.Join(d, "applications", "hiveagents.desktop")); !strings.Contains(string(b), "StartupWMClass=HiveAgents\n") {
		t.Errorf("%s", b)
	}
	v := &Ventana{icoPath: filepath.Join(d, "gestos.png")}
	if !v.PonerIcono("data:image/png;base64,ZG9z") || v.PonerIcono("data:,") {
		t.Error("ícono")
	}
	registrarApp([]byte("uno"))
	if b, _ := os.ReadFile(rutaIcono(d)); string(b) != "dos" {
		t.Errorf("pisó el ícono de la página: %s", b)
	}
}

func TestTocarUnAviso(t *testing.T) {
	n := 0
	avisos[7] = func() { n++ }
	senal := func(nombre string, id uint32) {
		tocado(&dbus.Signal{Name: notificaciones + nombre, Body: []any{id, "default"}})
	}
	senal(".ActionInvoked", 8)
	senal(".ActivationToken", 7)
	if n != 0 {
		t.Error("no era esa")
	}
	senal(".ActionInvoked", 7)
	senal(".NotificationClosed", 7)
	senal(".ActionInvoked", 7)
	if n != 1 || avisos[7] != nil {
		t.Errorf("%d veces, queda: %v", n, avisos[7] != nil)
	}
}

func TestEsSnap(t *testing.T) {
	d := t.TempDir()
	poner := func(n, s string) string {
		f := filepath.Join(d, n)
		_ = os.WriteFile(f, []byte(s), 0o755)
		return f
	}
	enlace := filepath.Join(d, "chromium")
	_ = os.Symlink(poner("snap", "\x7fELF"), enlace)
	if !esSnap(enlace) || !esSnap(poner("chromium-browser", "#!/bin/sh\nexec /snap/bin/chromium \"$@\"\n")) {
		t.Error("es de snap")
	}
	if esSnap(poner("google-chrome", "#!/bin/bash\nexec \"$HERE/chrome\" \"$@\"\n")) || esSnap(filepath.Join(d, "no")) {
		t.Error("no es de snap")
	}
}
