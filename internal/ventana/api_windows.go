package ventana

import (
	"os"
	"syscall"
	"unsafe"

	"gestos/internal/win32"
)

var (
	user32                 = syscall.NewLazyDLL("user32.dll")
	kernel32               = syscall.NewLazyDLL("kernel32.dll")
	pSetWindowLongPtr      = user32.NewProc("SetWindowLongPtrW")
	pCallWindowProc        = user32.NewProc("CallWindowProcW")
	pShowWindow            = user32.NewProc("ShowWindow")
	pIsIconic              = user32.NewProc("IsIconic")
	pSetForegroundWindow   = user32.NewProc("SetForegroundWindow")
	pAllowSetForeground    = user32.NewProc("AllowSetForegroundWindow")
	pPostMessage           = user32.NewProc("PostMessageW")
	pSendMessage           = user32.NewProc("SendMessageW")
	pRegisterWindowMessage = user32.NewProc("RegisterWindowMessageW")
	pCreateIconFromRes     = user32.NewProc("CreateIconFromResourceEx")
	pMessageBox            = user32.NewProc("MessageBoxW")
	pCreateMutex           = kernel32.NewProc("CreateMutexW")
	pSetDpiContext         = user32.NewProc("SetProcessDpiAwarenessContext")
	pGetDpiForSystem       = user32.NewProc("GetDpiForSystem")
	pGetSystemMetrics      = user32.NewProc("GetSystemMetrics")

	msgMostrar uintptr
)

const (
	wmClose   = 0x0010
	wmSetIcon = 0x0080
	swHide    = 0
	swShow    = 5
	swRestore = 9
)

func init() {
	msgMostrar, _, _ = pRegisterWindowMessage.Call(uintptr(unsafe.Pointer(win32.U16("GestOS.mostrar"))))
}

// nitido declara la app consciente del DPI de cada monitor para que Windows no la escale borrosa.
func nitido() {
	if pSetDpiContext.Find() == nil {
		pSetDpiContext.Call(^uintptr(3))
	}
}

// tamanoInicial escala el tamaño pedido al DPI del sistema sin pasarse del 90 % de la pantalla.
func tamanoInicial(w, h int) (uint, uint) {
	dpi := uintptr(96)
	if pGetDpiForSystem.Find() == nil {
		if d, _, _ := pGetDpiForSystem.Call(); d > 0 {
			dpi = d
		}
	}
	sw, _, _ := pGetSystemMetrics.Call(0)
	sh, _, _ := pGetSystemMetrics.Call(1)
	aw, ah := w*int(dpi)/96, h*int(dpi)/96
	if mw := int(sw) * 9 / 10; mw > 0 && aw > mw {
		aw = mw
	}
	if mh := int(sh) * 9 / 10; mh > 0 && ah > mh {
		ah = mh
	}
	return uint(aw), uint(ah)
}

// Mensaje muestra un cuadro de error de Windows.
func Mensaje(tit, texto string) {
	pMessageBox.Call(0, uintptr(unsafe.Pointer(win32.U16(texto))), uintptr(unsafe.Pointer(win32.U16(tit))), 0x10)
}

// UnicaInstancia devuelve false si la app ya está abierta; en ese caso le pide a la otra que se muestre y, si se
// llegó por el clic en un aviso, que abra su tarea.
func UnicaInstancia(string) bool {
	_, _, err := pCreateMutex.Call(0, 0, uintptr(unsafe.Pointer(win32.U16(`Local\GestOS.unica`))))
	if errno, ok := err.(syscall.Errno); ok && errno == 183 {
		pAllowSetForeground.Call(^uintptr(0))
		pPostMessage.Call(0xffff, msgMostrar, tareaDe(os.Args[1:]), 0)
		return false
	}
	return true
}
