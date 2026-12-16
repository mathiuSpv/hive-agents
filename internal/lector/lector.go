// Lector de artifacts: claude -p no carga el servidor de artifacts, así que HiveAgents abre una sesión
// interactiva de claude en una pseudoconsola oculta, le pide read_artifact y saca el documento del
// registro de esa sesión. Uso: path, err := lector.Leer(home, "<link o id>", lector.Claude{...}) deja ~/.gestos/artifacts/<id>.html.
package lector

import (
	"bufio"
	"crypto/rand"
	"crypto/sha1"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"

	"gestos/internal/pty"
	"gestos/internal/win32"
	"gestos/internal/wsl"

	"golang.org/x/sys/windows"
)

// Claude es el claude que abre la sesión. Distro y Path van vacíos si es el de Windows.
type Claude struct {
	Exe string
	// Casa es la carpeta personal donde guarda sus sesiones, vista desde Windows.
	Casa, Distro, Path string
}

// abrir arranca la sesión y devuelve cómo cerrarla con todos sus procesos.
func (c Claude) abrir(dir string, args []string) (*pty.Proc, func(), error) {
	linea, cerrarWsl := windows.ComposeCommandLine(append([]string{c.Exe}, args...)), func() {}
	if c.Distro != "" {
		// Lo que hay que confiar es una carpeta de Linux: se usa la personal de la distro, no la de Windows.
		if _, err := wsl.Script(time.Minute, c.Distro, `mkdir -p "$HOME/.gestos/lector"`); err != nil {
			return nil, nil, err
		}
		id := wsl.NuevoID()
		L, err := wsl.Programa{Distro: c.Distro, Cwd: "~", Env: map[string]string{"PATH": c.Path}, ID: id,
			Exe: "sh", Args: append([]string{"-c", `cd .gestos/lector && exec "$@"`, "lector", c.Exe}, args...)}.Linea()
		if err != nil {
			return nil, nil, err
		}
		linea, cerrarWsl = windows.ComposeCommandLine(L), func() { _ = wsl.Matar(c.Distro, id, 0, false) }
	}
	p, err := pty.Start(linea, dir, 160, 50)
	if err != nil {
		return nil, nil, err
	}
	return p, func() { cerrarWsl(); win32.MatarArbol(p.Pid); p.Close() }, nil
}

var (
	lectorMu   sync.Mutex
	reLink     = regexp.MustCompile(`^[A-Za-z0-9:/._?=&%#~+-]{6,400}$`)
	reUUID     = regexp.MustCompile(`[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}`)
	reAnsi     = regexp.MustCompile(`\x1b\[[0-9;?<>=]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(\x07|\x1b\\)|\x1b[=>]`)
	reEtiqueta = regexp.MustCompile(`<untrusted-document-[A-Za-z0-9]+>`)
)

type bloque struct {
	Type    string          `json:"type"`
	Name    string          `json:"name"`
	ID      string          `json:"id"`
	ToolID  string          `json:"tool_use_id"`
	Text    string          `json:"text"`
	Content json.RawMessage `json:"content"`
	IsError bool            `json:"is_error"`
}

type linea struct {
	Type    string `json:"type"`
	Message struct {
		Content json.RawMessage `json:"content"`
	} `json:"message"`
}

// Leer deja el documento del artifact en <home>/.gestos/artifacts/<id>.html y devuelve esa ruta.
func Leer(home, link string, c Claude) (string, error) {
	link = strings.TrimSpace(link)
	if !reLink.MatchString(link) {
		return "", fmt.Errorf("link de artifact inválido")
	}
	id := reUUID.FindString(link)
	if id == "" {
		h := sha1.Sum([]byte(link))
		id = hex.EncodeToString(h[:8])
	}
	dest := filepath.Join(home, ".gestos", "artifacts", strings.ToLower(id)+".html")
	if st, err := os.Stat(dest); err == nil && time.Since(st.ModTime()) < 10*time.Minute {
		return dest, nil
	}
	lectorMu.Lock()
	defer lectorMu.Unlock()
	dir := filepath.Join(home, ".gestos", "lector")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return "", err
	}
	if err := os.MkdirAll(filepath.Dir(dest), 0o755); err != nil {
		return "", err
	}
	sid := nuevoUUID()
	prompt := "Usá la herramienta read_artifact del servidor claude-artifacts para leer el artifact " + link + " completo; si devuelve next_offset, seguí leyendo desde ahí hasta el final. No hagas nada más. Cuando termines respondé solo la palabra TERMINADO."
	p, cerrar, err := c.abrir(dir, []string{"--session-id", sid, "--model", "haiku", "--allowedTools", "mcp__claude-artifacts__read_artifact", "mcp__claude-artifacts__get_artifact", "--", prompt})
	if err != nil {
		return "", fmt.Errorf("no pude abrir la sesión lectora: %w", err)
	}
	defer cerrar()
	var mu sync.Mutex
	var pant strings.Builder
	go func() {
		b := make([]byte, 8192)
		for {
			n, err := p.Reader().Read(b)
			if n > 0 {
				mu.Lock()
				pant.WriteString(reAnsi.ReplaceAllString(string(b[:n]), ""))
				if pant.Len() > 200000 {
					s := pant.String()
					pant.Reset()
					pant.WriteString(s[len(s)-20000:])
				}
				mu.Unlock()
			}
			if err != nil {
				return
			}
		}
	}()
	plano := func() string { mu.Lock(); defer mu.Unlock(); return strings.ReplaceAll(pant.String(), " ", "") }
	confiado := false
	tr := ""
	limite := time.Now().Add(4 * time.Minute)
	for time.Now().Before(limite) {
		time.Sleep(1500 * time.Millisecond)
		s := plano()
		if !confiado && strings.Contains(s, "trustthisfolder") {
			confiado = true
			time.Sleep(1200 * time.Millisecond)
			p.Write([]byte("\x1b[B"))
			time.Sleep(800 * time.Millisecond)
			p.Write([]byte("\r"))
			continue
		}
		if strings.Contains(s, "didn'tstart") {
			return "", fmt.Errorf("la sesión lectora no arrancó: la carpeta %s no quedó como confiable", dir)
		}
		if tr == "" {
			if m, _ := filepath.Glob(filepath.Join(c.Casa, ".claude", "projects", "*", sid+".jsonl")); len(m) > 0 {
				tr = m[0]
			}
			continue
		}
		doc, fin, err := leerRegistro(tr)
		if err != nil {
			return "", err
		}
		if fin {
			if strings.TrimSpace(doc) == "" {
				return "", fmt.Errorf("la sesión lectora no devolvió contenido")
			}
			if err := os.WriteFile(dest, []byte(doc), 0o644); err != nil {
				return "", err
			}
			return dest, nil
		}
	}
	return "", fmt.Errorf("la sesión lectora no terminó a tiempo")
}

func leerRegistro(path string) (string, bool, error) {
	f, err := os.Open(path)
	if err != nil {
		return "", false, nil
	}
	defer f.Close()
	sc := bufio.NewScanner(f)
	sc.Buffer(make([]byte, 1<<20), 64<<20)
	lectura := map[string]bool{}
	var partes []string
	resultados, fin := 0, false
	for sc.Scan() {
		var l linea
		if json.Unmarshal(sc.Bytes(), &l) != nil {
			continue
		}
		var bs []bloque
		if json.Unmarshal(l.Message.Content, &bs) != nil {
			continue
		}
		for _, b := range bs {
			switch {
			case l.Type == "assistant" && b.Type == "tool_use" && strings.HasSuffix(b.Name, "read_artifact"):
				lectura[b.ID] = true
			case l.Type == "user" && b.Type == "tool_result" && lectura[b.ToolID]:
				t := textoResultado(b.Content)
				if b.IsError {
					return "", false, fmt.Errorf("read_artifact falló: %s", recorte(t, 300))
				}
				resultados++
				partes = append(partes, documento(t))
			case l.Type == "assistant" && b.Type == "text" && resultados > 0 && strings.Contains(b.Text, "TERMINADO"):
				fin = true
			}
		}
	}
	return strings.Join(partes, ""), fin, nil
}

func textoResultado(raw json.RawMessage) string {
	var s string
	if json.Unmarshal(raw, &s) == nil {
		return s
	}
	var bs []bloque
	if json.Unmarshal(raw, &bs) == nil {
		var b strings.Builder
		for _, x := range bs {
			b.WriteString(x.Text)
		}
		return b.String()
	}
	return string(raw)
}

func documento(t string) string {
	mejor := ""
	for _, loc := range reEtiqueta.FindAllStringIndex(t, -1) {
		ab := t[loc[0]:loc[1]]
		cierre := "</" + ab[1:]
		if j := strings.Index(t[loc[1]:], cierre); j >= 0 && j > len(mejor) {
			mejor = t[loc[1] : loc[1]+j]
		}
	}
	if mejor == "" {
		return t
	}
	return mejor
}

func recorte(s string, n int) string {
	if len(s) > n {
		return s[:n]
	}
	return s
}

func nuevoUUID() string {
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	b[6] = b[6]&0x0f | 0x40
	b[8] = b[8]&0x3f | 0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[0:4], b[4:6], b[6:8], b[8:10], b[10:16])
}
