package procesos

import (
	"errors"
	"os"
	"os/exec"
)

// terminales son los emuladores conocidos y lo que va antes del comando en cada uno, en orden de preferencia: primero los
// que respetan lo que eligió la persona.
var terminales = []struct {
	exe  string
	args []string
}{
	{"xdg-terminal-exec", nil},
	{"x-terminal-emulator", []string{"-e"}},
	{"gnome-terminal", []string{"--"}},
	{"ptyxis", []string{"--"}},
	{"konsole", []string{"-e"}},
	{"xfce4-terminal", []string{"-x"}},
	{"kitty", nil},
	{"alacritty", []string{"-e"}},
	{"ghostty", []string{"-e"}},
	{"foot", nil},
	{"wezterm", []string{"start", "--"}},
	{"xterm", []string{"-e"}},
}

// guionTerminal entra a la carpeta y pone el PATH adentro de la terminal: algunas abren la ventana desde otro proceso, que
// no recibe ni la carpeta ni el entorno de HiveAgents.
const guionTerminal = `cd -- "$1" && PATH=$2 && export PATH && shift 2 && exec "$@"`

// AbrirTerminal corre un programa en una ventana de terminal nueva, para que lo use la persona. No se lo sigue ni se lo
// cierra.
func AbrirTerminal(linea []string, dir string) error {
	for _, t := range terminales {
		exe, err := exec.LookPath(t.exe)
		if err != nil {
			continue
		}
		args := append(append([]string{}, t.args...), "sh", "-c", guionTerminal, "hiveagents", dir, os.Getenv("PATH"))
		return suelto(exec.Command(exe, append(args, linea...)...))
	}
	return errors.New("ENOENT: no encontré una terminal instalada (por ejemplo gnome-terminal, konsole o xterm)")
}
