package ventana

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"sync"
	"syscall"
	"time"

	"gestos/internal/navegador"
)

// Ventana es Chrome en modo app con un perfil propio. La página habla con Go por el WebSocket de servidor_linux.go. A
// diferencia de Windows no se la puede esconder: al cerrarla se va la página, y con ella la app.
type Ventana struct {
	data, exe string
	icono     []byte // PNG por defecto, hasta que la página mande el suyo
	icoPath   string // último ícono de la página, para la bandeja del próximo arranque
	guion     string // lo que se carga antes que la página
	atender   func(id int, metodo, args string)

	mu       sync.Mutex
	saliendo bool
	trayOK   bool
	trayKey  string
	srv      *servidor
	ctl      *control

	terminarBandeja func()
	terminar        sync.Once
	fin             chan struct{} // se cierra con Terminar
}

const (
	// esperaPagina es cuánto puede tardar Chrome en abrir y conectarse.
	esperaPagina = time.Minute
	// esperaRelevo es lo mismo cuando el Chrome que se lanzó ya terminó.
	esperaRelevo = 10 * time.Second
	// esperaCierre es cuánto se espera a Chrome antes de cortarlo.
	esperaCierre = 3 * time.Second
)

// Abrir prepara la ventana; se muestra con Correr. Falla si no hay un navegador que sirva. data es ~/.gestos e icono, un PNG.
func Abrir(data string, icono []byte) (*Ventana, error) {
	exe := navegador.Buscar()
	if exe == "" {
		return nil, errors.New("hace falta Google Chrome, Chromium o Microsoft Edge instalado")
	}
	v := &Ventana{data: data, exe: exe, icono: icono, icoPath: filepath.Join(data, "gestos.png"), fin: make(chan struct{})}
	registrarApp(icono)
	return v, nil
}

// Preparar recibe el script que va antes de la página y la función que atiende sus llamadas. El nombre de la función lo
// fija web/src/enlace.ts.
func (v *Ventana) Preparar(script, _ string, f func(id int, metodo, args string)) error {
	v.guion, v.atender = script, f
	return nil
}

// Correr muestra la página y vuelve cuando la app termina: porque la persona eligió Salir, cerró la ventana o le llegó una
// señal. sinPagina corta lo que dejó corriendo una página que ya no está, cuando se conecta otra (al recargar).
func (v *Ventana) Correr(pagina http.Handler, sinPagina func()) error {
	srv, err := nuevoServidor(pagina, v.guion, v.icono)
	if err != nil {
		return err
	}
	defer srv.cerrar()
	srv.recibir = v.recibir
	srv.sinPagina = sinPagina
	srv.alIrse = v.Terminar
	v.mu.Lock()
	v.srv = srv
	v.mu.Unlock()

	c, err := v.lanzar(srv.inicio())
	if err != nil {
		return err
	}
	salio := make(chan struct{})
	go func() { _ = c.Wait(); close(salio) }()
	defer func() {
		_ = c.Process.Signal(syscall.SIGTERM)
		select {
		case <-salio:
		case <-time.After(esperaCierre):
			_ = c.Process.Kill()
		}
	}()
	go v.atenderInstancias()

	senales := make(chan os.Signal, 1)
	signal.Notify(senales, os.Interrupt, syscall.SIGTERM, syscall.SIGHUP)
	defer signal.Stop(senales)
	limite, cerro := time.After(esperaPagina), salio
	for {
		select {
		case <-v.fin:
			return nil
		case <-senales:
			v.Salir()
		case <-cerro:
			// Puede que no abra: falló, o le pasó la dirección a otro Chrome que ya usaba este perfil.
			cerro = nil
			if !srv.hubo() {
				limite = time.After(esperaRelevo)
			}
		case <-limite:
			if !srv.hubo() {
				return fmt.Errorf("%s no abrió la página. El detalle está en %s", filepath.Base(v.exe), v.registro())
			}
		}
	}
}

func (v *Ventana) registro() string { return filepath.Join(v.data, "ventana.log") }

// perfil es la carpeta de datos de Chrome. Un Chromium de snap no puede escribir en carpetas ocultas de la personal.
func (v *Ventana) perfil() string {
	if home, err := os.UserHomeDir(); err == nil && esSnap(v.exe) {
		return filepath.Join(home, "snap", "chromium", "common", "hiveagents")
	}
	return filepath.Join(v.data, "ventana")
}

// esSnap dice si el programa es de snap, también si es el lanzador que Ubuntu deja en /usr/bin.
func esSnap(exe string) bool {
	r, err := filepath.EvalSymlinks(exe)
	if err != nil {
		return false
	}
	if filepath.Base(r) == "snap" {
		return true
	}
	b := make([]byte, 4096)
	f, err := os.Open(r)
	if err != nil {
		return false
	}
	defer f.Close()
	n, _ := f.Read(b)
	return reLanzadorSnap.Match(b[:n])
}

// sinCorrector le saca los diccionarios del corrector ortográfico a ese perfil, que es solo de la app: si no, Chrome los
// baja de Google. No hay una opción de la línea de comandos para esto. Va antes de abrir: con Chrome abierto, lo pisaría.
func sinCorrector(perfil string) error {
	f := filepath.Join(perfil, "Default", "Preferences")
	var pref map[string]json.RawMessage
	if b, err := os.ReadFile(f); err == nil {
		// Si está dañado, Chrome también empieza de cero.
		_ = json.Unmarshal(b, &pref)
	}
	var c struct{ Dictionaries []string }
	if json.Unmarshal(pref["spellcheck"], &c) == nil && c.Dictionaries != nil && len(c.Dictionaries) == 0 {
		return nil
	}
	if pref == nil {
		pref = map[string]json.RawMessage{}
	}
	pref["spellcheck"] = json.RawMessage(`{"dictionaries":[],"dictionary":""}`)
	b, err := json.Marshal(pref)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(f), 0o700); err != nil {
		return err
	}
	return os.WriteFile(f, b, 0o600)
}

// lanzar abre Chrome en esa dirección.
func (v *Ventana) lanzar(url string) (*exec.Cmd, error) {
	// Sin esto la ventana abre igual.
	_ = sinCorrector(v.perfil())
	c := exec.Command(v.exe,
		"--app="+url,
		"--user-data-dir="+v.perfil(),
		"--class="+titulo,
		"--window-size=1440,900",
		"--no-first-run",
		"--no-default-browser-check",
		"--hide-crash-restore-bubble",
		// El chat aparte se vuelve a abrir solo al arrancar.
		"--disable-popup-blocking",
		// Sin esto pide la clave del llavero al abrir. En este perfil no se guarda nada.
		"--password-store=basic",
		// Los agentes los lleva la página: minimizada tiene que seguir igual.
		"--disable-background-timer-throttling",
		"--disable-backgrounding-occluded-windows",
		"--disable-renderer-backgrounding",
		// La ventana solo muestra la app: que el navegador no se conecte por su cuenta a Google (actualizaciones, traductor, autocompletar).
		"--disable-background-networking",
		"--disable-component-update",
		"--disable-sync",
		"--disable-features=Translate,AutofillServerCommunication,OptimizationHints,MediaRouter,NetworkTimeServiceQuerying,PreconnectToSearch,AimEnabled,AimServerEligibilityEnabled",
		"--remote-debugging-pipe",
	)
	if reg, err := os.Create(v.registro()); err == nil {
		defer reg.Close()
		c.Stdout, c.Stderr = reg, reg
	}
	// En su propio grupo: un Ctrl+C en la terminal no lo cierra antes de que la página guarde.
	c.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	ctl, err := conectarControl(c)
	if err != nil {
		return nil, err
	}
	if err := c.Start(); err != nil {
		ctl.cerrar()
		return nil, err
	}
	ctl.empezar()
	v.mu.Lock()
	v.ctl = ctl
	v.mu.Unlock()
	return c, nil
}

// recibir atiende una llamada de la página. La de los archivos soltados es de la ventana; el resto es del puente.
func (v *Ventana) recibir(id int, metodo, args string) {
	if metodo != "gx_drop" {
		v.atender(id, metodo, args)
		return
	}
	var p struct {
		ID string `json:"id"`
		N  int    `json:"n"`
	}
	if json.Unmarshal([]byte(args), &p) == nil {
		go func() {
			v.Ejecutar("window.gx_drop&&window.gx_drop(" + jsonStr(p.ID) + "," + jsonStr(v.rutasSoltadas(p.ID, p.N)) + ")")
		}()
	}
}

// Ejecutar corre JavaScript en la página. Se puede llamar desde cualquier hilo. Sin página no hace nada.
func (v *Ventana) Ejecutar(js string) {
	v.mu.Lock()
	srv := v.srv
	v.mu.Unlock()
	if srv != nil {
		srv.mandar(js)
	}
}

// Mostrar trae la ventana al frente, si el escritorio lo permite.
func (v *Ventana) Mostrar() {
	if ctl, host := v.control(); ctl != nil {
		go func() { _ = ctl.mostrar(host) }()
	}
}

// rutasSoltadas devuelve la ruta real de cada archivo de un pedido, vacía si no tiene. nil si Chrome no la da.
func (v *Ventana) rutasSoltadas(id string, n int) []string {
	ctl, host := v.control()
	if ctl == nil {
		return nil
	}
	r, err := ctl.rutas(host, id, n)
	if err != nil {
		return nil
	}
	return r
}

func (v *Ventana) control() (*control, string) {
	v.mu.Lock()
	defer v.mu.Unlock()
	if v.srv == nil {
		return nil, ""
	}
	return v.ctl, v.srv.host
}

// ChatAparte no tiene nada que hacer: en Linux la ventana del chat ya es del mismo programa.
func (v *Ventana) ChatAparte(string) bool { return true }

// PonerIcono guarda el PNG de una data URL para la bandeja y para el menú del escritorio. Devuelve false si no es un PNG.
func (v *Ventana) PonerIcono(u string) bool {
	b := pngDeDataURL(u)
	if b == nil {
		return false
	}
	_ = os.WriteFile(v.icoPath, b, 0o644)
	return guardarIcono(b) == nil
}

// Terminar cierra la app; Correr vuelve después.
func (v *Ventana) Terminar() {
	v.terminar.Do(func() {
		v.mu.Lock()
		v.saliendo = true
		v.mu.Unlock()
		close(v.fin)
	})
}

// Cerrar saca el ícono de la bandeja.
func (v *Ventana) Cerrar() { v.terminarBandeja() }

// Mensaje muestra un error: en la terminal y, si se puede, como notificación.
func Mensaje(tit, texto string) {
	fmt.Fprintln(os.Stderr, tit+": "+texto)
	_, _ = notificar(texto, nil)
}
