// Package procesos corre los comandos que pide la página: los cortos con Ejecutar y los de salida en vivo con un Gestor.
package procesos

import (
	"bytes"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"time"
	"unicode/utf8"

	"gestos/internal/errno"
	"gestos/internal/win32"
)

// Opciones de un comando. Timeout va en milisegundos (0 es sin límite) y solo lo usa Ejecutar, igual que Input.
type Opciones struct {
	Cwd     string            `json:"cwd"`
	Env     map[string]string `json:"env"`
	Timeout int               `json:"timeout"`
	Input   string            `json:"input"`
}

type Resultado struct {
	Stdout    string  `json:"stdout"`
	Stderr    string  `json:"stderr"`
	Code      int     `json:"code"`
	Signal    *string `json:"signal"`
	Truncated bool    `json:"truncated"`
}

type Lanzado struct {
	Pid int `json:"pid"`
}

type proc struct {
	cmd    *exec.Cmd
	stdin  io.WriteCloser
	suelto atomic.Bool
}

// Gestor guarda los procesos con salida en vivo por el id que les puso la página. Avisa lo que pasa con emitir:
// "stdout" y "stderr" con texto, y al final "exit" y "close" con [código, nil].
type Gestor struct {
	emitir func(id, tipo string, d any)
	mu     sync.Mutex
	procs  map[string]*proc
}

func Nuevo(emitir func(id, tipo string, d any)) *Gestor {
	return &Gestor{emitir: emitir, procs: map[string]*proc{}}
}

func entorno(extra map[string]string) []string {
	env := os.Environ()
	for k, v := range extra {
		env = append(env, k+"="+v)
	}
	return env
}

// Ejecutar corre un comando de cmd.exe y espera a que termine. Si pasa el tiempo, lo corta con todos sus hijos.
func Ejecutar(comando string, o Opciones) (*Resultado, error) {
	c := win32.Oculto(os.Getenv("ComSpec"), `cmd.exe /d /s /c "`+comando+`"`)
	if c.Path == "" {
		c = win32.Oculto("cmd.exe", `cmd.exe /d /s /c "`+comando+`"`)
	}
	c.Dir = o.Cwd
	c.Env = entorno(o.Env)
	if o.Input != "" {
		c.Stdin = strings.NewReader(o.Input)
	}
	var out, errb bytes.Buffer
	c.Stdout, c.Stderr = &out, &errb
	if err := c.Start(); err != nil {
		return nil, errno.De(err)
	}
	listo := make(chan error, 1)
	go func() { listo <- c.Wait() }()
	var senal *string
	var err error
	if o.Timeout > 0 {
		select {
		case err = <-listo:
		case <-time.After(time.Duration(o.Timeout) * time.Millisecond):
			win32.MatarArbol(c.Process.Pid)
			err = <-listo
			s := "SIGTERM"
			senal = &s
		}
	} else {
		err = <-listo
	}
	code := 0
	var ee *exec.ExitError
	if errors.As(err, &ee) {
		code = ee.ExitCode()
	} else if err != nil {
		return nil, errno.De(err)
	}
	return &Resultado{Stdout: out.String(), Stderr: errb.String(), Code: code, Signal: senal}, nil
}

// Lanzar arranca un programa y sigue su salida. o.Cwd tiene que venir resuelta.
func (g *Gestor) Lanzar(id, comando string, args []string, o Opciones) (*Lanzado, error) {
	c := exec.Command(comando, args...)
	c.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: win32.SinVentana}
	c.Dir = o.Cwd
	c.Env = entorno(o.Env)
	in, err := c.StdinPipe()
	if err != nil {
		return nil, errno.De(err)
	}
	out, wOut, err := os.Pipe()
	if err != nil {
		return nil, errno.De(err)
	}
	er, wErr, err := os.Pipe()
	if err != nil {
		out.Close()
		wOut.Close()
		return nil, errno.De(err)
	}
	c.Stdout, c.Stderr = wOut, wErr
	if err := c.Start(); err != nil {
		out.Close()
		wOut.Close()
		er.Close()
		wErr.Close()
		return nil, errno.De(err)
	}
	wOut.Close()
	wErr.Close()
	g.mu.Lock()
	g.procs[id] = &proc{cmd: c, stdin: in}
	g.mu.Unlock()
	fin := make(chan struct{}, 2)
	var cerrado atomic.Bool
	leer := func(r io.ReadCloser, tipo string) {
		defer r.Close()
		buf := make([]byte, 32*1024)
		var resto []byte
		for {
			n, err := r.Read(buf)
			if n > 0 && !cerrado.Load() {
				d := append(resto, buf[:n]...)
				corte := finValido(d)
				resto = append([]byte(nil), d[corte:]...)
				if corte > 0 {
					g.emitir(id, tipo, string(d[:corte]))
				}
			}
			if err != nil {
				if len(resto) > 0 && !cerrado.Load() {
					g.emitir(id, tipo, string(resto))
				}
				fin <- struct{}{}
				return
			}
		}
	}
	go leer(out, "stdout")
	go leer(er, "stderr")
	go func() {
		st, err := c.Process.Wait()
		code := -1
		if err == nil {
			code = st.ExitCode()
		}
		espera := time.NewTimer(3 * time.Second)
		for quedan := 2; quedan > 0; {
			select {
			case <-fin:
				quedan--
			case <-espera.C:
				quedan = 0
			}
		}
		espera.Stop()
		cerrado.Store(true)
		_ = in.Close()
		g.mu.Lock()
		delete(g.procs, id)
		g.mu.Unlock()
		g.emitir(id, "exit", []any{code, nil})
		g.emitir(id, "close", []any{code, nil})
	}()
	return &Lanzado{c.Process.Pid}, nil
}

// finValido devuelve hasta dónde el bloque termina en un carácter UTF-8 completo.
func finValido(d []byte) int {
	for i := 1; i <= 3 && i <= len(d); i++ {
		b := d[len(d)-i]
		if b < 0x80 {
			return len(d)
		}
		if b >= 0xC0 {
			if utf8.FullRune(d[len(d)-i:]) {
				return len(d)
			}
			return len(d) - i
		}
	}
	return len(d)
}

// Escribir manda d a la entrada del proceso y, si cerrar es true, la cierra.
func (g *Gestor) Escribir(id, d string, cerrar bool) error {
	g.mu.Lock()
	p := g.procs[id]
	g.mu.Unlock()
	if p == nil {
		return fmt.Errorf("ESRCH: el proceso ya terminó")
	}
	if d != "" {
		if _, err := io.WriteString(p.stdin, d); err != nil {
			return errno.De(err)
		}
	}
	if cerrar {
		return errno.De(p.stdin.Close())
	}
	return nil
}

// Matar termina el proceso y sus hijos, o solo el proceso si antes se lo soltó.
func (g *Gestor) Matar(id string) {
	g.mu.Lock()
	p := g.procs[id]
	g.mu.Unlock()
	if p == nil || p.cmd.Process == nil {
		return
	}
	if p.suelto.Load() {
		_ = p.cmd.Process.Kill()
		return
	}
	win32.MatarArbol(p.cmd.Process.Pid)
}

// Soltar hace que Matar deje vivos a los hijos del proceso.
func (g *Gestor) Soltar(id string) {
	g.mu.Lock()
	p := g.procs[id]
	g.mu.Unlock()
	if p != nil {
		p.suelto.Store(true)
	}
}

func (g *Gestor) MatarTodo() {
	g.mu.Lock()
	ids := make([]string, 0, len(g.procs))
	for id := range g.procs {
		ids = append(ids, id)
	}
	g.mu.Unlock()
	for _, id := range ids {
		g.Matar(id)
	}
}
