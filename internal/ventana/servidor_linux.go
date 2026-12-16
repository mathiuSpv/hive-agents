package ventana

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/coder/websocket"
)

// El puente ejecuta comandos, así que la conexión se cuida por capas:
//   - escucha solo en 127.0.0.1 y en un puerto libre;
//   - atiende solo procesos de este usuario: los de otro se cortan antes de leerles nada;
//   - exige el Host exacto, para que un dominio que apunte a 127.0.0.1 no pase por local;
//   - el WebSocket exige además el Origin exacto y una clave al azar de esta sesión.
//
// La clave no va en la línea de comando de Chrome, que se ve con ps: ahí va un código que sirve una sola vez, y a cambio la
// página recibe la clave como primer mensaje (ver web/src/enlace.ts).

// rutaPuente y rutaGuion las usa también web/src/enlace.ts.
const (
	rutaPuente = "/gx"
	rutaGuion  = "/gx.js"
)

type servidor struct {
	host   string // 127.0.0.1:puerto
	pagina http.Handler
	guion  []byte
	icono  []byte
	http   *http.Server

	recibir   func(id int, metodo, args string)
	sinPagina func()
	alIrse    func()
	// gracia es cuánto puede faltar la página antes de dar por cerrada la ventana: al recargar se desconecta un momento.
	gracia time.Duration

	mu       sync.Mutex
	clave    string
	inicios  map[string]bool // códigos que todavía no se usaron
	con      *websocket.Conn
	abiertas int // páginas conectadas ahora, también la que espera a sinPagina
	total    int // páginas que se conectaron desde que abrió
}

func nuevoServidor(pagina http.Handler, guion string, icono []byte) (*servidor, error) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return nil, err
	}
	s := &servidor{host: ln.Addr().String(), pagina: pagina, guion: []byte(guion), icono: icono, clave: rand.Text(), inicios: map[string]bool{},
		recibir: func(int, string, string) {}, sinPagina: func() {}, alIrse: func() {}, gracia: 4 * time.Second}
	s.http = &http.Server{Handler: s, ReadHeaderTimeout: 10 * time.Second}
	go func() { _ = s.http.Serve(soloMios{ln}) }()
	return s, nil
}

func (s *servidor) cerrar() {
	_ = s.http.Close()
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.con != nil {
		_ = s.con.CloseNow()
	}
}

// inicio devuelve la dirección para abrir la página, con un código que sirve una sola vez.
func (s *servidor) inicio() string {
	c := rand.Text()
	s.mu.Lock()
	s.inicios[c] = true
	s.mu.Unlock()
	return "http://" + s.host + "/#gx=" + c
}

// acepta dice si c es la clave de la sesión o un código sin usar, que queda usado.
func (s *servidor) acepta(c string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.inicios[c] {
		delete(s.inicios, c)
		return true
	}
	return subtle.ConstantTimeCompare([]byte(c), []byte(s.clave)) == 1
}

// hubo dice si alguna vez se conectó la página.
func (s *servidor) hubo() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.total > 0
}

func (s *servidor) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Host != s.host {
		http.Error(w, "host desconocido", http.StatusForbidden)
		return
	}
	// Otra página no puede mostrar ni leer la interfaz.
	w.Header().Set("X-Frame-Options", "DENY")
	w.Header().Set("Cross-Origin-Resource-Policy", "same-origin")
	switch r.URL.Path {
	case rutaPuente:
		s.conectar(w, r)
	case rutaGuion:
		w.Header().Set("Content-Type", "text/javascript; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		_, _ = w.Write(s.guion)
	case "/favicon.ico":
		w.Header().Set("Content-Type", "image/png")
		_, _ = w.Write(s.icono)
	case "/":
		s.pagina.ServeHTTP(&conGuion{ResponseWriter: w}, r)
	default:
		s.pagina.ServeHTTP(w, r)
	}
}

// conGuion agrega a la página el script que tiene que correr antes que ella.
type conGuion struct {
	http.ResponseWriter
	puesto bool
}

func (c *conGuion) Write(b []byte) (int, error) {
	if !c.puesto {
		if i := bytes.Index(b, []byte("<head>")); i >= 0 {
			c.puesto = true
			i += len("<head>")
			b2 := append(append(append([]byte{}, b[:i]...), `<script src="`+rutaGuion+`"></script>`...), b[i:]...)
			if _, err := c.ResponseWriter.Write(b2); err != nil {
				return 0, err
			}
			return len(b), nil
		}
	}
	return c.ResponseWriter.Write(b)
}

// conectar abre el puente con la página y lo atiende hasta que se corta.
func (s *servidor) conectar(w http.ResponseWriter, r *http.Request) {
	if r.Header.Get("Origin") != "http://"+s.host || !s.acepta(r.URL.Query().Get("clave")) {
		http.Error(w, "no autorizado", http.StatusForbidden)
		return
	}
	c, err := websocket.Accept(w, r, nil)
	if err != nil {
		return
	}
	defer c.CloseNow()
	c.SetReadLimit(-1) // un adjunto puede pesar 50 MB
	s.entrar(c)
	defer s.salir(c)
	ctx := context.Background()
	if c.Write(ctx, websocket.MessageText, []byte(s.clave)) != nil {
		return
	}
	s.mu.Lock()
	s.con = c
	s.mu.Unlock()
	for {
		_, b, err := c.Read(ctx)
		if err != nil {
			return
		}
		var id int
		var metodo, args string
		if json.Unmarshal(b, &[]any{&id, &metodo, &args}) == nil {
			s.recibir(id, metodo, args)
		}
	}
}

// entrar anota la página nueva. Si hubo otra, la desconecta y corta lo que había dejado corriendo.
func (s *servidor) entrar(c *websocket.Conn) {
	s.mu.Lock()
	antes := s.con
	s.con = nil
	s.abiertas++
	s.total++
	otra := s.total > 1
	s.mu.Unlock()
	if antes != nil {
		_ = antes.Close(websocket.StatusPolicyViolation, "se abrió otra ventana")
	}
	if otra {
		s.sinPagina()
	}
}

// salir avisa con alIrse si la página no vuelve.
func (s *servidor) salir(c *websocket.Conn) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.con == c {
		s.con = nil
	}
	s.abiertas--
	if s.abiertas > 0 {
		return
	}
	n := s.total
	time.AfterFunc(s.gracia, func() {
		s.mu.Lock()
		volvio := s.total != n
		s.mu.Unlock()
		if !volvio {
			s.alIrse()
		}
	})
}

// mandar corre JavaScript en la página conectada.
func (s *servidor) mandar(js string) {
	s.mu.Lock()
	c := s.con
	s.mu.Unlock()
	if c != nil {
		_ = c.Write(context.Background(), websocket.MessageText, []byte(js))
	}
}

// soloMios deja pasar solo las conexiones de procesos de este usuario.
type soloMios struct{ net.Listener }

func (l soloMios) Accept() (net.Conn, error) {
	for {
		c, err := l.Listener.Accept()
		if err != nil {
			return nil, err
		}
		if uid, err := duenio(c); err == nil && uid == os.Getuid() {
			return c, nil
		}
		_ = c.Close()
	}
}

// duenio devuelve el usuario que abrió la otra punta de una conexión local.
func duenio(c net.Conn) (int, error) {
	b, err := os.ReadFile("/proc/net/tcp")
	if err != nil {
		return 0, err
	}
	de, a := c.RemoteAddr().(*net.TCPAddr).Port, c.LocalAddr().(*net.TCPAddr).Port
	return duenioEn(string(b), de, a)
}

// duenioEn busca en el contenido de /proc/net/tcp la conexión local que sale del puerto de y llega al puerto a.
func duenioEn(tabla string, de, a int) (int, error) {
	for _, l := range strings.Split(tabla, "\n") {
		// sl local_address rem_address st tx:rx tr:when retrnsmt uid ...
		C := strings.Fields(l)
		if len(C) > 7 && puertoLocal(C[1]) == de && puertoLocal(C[2]) == a {
			return strconv.Atoi(C[7])
		}
	}
	return 0, fmt.Errorf("no encontré la conexión de %d a %d", de, a)
}

// puertoLocal lee una dirección "0100007F:1F90". Devuelve -1 si no es de 127.0.0.1.
func puertoLocal(s string) int {
	ip, puerto, _ := strings.Cut(s, ":")
	n, err := strconv.ParseInt(puerto, 16, 32)
	// La IP va en el orden de bytes de la máquina.
	if err != nil || ip != "0100007F" && ip != "7F000001" {
		return -1
	}
	return int(n)
}
