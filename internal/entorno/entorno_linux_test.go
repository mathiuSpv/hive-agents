package entorno

import (
	"os"
	"path/filepath"
	"slices"
	"testing"
)

// Abierta desde el menú, la app no tiene lo que agrega el perfil: lo tiene que leer, y usarlo también para lo que lance.
func TestLocalUsaElPathDelPerfil(t *testing.T) {
	home := t.TempDir()
	bin := filepath.Join(home, "mis programas")
	_ = os.MkdirAll(bin, 0o755)
	claude := filepath.Join(bin, "claude")
	_ = os.WriteFile(claude, []byte("#!/bin/sh\n"), 0o755)
	_ = os.WriteFile(filepath.Join(home, ".profile"), []byte("echo ruido; PATH=\"$HOME/mis programas:.:$PATH\"\n"), 0o644)
	t.Setenv("HOME", home)
	t.Setenv("SHELL", "/bin/sh")
	t.Setenv("ENV", "")
	t.Setenv("PATH", "relativa:/usr/bin:/bin:/solo/de/la/app")
	d := Nuevo(home).Detectar("")
	if d.Claude != claude || d.Git == "" || d.Home != home || d.Casa != home || d.Falla != "" {
		t.Errorf("%+v", d)
	}
	// Lo que falte en el perfil se conserva, y lo relativo queda afuera.
	L := filepath.SplitList(d.Path)
	if L[0] != bin || !slices.Contains(L, "/solo/de/la/app") || slices.ContainsFunc(L, func(p string) bool { return !filepath.IsAbs(p) }) {
		t.Errorf("%q", L)
	}
	if g := os.Getenv("PATH"); g != d.Path {
		t.Errorf("PATH de la app: %s", g)
	}
}

// Aunque el perfil no se pueda leer, un gh de la carpeta del repo no tiene que correr.
func TestLocalSacaLoRelativoAunqueFalle(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("SHELL", "/bin/sh")
	t.Setenv("PATH", ".::relativa:/usr/bin:/bin")
	_ = os.WriteFile(filepath.Join(home, ".profile"), []byte("kill -KILL $(ps -o sid= -p $$)\n"), 0o644)
	if d := Nuevo(home).Detectar(""); d.Falla == "" {
		t.Fatal("el perfil no llegó a cortar la búsqueda")
	}
	if g := os.Getenv("PATH"); g != "/usr/bin:/bin" {
		t.Errorf("PATH de la app: %s", g)
	}
}

func TestLocalSinClaude(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("SHELL", "/bin/sh")
	t.Setenv("PATH", "/usr/bin:/bin")
	if d := Nuevo(home).Detectar(""); d.Claude != "" || d.Falla != "" {
		t.Errorf("%+v", d)
	}
	f := filepath.Join(home, ".local", "bin", "claude")
	_ = os.MkdirAll(filepath.Dir(f), 0o755)
	_ = os.WriteFile(f, []byte("#!/bin/sh\n"), 0o755)
	if d := Nuevo(home).Detectar(""); d.Claude != f {
		t.Errorf("no lo encontró donde lo deja el instalador: %+v", d)
	}
}
