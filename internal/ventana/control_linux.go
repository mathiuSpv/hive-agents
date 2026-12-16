package ventana

import (
	"bufio"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"strings"
	"sync"
	"time"
)

// control maneja la ventana de Chrome con el protocolo de DevTools, por dos tuberías heredadas (--remote-debugging-pipe):
// nadie más puede usarlas. Sirve para lo que una página no puede hacer sola: venir al frente y saber la ruta de un archivo.
// Si Chrome no contesta, esas dos cosas no andan y el resto sigue igual.
type control struct {
	sale  *os.File // lo que se le pide
	entra *os.File // lo que contesta
	hijo  []*os.File

	mu   sync.Mutex
	n    int
	pend map[int]chan respuesta // nil cuando se cortó
}

type respuesta struct {
	ID     int             `json:"id"`
	Result json.RawMessage `json:"result"`
	Error  *struct {
		Message string `json:"message"`
	} `json:"error"`
}

const esperaControl = 2 * time.Second

// conectarControl prepara las tuberías en c, que todavía no arrancó: Chrome lee de la 3 y escribe en la 4.
func conectarControl(c *exec.Cmd) (*control, error) {
	leeChrome, sale, err := os.Pipe()
	if err != nil {
		return nil, err
	}
	entra, escribeChrome, err := os.Pipe()
	if err != nil {
		leeChrome.Close()
		sale.Close()
		return nil, err
	}
	c.ExtraFiles = []*os.File{leeChrome, escribeChrome}
	return &control{sale: sale, entra: entra, hijo: c.ExtraFiles, pend: map[int]chan respuesta{}}, nil
}

// empezar se llama cuando Chrome ya arrancó y tiene su copia de las tuberías.
func (c *control) empezar() {
	for _, f := range c.hijo {
		f.Close()
	}
	go c.leer(c.entra)
}

func (c *control) cerrar() {
	for _, f := range append(c.hijo, c.sale, c.entra) {
		f.Close()
	}
}

// leer reparte las respuestas, que vienen separadas por un cero, hasta que Chrome se cierra.
func (c *control) leer(r io.Reader) {
	b := bufio.NewReader(r)
	for {
		m, err := b.ReadBytes(0)
		if err != nil {
			break
		}
		var x respuesta
		if json.Unmarshal(m[:len(m)-1], &x) != nil || x.ID == 0 {
			continue
		}
		c.mu.Lock()
		if e := c.pend[x.ID]; e != nil {
			e <- x
			delete(c.pend, x.ID)
		}
		c.mu.Unlock()
	}
	c.mu.Lock()
	c.pend = nil
	c.mu.Unlock()
	c.sale.Close()
	c.entra.Close()
}

// pedir manda un comando y deja el resultado en res, que puede ser nil. sesion va vacía para los del navegador.
func (c *control) pedir(sesion, metodo string, params, res any) error {
	c.mu.Lock()
	if c.pend == nil {
		c.mu.Unlock()
		return errors.New("chrome está cerrado")
	}
	c.n++
	id, e := c.n, make(chan respuesta, 1)
	c.pend[id] = e
	m := map[string]any{"id": id, "method": metodo, "params": params}
	if sesion != "" {
		m["sessionId"] = sesion
	}
	b, err := json.Marshal(m)
	if err == nil {
		_ = c.sale.SetWriteDeadline(time.Now().Add(esperaControl))
		_, err = c.sale.Write(append(b, 0))
	}
	c.mu.Unlock()
	if err != nil {
		return err
	}
	select {
	case x := <-e:
		if x.Error != nil {
			return fmt.Errorf("%s: %s", metodo, x.Error.Message)
		}
		if res == nil {
			return nil
		}
		return json.Unmarshal(x.Result, res)
	case <-time.After(esperaControl):
		c.mu.Lock()
		delete(c.pend, id)
		c.mu.Unlock()
		return fmt.Errorf("%s: sin respuesta", metodo)
	}
}

type objeto map[string]any

// pagina busca la ventana principal.
func (c *control) pagina(host string) (string, error) {
	var r struct {
		TargetInfos []struct {
			TargetID string `json:"targetId"`
			Type     string `json:"type"`
			URL      string `json:"url"`
		} `json:"targetInfos"`
	}
	if err := c.pedir("", "Target.getTargets", objeto{}, &r); err != nil {
		return "", err
	}
	for _, t := range r.TargetInfos {
		if t.Type == "page" && strings.HasPrefix(t.URL, "http://"+host+"/") {
			return t.TargetID, nil
		}
	}
	return "", errors.New("no encontré la ventana")
}

// mostrar trae la ventana al frente y la restaura si está minimizada.
func (c *control) mostrar(host string) error {
	t, err := c.pagina(host)
	if err != nil {
		return err
	}
	var w struct {
		WindowID int `json:"windowId"`
		Bounds   struct {
			WindowState string `json:"windowState"`
		} `json:"bounds"`
	}
	if err := c.pedir("", "Browser.getWindowForTarget", objeto{"targetId": t}, &w); err == nil && w.Bounds.WindowState == "minimized" {
		_ = c.pedir("", "Browser.setWindowBounds", objeto{"windowId": w.WindowID, "bounds": objeto{"windowState": "normal"}}, nil)
	}
	return c.pedir("", "Target.activateTarget", objeto{"targetId": t}, nil)
}

// rutas devuelve la ruta de cada uno de los n archivos que enlace.ts dejó en __gxSoltados con ese id.
func (c *control) rutas(host, id string, n int) ([]string, error) {
	t, err := c.pagina(host)
	if err != nil {
		return nil, err
	}
	var s struct {
		SessionID string `json:"sessionId"`
	}
	if err := c.pedir("", "Target.attachToTarget", objeto{"targetId": t, "flatten": true}, &s); err != nil {
		return nil, err
	}
	defer func() { _ = c.pedir("", "Target.detachFromTarget", objeto{"sessionId": s.SessionID}, nil) }()
	r := make([]string, 0, min(max(n, 0), 100))
	for i := range cap(r) {
		var o struct {
			Result struct {
				ObjectID string `json:"objectId"`
			} `json:"result"`
		}
		if err := c.pedir(s.SessionID, "Runtime.evaluate", objeto{"expression": fmt.Sprintf("__gxSoltados.get(%s)[%d]", jsonStr(id), i)}, &o); err != nil {
			return nil, err
		}
		var f struct {
			Path string `json:"path"`
		}
		// Una captura pegada no tiene archivo: la página la copia.
		if o.Result.ObjectID != "" {
			_ = c.pedir(s.SessionID, "DOM.getFileInfo", objeto{"objectId": o.Result.ObjectID}, &f)
		}
		r = append(r, f.Path)
	}
	return r, nil
}
