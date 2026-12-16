// Package puente atiende las llamadas de la página (gx_call en web/src/shim.ts) y le avisa lo que pasa con __gx.
package puente

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"time"

	"gestos/internal/entorno"
	"gestos/internal/indice"
	"gestos/internal/procesos"
	"gestos/internal/ventana"
)

// Ventana es lo que el puente usa de la ventana de la app.
type Ventana interface {
	Ejecutar(js string)
	Mostrar()
	Terminar()
	ChatAparte(titulo string) bool
	PonerIcono(dataURL string) bool
	PonerBandeja(icono, tip string, items []ventana.Item)
	Avisar(msg, tarea string)
}

type Puente struct {
	home, data string
	v          Ventana
	procs      *procesos.Gestor
	idx        *indice.Indice
	ent        *entorno.Entornos
	metodos    map[string]any
}

// Nuevo arma el puente. home es la carpeta personal y data, ~/.gestos.
func Nuevo(home, data string, v Ventana) *Puente {
	p := &Puente{home: home, data: data, v: v, idx: indice.Nuevo(data), ent: entorno.Nuevo(home)}
	p.procs = procesos.Nuevo(p.emitir)
	p.metodos = p.tabla()
	return p
}

// Llamar recibe cada llamada de la página y responde por __gx.done sin bloquear la ventana.
// La llamada 0 no espera respuesta.
func (p *Puente) Llamar(id int, metodo, args string) {
	go func() {
		res, err := p.atender(metodo, args)
		if err != nil {
			p.registrar(metodo + ": " + err.Error())
		}
		if id != 0 {
			p.responder(id, res, err)
		}
	}()
}

// Terminar corta los procesos que sigan vivos.
func (p *Puente) Terminar() { p.procs.MatarTodo() }

func (p *Puente) responder(id int, res any, err error) {
	var b []byte
	if err == nil {
		if b, err = json.Marshal(res); err != nil {
			err = fmt.Errorf("EINVAL: %w", err)
		}
	}
	if err != nil {
		p.v.Ejecutar(fmt.Sprintf("__gx.done(%d,false,%s)", id, js(err.Error())))
		return
	}
	p.v.Ejecutar(fmt.Sprintf("__gx.done(%d,true,%s)", id, b))
}

func (p *Puente) emitir(id, tipo string, d any) {
	p.v.Ejecutar(fmt.Sprintf("__gx.ev(%s,%s,%s)", js(id), js(tipo), js(d)))
}

func js(v any) string { b, _ := json.Marshal(v); return string(b) }

// registrar deja una línea en ~/.gestos/gestos.log con errores de la página y del puente.
func (p *Puente) registrar(s string) {
	f, err := os.OpenFile(filepath.Join(p.data, "gestos.log"), os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o644)
	if err != nil {
		return
	}
	defer f.Close()
	fmt.Fprintf(f, "%s %s\n", time.Now().Format(time.RFC3339), s)
}
