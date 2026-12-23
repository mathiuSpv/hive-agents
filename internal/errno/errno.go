// Package errno les pone a los errores el prefijo que compara la página: ENOENT, EEXIST, EPERM o EIO.
package errno

import (
	"errors"
	"fmt"
	"io/fs"
)

// De agrega al error el prefijo que espera la página.
func De(err error) error {
	if err == nil {
		return nil
	}
	switch {
	case errors.Is(err, fs.ErrNotExist):
		return fmt.Errorf("ENOENT: %w", err)
	case errors.Is(err, fs.ErrExist):
		return fmt.Errorf("EEXIST: %w", err)
	case errors.Is(err, fs.ErrPermission):
		return fmt.Errorf("EPERM: %w", err)
	}
	return fmt.Errorf("EIO: %w", err)
}
