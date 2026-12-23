package procesos

import (
	"bytes"
	"encoding/json"
	"os"
	"os/exec"
	"syscall"

	"gestos/internal/errno"
	"gestos/internal/win32"
)

// consola arma un comando de cmd.exe. Sin NoDefaultCurrentDirectoryInExePath, cmd.exe correría primero un gh.cmd que
// esté en la carpeta del repo.
func consola(comando string, env []string, _ string) *exec.Cmd {
	c := win32.Oculto(os.Getenv("ComSpec"), `cmd.exe /d /s /c "`+comando+`"`)
	if c.Path == "" {
		c = win32.Oculto("cmd.exe", `cmd.exe /d /s /c "`+comando+`"`)
	}
	c.Env = append(env, "NoDefaultCurrentDirectoryInExePath=1")
	return c
}

// preparar hace que el programa arranque sin abrir una consola.
func preparar(c *exec.Cmd, _ string) {
	c.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: win32.SinVentana}
}

// matar termina el proceso con todos sus hijos o, con solo, nada más que el proceso.
func matar(p *os.Process, _ string, solo bool) error {
	if solo {
		_ = p.Kill()
	} else {
		win32.MatarArbol(p.Pid)
	}
	return nil
}

// MatarArbol termina el proceso y todos sus hijos.
func MatarArbol(pid int) { win32.MatarArbol(pid) }

// En UTF-8: en la página de códigos de la consola, una flecha o unas comillas tipográficas en la línea de comandos de
// cualquier programa rompen el JSON.
const scriptArbol = `[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false; @(Get-CimInstance Win32_Process | ForEach-Object { [pscustomobject]@{ pid = [int]$_.ProcessId; ppid = [int]$_.ParentProcessId; nombre = $_.Name; cmd = $_.CommandLine; t = $(if ($_.CreationDate) { $_.CreationDate.ToFileTimeUtc() } else { 0 }) } }) | ConvertTo-Json -Compress`

// Todos devuelve los procesos de la máquina.
func Todos() ([]Info, error) {
	out, err := win32.PowerShell(scriptArbol).Output()
	if err != nil {
		return nil, errno.De(err)
	}
	var L []Info
	if err := json.Unmarshal(bytes.TrimSpace(out), &L); err != nil {
		return nil, errno.De(err)
	}
	return L, nil
}

// Abrir abre un archivo o una carpeta con su programa de siempre.
func Abrir(ruta string) error {
	return win32.Oculto("cmd.exe", `cmd.exe /d /c start "" "`+ruta+`"`).Start()
}

// Mostrar abre la carpeta del archivo y lo deja seleccionado.
func Mostrar(ruta string) error {
	return win32.Oculto("explorer.exe", `explorer.exe /select,"`+ruta+`"`).Start()
}
