// Package ventana es la ventana de HiveAgents y su integración con el sistema: una sola instancia, bandeja, íconos, avisos
// y rutas de archivos soltados. En Windows es WebView2; en Linux, Chrome en modo app con un puente por WebSocket.
package ventana

import (
	"encoding/base64"
	"encoding/json"
	"regexp"
	"strings"
	"time"
)

const titulo = "HiveAgents"

// esperaSalida es cuánto se espera a que la página guarde antes de terminar igual.
var esperaSalida = 3 * time.Second

// Salir le pide a la página que guarde lo pendiente. Ella contesta llamando a Terminar.
func (v *Ventana) Salir() {
	v.Ejecutar("__gx.salir()")
	time.AfterFunc(esperaSalida, v.Terminar)
}

var reTarea = regexp.MustCompile(`^([0-9a-f]{8})(-[0-9a-f-]*)?$`)

// recortado deja los primeros 300 caracteres: un aviso no muestra más.
func recortado(msg string) string {
	if r := []rune(msg); len(r) > 300 {
		return string(r[:300])
	}
	return msg
}

func pngDeDataURL(u string) []byte {
	i := strings.Index(u, ",")
	if !strings.HasPrefix(u, "data:image/png;base64,") || i < 0 {
		return nil
	}
	b, err := base64.StdEncoding.DecodeString(u[i+1:])
	if err != nil {
		return nil
	}
	return b
}

func jsonStr(v any) string { b, _ := json.Marshal(v); return string(b) }
