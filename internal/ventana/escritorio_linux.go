package ventana

import (
	"bufio"
	"fmt"
	"net"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/godbus/dbus/v5"
)

var (
	// instancia recibe los pedidos de las otras instancias. candado queda abierto mientras viva la app.
	instancia net.Listener
	candado   *os.File

	reLanzadorSnap = regexp.MustCompile(`(?m)/snap/bin/|\bsnap run\b`)
)

// UnicaInstancia devuelve false si la app ya está abierta; en ese caso le pide a la otra que se muestre.
func UnicaInstancia(data string) bool {
	// Tiene el estado, los registros y cookies sin cifrar. Pudo crearla otro programa con permiso de lectura para todos.
	_ = os.Chmod(data, 0o700)
	sock := filepath.Join(data, "instancia.sock")
	f, err := os.OpenFile(filepath.Join(data, "instancia.lock"), os.O_CREATE|os.O_RDWR, 0o600)
	if err != nil {
		return true
	}
	if syscall.Flock(int(f.Fd()), syscall.LOCK_EX|syscall.LOCK_NB) == syscall.EWOULDBLOCK {
		f.Close()
		if c, err := net.DialTimeout("unix", sock, 2*time.Second); err == nil {
			fmt.Fprintln(c, "mostrar")
			c.Close()
		}
		return false
	}
	candado = f
	// El candado es de esta instancia: si quedó un socket, es de una que se cortó.
	_ = os.Remove(sock)
	if l, err := net.Listen("unix", sock); err == nil {
		_ = os.Chmod(sock, 0o600)
		instancia = l
	}
	return true
}

func (v *Ventana) atenderInstancias() {
	if instancia == nil {
		return
	}
	for {
		c, err := instancia.Accept()
		if err != nil {
			return
		}
		_ = c.SetDeadline(time.Now().Add(2 * time.Second))
		if l, _ := bufio.NewReader(c).ReadString('\n'); l == "mostrar\n" {
			v.Mostrar()
		}
		c.Close()
	}
}

// idEscritorio une la ventana (--class), el menú, el ícono y las notificaciones.
const idEscritorio = "hiveagents"

func datosUsuario() (string, error) {
	if d := os.Getenv("XDG_DATA_HOME"); filepath.IsAbs(d) {
		return d, nil
	}
	home, err := os.UserHomeDir()
	return filepath.Join(home, ".local", "share"), err
}

// registrarApp agrega HiveAgents al menú del escritorio, solo para este usuario. Sin eso, la barra de tareas muestra la
// ventana como si fuera de Chrome.
func registrarApp(icono []byte) {
	d, err := datosUsuario()
	if err != nil {
		return
	}
	exe, err := os.Executable()
	if err != nil {
		return
	}
	f := filepath.Join(d, "applications", idEscritorio+".desktop")
	nuevo := lanzador(exe)
	if viejo, err := os.ReadFile(f); err != nil || string(viejo) != nuevo {
		_ = os.MkdirAll(filepath.Dir(f), 0o755)
		_ = os.WriteFile(f, []byte(nuevo), 0o644)
	}
	if _, err := os.Stat(rutaIcono(d)); err != nil {
		_ = guardarIcono(icono)
	}
}

func lanzador(exe string) string {
	// Las comillas, las barras y los signos se escapan dos veces: una por la línea de comando y otra por el archivo.
	exe = strings.NewReplacer(`\`, `\\\\`, `"`, `\\"`, "`", "\\\\`", `$`, `\\$`, `%`, `%%`).Replace(exe)
	return "[Desktop Entry]\nType=Application\nName=" + titulo + "\nComment=Reparte trabajo entre sesiones de Claude Code\nExec=\"" + exe +
		"\"\nIcon=" + idEscritorio + "\nTerminal=false\nCategories=Development;\nStartupWMClass=" + titulo + "\n"
}

func rutaIcono(datos string) string {
	return filepath.Join(datos, "icons", "hicolor", "256x256", "apps", idEscritorio+".png")
}

func guardarIcono(png []byte) error {
	d, err := datosUsuario()
	if err != nil {
		return err
	}
	f := rutaIcono(d)
	if err := os.MkdirAll(filepath.Dir(f), 0o755); err != nil {
		return err
	}
	return os.WriteFile(f, png, 0o644)
}

// bus es la conexión con el escritorio, o nil si no hay (por ejemplo, en un servidor).
var bus = sync.OnceValue(func() *dbus.Conn {
	c, err := dbus.ConnectSessionBus()
	if err != nil {
		return nil
	}
	return c
})

// hayBandeja dice si se la puede pedir. Que se vea depende del escritorio: GNOME necesita una extensión.
func hayBandeja() bool { return bus() != nil }

// iconoBandeja es el formato que acepta la bandeja de Linux.
func iconoBandeja(png []byte) []byte { return png }

const notificaciones = "org.freedesktop.Notifications"

var (
	avisosMu sync.Mutex
	// avisos guarda qué hacer cuando se toca cada notificación.
	avisos        = map[uint32]func(){}
	escucharAviso = sync.OnceFunc(func() {
		_ = bus().AddMatchSignal(dbus.WithMatchInterface(notificaciones))
		ch := make(chan *dbus.Signal, 20)
		bus().Signal(ch)
		go func() {
			for s := range ch {
				tocado(s)
			}
		}()
	})
)

// tocado atiende una señal de las notificaciones.
func tocado(s *dbus.Signal) {
	if len(s.Body) < 2 {
		return
	}
	id, _ := s.Body[0].(uint32)
	avisosMu.Lock()
	f := avisos[id]
	switch s.Name {
	case notificaciones + ".NotificationClosed":
		delete(avisos, id)
		f = nil
	case notificaciones + ".ActionInvoked":
	default:
		f = nil
	}
	avisosMu.Unlock()
	if f != nil {
		f()
	}
}

// notificar muestra un aviso del escritorio. Con alTocar, el clic lo llama.
func notificar(texto string, alTocar func()) (uint32, error) {
	if bus() == nil {
		return 0, fmt.Errorf("no hay escritorio")
	}
	acciones := []string{}
	if alTocar != nil {
		escucharAviso()
		acciones = []string{"default", "Abrir"}
	}
	// El texto admite algunas etiquetas.
	texto = strings.NewReplacer("&", "&amp;", "<", "&lt;", ">", "&gt;").Replace(texto)
	datos := map[string]dbus.Variant{"desktop-entry": dbus.MakeVariant(idEscritorio)}
	avisosMu.Lock()
	defer avisosMu.Unlock()
	var id uint32
	err := bus().Object(notificaciones, "/org/freedesktop/Notifications").
		Call(notificaciones+".Notify", 0, titulo, uint32(0), idEscritorio, titulo, texto, acciones, datos, int32(-1)).Store(&id)
	if err == nil && alTocar != nil {
		avisos[id] = alTocar
	}
	return id, err
}

// Avisar muestra una notificación con hasta 300 caracteres. El clic trae la ventana al frente y, con una tarea, la abre.
func (v *Ventana) Avisar(msg, tarea string) {
	go func() {
		_, _ = notificar(recortado(msg), func() {
			v.Mostrar()
			if m := reTarea.FindStringSubmatch(tarea); m != nil {
				v.Ejecutar(`__gx.abrirTarea("` + m[1] + `")`)
			}
		})
	}()
}
