// Sesiones de navegador compartidas: copia liviana de un perfil ya logueado para cada agente
// (cookies y almacenamiento local, que siguen cifrados con la cuenta de Windows) y chequeo de
// que el login haya dejado una sesión persistente.
package main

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
	filepath.Join("Default", "Local Storage"),
	filepath.Join("Default", "Session Storage"),
}

func copiarPerfil(src, dst string) error {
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

func estadoPerfil(dir string) map[string]any {
	b, err := os.ReadFile(filepath.Join(dir, "Default", "Network", "Cookies"))
	if err != nil {
		return map[string]any{"existe": false, "microsoft": false}
	}
	ms := bytes.Contains(b, []byte("ESTSAUTHPERSISTENT")) || bytes.Contains(b, []byte("FedAuth")) && strings.Contains(string(b), "sharepoint")
	return map[string]any{"existe": true, "microsoft": ms}
}
