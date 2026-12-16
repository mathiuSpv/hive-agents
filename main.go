// HiveAgents: app de escritorio para Windows que muestra el tablero (paquete web) en una ventana WebView2
// y le da acceso a archivos y procesos locales a través de web/src/shim.ts. Queda en la bandeja al cerrar la ventana.
// Compilar: go generate ./web && go build -ldflags "-H windowsgui -s -w" -o HiveAgents.exe .   Estado y logs: ~/.gestos.
package main

import (
	_ "embed"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"runtime"

	"gestos/internal/puente"
	"gestos/internal/ventana"
	"gestos/web"
)

//go:embed assets/icon.png
var icono []byte

func main() {
	runtime.LockOSThread()
	if !ventana.UnicaInstancia() {
		return
	}
	home, _ := os.UserHomeDir()
	data := filepath.Join(home, ".gestos")
	_ = os.MkdirAll(data, 0o755)

	v := ventana.Abrir(data, icono)
	if v == nil {
		ventana.Mensaje("HiveAgents", "No se pudo abrir la ventana: falta el runtime de Microsoft Edge WebView2.")
		return
	}
	p := puente.Nuevo(home, data, v)
	if err := v.Preparar(web.Shim(), "gx_call", p.Llamar); err != nil {
		ventana.Mensaje("HiveAgents", "No se pudo preparar el puente: "+err.Error())
		return
	}
	v.IniciarBandeja()

	url, err := servirPagina()
	if err != nil {
		ventana.Mensaje("HiveAgents", "No se pudo preparar la página: "+err.Error())
		return
	}
	v.Correr(url)

	p.Terminar()
	v.Cerrar()
}

// servirPagina sirve el tablero en 127.0.0.1 con un puerto libre: así la página corre en un contexto
// seguro (crypto.randomUUID, portapapeles). Solo entrega la interfaz; el puente va por gx_call, no por HTTP.
func servirPagina() (string, error) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return "", err
	}
	go func() { _ = http.Serve(ln, web.Servir()) }()
	return "http://" + ln.Addr().String() + "/", nil
}
