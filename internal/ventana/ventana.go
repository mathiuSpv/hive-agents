// Package ventana es la ventana de HiveAgents y su integración con Windows: una sola instancia, bandeja, íconos,
// agrupado en la barra de tareas, avisos y rutas de archivos soltados. Al cerrarla queda oculta en la bandeja.
package ventana

import (
	"path/filepath"
	"sync"
	"syscall"
	"time"

	webview2 "github.com/jchv/go-webview2"
)

const titulo = "HiveAgents"

// Ventana es única por proceso. Lo que toca la ventana va por Dispatch, al hilo que la creó.
type Ventana struct {
	w       webview2.WebView
	hwnd    uintptr
	icono   []byte // PNG por defecto, hasta que la página mande el suyo
	icoPath string // último ícono de la página, para la bandeja del próximo arranque
	puesto  iconoPuesto

	mu       sync.Mutex
	saliendo bool
	trayOK   bool
	avisado  bool
	trayKey  string

	terminarBandeja func()
	terminar        sync.Once
}

var (
	actual    *Ventana
	procViejo uintptr
)

// Abrir crea la ventana, o devuelve nil si falta WebView2. data es ~/.gestos e icono, un PNG.
func Abrir(data string, icono []byte) *Ventana {
	nitido()
	idProceso()
	ancho, alto := tamanoInicial(1440, 900)
	w := webview2.NewWithOptions(webview2.WebViewOptions{
		AutoFocus:     true,
		DataPath:      filepath.Join(data, "webview"),
		WindowOptions: webview2.WindowOptions{Title: titulo, Width: ancho, Height: alto, Center: true},
	})
	if w == nil {
		return nil
	}
	v := &Ventana{w: w, hwnd: uintptr(w.Window()), icono: icono, icoPath: filepath.Join(data, "gestos.ico")}
	v.enganchar()
	v.engancharSoltados()
	idVentana(v.hwnd)
	idAccesos()
	idEsquema()
	return v
}

// Preparar deja listo, antes de cargar la página, el script que se le inyecta y la función nombre que atiende Go.
func (v *Ventana) Preparar(script, nombre string, f any) error {
	v.w.Init(script)
	return v.w.Bind(nombre, f)
}

// Correr muestra la página y vuelve cuando la app termina.
func (v *Ventana) Correr(url string) {
	v.w.Navigate(url)
	v.w.Run()
}

// Cerrar saca el ícono de la bandeja y destruye la ventana.
func (v *Ventana) Cerrar() {
	v.terminarBandeja()
	v.w.Destroy()
}

// Ejecutar corre JavaScript en la página. Se puede llamar desde cualquier hilo.
func (v *Ventana) Ejecutar(js string) {
	v.w.Dispatch(func() { v.w.Eval(js) })
}

func (v *Ventana) enganchar() {
	actual = v
	procViejo, _, _ = pSetWindowLongPtr.Call(v.hwnd, ^uintptr(3), syscall.NewCallback(procVentana))
}

func procVentana(h, msg, wp, lp uintptr) uintptr {
	v := actual
	if v != nil {
		switch {
		case msg == wmClose:
			v.mu.Lock()
			quedar := !v.saliendo && v.trayOK
			avisar := quedar && !v.avisado
			v.avisado = v.avisado || avisar
			v.mu.Unlock()
			if quedar {
				pShowWindow.Call(h, swHide)
				if avisar {
					go v.Avisar("HiveAgents sigue en la bandeja y los empleados siguen trabajando. Para cerrarlo del todo: clic derecho en el ícono y Salir.", "")
				}
				return 0
			}
		case msgMostrar != 0 && msg == msgMostrar:
			v.mostrarYa()
			v.abrirTarea(wp)
			return 0
		}
	}
	r, _, _ := pCallWindowProc.Call(procViejo, h, msg, wp, lp)
	return r
}

func (v *Ventana) mostrarYa() {
	pShowWindow.Call(v.hwnd, swShow)
	if r, _, _ := pIsIconic.Call(v.hwnd); r != 0 {
		pShowWindow.Call(v.hwnd, swRestore)
	}
	pSetForegroundWindow.Call(v.hwnd)
}

func (v *Ventana) Mostrar() { v.w.Dispatch(v.mostrarYa) }

// esperaSalida es cuánto se espera a que la página guarde antes de terminar igual.
var esperaSalida = 3 * time.Second

// Salir le pide a la página que guarde lo pendiente. Ella contesta llamando a Terminar.
func (v *Ventana) Salir() {
	v.Ejecutar("__gx.salir()")
	time.AfterFunc(esperaSalida, v.Terminar)
}

// Terminar cierra la app; Correr vuelve después.
func (v *Ventana) Terminar() {
	v.terminar.Do(func() {
		v.mu.Lock()
		v.saliendo = true
		v.mu.Unlock()
		v.w.Dispatch(func() { v.w.Terminate() })
	})
}
