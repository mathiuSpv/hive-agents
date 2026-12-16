package archivos

import (
	"path/filepath"
	"strings"
	"testing"
)

func TestRuta(t *testing.T) {
	home := t.TempDir()
	abs := filepath.Join(home, "x", "y")
	for in, out := range map[string]string{"~": home, "~/a/b": filepath.Join(home, "a", "b"), `~\a`: filepath.Join(home, "a"), "rel": filepath.Join(home, "rel"), abs: abs} {
		if g := Ruta(home, in); g != out {
			t.Errorf("Ruta(%q) = %q, esperaba %q", in, g, out)
		}
	}
}

func codigo(err error) string {
	if err == nil {
		return "ok"
	}
	c, _, _ := strings.Cut(err.Error(), ":")
	return c
}

func TestLeerYEscribir(t *testing.T) {
	p := filepath.Join(t.TempDir(), "a.txt")
	if _, err := Leer(p, "utf8"); codigo(err) != "ENOENT" {
		t.Errorf("leer uno que no existe: %v", err)
	}
	for _, e := range []error{Escribir(p, "viejo y largo", "utf8", false), Escribir(p, "año", "utf8", false), Escribir(p, "IQ==", "base64", true)} {
		if e != nil {
			t.Fatal(e)
		}
	}
	if s, err := Leer(p, "utf8"); s != "año!" || err != nil {
		t.Errorf("%q %v", s, err)
	}
	if s, _ := Leer(p, "base64"); s != "YcOxbyE=" {
		t.Errorf("base64: %q", s)
	}
	if err := Escribir(p, "%%", "base64", false); codigo(err) != "EINVAL" {
		t.Errorf("base64 inválido: %v", err)
	}
	if s, _ := Leer(p, "utf8"); s != "año!" {
		t.Error("un base64 inválido no tiene que tocar el archivo")
	}
}

func TestCarpetas(t *testing.T) {
	d := t.TempDir()
	sub := filepath.Join(d, "a", "b")
	if err := CrearCarpeta(sub, false); codigo(err) != "ENOENT" {
		t.Errorf("sin recursivo: %v", err)
	}
	if err := CrearCarpeta(sub, true); err != nil {
		t.Fatal(err)
	}
	if err := CrearCarpeta(sub, false); codigo(err) != "EEXIST" {
		t.Errorf("ya existe: %v", err)
	}
	f := filepath.Join(sub, "f")
	_ = Escribir(f, "x", "utf8", false)
	if L, err := Listar(sub); err != nil || len(L) != 1 || L[0] != (Entrada{Name: "f", IsFile: true}) {
		t.Errorf("%+v %v", L, err)
	}
	if e, err := Ver(f); err != nil || e.Size != 1 || !e.IsFile || e.IsDirectory {
		t.Errorf("%+v %v", e, err)
	}
	if err := Copiar(f, f+"2"); err != nil || Renombrar(f+"2", f+"3") != nil || !Existe(f+"3") || Existe(f+"2") {
		t.Errorf("copiar y renombrar: %v", err)
	}
	if err := Borrar(filepath.Join(d, "a"), false, false); codigo(err) != "EEXIST" {
		t.Errorf("borrar una carpeta con cosas sin recursivo: %v", err)
	}
	if err := Borrar(filepath.Join(d, "a"), true, false); err != nil || Existe(sub) {
		t.Errorf("recursivo: %v", err)
	}
	if codigo(Borrar(sub, true, false)) != "ENOENT" || Borrar(sub, true, true) != nil {
		t.Error("forzar ignora lo que no existe, y solo eso")
	}
}
