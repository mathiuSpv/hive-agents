package ventana

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"golang.org/x/sys/windows/registry"

	"gestos/internal/win32"
)

const esquemaPrueba = "hiveagents-prueba"

// TestMain hace de programa asociado al esquema: anota con qué dirección lo abrieron y termina.
func TestMain(m *testing.M) {
	for _, a := range os.Args[1:] {
		if strings.HasPrefix(a, esquemaPrueba+":") {
			_ = os.WriteFile(filepath.Join(os.TempDir(), esquemaPrueba+".txt"), []byte(a), 0o600)
			return
		}
	}
	os.Exit(m.Run())
}

func TestTareaDe(t *testing.T) {
	for url, n := range map[string]uintptr{
		"hiveagents:tarea/4e6a0b9e-9b52-4925-bccd-f7e710ac08c5": 0x4e6a0b9e,
		"hiveagents:tarea/4e6a0b9e":                             0x4e6a0b9e,
		"hiveagents:tarea/4e6a0b9":                              0,
		"hiveagents:tarea/4e6a0b9e\");x(\"":                     0,
		"hiveagents:otra/4e6a0b9e":                              0,
		"-x":                                                    0,
	} {
		if g := tareaDe([]string{"a", url}); g != n {
			t.Errorf("%s: %x, esperaba %x", url, g, n)
		}
	}
}

func TestAbrirTarea(t *testing.T) {
	w := &webFalsa{}
	v := &Ventana{w: w}
	v.abrirTarea(0)
	if w.js.Load() != nil {
		t.Error("sin tarea no tiene que pedir nada")
	}
	v.abrirTarea(0x0e6a0b9e)
	if w.js.Load() != `__gx.abrirTarea("0e6a0b9e")` {
		t.Error(w.js.Load())
	}
}

func TestAvisoConClic(t *testing.T) {
	xml := func(url string) string {
		b, err := win32.PowerShell(scriptAviso+`$t.GetXml()`, `GX_MSG=Falta "commit" & <push>`, "GX_URL="+url).Output()
		if err != nil {
			t.Fatal(err)
		}
		return string(b)
	}
	if s := xml("hiveagents:tarea/4e6a0b9e"); !strings.Contains(s, `activationType="protocol"`) || !strings.Contains(s, `launch="hiveagents:tarea/4e6a0b9e"`) || !strings.Contains(s, "&lt;push&gt;") {
		t.Error(s)
	}
	if s := xml(""); strings.Contains(s, "launch") {
		t.Error(s)
	}
}

// Windows tiene que abrir el programa registrado y pasarle la dirección entera.
func TestRegistrarEsquema(t *testing.T) {
	exe, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		for _, k := range []string{`\shell\open\command`, `\shell\open`, `\shell`, ""} {
			_ = registry.DeleteKey(registry.CURRENT_USER, `Software\Classes\`+esquemaPrueba+k)
		}
	})
	if err := registrarEsquema(esquemaPrueba, exe); err != nil {
		t.Fatal(err)
	}
	nota := filepath.Join(os.TempDir(), esquemaPrueba+".txt")
	_ = os.Remove(nota)
	t.Cleanup(func() { _ = os.Remove(nota) })
	url := esquemaPrueba + ":tarea/4e6a0b9e-9b52"
	if err := exec.Command("rundll32.exe", "url.dll,FileProtocolHandler", url).Run(); err != nil {
		t.Fatal(err)
	}
	for range 100 {
		if b, err := os.ReadFile(nota); err == nil && len(b) > 0 {
			if string(b) != url {
				t.Errorf("%q", b)
			}
			return
		}
		time.Sleep(100 * time.Millisecond)
	}
	t.Error("no abrió el programa")
}
