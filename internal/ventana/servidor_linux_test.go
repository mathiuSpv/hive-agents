package ventana

import (
	"context"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/coder/websocket"
)

func servidorDePrueba(t *testing.T) *servidor {
	t.Helper()
	pagina := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.WriteString(w, "<html><head><title>x</title></head>"+r.URL.Path)
	})
	s, err := nuevoServidor(pagina, "guion()", []byte("png"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(s.cerrar)
	return s
}

func (s *servidor) codigo() string {
	u, _ := url.Parse(s.inicio())
	return strings.TrimPrefix(u.Fragment, "gx=")
}

// entrarCon abre el puente. Devuelve el código HTTP si lo rechaza.
func entrarCon(t *testing.T, s *servidor, clave string, origen ...string) (*websocket.Conn, int) {
	t.Helper()
	ctx, fin := context.WithTimeout(context.Background(), 5*time.Second)
	defer fin()
	c, r, err := websocket.Dial(ctx, "ws://"+s.host+rutaPuente+"?clave="+clave, &websocket.DialOptions{HTTPHeader: http.Header{"Origin": origen}})
	if err != nil {
		if r == nil {
			t.Fatal(err)
		}
		return nil, r.StatusCode
	}
	t.Cleanup(func() { _ = c.CloseNow() })
	return c, 0
}

func leerDe(t *testing.T, c *websocket.Conn) string {
	t.Helper()
	ctx, fin := context.WithTimeout(context.Background(), 5*time.Second)
	defer fin()
	_, b, err := c.Read(ctx)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

func TestElPuenteRechazaLoQueNoEsLaPagina(t *testing.T) {
	s := servidorDePrueba(t)
	s.recibir = func(int, string, string) { t.Error("llegó una llamada") }
	bueno := "http://" + s.host
	_, puerto, _ := net.SplitHostPort(s.host)
	for nombre, c := range map[string]struct {
		clave  string
		origen []string
	}{
		"sin clave":                       {"", []string{bueno}},
		"otra clave":                      {strings.Repeat("A", len(s.clave)), []string{bueno}},
		"sin origen":                      {s.clave, nil},
		"otra página":                     {s.clave, []string{"https://malo.test"}},
		"otro puerto de esta máquina":     {s.clave, []string{"http://127.0.0.1:1"}},
		"el mismo puerto con otro nombre": {s.clave, []string{"http://localhost:" + puerto}},
		"origen opaco":                    {s.clave, []string{"null"}},
		"un origen que empieza igual":     {s.clave, []string{bueno + ".malo.test"}},
	} {
		if _, codigo := entrarCon(t, s, c.clave, c.origen...); codigo != http.StatusForbidden {
			t.Errorf("%s: %d", nombre, codigo)
		}
	}
	// Un intento rechazado por el origen no gasta el código de la página.
	inicio := s.codigo()
	entrarCon(t, s, inicio, "https://malo.test")
	if c, _ := entrarCon(t, s, inicio, bueno); c == nil {
		t.Fatal("no dejó entrar a la página")
	} else if leerDe(t, c) != s.clave {
		t.Error("el primer mensaje tiene que ser la clave")
	}
	if _, codigo := entrarCon(t, s, inicio, bueno); codigo != http.StatusForbidden {
		t.Error("el código sirvió dos veces")
	}
	if c, _ := entrarCon(t, s, s.clave, bueno); c == nil {
		t.Error("con la clave se tiene que poder recargar")
	}
}

func TestSoloAtiendeASuNombre(t *testing.T) {
	s := servidorDePrueba(t)
	if !strings.HasPrefix(s.host, "127.0.0.1:") {
		t.Fatal(s.host)
	}
	_, puerto, _ := net.SplitHostPort(s.host)
	pedir := func(ruta, host string) (int, string) {
		q, _ := http.NewRequest("GET", "http://"+s.host+ruta, nil)
		q.Host = host
		r, err := http.DefaultClient.Do(q)
		if err != nil {
			t.Fatal(err)
		}
		defer r.Body.Close()
		b, _ := io.ReadAll(r.Body)
		return r.StatusCode, string(b)
	}
	// Un dominio de otro que apunta a 127.0.0.1.
	for _, h := range []string{"malo.test:" + puerto, "localhost:" + puerto, "127.0.0.1"} {
		if c, _ := pedir("/", h); c != http.StatusForbidden {
			t.Errorf("%s: %d", h, c)
		}
	}
	if c, b := pedir("/", s.host); c != 200 || b != `<html><head><script src="/gx.js"></script><title>x</title></head>/` {
		t.Errorf("%d %s", c, b)
	}
	if _, b := pedir("/gx.js", s.host); b != "guion()" {
		t.Error(b)
	}
	if _, b := pedir("/app.js", s.host); strings.Contains(b, "gx.js") || !strings.HasSuffix(b, "/app.js") {
		t.Error(b)
	}
}

func TestDuenio(t *testing.T) {
	const tabla = `  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode
   0: 0100007F:1F90 00000000:0000 0A 00000000:00000000 00:00000000 00000000  1000        0 1 1
   1: 0100007F:C001 0100007F:1F90 01 00000000:00000000 00:00000000 00000000  1001        0 2 1
   2: 0100007F:1F90 0100007F:C001 01 00000000:00000000 00:00000000 00000000  1000        0 3 1
   3: 0A00000A:C002 0100007F:1F90 01 00000000:00000000 00:00000000 00000000  1000        0 4 1
`
	if u, err := duenioEn(tabla, 0xC001, 0x1F90); u != 1001 || err != nil {
		t.Errorf("tiene que ser el que se conectó, no el que escucha: %d %v", u, err)
	}
	for _, p := range []int{0xC002, 0xC003} {
		if _, err := duenioEn(tabla, p, 0x1F90); err == nil {
			t.Errorf("%x: si no se sabe de quién es no puede pasar", p)
		}
	}
	// Con una conexión de verdad.
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	c, err := net.Dial("tcp", ln.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	s, _ := ln.Accept()
	defer s.Close()
	if u, err := duenio(s); err != nil || u != os.Getuid() {
		t.Errorf("%d %v", u, err)
	}
}

// Necesita sudo sin contraseña, como el de GitHub Actions. Si no lo hay, se saltea.
func TestRechazaAOtroUsuario(t *testing.T) {
	if err := exec.Command("sudo", "-n", "-u", "nobody", "curl", "--version").Run(); err != nil {
		t.Skip("no puedo probar como otro usuario: ", err)
	}
	s := servidorDePrueba(t)
	pedir := []string{"curl", "-s", "--noproxy", "*", "-o", "/dev/null", "-w", "%{http_code}", "http://" + s.host + "/"}
	if b, err := exec.Command(pedir[0], pedir[1:]...).Output(); err != nil || string(b) != "200" {
		t.Fatalf("el mismo usuario: %s %v", b, err)
	}
	if b, err := exec.Command("sudo", append([]string{"-n", "-u", "nobody"}, pedir...)...).Output(); err == nil || string(b) != "000" {
		t.Errorf("a otro usuario le contestó %s", b)
	}
}

func TestIdaYVuelta(t *testing.T) {
	s := servidorDePrueba(t)
	type llamada struct {
		id           int
		metodo, args string
	}
	L := make(chan llamada, 1)
	s.recibir = func(id int, m, a string) { L <- llamada{id, m, a} }
	c, _ := entrarCon(t, s, s.codigo(), "http://"+s.host)
	leerDe(t, c)
	grande := strings.Repeat("ñ", 1<<20)
	if err := c.Write(context.Background(), websocket.MessageText, []byte(`[7,"writeFile","[\"`+grande+`\"]"]`)); err != nil {
		t.Fatal(err)
	}
	if g := <-L; g.id != 7 || g.metodo != "writeFile" || g.args != `["`+grande+`"]` {
		t.Errorf("%d %s %d", g.id, g.metodo, len(g.args))
	}
	go s.mandar("uno()")
	if g := leerDe(t, c); g != "uno()" {
		t.Error(g)
	}
}

func TestRecargarYCerrar(t *testing.T) {
	s := servidorDePrueba(t)
	s.gracia = 300 * time.Millisecond
	var cortes, idas atomic.Int32
	s.sinPagina = func() { cortes.Add(1) }
	s.alIrse = func() { idas.Add(1) }
	origen := "http://" + s.host
	a, _ := entrarCon(t, s, s.codigo(), origen)
	leerDe(t, a)
	if cortes.Load() != 0 {
		t.Error("la primera página no tiene nada que cortar")
	}
	_ = a.CloseNow()
	b, _ := entrarCon(t, s, s.clave, origen)
	leerDe(t, b)
	time.Sleep(500 * time.Millisecond)
	if cortes.Load() != 1 || idas.Load() != 0 {
		t.Errorf("al recargar: %d cortes, %d idas", cortes.Load(), idas.Load())
	}
	_ = b.CloseNow()
	time.Sleep(600 * time.Millisecond)
	if idas.Load() != 1 {
		t.Errorf("al cerrar: %d idas", idas.Load())
	}
}
