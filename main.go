// HiveAgents: app de escritorio para Windows y Linux que muestra el tablero (paquete web) en una ventana propia y le da
// acceso a archivos y procesos locales a través de web/src/shim.ts. La ventana es WebView2 en Windows y Chrome en Linux.
// Compilar: go generate ./web && go build -ldflags "-H windowsgui -s -w" -o HiveAgents.exe .   Estado y logs: ~/.gestos.
package main

import (
	_ "embed"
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
	home, _ := os.UserHomeDir()
	data := filepath.Join(home, ".gestos")
	_ = os.MkdirAll(data, 0o700)
	if !ventana.UnicaInstancia(data) {
		return
	}

	v, err := ventana.Abrir(data, icono)
	if err != nil {
		ventana.Mensaje("HiveAgents", "No se pudo abrir la ventana: "+err.Error())
		return
	}
	p := puente.Nuevo(home, data, v)
	if err := v.Preparar(web.Shim(), "gx_call", p.Llamar); err != nil {
		ventana.Mensaje("HiveAgents", "No se pudo preparar el puente: "+err.Error())
		return
	}
	v.IniciarBandeja()
	if err := v.Correr(web.Servir(), p.Terminar); err != nil {
		ventana.Mensaje("HiveAgents", "No se pudo mostrar la página: "+err.Error())
	}

	p.Terminar()
	v.Cerrar()
}
