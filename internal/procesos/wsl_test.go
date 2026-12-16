package procesos

// Pruebas con una distro de verdad. Sin WSL se saltean.

import (
	"fmt"
	"strings"
	"testing"
	"time"

	"gestos/internal/wsl"
)

func distro(t *testing.T) string {
	t.Helper()
	D := wsl.Distros()
	if len(D) == 0 {
		t.Skip("no hay distros de WSL")
	}
	return D[0]
}

func enWsl(t *testing.T, o Opciones, exe string, args ...string) (*Gestor, chan evento, int) {
	t.Helper()
	ev := make(chan evento, 1000)
	g := Nuevo(func(_, tipo string, d any) { ev <- evento{tipo, d} })
	l, err := g.Lanzar("p", exe, args, o)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(g.MatarTodo)
	return g, ev, l.Pid
}

// vivos cuenta los procesos de la distro que tienen el texto en su línea de comando.
func vivos(t *testing.T, d, texto string) int {
	t.Helper()
	L, err := wsl.Procesos(d)
	if err != nil {
		t.Fatal(err)
	}
	n := 0
	for _, p := range L {
		if strings.Contains(p.Cmd, texto) {
			n++
		}
	}
	return n
}

func hastaVivos(t *testing.T, d, texto string, n int) {
	t.Helper()
	for range 40 {
		if vivos(t, d, texto) == n {
			return
		}
		time.Sleep(200 * time.Millisecond)
	}
	t.Fatalf("hay %d procesos con %q, esperaba %d", vivos(t, d, texto), texto, n)
}

func TestWslPasaTodoSinCambios(t *testing.T) {
	d := distro(t)
	args := []string{`comilla " doble`, `'simple' $HOME $(id) ` + "`id`", "áéñ 🐝", "dos\nlíneas\n", `barra \`, `c:\x\"y`, "%PATH% & | > < ^ !", "", "*", "--", "-n", "K=V"}
	g, ev, pid := enWsl(t, Opciones{Distro: d, Cwd: "/usr", Env: map[string]string{"GX_T": "con espacio $X"}}, "/bin/sh",
		append([]string{"-c", `printf '%s\037' "$PWD" "$GX_T" "$$" "$@"; cat; echo mal >&2`, "sh"}, args...)...)
	if err := g.Escribir("p", "entrada ñ", false); err != nil {
		t.Fatal(err)
	}
	if err := g.Escribir("p", "", true); err != nil {
		t.Fatal(err)
	}
	var out, errs string
	for e := range ev {
		if e.tipo == "stdout" {
			out += e.d.(string)
		} else if e.tipo == "stderr" {
			errs += e.d.(string)
		} else if e.tipo == "close" {
			break
		}
	}
	espera := strings.Join(append([]string{"/usr", "con espacio $X", fmt.Sprint(pid)}, args...), "\x1f") + "\x1fentrada ñ"
	if out != espera {
		t.Errorf("salió\n%q\nesperaba\n%q", out, espera)
	}
	if errs != "mal\n" {
		t.Errorf("stderr: %q", errs)
	}
}

func TestWslMatarNoDejaNada(t *testing.T) {
	d := distro(t)
	// Uno ignora SIGTERM, otro cambia de sesión, otro queda huérfano y otro arranca sin heredar el entorno.
	m := fmt.Sprintf("31%d", time.Now().UnixNano()%1e6)
	g, ev, _ := enWsl(t, Opciones{Distro: d, Cwd: "~"}, "/bin/sh", "-c",
		`trap '' TERM HUP; setsid sleep `+m+`.1 & (setsid sleep `+m+`.2 &) ; env -i sleep `+m+`.3 & sleep `+m+`.4; sleep `+m+`.5`)
	hastaVivos(t, d, "sleep "+m+".4", 2) // el sh y su hijo
	if err := g.Matar("p"); err != nil {
		t.Fatal(err)
	}
	if n := vivos(t, d, m); n > 0 {
		t.Errorf("quedaron %d procesos en la distro", n)
	}
	hastaCerrar(t, ev)
	if err := g.Matar("p"); err != nil {
		t.Error(err)
	}
}

func TestWslSueltoDejaALosHijos(t *testing.T) {
	d := distro(t)
	m := fmt.Sprintf("32%d", time.Now().UnixNano()%1e6)
	g, ev, pid := enWsl(t, Opciones{Distro: d, Cwd: "~"}, "/bin/sh", "-c", `setsid sleep `+m+` & exec sleep 999`+m)
	hastaVivos(t, d, "sleep "+m, 1)
	L, err := g.Arbol("p")
	if err != nil || len(L) != 1 || L[0].Ppid != pid || L[0].Nombre != "sleep" || L[0].Cmd != "sleep "+m {
		t.Errorf("árbol de %d: %+v %v", pid, L, err)
	}
	g.Soltar("p")
	if err := g.Matar("p"); err != nil {
		t.Fatal(err)
	}
	hastaCerrar(t, ev)
	if a, b := vivos(t, d, "sleep 999"+m), vivos(t, d, "sleep "+m); a != 0 || b != 1 {
		t.Errorf("principal %d, hijo %d", a, b)
	}
	if len(L) == 1 {
		_, _ = wsl.Script(5*time.Second, d, `kill "$1"`, fmt.Sprint(L[0].Pid))
	}
}

func TestWslQueNoArranca(t *testing.T) {
	d := distro(t)
	_, ev, _ := enWsl(t, Opciones{Distro: "no-existe", Cwd: "~"}, "sh")
	if _, tipos := hastaCerrar(t, ev); len(tipos) < 2 {
		t.Errorf("%v", tipos)
	}
	_, ev, _ = enWsl(t, Opciones{Distro: d, Cwd: "/no/existe"}, "sh")
	for e := range ev {
		if e.tipo == "exit" {
			if c := e.d.([]any)[0]; c != 125 {
				t.Errorf("con una carpeta que no existe salió con %v", c)
			}
			break
		}
	}
}
