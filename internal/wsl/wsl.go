// Package wsl corre y cierra programas dentro de una distro de WSL. Cada programa lleva una marca en su entorno: los
// hijos la heredan, y así se los encuentra aunque hayan cambiado de sesión o de padre.
package wsl

import (
	"bytes"
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"regexp"
	"strconv"
	"strings"
	"syscall"
	"time"

	"golang.org/x/sys/windows/registry"

	"gestos/internal/win32"
)

const (
	lxss  = `Software\Microsoft\Windows\CurrentVersion\Lxss`
	marca = "HIVEAGENTS_ID="
	// sep separa lo que escriben los scripts de lo que agregue el perfil de la distro.
	sep = "\x1e"
)

var (
	reDistro = regexp.MustCompile(`^[\w.-]+$`)
	// Distros internas de otros programas: no son para trabajar.
	reAjena = regexp.MustCompile(`(?i)^(docker-desktop|rancher-desktop|podman-)`)
)

// Distros devuelve las distros instaladas, con la predeterminada primero. Sale del registro: no arranca ninguna, y sin
// WSL da una lista vacía.
func Distros() []string {
	r := []string{}
	k, err := registry.OpenKey(registry.CURRENT_USER, lxss, registry.READ)
	if err != nil {
		return r
	}
	defer k.Close()
	def, _, _ := k.GetStringValue("DefaultDistribution")
	ids, _ := k.ReadSubKeyNames(-1)
	for _, id := range ids {
		s, err := registry.OpenKey(k, id, registry.READ)
		if err != nil {
			continue
		}
		n, _, err := s.GetStringValue("DistributionName")
		s.Close()
		if err != nil || !reDistro.MatchString(n) || reAjena.MatchString(n) {
			continue
		}
		if strings.EqualFold(id, def) {
			r = append([]string{n}, r...)
		} else {
			r = append(r, n)
		}
	}
	return r
}

// Programa es lo que hay que correr en una distro.
type Programa struct {
	Distro string
	// Cwd es una ruta de Linux, o "~" para la carpeta personal.
	Cwd  string
	Env  map[string]string
	Exe  string
	Args []string
	// ID es la marca del programa y de todos sus hijos. Lo pone NuevoID. Vacío si la app no lo va a cerrar: entonces no
	// se lo marca ni avisa su PID.
	ID string
}

// NuevoID devuelve una marca que no se repite.
func NuevoID() string { return rand.Text() }

// avisarPid va antes de scriptLanzar, que se reemplaza por el programa: queda con ese mismo PID.
const avisarPid = `printf '\036%s\n' "$$" >&2
`
const scriptLanzar = `if [ "$1" = "~" ]; then cd; else cd -- "$1"; fi || exit 125
shift
exec env "$@"`

// Linea devuelve el programa de Windows y los argumentos que corren p.
func (p Programa) Linea() ([]string, error) {
	if !reDistro.MatchString(p.Distro) {
		return nil, fmt.Errorf("EINVAL: distro de WSL inválida: %q", p.Distro)
	}
	script, env := scriptLanzar, []string{}
	if p.ID != "" {
		script, env = avisarPid+script, append(env, marca+p.ID)
	}
	L := append([]string{"wsl.exe", "-d", p.Distro, "--exec", "sh", "-c", script, "hiveagents", p.Cwd}, env...)
	for k, v := range p.Env {
		L = append(L, k+"="+v)
	}
	return append(append(L, p.Exe), p.Args...), nil
}

// SacarPid busca en lo primero que salió por stderr la línea con el PID. Devuelve el PID, o 0 si todavía no llegó, y lo
// que salió sin esa línea.
func SacarPid(b []byte) (int, []byte) {
	i := bytes.IndexByte(b, sep[0])
	if i < 0 {
		return 0, b
	}
	n := bytes.IndexByte(b[i:], '\n')
	if n < 0 {
		return 0, b
	}
	pid, err := strconv.Atoi(strings.TrimSpace(string(b[i+1 : i+n])))
	if err != nil {
		return 0, b
	}
	return pid, append(append([]byte(nil), b[:i]...), b[i+n+1:]...)
}

// Script corre un script de sh en la distro y devuelve su salida.
func Script(limite time.Duration, distro, script string, args ...string) (string, error) {
	if !reDistro.MatchString(distro) {
		return "", fmt.Errorf("EINVAL: distro de WSL inválida: %q", distro)
	}
	ctx, fin := context.WithTimeout(context.Background(), limite)
	defer fin()
	c := exec.CommandContext(ctx, "wsl.exe", append([]string{"-d", distro, "--exec", "sh", "-c", script, "hiveagents"}, args...)...)
	c.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: win32.SinVentana}
	// Los mensajes de wsl.exe salen en UTF-16 si no se pide otra cosa.
	c.Env = append(os.Environ(), "WSL_UTF8=1")
	c.WaitDelay = time.Second
	var out, errb bytes.Buffer
	c.Stdout, c.Stderr = &out, &errb
	err := c.Run()
	if ctx.Err() != nil {
		return "", fmt.Errorf("%s (WSL) no respondió en %v", distro, limite)
	}
	if errors.Is(err, exec.ErrNotFound) {
		return "", errors.New("WSL no está instalado en esta máquina")
	}
	if err != nil {
		// wsl.exe escribe sus propios errores por stdout.
		d := strings.TrimSpace(errb.String() + " " + out.String())
		if len(d) > 300 {
			d = d[:300]
		}
		return "", fmt.Errorf("%s (WSL): %w %s", distro, err, d)
	}
	return out.String(), nil
}

// scriptMatar recibe la marca, el PID y "solo" o "todo". Junta los que tienen la marca y los descendientes del PID (un
// hijo pudo arrancar sin heredar el entorno), les pide que terminen y a los 2 segundos corta los que queden.
const scriptMatar = `m=$1; pid=$2; modo=$3; i=0; arbol=
marcado() { grep -qsF -- "$m" "/proc/$1/environ"; }
if [ "$modo" = todo ] && [ "$pid" -gt 1 ] && marcado "$pid"; then
  arbol=$(cat /proc/[0-9]*/stat 2>/dev/null | awk -v r="$pid" '{ p=$1; sub(/^.*\) /, ""); P[p]=$2 }
    END { for (q in P) { a=q; n=0; while (a in P && n++ < 200) { if (a == r) { print q; break } a=P[a] } } }')
fi
vivos() {
  if [ "$modo" = solo ]; then marcado "$pid" && echo "$pid"; return; fi
  for f in $(grep -lsF -- "$m" /proc/[0-9]*/environ); do p=${f#/proc/}; echo "${p%/environ}"; done
  for p in $arbol; do
    read -r s 2>/dev/null < "/proc/$p/stat" || continue
    case ${s##*) } in Z*) ;; *) echo "$p" ;; esac
  done
}
while L=$(vivos); [ -n "$L" ]; do
  [ $i -eq 0 ] && kill -TERM $L 2>/dev/null
  [ $i -ge 10 ] && kill -KILL $L 2>/dev/null
  [ $i -ge 40 ] && { echo "quedaron vivos:" $L >&2; exit 1; }
  i=$((i+1)); sleep 0.2
done
exit 0`

// Matar cierra el programa con esa marca y todos sus hijos. Con solo, cierra nada más que pid.
func Matar(distro, id string, pid int, solo bool) error {
	modo := "todo"
	if solo {
		modo = "solo"
	}
	_, err := Script(20*time.Second, distro, scriptMatar, marca+id, strconv.Itoa(pid), modo)
	return err
}

// Proceso es un proceso de Linux. T es cuándo arrancó, en ticks desde que arrancó la distro.
type Proceso struct {
	Pid, Ppid   int
	Nombre, Cmd string
	T           int64
}

const scriptProcesos = `for d in /proc/[0-9]*; do
  read -r s 2>/dev/null < "$d/stat" || continue
  printf '\036%s\037%s' "$s" "$(tr '\0\036\037' '   ' 2>/dev/null < "$d/cmdline")"
done`

// Procesos devuelve todos los procesos de la distro.
func Procesos(distro string) ([]Proceso, error) {
	out, err := Script(15*time.Second, distro, scriptProcesos)
	if err != nil {
		return nil, err
	}
	return leerProcesos(out), nil
}

func leerProcesos(s string) []Proceso {
	r := []Proceso{}
	for _, l := range strings.Split(s, sep)[1:] {
		stat, cmd, _ := strings.Cut(l, "\x1f")
		// El nombre va entre paréntesis y puede tener espacios y paréntesis.
		a, b := strings.IndexByte(stat, '('), strings.LastIndexByte(stat, ')')
		if a < 0 || b < a {
			continue
		}
		C := strings.Fields(stat[b+1:])
		if len(C) < 20 {
			continue
		}
		p := Proceso{Nombre: stat[a+1 : b], Cmd: strings.TrimSpace(cmd)}
		p.Pid, _ = strconv.Atoi(strings.TrimSpace(stat[:a]))
		p.Ppid, _ = strconv.Atoi(C[1])
		p.T, _ = strconv.ParseInt(C[19], 10, 64)
		r = append(r, p)
	}
	return r
}
