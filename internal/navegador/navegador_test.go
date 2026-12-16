package navegador

import (
	"os"
	"path/filepath"
	"testing"
)

func poner(t *testing.T, p, s string) {
	t.Helper()
	if os.MkdirAll(filepath.Dir(p), 0o755) != nil || os.WriteFile(p, []byte(s), 0o644) != nil {
		t.Fatal("no se pudo escribir", p)
	}
}

func TestCopiarPerfilSoloLoEsencial(t *testing.T) {
	src, dst := t.TempDir(), filepath.Join(t.TempDir(), "copia")
	poner(t, filepath.Join(src, "Local State"), "ls")
	poner(t, filepath.Join(src, "Default", "Network", "Cookies"), "c")
	poner(t, filepath.Join(src, "Default", "Local Storage", "leveldb", "1.log"), "l")
	poner(t, filepath.Join(src, "Default", "Cache", "grande"), "x")
	poner(t, filepath.Join(dst, "viejo"), "x")
	if err := CopiarPerfil(src, dst); err != nil {
		t.Fatal(err)
	}
	for rel, debe := range map[string]bool{"Local State": true, "Default/Network/Cookies": true, "Default/Local Storage/leveldb/1.log": true, "Default/Cache": false, "viejo": false} {
		if _, err := os.Stat(filepath.Join(dst, rel)); (err == nil) != debe {
			t.Errorf("%s: existe=%v, esperaba %v", rel, err == nil, debe)
		}
	}
}

func TestEstadoPerfil(t *testing.T) {
	d := t.TempDir()
	if g := EstadoPerfil(d); g != (Estado{}) {
		t.Errorf("sin perfil: %+v", g)
	}
	c := filepath.Join(d, "Default", "Network", "Cookies")
	for txt, ms := range map[string]bool{"otra": false, "x ESTSAUTHPERSISTENT x": true, "FedAuth": false, "FedAuth .sharepoint.com": true} {
		poner(t, c, txt)
		if g := EstadoPerfil(d); !g.Existe || g.Microsoft != ms {
			t.Errorf("%q: %+v", txt, g)
		}
	}
}
