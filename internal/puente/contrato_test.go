package puente

import (
	"encoding/json"
	"fmt"
	"os"
	"reflect"
	"regexp"
	"strings"
	"testing"
)

// contrato es lo que declara web/src/puente/contrato.ts: el cuerpo de cada interface y cada alias de tipo.
type contrato struct {
	interfaces map[string]map[string]string
	alias      map[string]string
}

func leerContrato(t *testing.T) contrato {
	b, err := os.ReadFile("../../web/src/puente/contrato.ts")
	if err != nil {
		t.Fatal(err)
	}
	s := string(b)
	c := contrato{map[string]map[string]string{}, map[string]string{}}
	for _, m := range regexp.MustCompile(`(?ms)^(?:export )?interface (\w+) \{\n(.*?)^\}`).FindAllStringSubmatch(s, -1) {
		c.interfaces[m[1]] = campos(m[2])
	}
	for _, m := range regexp.MustCompile(`(?m)^(?:export )?type (\w+) = (.*);$`).FindAllStringSubmatch(s, -1) {
		c.alias[m[1]] = m[2]
	}
	return c
}

func campos(cuerpo string) map[string]string {
	r := map[string]string{}
	for _, m := range regexp.MustCompile(`(?m)^ *(\w+)\??: (.*?);?$`).FindAllStringSubmatch(cuerpo, -1) {
		r[m[1]] = m[2]
	}
	return r
}

// partes separa una lista de tipos por las comas que no están dentro de <>, [] o {}, y saca las etiquetas ("ruta: string").
func partes(s string) []string {
	var r []string
	nivel, desde := 0, 0
	for i, c := range s + "," {
		switch c {
		case '<', '[', '{':
			nivel++
		case '>', ']', '}':
			nivel--
		case ',':
			if nivel == 0 {
				if p := strings.TrimSpace(s[desde:i]); p != "" {
					r = append(r, regexp.MustCompile(`^\w+: `).ReplaceAllString(p, ""))
				}
				desde = i + 1
			}
		}
	}
	return r
}

// difiere explica en qué no coincide un tipo de la página con el de Go, o devuelve "".
func (c contrato) difiere(ts string, g reflect.Type) string {
	ts = strings.TrimSuffix(strings.TrimSpace(ts), " | null")
	if a, ok := c.alias[ts]; ok {
		ts = a
	}
	if g.Kind() == reflect.Pointer {
		g = g.Elem()
	}
	mal := fmt.Sprintf("la página espera %s y Go usa %s", ts, g)
	es := func(ok bool) string {
		if ok {
			return ""
		}
		return mal
	}
	switch {
	case ts == "unknown":
		return es(g == reflect.TypeFor[json.RawMessage]())
	case ts == "string" || regexp.MustCompile(`^'\w+'( \| '\w+')*$`).MatchString(ts):
		return es(g.Kind() == reflect.String)
	case ts == "boolean":
		return es(g.Kind() == reflect.Bool)
	case ts == "number":
		return es(g.Kind() >= reflect.Int && g.Kind() <= reflect.Float64)
	case ts == "Record<string, string>":
		return es(g == reflect.TypeFor[map[string]string]())
	case strings.HasSuffix(ts, "[]"):
		if g.Kind() != reflect.Slice {
			return mal
		}
		return c.difiere(strings.TrimSuffix(ts, "[]"), g.Elem())
	case strings.HasPrefix(ts, "["):
		P := partes(ts[1 : len(ts)-1])
		if g.Kind() != reflect.Array || g.Len() != len(P) {
			return mal
		}
		for _, p := range P {
			if d := c.difiere(p, g.Elem()); d != "" {
				return d
			}
		}
		return ""
	}
	L, ok := c.interfaces[ts]
	if strings.HasPrefix(ts, "{") {
		L, ok = campos(strings.Trim(ts, "{}")), true
	}
	if !ok || g.Kind() != reflect.Struct {
		return mal
	}
	hay := map[string]bool{}
	for i := range g.NumField() {
		f := g.Field(i)
		if !f.IsExported() {
			continue
		}
		n := f.Tag.Get("json")
		hay[n] = true
		if L[n] == "" {
			return fmt.Sprintf("%s: a la página le falta el campo %q", g, n)
		}
		if d := c.difiere(L[n], f.Type); d != "" {
			return fmt.Sprintf("%s.%s: %s", g, n, d)
		}
	}
	for n := range L {
		if !hay[n] {
			return fmt.Sprintf("%s: a Go le falta el campo %q", g, n)
		}
	}
	return ""
}

func TestContrato(t *testing.T) {
	c := leerContrato(t)
	p := Nuevo(t.TempDir(), t.TempDir(), &ventanaFalsa{})
	M := c.interfaces["Metodos"]
	if len(M) < 30 {
		t.Fatalf("solo se leyeron %d métodos de contrato.ts", len(M))
	}
	for n := range p.metodos {
		if M[n] == "" {
			t.Errorf("%s: está en Go y no en contrato.ts", n)
		}
	}
	for n, firma := range M {
		m, ok := p.metodos[n]
		if !ok {
			t.Errorf("%s: está en contrato.ts y no en Go", n)
			continue
		}
		f := reflect.TypeOf(m)
		F := partes(firma[1 : len(firma)-1])
		args := partes(F[0][1 : len(F[0])-1])
		if len(args) != f.NumIn() {
			t.Errorf("%s: la página manda %d argumentos y Go espera %d", n, len(args), f.NumIn())
			continue
		}
		for i, a := range args {
			if d := c.difiere(a, f.In(i)); d != "" {
				t.Errorf("%s, argumento %d: %s", n, i+1, d)
			}
		}
		var res reflect.Type
		for o := range f.Outs() {
			if o != tipoError {
				res = o
			}
		}
		if (res == nil) != (F[1] == "null") {
			t.Errorf("%s: la página espera %s y Go devuelve %v", n, F[1], res)
		} else if res != nil {
			if d := c.difiere(F[1], res); d != "" {
				t.Errorf("%s, respuesta: %s", n, d)
			}
		}
	}
}
