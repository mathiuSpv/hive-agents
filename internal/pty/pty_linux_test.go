package pty

import (
	"strings"
	"testing"
	"time"
)

func TestStart(t *testing.T) {
	d := t.TempDir()
	p, err := Start([]string{"/bin/sh", "-c", `test -t 0 && echo terminal; stty size; pwd; read -r x; echo "leyó $x"; sleep 60`}, d, 160, 50)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := p.Write([]byte("hola\n")); err != nil {
		t.Fatal(err)
	}
	var s strings.Builder
	cortado := make(chan struct{})
	listo := make(chan struct{}, 1)
	go func() {
		defer close(cortado)
		b := make([]byte, 1024)
		for {
			n, err := p.Reader().Read(b)
			s.Write(b[:n])
			if strings.Contains(s.String(), "leyó hola") {
				select {
				case listo <- struct{}{}:
				default:
				}
			}
			if err != nil {
				return
			}
		}
	}()
	select {
	case <-listo:
	case <-time.After(10 * time.Second):
		t.Fatal("no contestó")
	}
	// Cerrar corta la lectura que está esperando y termina el programa.
	p.Close()
	for _, c := range []<-chan struct{}{cortado, p.fin} {
		select {
		case <-c:
		case <-time.After(10 * time.Second):
			t.Fatal("no cerró")
		}
	}
	for _, e := range []string{"terminal", "50 160", d} {
		if !strings.Contains(s.String(), e) {
			t.Errorf("falta %q en %q", e, s.String())
		}
	}
}
