package procesos

import (
	"unsafe"

	"golang.org/x/sys/windows"

	"gestos/internal/errno"
	"gestos/internal/win32"
)

// AbrirTerminal corre un programa en una ventana de consola nueva, para que lo use la persona. No se lo sigue ni se lo
// cierra. Va con CreateProcess porque exec.Command siempre le cambia la entrada y la salida, y acá son las de la consola.
func AbrirTerminal(linea []string, dir string) error {
	si := windows.StartupInfo{Title: win32.U16("HiveAgents")}
	si.Cb = uint32(unsafe.Sizeof(si))
	var pi windows.ProcessInformation
	if err := windows.CreateProcess(nil, win32.U16(windows.ComposeCommandLine(linea)), nil, nil, false, windows.CREATE_NEW_CONSOLE, nil, win32.U16(dir), &si, &pi); err != nil {
		return errno.De(err)
	}
	_ = windows.CloseHandle(pi.Thread)
	_ = windows.CloseHandle(pi.Process)
	return nil
}
