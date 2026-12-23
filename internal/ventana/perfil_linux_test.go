package ventana

import (
	"os"
	"path/filepath"
	"testing"
)

func TestSinCorrector(t *testing.T) {
	for _, c := range [][2]string{
		{"", `{"spellcheck":{"dictionaries":[],"dictionary":""}}`},
		{"dañado", `{"spellcheck":{"dictionaries":[],"dictionary":""}}`},
		{"null", `{"spellcheck":{"dictionaries":[],"dictionary":""}}`},
		{`{"a":{"b":[1]},"spellcheck":{"dictionaries":["en-US"]}}`, `{"a":{"b":[1]},"spellcheck":{"dictionaries":[],"dictionary":""}}`},
		// Ya está: no se toca, ni siquiera el espacio.
		{`{"spellcheck": {"dictionaries":[]}}`, `{"spellcheck": {"dictionaries":[]}}`},
	} {
		perfil := t.TempDir()
		f := filepath.Join(perfil, "Default", "Preferences")
		if c[0] != "" {
			_ = os.MkdirAll(filepath.Dir(f), 0o700)
			_ = os.WriteFile(f, []byte(c[0]), 0o600)
		}
		if err := sinCorrector(perfil); err != nil {
			t.Fatal(err)
		}
		if b, _ := os.ReadFile(f); string(b) != c[1] {
			t.Errorf("%q quedó %s", c[0], b)
		}
	}
}
