package ventana

import (
	"sync/atomic"
	"testing"
	"time"

	webview2 "github.com/jchv/go-webview2"
)

type webFalsa struct {
	webview2.WebView
	js         atomic.Value
	terminadas atomic.Int32
}

func (w *webFalsa) Dispatch(f func()) { f() }
func (w *webFalsa) Eval(js string)    { w.js.Store(js) }
func (w *webFalsa) Terminate()        { w.terminadas.Add(1) }

func TestSalirEsperaALaPagina(t *testing.T) {
	esperaSalida = 200 * time.Millisecond
	t.Cleanup(func() { esperaSalida = 3 * time.Second })
	w := &webFalsa{}
	v := &Ventana{w: w}
	v.Salir()
	if w.terminadas.Load() != 0 || w.js.Load() != "__gx.salir()" {
		t.Fatalf("tiene que pedirle a la página que guarde antes de terminar: %v, %v", w.terminadas.Load(), w.js.Load())
	}
	v.Terminar()
	time.Sleep(300 * time.Millisecond)
	if n := w.terminadas.Load(); n != 1 || !v.saliendo {
		t.Errorf("terminó %d veces", n)
	}
}

func TestSalirSiLaPaginaNoContesta(t *testing.T) {
	esperaSalida = 50 * time.Millisecond
	t.Cleanup(func() { esperaSalida = 3 * time.Second })
	w := &webFalsa{}
	(&Ventana{w: w}).Salir()
	time.Sleep(300 * time.Millisecond)
	if n := w.terminadas.Load(); n != 1 {
		t.Errorf("terminó %d veces", n)
	}
}
