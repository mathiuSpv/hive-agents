package wsl

import "os/exec"

// Distros no devuelve ninguna: en Linux se trabaja en el mismo sistema, también si HiveAgents corre dentro de WSL.
func Distros() []string { return []string{} }

func sinVentana(*exec.Cmd) {}
