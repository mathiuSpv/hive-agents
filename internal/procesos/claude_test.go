package procesos

// Pruebas con un claude simulado: este mismo programa de prueba, que así corre igual en Windows y en Linux.

import (
	"encoding/json"
	"fmt"
	"io"
	"os"
	"os/exec"
	"reflect"
	"strings"
	"testing"
	"time"
)

// simular dice qué hace el programa cuando hace de claude. Los procesos que abre lo heredan.
const simular = "GX_CLAUDE_SIMULADO"

type recibido struct {
	Args   []string `json:"args"`
	Cwd    string   `json:"cwd"`
	Var    string   `json:"var"`
	Pedido string   `json:"pedido"`
}

func TestMain(m *testing.M) {
	switch os.Getenv(simular) {
	case "":
		os.Exit(m.Run())
	case "contesta":
		// Como claude -p: lee el pedido hasta el final, contesta y termina.
		pedido, _ := io.ReadAll(os.Stdin)
		cwd, _ := os.Getwd()
		_ = json.NewEncoder(os.Stdout).Encode(recibido{os.Args[1:], cwd, os.Getenv("GX_T"), string(pedido)})
	case "trabaja":
		// Abre un hijo, que abre un nieto, y ninguno termina solo. El último argumento dice cuántos faltan abrir.
		if n := len(os.Args) - 1; os.Args[n] != "0" {
			resta := map[string]string{"2": "1", "1": "0"}[os.Args[n]]
			c := exec.Command(os.Args[0], append(append([]string{}, os.Args[1:n]...), resta)...)
			c.Stdout = os.Stdout
			if err := c.Start(); err != nil {
				panic(err)
			}
		} else {
			fmt.Println("listo")
		}
		time.Sleep(2 * time.Minute)
	}
}

func claude(t *testing.T, g *Gestor, id, modo string, o Opciones, args ...string) *Lanzado {
	t.Helper()
	exe, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	env := map[string]string{simular: modo}
	for k, v := range o.Env {
		env[k] = v
	}
	o.Env = env
	l, err := g.Lanzar(id, exe, args, o)
	if err != nil {
		t.Fatal(err)
	}
	return l
}

func gestor(t *testing.T) (*Gestor, chan evento) {
	t.Helper()
	ev := make(chan evento, 1000)
	g := Nuevo(func(_, tipo string, d any) { ev <- evento{tipo, d} })
	t.Cleanup(g.MatarTodo)
	return g, ev
}

// hastaListo espera a que los n claude hayan abierto a su hijo y a su nieto.
func hastaListo(t *testing.T, ev chan evento, n int) {
	t.Helper()
	for n > 0 {
		select {
		case e := <-ev:
			if e.tipo == "stdout" {
				n -= strings.Count(e.d.(string), "listo")
			}
		case <-time.After(15 * time.Second):
			t.Fatalf("faltaron arrancar %d", n)
		}
	}
}

// conMarca devuelve los procesos vivos que tienen la marca en su línea de comando.
func conMarca(t *testing.T, marca string) []Info {
	t.Helper()
	L, err := Todos()
	if err != nil {
		t.Fatal(err)
	}
	var r []Info
	for _, p := range L {
		if strings.Contains(p.Cmd, marca) {
			r = append(r, p)
		}
	}
	return r
}

func hastaQueden(t *testing.T, marca string, n int) {
	t.Helper()
	var L []Info
	for fin := time.Now().Add(5 * time.Second); time.Now().Before(fin); time.Sleep(50 * time.Millisecond) {
		if L = conMarca(t, marca); len(L) == n {
			return
		}
	}
	t.Fatalf("hay %d procesos, esperaba %d: %+v", len(L), n, L)
}

func nuevaMarca() string { return fmt.Sprintf("claude-simulado-%d", time.Now().UnixNano()) }

func TestClaudeRecibeTodoSinCambios(t *testing.T) {
	g, ev := gestor(t)
	dir := t.TempDir()
	args := []string{"--append-system-prompt", "dos\nlíneas\r\n\ty \"comillas\"", `'simple' $HOME ${X} $(id) ` + "`id`", "áéñ 🐝 e\u0301", `termina en barra \`, `c:\x\"y\\`,
		`"`, `\"`, `%PATH% & | > < ^ ! ; *`, "", " ", "--", "-n", "K=V", "/mnt/c/Mis Cosas", strings.Repeat("ñ", 8000)}
	pedido := "línea 1\n\"dos\" $HOME 🐝\n" + strings.Repeat("ñandú ", 40_000)
	claude(t, g, "p", "contesta", Opciones{Cwd: dir, Env: map[string]string{"GX_T": "con espacio $X\n\"ñ\""}}, args...)
	if err := g.Escribir("p", pedido, true); err != nil {
		t.Fatal(err)
	}
	out, tipos := hastaCerrar(t, ev)
	var r recibido
	if err := json.Unmarshal([]byte(out), &r); err != nil {
		t.Fatalf("%v en %.300q", err, out)
	}
	if !reflect.DeepEqual(r.Args, args) {
		t.Errorf("argumentos\n%.600q\nesperaba\n%.600q", r.Args, args)
	}
	if r.Var != "con espacio $X\n\"ñ\"" || r.Pedido != pedido {
		t.Errorf("variable %q, pedido de %d bytes, esperaba %d", r.Var, len(r.Pedido), len(pedido))
	}
	// Se comparan las carpetas y no los textos: en Windows la temporal puede venir con el nombre corto.
	a, errA := os.Stat(r.Cwd)
	b, errB := os.Stat(dir)
	if errA != nil || errB != nil || !os.SameFile(a, b) {
		t.Errorf("corrió en %q, esperaba %q", r.Cwd, dir)
	}
	if n := len(tipos); n < 3 || tipos[n-2] != "exit" {
		t.Errorf("%v", tipos)
	}
}

func TestCancelarClaudeNoDejaNada(t *testing.T) {
	g, ev := gestor(t)
	m := nuevaMarca()
	claude(t, g, "p", "trabaja", Opciones{Cwd: os.TempDir()}, m, "2")
	hastaListo(t, ev, 1)
	hastaQueden(t, m, 3)
	if err := g.Matar("p"); err != nil {
		t.Fatal(err)
	}
	hastaCerrar(t, ev)
	hastaQueden(t, m, 0)
	if err := g.Escribir("p", "x", false); err == nil || !strings.HasPrefix(err.Error(), "ESRCH") {
		t.Errorf("después de cancelar: %v", err)
	}
}

// Al cerrar la app se cortan todos los que estaban trabajando.
func TestCerrarConVariosClaudeNoDejaNada(t *testing.T) {
	g, ev := gestor(t)
	m := nuevaMarca()
	for _, id := range []string{"a", "b", "c"} {
		claude(t, g, id, "trabaja", Opciones{Cwd: os.TempDir()}, m, "2")
	}
	hastaListo(t, ev, 3)
	hastaQueden(t, m, 9)
	g.MatarTodo()
	for range 3 {
		hastaCerrar(t, ev)
	}
	hastaQueden(t, m, 0)
}

// Un claude que terminó su turno y sigue vivo se cierra sin tocar lo que dejó corriendo.
func TestClaudeSueltoDejaASusHijos(t *testing.T) {
	g, ev := gestor(t)
	m := nuevaMarca()
	l := claude(t, g, "p", "trabaja", Opciones{Cwd: os.TempDir()}, m, "2")
	hastaListo(t, ev, 1)
	L, err := g.Arbol("p")
	// Pueden aparecer otros, como conhost.exe en Windows.
	var propios []Info
	for _, p := range L {
		if strings.Contains(p.Cmd, m) {
			propios = append(propios, p)
		}
	}
	if err != nil || len(propios) != 2 || propios[0].Ppid != l.Pid || propios[1].Ppid != propios[0].Pid {
		t.Fatalf("árbol de %d: %+v %v", l.Pid, L, err)
	}
	t.Cleanup(func() { MatarArbol(propios[0].Pid) })
	g.Soltar("p")
	if err := g.Matar("p"); err != nil {
		t.Fatal(err)
	}
	hastaCerrar(t, ev)
	hastaQueden(t, m, 2)
	MatarArbol(propios[0].Pid)
	hastaQueden(t, m, 0)
}
