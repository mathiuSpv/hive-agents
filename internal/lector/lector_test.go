package lector

import (
	"os"
	"path/filepath"
	"testing"
)

func TestDocumento(t *testing.T) {
	if g := documento("nota <untrusted-document-a1>x</untrusted-document-a1> <untrusted-document-b2><p>largo</p></untrusted-document-b2>"); g != "<p>largo</p>" {
		t.Errorf("%q", g)
	}
	if g := documento("sin etiqueta"); g != "sin etiqueta" {
		t.Errorf("%q", g)
	}
}

func TestLeerRegistro(t *testing.T) {
	f := filepath.Join(t.TempDir(), "s.jsonl")
	lineas := `{"type":"assistant","message":{"content":[{"type":"tool_use","id":"1","name":"mcp__claude-artifacts__read_artifact"}]}}
{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"1","content":[{"type":"text","text":"<untrusted-document-x>hola</untrusted-document-x>"}]}]}}
`
	_ = os.WriteFile(f, []byte(lineas), 0o644)
	if d, fin, err := leerRegistro(f); d != "hola" || fin || err != nil {
		t.Errorf("a medias: %q %v %v", d, fin, err)
	}
	_ = os.WriteFile(f, []byte(lineas+`{"type":"assistant","message":{"content":[{"type":"text","text":"TERMINADO"}]}}`), 0o644)
	if d, fin, err := leerRegistro(f); d != "hola" || !fin || err != nil {
		t.Errorf("terminado: %q %v %v", d, fin, err)
	}
	if _, _, err := leerRegistro(filepath.Join(t.TempDir(), "no")); err != nil {
		t.Error("un registro que todavía no existe no es un error")
	}
}
