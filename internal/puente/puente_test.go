package puente

import (
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"gestos/internal/ventana"
)

// Cómo se escribe lo mismo en la consola de cada sistema.
var sep, nl, consola, carpeta = "&", `\r\n`, `"cmd.exe",["/c"`, "cd"

func init() {
	if runtime.GOOS != "windows" {
		sep, nl, consola, carpeta = ";", `\n`, `"sh",["-c"`, "pwd"
	}
}

// ventanaFalsa junta el JavaScript que el puente manda a la página.
type ventanaFalsa struct{ js chan string }

func (v *ventanaFalsa) Ejecutar(js string)                         { v.js <- js }
func (v *ventanaFalsa) Terminar()                                  {}
func (v *ventanaFalsa) Mostrar()                                   {}
func (v *ventanaFalsa) ChatAparte(string) bool                     { return false }
func (v *ventanaFalsa) PonerIcono(string) bool                     { return true }
func (v *ventanaFalsa) PonerBandeja(_, _ string, _ []ventana.Item) {}
func (v *ventanaFalsa) Avisar(string, string)                      {}

func nuevo(t *testing.T) (*Puente, *ventanaFalsa) {
	v := &ventanaFalsa{make(chan string, 50)}
	return Nuevo(t.TempDir(), t.TempDir(), v), v
}

func (v *ventanaFalsa) esperar(t *testing.T) string {
	t.Helper()
	select {
	case s := <-v.js:
		return s
	case <-time.After(10 * time.Second):
		t.Fatal("el puente no contestó")
		return ""
	}
}

func TestRespuestas(t *testing.T) {
	p, v := nuevo(t)
	for _, c := range []struct{ m, args, js string }{
		{"writeFile", `["~/a.txt","hola \"vos\"","utf8"]`, `__gx.done(7,true,null)`},
		{"readFile", `["a.txt","utf8"]`, `__gx.done(7,true,"hola \"vos\"")`},
		{"exists", `["no"]`, `__gx.done(7,true,false)`},
		{"setIcon", `["data:,"]`, `__gx.done(7,true,{"written":true})`},
		{"exec", `["echo hola` + sep + ` exit 3",{}]`, `__gx.done(7,true,{"stdout":"hola` + nl + `","stderr":"","code":3,"signal":null,"truncated":false})`},
		{"stdin", `["nadie","x",false]`, `__gx.done(7,false,"ESRCH: el proceso ya terminó")`},
		{"arbol", `["nadie"]`, `__gx.done(7,false,"ESRCH: el proceso ya terminó")`},
		{"noexiste", `[]`, `__gx.done(7,false,"ENOSYS: noexiste")`},
	} {
		p.Llamar(7, c.m, c.args)
		if g := v.esperar(t); g != c.js {
			t.Errorf("%s: %s\nesperaba %s", c.m, g, c.js)
		}
	}
	p.Llamar(7, "readFile", `["no.txt","utf8"]`)
	if g := v.esperar(t); !strings.HasPrefix(g, `__gx.done(7,false,"ENOENT: `) {
		t.Error(g)
	}
	p.Llamar(7, "readFile", `{`)
	if g := v.esperar(t); !strings.HasPrefix(g, `__gx.done(7,false,"EINVAL: `) {
		t.Error(g)
	}
	b, _ := os.ReadFile(filepath.Join(p.data, "gestos.log"))
	if s := string(b); !strings.Contains(s, "noexiste: ENOSYS") || !strings.Contains(s, "readFile: ENOENT") {
		t.Errorf("registro: %s", s)
	}
}

func TestLaLlamadaCeroNoContesta(t *testing.T) {
	p, v := nuevo(t)
	p.Llamar(0, "log", `["error: x"]`)
	p.Llamar(0, "noexiste", `[]`)
	time.Sleep(300 * time.Millisecond)
	if len(v.js) > 0 {
		t.Error(<-v.js)
	}
	if b, _ := os.ReadFile(filepath.Join(p.data, "gestos.log")); !strings.Contains(string(b), " error: x\n") {
		t.Errorf("registro: %s", b)
	}
}

func TestProcesoConSalidaEnVivo(t *testing.T) {
	p, v := nuevo(t)
	p.Llamar(1, "spawn", `["p1",`+consola+`,"echo hola"],{}]`)
	var L []string
	for len(L) < 4 {
		L = append(L, v.esperar(t))
	}
	s := strings.Join(L, "\n")
	for _, e := range []string{`__gx.done(1,true,{"pid":`, `__gx.ev("p1","stdout","hola` + nl + `")`, "__gx.ev(\"p1\",\"exit\",[0,null])\n"} {
		if !strings.Contains(s+"\n", e) {
			t.Errorf("falta %s en\n%s", e, s)
		}
	}
	if !strings.Contains(s, `__gx.ev("p1","close",[0,null])`) {
		t.Error(s)
	}
}

// Un argumento que falta, vacío o de otro tipo no puede terminar siendo la carpeta personal.
func TestArgumentosMalFormados(t *testing.T) {
	p, _ := nuevo(t)
	f := filepath.Join(p.home, "importante.txt")
	_ = os.WriteFile(f, []byte("x"), 0o644)
	for _, c := range [][2]string{{"rm", `["",true,true]`}, {"rm", `[null,true,true]`}, {"rm", `[{},true,true]`}, {"rm", `[7,true,true]`}, {"rm", `[]`}, {"rm", `["importante.txt","si",true]`},
		{"rename", `["importante.txt",""]`}, {"exists", `[""]`}, {"openPath", `[""]`}, {"readdir", `[]`}, {"arbol", `[1]`}} {
		if _, err := p.atender(c[0], c[1]); err == nil || !strings.HasPrefix(err.Error(), "EINVAL: ") {
			t.Errorf("%s %s: %v", c[0], c[1], err)
		}
	}
	if _, err := os.Stat(f); err != nil {
		t.Fatal("se borró la carpeta personal")
	}
	if r, err := p.atender("exec", `["`+carpeta+`",{}]`); err != nil || !strings.Contains(js(r), filepath.Base(p.home)) {
		t.Errorf("sin cwd se usa la carpeta personal: %v %v", js(r), err)
	}
}
