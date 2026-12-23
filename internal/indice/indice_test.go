package indice

import (
	"os"
	"path/filepath"
	"reflect"
	"runtime"
	"strconv"
	"testing"
)

func TestRefsDe(t *testing.T) {
	g := refsDe("Ticket #12345, PR #77 y pullrequest/88, commit `ABCDEF1234` y #12")
	if e := [][2]string{{"ticket", "12345"}, {"pr", "77"}, {"pr", "88"}, {"commit", "abcdef1"}}; !reflect.DeepEqual(g, e) {
		t.Errorf("%v", g)
	}
}

func TestTerminos(t *testing.T) {
	if g := terminos("Migrar la Conexión, migrar para SQL_server"); !reflect.DeepEqual(g, []string{`"migrar"`, `"conexión"`, `"server"`}) {
		t.Errorf("%v", g)
	}
}

func TestIndiceRelaciona(t *testing.T) {
	x := Nuevo(t.TempDir())
	log := filepath.Join(x.data, "logs", "t1.jsonl")
	_ = os.MkdirAll(filepath.Dir(log), 0o755)
	_ = os.WriteFile(log, []byte(`{"type":"assistant","message":{"content":[{"type":"tool_use","name":"Edit","input":{"file_path":"C:/Repo/A.go"}}]}}
{"type":"result","result":"Listo en PR #90"}
`), 0o644)
	n, err := x.Sincronizar([]Doc{{ID: "t1", ProyectoID: "p", Titulo: "Exportar facturas", Ticket: "4321"}, {ID: "t2", ProyectoID: "p", Titulo: "Otra cosa distinta"}})
	if err != nil || n != 2 {
		t.Fatal(n, err)
	}
	t.Cleanup(func() { x.db.Close() })
	arch, _ := x.Archivos("t1")
	ruta := `c:\repo\a.go`
	if runtime.GOOS != "windows" {
		ruta = "C:/Repo/A.go"
	}
	if !reflect.DeepEqual(arch, []string{ruta}) {
		t.Errorf("archivos: %v", arch)
	}
	R, err := x.Relacionadas(Consulta{ID: "nueva", ProyectoID: "p", Ticket: "4321", Texto: "seguir"})
	if err != nil || len(R) != 1 || R[0].ID != "t1" || R[0].Motivos[0] != "mismo ticket #4321" || R[0].Resumen != "Listo en PR #90" {
		t.Errorf("relacionadas: %+v %v", R, err)
	}
}

func TestUltimoUso(t *testing.T) {
	x := Nuevo(t.TempDir())
	if _, err := x.UltimoUso(); err == nil {
		t.Error("sin carpeta de logs tiene que avisar")
	}
	_ = os.MkdirAll(filepath.Join(x.data, "logs"), 0o755)
	if u, err := x.UltimoUso(); u != nil || err != nil {
		t.Errorf("sin logs: %s %v", u, err)
	}
	_ = os.WriteFile(filepath.Join(x.data, "logs", "a.jsonl"), []byte(`{"type":"rate_limit_event","rate_limit_info":{"n":1}}
{"type":"assistant"}
{"type":"rate_limit_event","rate_limit_info":{"n":2}}
`), 0o644)
	if u, err := x.UltimoUso(); string(u) != `{"n":2}` || err != nil {
		t.Errorf("%s %v", u, err)
	}
}

func TestCarpetasQueExisten(t *testing.T) {
	x := Nuevo(t.TempDir())
	_ = os.MkdirAll(filepath.Join(x.data, "logs"), 0o755)
	_ = os.WriteFile(filepath.Join(x.data, "logs", "t.jsonl"), []byte(`{"type":"assistant","message":{"content":[{"type":"tool_use","name":"Write","input":{"file_path":`+strconv.Quote(filepath.Join(x.data, "borrada", "f.go"))+`}}]}}`), 0o644)
	if _, err := x.Sincronizar([]Doc{{ID: "t"}}); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { x.db.Close() })
	if g, err := x.Carpetas("t"); err != nil || len(g) != 1 || g[0] != normRuta(x.data) {
		t.Errorf("%v %v", g, err)
	}
}
