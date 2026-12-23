package ventana

import (
	"bufio"
	"os"
	"os/exec"
	"strings"
	"testing"
	"time"

	"github.com/godbus/dbus/v5"
)

// escritorioFalso hace de servidor de notificaciones y de bandeja en un bus propio de la prueba.
type escritorioFalso struct {
	avisos  chan []string
	bandeja chan string
}

func (e *escritorioFalso) Notify(app string, _ uint32, icono, titulo, texto string, acciones []string, _ map[string]dbus.Variant, _ int32) (uint32, *dbus.Error) {
	e.avisos <- append([]string{app, icono, titulo, texto}, acciones...)
	return 5, nil
}

func (e *escritorioFalso) RegisterStatusNotifierItem(ruta string, de dbus.Sender) *dbus.Error {
	e.bandeja <- string(de) + ruta
	return nil
}

func esperar[T any](t *testing.T, c <-chan T) T {
	t.Helper()
	select {
	case x := <-c:
		return x
	case <-time.After(10 * time.Second):
		t.Fatal("no llegó")
		panic("")
	}
}

func TestAvisosYBandeja(t *testing.T) {
	c := exec.Command("dbus-daemon", "--session", "--nofork", "--print-address")
	sale, _ := c.StdoutPipe()
	if err := c.Start(); err != nil {
		t.Skip(err)
	}
	t.Cleanup(func() { _ = c.Process.Kill(); _ = c.Wait() })
	dir, err := bufio.NewReader(sale).ReadString('\n')
	if err != nil {
		t.Fatal(err)
	}
	t.Setenv("DBUS_SESSION_BUS_ADDRESS", strings.TrimSpace(dir))
	f, err := dbus.Connect(os.Getenv("DBUS_SESSION_BUS_ADDRESS"))
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	e := &escritorioFalso{make(chan []string, 5), make(chan string, 5)}
	_ = f.Export(e, "/org/freedesktop/Notifications", notificaciones)
	_ = f.Export(e, "/StatusNotifierWatcher", "org.kde.StatusNotifierWatcher")
	for _, n := range []string{notificaciones, "org.kde.StatusNotifierWatcher"} {
		if r, err := f.RequestName(n, 0); err != nil || r != dbus.RequestNameReplyPrimaryOwner {
			t.Fatal(r, err)
		}
	}

	s := servidorDePrueba(t)
	v := &Ventana{srv: s, icono: []byte("no es un png"), fin: make(chan struct{})}
	p, _ := entrarCon(t, s, s.codigo(), "http://"+s.host)
	leerDe(t, p)
	v.Avisar("Falta <push> & "+strings.Repeat("ñ", 400), "4e6a0b9e-9b52-4925-bccd-f7e710ac08c5")
	a := esperar(t, e.avisos)
	if a[0] != titulo || a[1] != idEscritorio || !strings.HasPrefix(a[3], "Falta &lt;push&gt; &amp; ñ") || strings.Count(a[3], "ñ") != 285 || a[4] != "default" {
		t.Errorf("%q", a)
	}
	_ = f.Emit("/org/freedesktop/Notifications", notificaciones+".ActionInvoked", uint32(5), "default")
	if g := leerDe(t, p); g != `__gx.abrirTarea("4e6a0b9e")` {
		t.Error(g)
	}

	v.IniciarBandeja()
	de, ruta, _ := strings.Cut(esperar(t, e.bandeja), "/")
	v.PonerBandeja("", "1 para vos", []Item{{Label: "Nada"}, {Label: "Mostrar", Enabled: true}})
	x, err := f.Object(de, dbus.ObjectPath("/"+ruta)).GetProperty("org.kde.StatusNotifierItem.ToolTip")
	if err != nil || !strings.Contains(x.String(), "1 para vos") {
		t.Errorf("%v %v", x, err)
	}
	v.terminarBandeja()
}
