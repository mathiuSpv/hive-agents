package procesos

import (
	"reflect"
	"testing"
	"time"
)

func TestFinValido(t *testing.T) {
	ene := []byte("año")
	for _, c := range []struct {
		d    []byte
		fin  int
		caso string
	}{
		{nil, 0, "vacío"}, {[]byte("hola"), 4, "ascii"}, {ene, 4, "completo"}, {ene[:2], 1, "corta en medio de la ñ"},
		{[]byte("x\xf0\x9f\x90"), 1, "emoji incompleto"}, {[]byte("x🐝"), 5, "emoji completo"},
	} {
		if g := finValido(c.d); g != c.fin {
			t.Errorf("%s: %d, esperaba %d", c.caso, g, c.fin)
		}
	}
}

type evento struct {
	tipo string
	d    any
}

func hastaCerrar(t *testing.T, ev chan evento) (salida string, tipos []string) {
	t.Helper()
	for {
		select {
		case e := <-ev:
			tipos = append(tipos, e.tipo)
			if e.tipo == "stdout" {
				salida += e.d.(string)
			}
			if e.tipo == "close" {
				return
			}
		case <-time.After(15 * time.Second):
			t.Fatal("no cerró")
		}
	}
}

func TestDescendientes(t *testing.T) {
	L := []Info{{Pid: 1, T: 10}, {Pid: 2, Ppid: 1, T: 20}, {Pid: 3, Ppid: 2, T: 30}, {Pid: 4, Ppid: 1, T: 5}, {Pid: 5, Ppid: 9, T: 50}, {Pid: 1, Ppid: 3, T: 10}}
	var pids []int
	for _, p := range descendientes(L, 1) {
		pids = append(pids, p.Pid)
	}
	if !reflect.DeepEqual(pids, []int{2, 3}) {
		t.Errorf("%v", pids)
	}
	if _, err := Arbol(0); err == nil {
		t.Error("pid 0 tiene que fallar")
	}
}
