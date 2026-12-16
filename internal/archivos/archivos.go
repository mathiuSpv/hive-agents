// Package archivos hace las operaciones de disco que pide la página. Los errores salen con prefijo estilo errno
// (ENOENT, EEXIST, EPERM, EINVAL, EIO) porque la página los compara así.
package archivos

import (
	"encoding/base64"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"

	"gestos/internal/errno"
)

// Entrada es un elemento de una carpeta.
type Entrada struct {
	Name           string `json:"name"`
	IsFile         bool   `json:"isFile"`
	IsDirectory    bool   `json:"isDirectory"`
	IsSymbolicLink bool   `json:"isSymbolicLink"`
}

// Estado describe un archivo. Windows no da por separado las horas de cambio y creación: las tres son la de modificación.
type Estado struct {
	Size           int64   `json:"size"`
	Mode           uint32  `json:"mode"`
	MtimeMs        float64 `json:"mtimeMs"`
	CtimeMs        float64 `json:"ctimeMs"`
	BirthtimeMs    float64 `json:"birthtimeMs"`
	IsFile         bool    `json:"isFile"`
	IsDirectory    bool    `json:"isDirectory"`
	IsSymbolicLink bool    `json:"isSymbolicLink"`
}

// Ruta resuelve "~" y las rutas relativas contra la carpeta personal.
func Ruta(home, p string) string {
	switch {
	case p == "~" || p == "":
		return home
	case strings.HasPrefix(p, "~/") || strings.HasPrefix(p, `~\`):
		return filepath.Join(home, p[2:])
	case !filepath.IsAbs(p):
		return filepath.Join(home, p)
	}
	return filepath.Clean(p)
}

// Leer devuelve el contenido como texto, o en base64 si enc es "base64".
func Leer(p, enc string) (string, error) {
	b, err := os.ReadFile(p)
	if err != nil {
		return "", errno.De(err)
	}
	if enc == "base64" {
		return base64.StdEncoding.EncodeToString(b), nil
	}
	return string(b), nil
}

// Escribir reemplaza el archivo, o le agrega al final si agregar es true.
func Escribir(p, datos, enc string, agregar bool) error {
	b := []byte(datos)
	if enc == "base64" {
		var err error
		if b, err = base64.StdEncoding.DecodeString(datos); err != nil {
			return fmt.Errorf("EINVAL: %w", err)
		}
	}
	modo := os.O_TRUNC
	if agregar {
		modo = os.O_APPEND
	}
	f, err := os.OpenFile(p, os.O_CREATE|os.O_WRONLY|modo, 0o644)
	if err != nil {
		return errno.De(err)
	}
	_, err = f.Write(b)
	if cerr := f.Close(); err == nil {
		err = cerr
	}
	return errno.De(err)
}

func Listar(p string) ([]Entrada, error) {
	es, err := os.ReadDir(p)
	if err != nil {
		return nil, errno.De(err)
	}
	out := make([]Entrada, 0, len(es))
	for _, e := range es {
		out = append(out, Entrada{e.Name(), e.Type().IsRegular(), e.IsDir(), e.Type()&fs.ModeSymlink != 0})
	}
	return out, nil
}

func Ver(p string) (*Estado, error) {
	st, err := os.Stat(p)
	if err != nil {
		return nil, errno.De(err)
	}
	ms := float64(st.ModTime().UnixMilli())
	return &Estado{Size: st.Size(), Mode: uint32(st.Mode()), MtimeMs: ms, CtimeMs: ms, BirthtimeMs: ms,
		IsFile: st.Mode().IsRegular(), IsDirectory: st.IsDir(), IsSymbolicLink: st.Mode()&fs.ModeSymlink != 0}, nil
}

func Existe(p string) bool { _, err := os.Stat(p); return err == nil }

func CrearCarpeta(p string, recursivo bool) error {
	if recursivo {
		return errno.De(os.MkdirAll(p, 0o755))
	}
	return errno.De(os.Mkdir(p, 0o755))
}

// Borrar quita un archivo o carpeta. Con forzar, que no exista no es un error.
func Borrar(p string, recursivo, forzar bool) error {
	if _, err := os.Lstat(p); err != nil {
		if forzar && errors.Is(err, fs.ErrNotExist) {
			return nil
		}
		return errno.De(err)
	}
	if recursivo {
		return errno.De(os.RemoveAll(p))
	}
	return errno.De(os.Remove(p))
}

func Renombrar(de, a string) error { return errno.De(os.Rename(de, a)) }

func Copiar(de, a string) error {
	b, err := os.ReadFile(de)
	if err != nil {
		return errno.De(err)
	}
	return errno.De(os.WriteFile(a, b, 0o644))
}
