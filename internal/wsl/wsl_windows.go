package wsl

import (
	"os/exec"
	"regexp"
	"strings"
	"syscall"

	"golang.org/x/sys/windows/registry"

	"gestos/internal/win32"
)

const lxss = `Software\Microsoft\Windows\CurrentVersion\Lxss`

// reAjena son las distros internas de otros programas: no son para trabajar.
var reAjena = regexp.MustCompile(`(?i)^(docker-desktop|rancher-desktop|podman-)`)

func sinVentana(c *exec.Cmd) {
	c.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: win32.SinVentana}
}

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
