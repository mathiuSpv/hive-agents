// Package navegador maneja las sesiones de navegador compartidas: copia liviana de un perfil ya logueado para cada agente
// (cookies y almacenamiento local, que en Windows siguen cifrados con la cuenta de la persona) y chequeo de
// que el login haya dejado una sesión persistente.
package navegador

import (
	"bytes"
	"io"
	"os"
	"path/filepath"
	"strings"
)

var esencialesPerfil = []string{
	"Local State",
	filepath.Join("Default", "Preferences"),
	filepath.Join("Default", "Network", "Cookies"),
	filepath.Join("Default", "Network", "Cookies-journal"),
	// En Linux no están en Network.
	filepath.Join("Default", "Cookies"),
	filepath.Join("Default", "Cookies-journal"),
	filepath.Join("Default", "Local Storage"),
	filepath.Join("Default", "Session Storage"),
}

func CopiarPerfil(src, dst string) error {
	if err := os.RemoveAll(dst); err != nil {
		return err
	}
	for _, rel := range esencialesPerfil {
		o := filepath.Join(src, rel)
		fi, err := os.Stat(o)
		if err != nil {
			continue
		}
		if fi.IsDir() {
			err = filepath.Walk(o, func(p string, info os.FileInfo, err error) error {
				if err != nil || info.IsDir() {
					return nil
				}
				r, _ := filepath.Rel(src, p)
				return copiarArchivo(p, filepath.Join(dst, r))
			})
		} else {
			err = copiarArchivo(o, filepath.Join(dst, rel))
		}
		if err != nil {
			return err
		}
	}
	return nil
}

func copiarArchivo(a, b string) error {
	if err := os.MkdirAll(filepath.Dir(b), 0o700); err != nil {
		return err
	}
	in, err := os.Open(a)
	if err != nil {
		return nil
	}
	defer in.Close()
	out, err := os.Create(b)
	if err != nil {
		return err
	}
	_, err = io.Copy(out, in)
	if e := out.Close(); err == nil {
		err = e
	}
	return err
}

// Estado dice si el perfil tiene sesiones guardadas y si alguna es de Microsoft.
type Estado struct {
	Existe    bool `json:"existe"`
	Microsoft bool `json:"microsoft"`
}

func EstadoPerfil(dir string) Estado {
	b, err := os.ReadFile(filepath.Join(dir, "Default", "Network", "Cookies"))
	if err != nil {
		b, err = os.ReadFile(filepath.Join(dir, "Default", "Cookies"))
	}
	if err != nil {
		return Estado{}
	}
	ms := bytes.Contains(b, []byte("ESTSAUTHPERSISTENT")) || bytes.Contains(b, []byte("FedAuth")) && strings.Contains(string(b), "sharepoint")
	return Estado{Existe: true, Microsoft: ms}
}
