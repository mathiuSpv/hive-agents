// Package entorno averigua qué hay para trabajar en Windows y en cada distro de WSL: claude, git y la carpeta personal.
package entorno

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"gestos/internal/wsl"
)

// Deteccion es lo que se encontró. Claude y Git son rutas, vacías si no están.
type Deteccion struct {
	Claude string `json:"claude"`
	Git    string `json:"git"`
	// Home es la carpeta personal en ese entorno y Casa, la misma vista desde Windows.
	Home string `json:"home"`
	Casa string `json:"casa"`
	// Path es el PATH de una terminal de la persona: el de wsl.exe no tiene lo que agrega el perfil (nvm, ~/.local/bin).
	Path string `json:"path"`
	// Falla dice por qué no se pudo mirar. Con esto, que falte claude o git no quiere decir que no estén.
	Falla string `json:"falla"`
}

// Entornos recuerda lo detectado en cada distro por un rato.
type Entornos struct {
	home string
	mu   sync.Mutex
	dets map[string]guardada
}

type guardada struct {
	d Deteccion
	t time.Time
}

const vigencia = 10 * time.Minute

// Nuevo recibe la carpeta personal de Windows.
func Nuevo(home string) *Entornos { return &Entornos{home: home, dets: map[string]guardada{}} }

// Detectar mira de nuevo. Sin distro, mira Windows.
func (e *Entornos) Detectar(distro string) Deteccion {
	if distro == "" {
		return enWindows(e.home)
	}
	d := enDistro(distro)
	e.mu.Lock()
	defer e.mu.Unlock()
	if d.Claude == "" {
		delete(e.dets, distro)
	} else {
		e.dets[distro] = guardada{d, time.Now()}
	}
	return d
}

// Claude devuelve lo detectado en la distro, o un error para la persona si no se puede usar claude ahí.
func (e *Entornos) Claude(distro string) (Deteccion, error) {
	e.mu.Lock()
	g, ok := e.dets[distro]
	e.mu.Unlock()
	if ok && time.Since(g.t) < vigencia {
		return g.d, nil
	}
	d := e.Detectar(distro)
	if d.Falla != "" {
		return d, fmt.Errorf("no pude usar %s (WSL): %s", distro, d.Falla)
	}
	if d.Claude == "" {
		return d, fmt.Errorf("Claude Code no está instalado en %s (WSL)", distro)
	}
	return d, nil
}

func enWindows(home string) Deteccion {
	d := Deteccion{Home: home, Casa: home}
	L := []string{filepath.Join(home, ".local", "bin", "claude.exe")}
	if p, err := exec.LookPath("claude.exe"); err == nil {
		L = append(L, p)
	}
	// npm deja en el PATH un claude.cmd, que no recibe bien argumentos de varias líneas: se usa el .exe que hay adentro.
	L = append(L, filepath.Join(os.Getenv("APPDATA"), "npm", "node_modules", "@anthropic-ai", "claude-code", "bin", "claude.exe"))
	for _, p := range L {
		if st, err := os.Stat(p); err == nil && st.Mode().IsRegular() {
			d.Claude = p
			break
		}
	}
	if p, err := exec.LookPath("git"); err == nil {
		d.Git = p
	}
	return d
}

// scriptDetectar busca claude con el PATH de una terminal interactiva, que es donde lo ponen nvm y otros. Lo que está en
// /mnt es de Windows: no sirve. git se busca con el PATH común, que es con el que corre la app.
const scriptDetectar = `busca() (
  set -f; IFS=:
  for d in $2; do
    case $d in /mnt/[a-z]/*|"") continue ;; esac
    if [ -f "$d/$1" ] && [ -x "$d/$1" ]; then printf %s "$d/$1"; break; fi
  done
)
dato() { printf '\036%s=%s\036\n' "$1" "$2"; }
dato git "$(busca git "$PATH")"
t=; timeout --foreground 1 true 2>/dev/null && t="timeout --foreground 12"
p=$($t "${SHELL:-/bin/sh}" -lic 'printf "\036%s\036" "$PATH"' 2>/dev/null </dev/null)
case $p in *` + "\x1e" + `*` + "\x1e" + `*) p=${p%` + "\x1e" + `*}; p=${p##*` + "\x1e" + `} ;; *) p=$PATH ;; esac
c=$(busca claude "$p")
if [ -z "$c" ]; then
  for f in "$HOME/.local/bin/claude" "$HOME/.claude/local/claude" "$HOME"/.nvm/versions/node/*/bin/claude; do
    if [ -f "$f" ] && [ -x "$f" ]; then c=$f; p=${f%/*}:$p; fi
  done
fi
dato claude "$c"; dato path "$p"; dato home "$HOME"; dato casa "$(wslpath -w "$HOME")"`

func enDistro(distro string) Deteccion {
	// Con la distro apagada, el primer comando espera a que arranque.
	out, err := wsl.Script(60*time.Second, distro, scriptDetectar)
	if err != nil {
		return Deteccion{Falla: err.Error()}
	}
	return leer(out)
}

func leer(out string) Deteccion {
	v := map[string]string{}
	for i, s := range strings.Split(out, "\x1e") {
		if k, x, ok := strings.Cut(s, "="); ok && i%2 == 1 {
			v[k] = x
		}
	}
	d := Deteccion{Claude: v["claude"], Git: v["git"], Home: v["home"], Casa: v["casa"], Path: v["path"]}
	if d.Home == "" || d.Casa == "" {
		d.Falla = "no encontré la carpeta personal"
	}
	return d
}
