// HiveAgents: app de escritorio para Windows que muestra el tablero (web/index.html) en una ventana WebView2
// y le da acceso a archivos y procesos locales a través de shim.js. Queda en la bandeja al cerrar la ventana.
// Compilar: go build -ldflags "-H windowsgui -s -w" -o HiveAgents.exe .   Estado y logs: ~/.gestos.
package main

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"sync"
	"time"

	"fyne.io/systray"
	webview2 "github.com/jchv/go-webview2"
)

//go:embed web/index.html
var page string

//go:embed shim.js
var shim string

type app struct {
	w        webview2.WebView
	home     string
	data     string
	hwnd     uintptr
	mu       sync.Mutex
	procs    map[string]*proc
	saliendo bool
	trayOK   bool
	avisado  bool
	trayKey  string
	icoPath  string
}

func main() {
	runtime.LockOSThread()
	if !unicaInstancia() {
		return
	}
	home, _ := os.UserHomeDir()
	data := filepath.Join(home, ".gestos")
	_ = os.MkdirAll(data, 0o755)
	nitido()
	idProceso()
	ancho, alto := tamanoInicial(1440, 900)

	w := webview2.NewWithOptions(webview2.WebViewOptions{
		AutoFocus: true,
		DataPath:  filepath.Join(data, "webview"),
		WindowOptions: webview2.WindowOptions{
			Title:  "HiveAgents",
			Width:  ancho,
			Height: alto,
			Center: true,
		},
	})
	if w == nil {
		mensaje("HiveAgents", "No se pudo abrir la ventana: falta el runtime de Microsoft Edge WebView2.")
		return
	}
	a := &app{w: w, home: home, data: data, procs: map[string]*proc{}, icoPath: filepath.Join(data, "gestos.ico")}
	a.hwnd = uintptr(w.Window())
	a.engancharVentana()
	a.engancharDrop()
	idVentana(a.hwnd)
	idAccesos()

	w.Init(shim)
	if err := w.Bind("gx_call", a.call); err != nil {
		mensaje("HiveAgents", "No se pudo preparar el puente: "+err.Error())
		return
	}

	iniciarTray, terminarTray := systray.RunWithExternalLoop(a.trayListo, func() {})
	iniciarTray()

	url, err := servirPagina()
	if err != nil {
		mensaje("HiveAgents", "No se pudo preparar la página: "+err.Error())
		return
	}
	w.Navigate(url)
	w.Run()

	a.matarTodo()
	terminarTray()
	w.Destroy()
}

// call recibe cada llamada de la página y responde por __gx.done sin bloquear la ventana.
func (a *app) call(id int, metodo string, args string) {
	go func() {
		var v []json.RawMessage
		if err := json.Unmarshal([]byte(args), &v); err != nil {
			a.responder(id, nil, fmt.Errorf("EINVAL: %v", err))
			return
		}
		if metodo == "log" {
			a.registrar(arg[string](v, 0))
			return
		}
		res, err := a.despachar(metodo, v)
		if err != nil {
			a.registrar(metodo + ": " + err.Error())
		}
		a.responder(id, res, err)
	}()
}

func (a *app) responder(id int, res any, err error) {
	if err != nil {
		msg, _ := json.Marshal(err.Error())
		a.eval(fmt.Sprintf("__gx.done(%d,false,%s)", id, msg))
		return
	}
	b, e := json.Marshal(res)
	if e != nil {
		msg, _ := json.Marshal("EINVAL: " + e.Error())
		a.eval(fmt.Sprintf("__gx.done(%d,false,%s)", id, msg))
		return
	}
	a.eval(fmt.Sprintf("__gx.done(%d,true,%s)", id, b))
}

func (a *app) emitir(id, tipo string, d any) {
	b, _ := json.Marshal(d)
	ib, _ := json.Marshal(id)
	tb, _ := json.Marshal(tipo)
	a.eval(fmt.Sprintf("__gx.ev(%s,%s,%s)", ib, tb, b))
}

func (a *app) eval(js string) {
	a.w.Dispatch(func() { a.w.Eval(js) })
}

// registrar deja una línea en ~/.gestos/gestos.log con errores de la página y del puente.
func (a *app) registrar(s string) {
	f, err := os.OpenFile(filepath.Join(a.data, "gestos.log"), os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o644)
	if err != nil {
		return
	}
	defer f.Close()
	fmt.Fprintf(f, "%s %s\n", time.Now().Format(time.RFC3339), s)
}

// servirPagina sirve el tablero en 127.0.0.1 con un puerto libre: así la página corre en un contexto
// seguro (crypto.randomUUID, portapapeles). Solo entrega el HTML; el puente va por gx_call, no por HTTP.
func servirPagina() (string, error) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return "", err
	}
	mux := http.NewServeMux()
	mux.HandleFunc("/", func(rw http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/" {
			http.NotFound(rw, r)
			return
		}
		rw.Header().Set("Content-Type", "text/html; charset=utf-8")
		rw.Header().Set("Cache-Control", "no-store")
		_, _ = rw.Write([]byte(page))
	})
	go func() { _ = http.Serve(ln, mux) }()
	return "http://" + ln.Addr().String() + "/", nil
}

func (a *app) salir() {
	a.mu.Lock()
	a.saliendo = true
	a.mu.Unlock()
	a.w.Dispatch(func() { a.w.Terminate() })
}
