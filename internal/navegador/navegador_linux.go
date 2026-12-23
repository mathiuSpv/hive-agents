package navegador

import (
	"encoding/json"
	"os/exec"
	"regexp"
	"strings"

	"gestos/internal/procesos"
)

var (
	reNavegador = regexp.MustCompile(`chrom|msedge`)
	// programas son los que pueden mostrar la ventana de HiveAgents, en orden de preferencia.
	programas = []string{"google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge", "microsoft-edge-stable"}
)

// Buscar devuelve el primer Chrome, Chromium o Edge instalado, o "".
func Buscar() string {
	for _, n := range programas {
		if p, err := exec.LookPath(n); err == nil {
			return p
		}
	}
	return ""
}

// ConTexto busca los Chrome, Chromium y Edge abiertos cuya línea de comando contiene filtro. Devuelve una lista JSON.
func ConTexto(filtro string) (string, error) {
	T, err := procesos.Todos()
	if err != nil {
		return "", err
	}
	type proc struct {
		Pid int    `json:"pid"`
		Cmd string `json:"cmd"`
	}
	L := []proc{}
	for _, p := range T {
		// El que informa los cierres inesperados no es una ventana.
		if reNavegador.MatchString(p.Nombre) && strings.Contains(p.Cmd, filtro) && !strings.Contains(p.Cmd, "crashpad") {
			L = append(L, proc{p.Pid, p.Cmd})
		}
	}
	b, err := json.Marshal(L)
	return string(b), err
}
