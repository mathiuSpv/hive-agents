package web

import (
	"net/http/httptest"
	"strings"
	"testing"
)

func TestServir(t *testing.T) {
	for _, c := range []struct {
		ruta, tipo, tiene string
		codigo            int
	}{
		{"/", "text/html; charset=utf-8", `src="/app.js"`, 200},
		{"/app.js", "text/javascript; charset=utf-8", "", 200},
		{"/app.css", "text/css; charset=utf-8", "", 200},
		{"/no.js", "", "", 404}, {"/../web.go", "", "", 404}, {"/index.html", "", "", 404},
	} {
		r := httptest.NewRecorder()
		q := httptest.NewRequest("GET", "/", nil)
		q.URL.Path = c.ruta
		Servir().ServeHTTP(r, q)
		if r.Code != c.codigo || c.codigo == 200 && (r.Header().Get("Content-Type") != c.tipo || !strings.Contains(r.Body.String(), c.tiene)) {
			t.Errorf("%s: %d %s", c.ruta, r.Code, r.Header().Get("Content-Type"))
		}
	}
}

func TestShim(t *testing.T) {
	if !strings.Contains(Shim(), "gx_call") {
		t.Error("dist/shim.js no tiene el puente")
	}
}
