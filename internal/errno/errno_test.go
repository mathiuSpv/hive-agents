package errno

import (
	"errors"
	"io/fs"
	"testing"
)

func TestDe(t *testing.T) {
	if De(nil) != nil {
		t.Error("sin error no hay prefijo")
	}
	for e, p := range map[error]string{fs.ErrNotExist: "ENOENT: ", fs.ErrExist: "EEXIST: ", fs.ErrPermission: "EPERM: ", errors.New("x"): "EIO: "} {
		if g := De(e); g.Error() != p+e.Error() || !errors.Is(g, e) {
			t.Errorf("%v", g)
		}
	}
}
