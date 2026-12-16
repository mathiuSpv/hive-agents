package puente

import (
	"encoding/json"
	"fmt"
	"os/exec"
	"reflect"

	"gestos/internal/archivos"
	"gestos/internal/lector"
	"gestos/internal/navegador"
	"gestos/internal/procesos"
	"gestos/internal/ventana"
	"gestos/internal/win32"
	"gestos/internal/wsl"
)

// ruta es un argumento que llega de la página con "~" o relativo y se resuelve contra la carpeta personal. No puede
// venir vacía: sería la carpeta personal entera, también para rm.
type ruta string

type iconoPuesto struct {
	Written bool `json:"written"`
}

// tabla une cada método de web/src/puente/contrato.ts con su función. Los argumentos se leen según el tipo de cada
// parámetro y la respuesta es el primer resultado que no sea error. TestContrato compara las dos listas.
func (p *Puente) tabla() map[string]any {
	return map[string]any{
		"log":     p.registrar,
		"homedir": func() string { return p.home },

		"readFile":   func(r ruta, enc string) (string, error) { return archivos.Leer(string(r), enc) },
		"writeFile":  func(r ruta, d, enc string) error { return archivos.Escribir(string(r), d, enc, false) },
		"appendFile": func(r ruta, d, enc string) error { return archivos.Escribir(string(r), d, enc, true) },
		"readdir":    func(r ruta) ([]archivos.Entrada, error) { return archivos.Listar(string(r)) },
		"stat":       func(r ruta) (*archivos.Estado, error) { return archivos.Ver(string(r)) },
		"exists":     func(r ruta) bool { return archivos.Existe(string(r)) },
		"mkdir":      func(r ruta, recursivo bool) error { return archivos.CrearCarpeta(string(r), recursivo) },
		"rm":         func(r ruta, recursivo, forzar bool) error { return archivos.Borrar(string(r), recursivo, forzar) },
		"rename":     func(de, a ruta) error { return archivos.Renombrar(string(de), string(a)) },
		"copyFile":   func(de, a ruta) error { return archivos.Copiar(string(de), string(a)) },

		"exec": func(comando string, o procesos.Opciones) (*procesos.Resultado, error) {
			o.Cwd = archivos.Ruta(p.home, o.Cwd)
			return procesos.Ejecutar(comando, o)
		},
		"spawn": func(id, exe string, args []string, o procesos.Opciones) (*procesos.Lanzado, error) {
			if o.Distro == "" {
				o.Cwd = archivos.Ruta(p.home, o.Cwd)
				return p.procs.Lanzar(id, exe, args, o)
			}
			// En WSL la página pide "claude": dónde está y con qué PATH corre sale de lo detectado en la distro.
			d, err := p.ent.Claude(o.Distro)
			if err != nil {
				return nil, err
			}
			if exe == "claude" {
				exe = d.Claude
			}
			if o.Env == nil {
				o.Env = map[string]string{}
			}
			o.Env["PATH"] = d.Path
			return p.procs.Lanzar(id, exe, args, o)
		},
		"terminal": func(exe string, args []string, cwd, distro string) error {
			if distro == "" {
				return procesos.AbrirTerminal(append([]string{exe}, args...), archivos.Ruta(p.home, cwd))
			}
			d, err := p.ent.Claude(distro)
			if err != nil {
				return err
			}
			L, err := wsl.Programa{Distro: distro, Cwd: cwd, Env: map[string]string{"PATH": d.Path}, Exe: d.Claude, Args: args}.Linea()
			if err != nil {
				return err
			}
			return procesos.AbrirTerminal(L, p.home)
		},
		"stdin":  p.procs.Escribir,
		"kill":   p.procs.Matar,
		"soltar": p.procs.Soltar,
		"arbol":  p.procs.Arbol,

		"distros":  wsl.Distros,
		"detectar": p.ent.Detectar,

		"openPath": func(r ruta) error { return win32.Oculto("cmd.exe", `cmd.exe /d /c start "" "`+string(r)+`"`).Start() },
		"showItem": func(r ruta) error {
			return win32.Oculto("explorer.exe", `explorer.exe /select,"`+string(r)+`"`).Start()
		},

		"launch":       abrirPrograma,
		"procs":        navegador.ConTexto,
		"killpid":      win32.MatarArbol,
		"perfilCopia":  navegador.CopiarPerfil,
		"perfilEstado": navegador.EstadoPerfil,
		"artifact": func(link, exe, distro string) (string, error) {
			c := lector.Claude{Exe: exe, Casa: p.home}
			if distro != "" {
				d, err := p.ent.Claude(distro)
				if err != nil {
					return "", err
				}
				c = lector.Claude{Exe: d.Claude, Casa: d.Casa, Distro: distro, Path: d.Path}
			}
			return lector.Leer(p.home, link, c)
		},

		"idxSync":   p.idx.Sincronizar,
		"idxRel":    p.idx.Relacionadas,
		"idxRefs":   p.idx.Refs,
		"idxDirs":   p.idx.Carpetas,
		"idxArch":   p.idx.Archivos,
		"ultimoUso": p.idx.UltimoUso,

		"show":        p.v.Mostrar,
		"salir":       p.v.Terminar,
		"notify":      p.v.Avisar,
		"ventanaChat": p.v.ChatAparte,
		"setIcon":     func(dataURL string) iconoPuesto { return iconoPuesto{p.v.PonerIcono(dataURL)} },
		"tray":        func(icono, tip string, L []ventana.Item) bool { p.v.PonerBandeja(icono, tip, L); return true },
	}
}

func abrirPrograma(exe string, args []string) error {
	c := exec.Command(exe, args...)
	if err := c.Start(); err != nil {
		return err
	}
	go func() { _ = c.Wait() }()
	return nil
}

var tipoError = reflect.TypeFor[error]()

// atender busca el método, convierte los argumentos (una lista JSON) y lo llama.
func (p *Puente) atender(metodo, args string) (any, error) {
	var v []json.RawMessage
	if err := json.Unmarshal([]byte(args), &v); err != nil {
		return nil, fmt.Errorf("EINVAL: %w", err)
	}
	m, ok := p.metodos[metodo]
	if !ok {
		return nil, fmt.Errorf("ENOSYS: %s", metodo)
	}
	f := reflect.ValueOf(m)
	in := make([]reflect.Value, f.Type().NumIn())
	if len(v) != len(in) {
		return nil, fmt.Errorf("EINVAL: %s espera %d argumentos y llegaron %d", metodo, len(in), len(v))
	}
	for i := range in {
		a := reflect.New(f.Type().In(i))
		if err := json.Unmarshal(v[i], a.Interface()); err != nil {
			return nil, fmt.Errorf("EINVAL: argumento %d de %s: %w", i+1, metodo, err)
		}
		if r, ok := a.Interface().(*ruta); ok {
			if *r == "" {
				return nil, fmt.Errorf("EINVAL: %s necesita una ruta", metodo)
			}
			*r = ruta(archivos.Ruta(p.home, string(*r)))
		}
		in[i] = a.Elem()
	}
	var res any
	for _, o := range f.Call(in) {
		if o.Type() != tipoError {
			res = o.Interface()
		} else if !o.IsNil() {
			return nil, o.Interface().(error)
		}
	}
	return res, nil
}
