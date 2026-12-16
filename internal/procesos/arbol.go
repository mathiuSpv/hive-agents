package procesos

import (
	"bytes"
	"encoding/json"
	"fmt"

	"gestos/internal/errno"
	"gestos/internal/win32"
	"gestos/internal/wsl"
)

// Info es un proceso. T es cuándo se creó: FILETIME en Windows, ticks en WSL.
type Info struct {
	Pid    int    `json:"pid"`
	Ppid   int    `json:"ppid"`
	Nombre string `json:"nombre"`
	Cmd    string `json:"cmd"`
	T      int64  `json:"t"`
}

const scriptArbol = `@(Get-CimInstance Win32_Process | ForEach-Object { [pscustomobject]@{ pid = [int]$_.ProcessId; ppid = [int]$_.ParentProcessId; nombre = $_.Name; cmd = $_.CommandLine; t = $(if ($_.CreationDate) { $_.CreationDate.ToFileTimeUtc() } else { 0 }) } }) | ConvertTo-Json -Compress`

// Arbol devuelve los descendientes de un proceso lanzado, en Windows o en su distro.
func (g *Gestor) Arbol(id string) ([]Info, error) {
	p := g.buscar(id)
	if p == nil {
		return nil, fmt.Errorf("ESRCH: el proceso ya terminó")
	}
	if p.linux == nil {
		return Arbol(p.cmd.Process.Pid)
	}
	L, err := wsl.Procesos(p.linux.distro)
	if err != nil {
		return nil, errno.De(err)
	}
	todos := make([]Info, 0, len(L))
	for _, x := range L {
		todos = append(todos, Info{x.Pid, x.Ppid, x.Nombre, x.Cmd, x.T})
	}
	return descendientes(todos, int(p.linux.pid.Load())), nil
}

// Arbol devuelve los hijos, nietos, etc. del proceso raiz.
func Arbol(raiz int) ([]Info, error) {
	if raiz <= 0 {
		return nil, fmt.Errorf("EINVAL: pid inválido")
	}
	out, err := win32.PowerShell(scriptArbol).Output()
	if err != nil {
		return nil, errno.De(err)
	}
	var todos []Info
	if err := json.Unmarshal(bytes.TrimSpace(out), &todos); err != nil {
		return nil, errno.De(err)
	}
	return descendientes(todos, raiz), nil
}

// descendientes descarta los hijos más viejos que su padre: Windows reusa los pid y ese padre es otro proceso.
func descendientes(todos []Info, raiz int) []Info {
	porPid := map[int]Info{}
	hijos := map[int][]Info{}
	for _, p := range todos {
		porPid[p.Pid] = p
		if p.Pid != p.Ppid {
			hijos[p.Ppid] = append(hijos[p.Ppid], p)
		}
	}
	res := []Info{}
	visto := map[int]bool{raiz: true}
	for cola := []int{raiz}; len(cola) > 0; cola = cola[1:] {
		padre := porPid[cola[0]]
		for _, h := range hijos[cola[0]] {
			if visto[h.Pid] || (padre.T > 0 && h.T > 0 && h.T < padre.T) {
				continue
			}
			visto[h.Pid] = true
			res = append(res, h)
			cola = append(cola, h.Pid)
		}
	}
	return res
}
