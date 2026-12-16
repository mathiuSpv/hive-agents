package procesos

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestEjecutar(t *testing.T) {
	d := t.TempDir()
	r, err := Ejecutar(`echo "$GX_T"; pwd; cat; echo mal >&2; exit 4`, Opciones{Cwd: d, Env: map[string]string{"GX_T": "da to"}, Input: "uno\n"})
	if err != nil || r.Code != 4 || r.Signal != nil || r.Stderr != "mal\n" || r.Stdout != "da to\n"+d+"\nuno\n" {
		t.Fatalf("%+v %v", r, err)
	}
	if _, err := Ejecutar("echo", Opciones{Cwd: d + "/no"}); err == nil || !strings.HasPrefix(err.Error(), "ENOENT") {
		t.Errorf("con una carpeta que no existe tiene que fallar: %v", err)
	}
	if r, err := Ejecutar("gx-no-existe", Opciones{Cwd: d}); err != nil || r.Code != 127 {
		t.Errorf("la página reconoce un programa que falta por el 127: %+v %v", r, err)
	}
}

func TestEjecutarConTiempoCortaATodos(t *testing.T) {
	m := marcaDePrueba()
	antes := time.Now()
	r, err := Ejecutar("setsid sleep "+m+".1 & sleep "+m+".2", Opciones{Cwd: os.TempDir(), Timeout: 300})
	if err != nil || r.Signal == nil || *r.Signal != "SIGTERM" || time.Since(antes) > 10*time.Second {
		t.Errorf("%+v %v en %v", r, err, time.Since(antes))
	}
	if n := conTexto(t, "sleep "+m); n > 0 {
		t.Errorf("quedaron %d procesos", n)
	}
}

func marcaDePrueba() string { return fmt.Sprintf("41%d", time.Now().UnixNano()%1e6) }

// conTexto cuenta los procesos vivos que empiezan con ese comando.
func conTexto(t *testing.T, cmd string) int {
	t.Helper()
	L, err := Todos()
	if err != nil {
		t.Fatal(err)
	}
	n := 0
	for _, p := range L {
		if strings.HasPrefix(p.Cmd, cmd) {
			n++
		}
	}
	return n
}

func hasta(t *testing.T, cmd string, n int) {
	t.Helper()
	for range 100 {
		if conTexto(t, cmd) == n {
			return
		}
		time.Sleep(50 * time.Millisecond)
	}
	t.Fatalf("hay %d procesos %q, esperaba %d", conTexto(t, cmd), cmd, n)
}

func lanzar(t *testing.T, guion string) (*Gestor, chan evento, int) {
	t.Helper()
	ev := make(chan evento, 100)
	g := Nuevo(func(_, tipo string, d any) { ev <- evento{tipo, d} })
	l, err := g.Lanzar("p", "/bin/sh", []string{"-c", guion}, Opciones{Cwd: os.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(g.MatarTodo)
	return g, ev, l.Pid
}

func TestGestorEntradaYSalida(t *testing.T) {
	g, ev, _ := lanzar(t, "grep a")
	if err := g.Escribir("p", "año\nno\n", true); err != nil {
		t.Fatal(err)
	}
	s, tipos := hastaCerrar(t, ev)
	if n := len(tipos); s != "año\n" || tipos[n-2] != "exit" {
		t.Errorf("%q %v", s, tipos)
	}
	if err := g.Escribir("p", "x", false); err == nil || !strings.HasPrefix(err.Error(), "ESRCH") {
		t.Errorf("después de cerrar: %v", err)
	}
}

func TestMatarNoDejaNada(t *testing.T) {
	// Uno ignora SIGTERM, otro cambia de sesión, otro queda huérfano y otro arranca sin heredar el entorno.
	m := marcaDePrueba()
	g, ev, _ := lanzar(t, `trap '' TERM HUP; setsid sleep `+m+`.1 & (setsid sleep `+m+`.2 &) ; env -i sleep `+m+`.3 & sleep `+m+`.4; sleep `+m+`.5`)
	hasta(t, "sleep "+m, 4)
	if err := g.Matar("p"); err != nil {
		t.Fatal(err)
	}
	if n := conTexto(t, "sleep "+m); n > 0 {
		t.Errorf("quedaron %d procesos", n)
	}
	hastaCerrar(t, ev)
	if g.Matar("p") != nil || g.Matar("nadie") != nil {
		t.Error("matar algo que ya terminó no es un error")
	}
}

func TestSueltoDejaALosHijos(t *testing.T) {
	m := marcaDePrueba()
	g, ev, pid := lanzar(t, "setsid sleep "+m+" & exec sleep 999"+m)
	hasta(t, "sleep "+m, 1)
	hasta(t, "sleep 999"+m, 1)
	L, err := g.Arbol("p")
	if err != nil || len(L) != 1 || L[0].Ppid != pid || L[0].Nombre != "sleep" || L[0].Cmd != "sleep "+m {
		t.Fatalf("árbol de %d: %+v %v", pid, L, err)
	}
	t.Cleanup(func() { MatarArbol(L[0].Pid) })
	g.Soltar("p")
	if err := g.Matar("p"); err != nil {
		t.Fatal(err)
	}
	hastaCerrar(t, ev)
	if a, b := conTexto(t, "sleep 999"+m), conTexto(t, "sleep "+m); a != 0 || b != 1 {
		t.Errorf("principal %d, hijo %d", a, b)
	}
}

func TestAbrirTerminal(t *testing.T) {
	bin, dir := t.TempDir(), filepath.Join(t.TempDir(), "con espacio")
	_ = os.Mkdir(dir, 0o755)
	sale := filepath.Join(bin, "sale")
	// Como las terminales que abren la ventana desde otro proceso: sin la carpeta ni el entorno de quien las llama.
	_ = os.WriteFile(filepath.Join(bin, "gnome-terminal"), []byte("#!/bin/sh\nshift\ncd /\nPATH=/bin:/usr/bin\n\"$@\" > '"+sale+"'\n"), 0o755)
	t.Setenv("PATH", bin)
	if err := AbrirTerminal([]string{"/bin/sh", "-c", `pwd; echo "$PATH"; echo "$1"`, "x", "a b $HOME"}, dir); err != nil {
		t.Fatal(err)
	}
	if b, _ := os.ReadFile(sale); string(b) != dir+"\n"+bin+"\na b $HOME\n" {
		t.Errorf("%q", b)
	}
	t.Setenv("PATH", t.TempDir())
	if err := AbrirTerminal([]string{"x"}, dir); err == nil || !strings.HasPrefix(err.Error(), "ENOENT") {
		t.Errorf("sin ninguna: %v", err)
	}
}

func TestAbrir(t *testing.T) {
	bin := t.TempDir()
	t.Setenv("PATH", bin)
	if err := Abrir("/x"); err == nil || !strings.Contains(err.Error(), "xdg-utils") {
		t.Errorf("sin xdg-open: %v", err)
	}
	_ = os.WriteFile(filepath.Join(bin, "xdg-open"), []byte("#!/bin/sh\n[ \"$1\" = '/a b;c' ]\n"), 0o755)
	if err := Abrir("/a b;c"); err != nil {
		t.Error(err)
	}
	if err := Abrir("/otra"); err == nil {
		t.Error("si no se pudo abrir tiene que avisar")
	}
}

func TestUnHijoQueTerminoNoCuenta(t *testing.T) {
	c := exec.Command("true")
	if err := c.Start(); err != nil {
		t.Fatal(err)
	}
	defer func() { _ = c.Wait() }()
	for range 100 {
		if _, ok := leer(c.Process.Pid); !ok {
			return
		}
		time.Sleep(20 * time.Millisecond)
	}
	t.Error("un proceso terminado que nadie recogió figura vivo")
}
