package entorno

import (
	"os"
	"os/exec"
	"path/filepath"
)

func local(home string) Deteccion {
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
