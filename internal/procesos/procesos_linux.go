package procesos

import (
	"bytes"
	"errors"
	"fmt"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"syscall"
	"time"

	"github.com/godbus/dbus/v5"

	"gestos/internal/errno"
	"gestos/internal/wsl"
)

// consola arma un comando de sh. El PATH ya viene sin carpetas relativas (ver entorno), así que no corre nada del repo.
func consola(comando string, env []string, id string) *exec.Cmd {
	c := exec.Command("/bin/sh", "-c", comando)
	c.Env = env
	preparar(c, id)
	return c
}

// preparar pone el programa en un grupo propio, para que un Ctrl+C en la terminal de HiveAgents no lo corte antes de
// guardar, y le pone la marca con la que matar encuentra a sus hijos.
func preparar(c *exec.Cmd, id string) {
	c.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	c.Env = append(c.Env, wsl.Marca+id)
}

// matar termina el proceso con todos sus hijos o, con solo, nada más que el proceso.
func matar(p *os.Process, id string, solo bool) error {
	raiz := p.Pid
	if p.Signal(syscall.Signal(0)) != nil {
		raiz = 0 // ya terminó: ese PID puede ser de otro
	}
	return terminar(raiz, id, solo)
}

// MatarArbol termina el proceso y todos sus hijos.
func MatarArbol(pid int) { _ = terminar(pid, "", false) }

const (
	esperaTerm = 2 * time.Second
	esperaKill = 8 * time.Second
)

// terminar junta la raíz, sus descendientes y los que tienen la marca: un hijo pudo cambiar de padre o de sesión, o
// arrancar sin heredar el entorno. Les pide que terminen y a los 2 segundos corta los que queden.
func terminar(raiz int, id string, solo bool) error {
	var arbol []Info
	if raiz > 1 {
		L, err := Todos()
		if err != nil {
			return err
		}
		for _, p := range L {
			if p.Pid == raiz {
				arbol = append(arbol, p)
			}
		}
		if !solo {
			arbol = append(arbol, descendientes(L, raiz)...)
		}
	}
	vivos := func() []int {
		var r []int
		for _, p := range arbol {
			if x, ok := leer(p.Pid); ok && x.T == p.T {
				r = append(r, p.Pid)
			}
		}
		if id != "" && !solo {
			r = append(r, marcados(id)...)
		}
		return r
	}
	antes, pidio := time.Now(), false
	for {
		L := vivos()
		if len(L) == 0 {
			return nil
		}
		pasaron := time.Since(antes)
		if pasaron > esperaKill {
			return fmt.Errorf("EIO: quedaron vivos: %v", L)
		}
		for _, pid := range L {
			if pasaron > esperaTerm {
				_ = syscall.Kill(pid, syscall.SIGKILL)
			} else if !pidio {
				_ = syscall.Kill(pid, syscall.SIGTERM)
			}
		}
		pidio = true
		time.Sleep(50 * time.Millisecond)
	}
}

// pids devuelve los procesos que hay ahora.
func pids() ([]int, error) {
	D, err := os.ReadDir("/proc")
	if err != nil {
		return nil, errno.De(err)
	}
	var r []int
	for _, d := range D {
		if pid, err := strconv.Atoi(d.Name()); err == nil {
			r = append(r, pid)
		}
	}
	return r, nil
}

// marcados devuelve los procesos que tienen la marca en su entorno.
func marcados(id string) []int {
	P, _ := pids()
	var r []int
	for _, pid := range P {
		b, err := os.ReadFile(fmt.Sprintf("/proc/%d/environ", pid))
		if err == nil && bytes.Contains(b, []byte(wsl.Marca+id)) && pid != os.Getpid() {
			r = append(r, pid)
		}
	}
	return r
}

// leer devuelve un proceso, o false si no está o si ya terminó y solo falta que su padre lo recoja.
func leer(pid int) (Info, bool) {
	stat, err := os.ReadFile(fmt.Sprintf("/proc/%d/stat", pid))
	if err != nil {
		return Info{}, false
	}
	x, estado, ok := wsl.LeerStat(string(stat))
	if !ok || estado == "Z" || estado == "X" {
		return Info{}, false
	}
	cmd, _ := os.ReadFile(fmt.Sprintf("/proc/%d/cmdline", pid))
	return Info{x.Pid, x.Ppid, x.Nombre, string(bytes.TrimSpace(bytes.ReplaceAll(cmd, []byte{0}, []byte{' '}))), x.T}, true
}

// Todos devuelve los procesos de la máquina.
func Todos() ([]Info, error) {
	P, err := pids()
	if err != nil {
		return nil, err
	}
	r := make([]Info, 0, len(P))
	for _, pid := range P {
		if p, ok := leer(pid); ok {
			r = append(r, p)
		}
	}
	return r, nil
}

// suelto arranca un programa que sigue abierto aunque se cierre HiveAgents.
func suelto(c *exec.Cmd) error {
	c.SysProcAttr = &syscall.SysProcAttr{Setsid: true}
	if err := c.Start(); err != nil {
		return errno.De(err)
	}
	listo := make(chan error, 1)
	go func() { listo <- c.Wait() }()
	// xdg-open avisa enseguida si no hay con qué abrirlo, pero puede quedarse hasta que se cierre el programa.
	select {
	case err := <-listo:
		if err != nil {
			return fmt.Errorf("EIO: %s: %w", filepath.Base(c.Path), err)
		}
	case <-time.After(2 * time.Second):
	}
	return nil
}

// Abrir abre un archivo o una carpeta con su programa de siempre.
func Abrir(ruta string) error {
	c := exec.Command("xdg-open", ruta)
	if errors.Is(c.Err, exec.ErrNotFound) {
		return errors.New("ENOENT: falta xdg-open (paquete xdg-utils)")
	}
	return suelto(c)
}

// Mostrar abre la carpeta del archivo y, si el administrador de archivos lo permite, lo deja seleccionado.
func Mostrar(ruta string) error {
	if bus, err := dbus.ConnectSessionBus(); err == nil {
		defer bus.Close()
		u := (&url.URL{Scheme: "file", Path: ruta}).String()
		if bus.Object("org.freedesktop.FileManager1", "/org/freedesktop/FileManager1").Call("org.freedesktop.FileManager1.ShowItems", 0, []string{u}, "").Err == nil {
			return nil
		}
	}
	return Abrir(filepath.Dir(ruta))
}
