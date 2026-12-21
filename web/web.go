// Package web embebe la interfaz y la sirve desde memoria.
// La interfaz está en src/ (TypeScript) y css/. Antes de compilar la app hay que generar dist/: go generate ./web
package web

import (
	"embed"
	"net/http"
	"path"
	"runtime"
)

//go:generate go tool esbuild app=src/main.ts css/app.css css/fuentes.css --bundle --loader:.woff2=copy --loader:.md=text --asset-names=[name] --format=esm --target=es2023 --charset=utf8 --entry-names=[name] --outdir=dist --log-level=warning
//go:generate go tool esbuild src/shim.ts --bundle --format=iife --target=es2023 --charset=utf8 --outfile=dist/shim.js --log-level=warning
//go:generate go tool esbuild src/enlace.ts --bundle --format=iife --target=es2023 --charset=utf8 --outfile=dist/enlace.js --log-level=warning

// Con las fuentes va su licencia.
//
//go:embed index.html dist css/fuentes/OFL-*.txt
var archivos embed.FS

// tipos fija el tipo de contenido: sin el correcto, el navegador no carga los módulos, y en Windows el que
// deduce Go depende del registro.
var tipos = map[string]string{
	".html":  "text/html; charset=utf-8",
	".js":    "text/javascript; charset=utf-8",
	".css":   "text/css; charset=utf-8",
	".woff2": "font/woff2",
}

// Shim es el lado de la página del puente. Hay que ejecutarlo antes de cargar la interfaz. En Windows gx_call la pone
// WebView2; en Linux la arma enlace.ts.
func Shim() string {
	if runtime.GOOS == "windows" {
		return leer("dist/shim.js")
	}
	return leer("dist/enlace.js") + leer("dist/shim.js")
}

func leer(nombre string) string {
	b, err := archivos.ReadFile(nombre)
	if err != nil {
		panic(err) // está embebido: solo falta si cambió el nombre en go:generate
	}
	return string(b)
}

// Servir entrega index.html en / y lo generado en dist/ en su nombre. Cualquier otra ruta es 404.
func Servir() http.Handler {
	return http.HandlerFunc(func(rw http.ResponseWriter, r *http.Request) {
		nombre := path.Join("dist", path.Clean("/"+r.URL.Path))
		if r.URL.Path == "/" {
			nombre = "index.html"
		}
		b, err := archivos.ReadFile(nombre)
		if err != nil {
			http.NotFound(rw, r)
			return
		}
		rw.Header().Set("Content-Type", tipos[path.Ext(nombre)])
		rw.Header().Set("Cache-Control", "no-store")
		_, _ = rw.Write(b)
	})
}
