// Package pty abre un proceso dentro de una pseudoterminal sin ventana, para manejar programas interactivos por
// stdin/stdout. Uso: p, err := pty.Start(programa y argumentos, dir, 160, 50); p.Write(...); p.Close().
package pty

import (
	"fmt"
	"io"
	"os"
	"os/exec"
	"sync"
	"syscall"

	"golang.org/x/sys/unix"
)

type Proc struct {
	cmd     *exec.Cmd
	Pid     int
	maestro *os.File
	fin     chan struct{}
	cerrado sync.Once
}

func Start(args []string, dir string, cols, filas int16) (*Proc, error) {
	// Sin bloqueo, para que Close corte una lectura que esté esperando.
	fd, err := unix.Open("/dev/ptmx", unix.O_RDWR|unix.O_NOCTTY|unix.O_CLOEXEC|unix.O_NONBLOCK, 0)
	if err != nil {
		return nil, err
	}
	m := os.NewFile(uintptr(fd), "/dev/ptmx")
	n, err := unix.IoctlGetInt(fd, unix.TIOCGPTN)
	if err == nil {
		err = unix.IoctlSetPointerInt(fd, unix.TIOCSPTLCK, 0)
	}
	if err == nil {
		err = unix.IoctlSetWinsize(fd, unix.TIOCSWINSZ, &unix.Winsize{Row: uint16(filas), Col: uint16(cols)})
	}
	if err != nil {
		m.Close()
		return nil, err
	}
	s, err := os.OpenFile(fmt.Sprintf("/dev/pts/%d", n), os.O_RDWR|unix.O_NOCTTY, 0)
	if err != nil {
		m.Close()
		return nil, err
	}
	defer s.Close()
	c := exec.Command(args[0], args[1:]...)
	c.Dir = dir
	c.Env = append(os.Environ(), "TERM=xterm-256color")
	c.Stdin, c.Stdout, c.Stderr = s, s, s
	c.SysProcAttr = &syscall.SysProcAttr{Setsid: true, Setctty: true}
	if err := c.Start(); err != nil {
		m.Close()
		return nil, err
	}
	p := &Proc{cmd: c, Pid: c.Process.Pid, maestro: m, fin: make(chan struct{})}
	go func() { _ = c.Wait(); close(p.fin) }()
	return p, nil
}

func (p *Proc) Write(b []byte) (int, error) { return p.maestro.Write(b) }

func (p *Proc) Reader() io.Reader { return p.maestro }

func (p *Proc) Wait() { <-p.fin }

// Close cierra la terminal: lo que siga corriendo adentro recibe SIGHUP.
func (p *Proc) Close() { p.cerrado.Do(func() { p.maestro.Close() }) }
