package wsl

import (
	"reflect"
	"strings"
	"testing"
)

func TestSacarPid(t *testing.T) {
	for _, c := range []struct {
		entra string
		pid   int
		sale  string
	}{
		{"", 0, ""}, {"\x1e12", 0, "\x1e12"}, {"\x1e123\n", 123, ""}, {"\x1e123\r\nmal\n", 123, "mal\n"},
		{"wsl: aviso\n\x1e7\nx", 7, "wsl: aviso\nx"}, {"sin marca\n", 0, "sin marca\n"},
	} {
		if pid, s := SacarPid([]byte(c.entra)); pid != c.pid || string(s) != c.sale {
			t.Errorf("%q: %d %q", c.entra, pid, s)
		}
	}
}

func TestLeerProcesos(t *testing.T) {
	stat := func(pid, nombre, ppid, t string) string {
		return pid + " (" + nombre + ") S " + ppid + " 1 1 0 -1 4194560 1 0 0 0 0 0 0 0 20 0 1 0 " + t + " 1 1"
	}
	r := leerProcesos("ruido\x1e" + stat("7", "a b) c", "1", "55") + "\x1f/bin/a x \x1e" + stat("8", "k", "7", "60") + "\x1f\x1eroto\x1f")
	if !reflect.DeepEqual(r, []Proceso{{7, 1, "a b) c", "/bin/a x", 55}, {8, 7, "k", "", 60}}) {
		t.Errorf("%+v", r)
	}
}

func TestDistroInvalida(t *testing.T) {
	for _, d := range []string{"", "a b", "x;y", `a"b`, "../x", "--exec x"} {
		if _, err := (Programa{Distro: d}).Linea(); err == nil || !strings.HasPrefix(err.Error(), "EINVAL") {
			t.Errorf("Linea %q: %v", d, err)
		}
		if _, err := Script(1, d, "true"); err == nil || !strings.HasPrefix(err.Error(), "EINVAL") {
			t.Errorf("Script %q: %v", d, err)
		}
	}
}
