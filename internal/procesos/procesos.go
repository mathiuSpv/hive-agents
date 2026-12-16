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
	"gestos/internal/wsl"
)

// Opciones de un comando. Timeout va en milisegundos (0 es sin límite) y solo lo usa Ejecutar, igual que Input. Distro
// solo la usa Lanzar: el programa corre en esa distro de WSL, y Cwd y Env son de Linux.
type Opciones struct {
	Cwd     string            `json:"cwd"`
	Env     map[string]string `json:"env"`
	Timeout int               `json:"timeout"`
	Input   string            `json:"input"`
	Distro  string            `json:"distro"`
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
	fin    chan struct{} // se cierra cuando termina
	linux  *enLinux      // nil si es un programa de Windows
}

// enLinux es la parte de WSL de un proceso: cmd es el wsl.exe que lo conecta con Windows.
type enLinux struct {
	distro, id string
	pid        atomic.Int64
	arranco    chan struct{} // se cierra cuando se sabe el PID
}

// esperarPid espera el PID de Linux. Devuelve 0 si el proceso terminó antes o si tarda demasiado.
func (p *proc) esperarPid(limite time.Duration) int {
	select {
	case <-p.linux.arranco:
	case <-p.fin:
	case <-time.After(limite):
	}
	return int(p.linux.pid.Load())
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

// Ejecutar corre un comando de cmd.exe y espera a que termine. Si pasa el tiempo, lo corta con todos sus hijos. Los
// programas se buscan solo en el PATH: sin eso, cmd.exe correría primero un gh.cmd que esté en la carpeta del repo.
func Ejecutar(comando string, o Opciones) (*Resultado, error) {
	c := win32.Oculto(os.Getenv("ComSpec"), `cmd.exe /d /s /c "`+comando+`"`)
	if c.Path == "" {
		c = win32.Oculto("cmd.exe", `cmd.exe /d /s /c "`+comando+`"`)
	}
	c.Dir = o.Cwd
	c.Env = append(entorno(o.Env), "NoDefaultCurrentDirectoryInExePath=1")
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

// Lanzar arranca un programa y sigue su salida. o.Cwd tiene que venir resuelta. En una distro de WSL espera a que el
// programa arranque, porque la distro puede estar apagada, y devuelve su PID de Linux.
func (g *Gestor) Lanzar(id, comando string, args []string, o Opciones) (*Lanzado, error) {
	p := &proc{fin: make(chan struct{})}
	c := exec.Command(comando, args...)
	if o.Distro == "" {
		c.Dir = o.Cwd
		c.Env = entorno(o.Env)
	} else {
		p.linux = &enLinux{distro: o.Distro, id: wsl.NuevoID(), arranco: make(chan struct{})}
		L, err := wsl.Programa{Distro: o.Distro, Cwd: o.Cwd, Env: o.Env, Exe: comando, Args: args, ID: p.linux.id}.Linea()
		if err != nil {
			return nil, err
		}
		c = exec.Command(L[0], L[1:]...)
		c.Env = entorno(map[string]string{"WSL_UTF8": "1"})
	}
	c.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: win32.SinVentana}
	p.cmd = c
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
	p.stdin = in
	g.mu.Lock()
	g.procs[id] = p
	g.mu.Unlock()
	fin := make(chan struct{}, 2)
	var cerrado atomic.Bool
	leer := func(r io.ReadCloser, tipo string) {
		defer r.Close()
		buf := make([]byte, 32*1024)
		var resto []byte
		// La primera línea de stderr de un programa de WSL es su PID: hasta que llega no se emite nada.
		faltaPid := p.linux != nil && tipo == "stderr"
		for {
			n, err := r.Read(buf)
			if n > 0 && !cerrado.Load() {
				d := append(resto, buf[:n]...)
				if faltaPid {
					pid, sin := wsl.SacarPid(d)
					if pid == 0 {
						resto = append([]byte(nil), d...)
						continue
					}
					faltaPid = false
					p.linux.pid.Store(int64(pid))
					close(p.linux.arranco)
					d = sin
				}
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
		close(p.fin)
		g.emitir(id, "exit", []any{code, nil})
		g.emitir(id, "close", []any{code, nil})
	}()
	if p.linux != nil {
		return &Lanzado{p.esperarPid(time.Minute)}, nil
	}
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
	p := g.buscar(id)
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

func (g *Gestor) buscar(id string) *proc {
	g.mu.Lock()
	defer g.mu.Unlock()
	return g.procs[id]
}

// Matar termina el proceso y sus hijos, o solo el proceso si antes se lo soltó. Si ya terminó no hace nada.
func (g *Gestor) Matar(id string) error {
	p := g.buscar(id)
	if p == nil || p.cmd.Process == nil {
		return nil
	}
	var err error
	if p.linux != nil {
		// Cerrar wsl.exe no alcanza: el programa puede seguir hasta el final de su turno.
		pid := p.esperarPid(10 * time.Second)
		if err = wsl.Matar(p.linux.distro, p.linux.id, pid, p.suelto.Load()); err == nil {
			// Sin el programa, wsl.exe se cierra solo y entrega lo último que salió.
			select {
			case <-p.fin:
				return nil
			case <-time.After(2 * time.Second):
			}
		}
	}
	if p.suelto.Load() {
		_ = p.cmd.Process.Kill()
	} else {
		win32.MatarArbol(p.cmd.Process.Pid)
	}
	return err
}

// Soltar hace que Matar deje vivos a los hijos del proceso.
func (g *Gestor) Soltar(id string) {
	if p := g.buscar(id); p != nil {
		p.suelto.Store(true)
	}
}

// MatarTodo termina los que quedan, todos a la vez: en WSL cada uno puede tardar unos segundos.
func (g *Gestor) MatarTodo() {
	g.mu.Lock()
	ids := make([]string, 0, len(g.procs))
	for id := range g.procs {
		ids = append(ids, id)
	}
	g.mu.Unlock()
	var wg sync.WaitGroup
	for _, id := range ids {
		wg.Go(func() { _ = g.Matar(id) })
	}
	wg.Wait()
}
