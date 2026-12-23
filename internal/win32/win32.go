//go:build windows

// Package win32 reúne lo que varios paquetes necesitan de Windows: textos UTF-16, procesos sin ventana de
// consola y PowerShell.
package win32

import (
	"encoding/base64"
	"os"
	"os/exec"
	"strconv"
	"syscall"
)

// SinVentana es CREATE_NO_WINDOW: el proceso arranca sin abrir una consola.
const SinVentana = 0x08000000

// U16 devuelve el texto como cadena UTF-16 terminada en cero, o nil si tiene un cero en el medio.
func U16(s string) *uint16 { p, _ := syscall.UTF16PtrFromString(s); return p }

// Oculto arma un proceso con la línea de comando tal cual, sin ventana de consola.
func Oculto(exe, linea string) *exec.Cmd {
	c := exec.Command(exe)
	c.SysProcAttr = &syscall.SysProcAttr{CmdLine: linea, HideWindow: true, CreationFlags: SinVentana}
	return c
}

// PowerShell arma un script sin ventana. Los datos van en variables de entorno ("X=valor"), nunca dentro del script.
func PowerShell(script string, env ...string) *exec.Cmd {
	enc := base64.StdEncoding.EncodeToString(utf16le(script))
	c := Oculto("powershell.exe", "powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -EncodedCommand "+enc)
	c.Env = append(os.Environ(), env...)
	return c
}

// MatarArbol termina el proceso y todos sus hijos.
func MatarArbol(pid int) {
	_ = Oculto("taskkill.exe", "taskkill.exe /T /F /PID "+strconv.Itoa(pid)).Run()
}

func utf16le(s string) []byte {
	var b []byte
	for _, r := range s {
		if r >= 0x10000 {
			r -= 0x10000
			hi, lo := 0xD800+(r>>10), 0xDC00+(r&0x3FF)
			b = append(b, byte(hi), byte(hi>>8), byte(lo), byte(lo>>8))
			continue
		}
		b = append(b, byte(r), byte(r>>8))
	}
	return b
}
