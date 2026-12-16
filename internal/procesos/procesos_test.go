package procesos

import (
	"os"
	"path/filepath"
	"reflect"
	"strings"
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

func TestEjecutar(t *testing.T) {
	d := t.TempDir()
	r, err := Ejecutar(`echo %GX_T%& cd& findstr x& echo mal 1>&2& exit 4`, Opciones{Cwd: d, Env: map[string]string{"GX_T": "dato"}, Input: "uno\r\nextra\r\n"})
	if err != nil || r.Code != 4 || r.Signal != nil || strings.TrimSpace(r.Stderr) != "mal" {
		t.Fatalf("%+v %v", r, err)
	}
	if L := strings.Fields(r.Stdout); len(L) != 3 || L[0] != "dato" || L[2] != "extra" {
		t.Errorf("%q", r.Stdout)
	}
	if _, err := Ejecutar("echo", Opciones{Cwd: d + `\no`}); err == nil {
		t.Error("con una carpeta que no existe tiene que fallar")
	}
}

// Un agente puede crear archivos en el repo sin permiso para correr nada: que se llamen como gh o git no alcanza.
func TestEjecutarNoCorreProgramasDeLaCarpeta(t *testing.T) {
	d := t.TempDir()
	if err := os.WriteFile(filepath.Join(d, "gx-intruso.cmd"), []byte("@echo intruso"), 0o600); err != nil {
		t.Fatal(err)
	}
	r, err := Ejecutar("gx-intruso", Opciones{Cwd: d})
	if err != nil || r.Code == 0 || strings.Contains(r.Stdout, "intruso") {
		t.Errorf("%+v %v", r, err)
	}
}

func TestEjecutarConTiempo(t *testing.T) {
	antes := time.Now()
	r, err := Ejecutar("ping -n 30 127.0.0.1", Opciones{Cwd: os.TempDir(), Timeout: 300})
	if err != nil || r.Signal == nil || *r.Signal != "SIGTERM" || time.Since(antes) > 15*time.Second {
		t.Errorf("%+v %v en %v", r, err, time.Since(antes))
	}
}

type evento struct {
	tipo string
	d    any
}

func lanzar(t *testing.T, linea ...string) (*Gestor, chan evento) {
	t.Helper()
	ev := make(chan evento, 100)
	g := Nuevo(func(_, tipo string, d any) { ev <- evento{tipo, d} })
	if _, err := g.Lanzar("p", "cmd.exe", linea, Opciones{Cwd: os.TempDir()}); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(g.MatarTodo)
	return g, ev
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

func TestGestorEntradaYSalida(t *testing.T) {
	g, ev := lanzar(t, "/c", "findstr", "a")
	if err := g.Escribir("p", "año\r\nno\r\n", false); err != nil {
		t.Fatal(err)
	}
	if err := g.Escribir("p", "", true); err != nil {
		t.Fatal(err)
	}
	s, tipos := hastaCerrar(t, ev)
	if n := len(tipos); s != "año\r\n" || tipos[n-2] != "exit" {
		t.Errorf("%q %v", s, tipos)
	}
	if err := g.Escribir("p", "x", false); err == nil || !strings.HasPrefix(err.Error(), "ESRCH") {
		t.Errorf("después de cerrar: %v", err)
	}
}

func TestMatarCortaElArbol(t *testing.T) {
	g, ev := lanzar(t, "/c", "ping -n 60 127.0.0.1")
	<-ev // ya hay un hijo escribiendo
	g.Matar("p")
	antes := time.Now()
	hastaCerrar(t, ev)
	if time.Since(antes) > 2500*time.Millisecond {
		t.Error("el hijo quedó vivo con la salida abierta")
	}
	g.Matar("p")
	g.Matar("nadie")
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
