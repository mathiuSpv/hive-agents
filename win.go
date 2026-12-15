// Integración con Windows: una sola instancia, cerrar la ventana la oculta en la bandeja, ícono de ventana y bandeja.
// La segunda ejecución le pide a la primera que se muestre y termina.
package main

import (
	"bytes"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"os"
	"syscall"
	"unsafe"

	"fyne.io/systray"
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

	actual     *app
	procViejo  uintptr
	msgMostrar uintptr
)

const (
	wmClose   = 0x0010
	wmSetIcon = 0x0080
	swHide    = 0
	swShow    = 5
	swRestore = 9
)

func u16(s string) *uint16 { p, _ := syscall.UTF16PtrFromString(s); return p }

func init() {
	msgMostrar, _, _ = pRegisterWindowMessage.Call(uintptr(unsafe.Pointer(u16("GestOS.mostrar"))))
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

func mensaje(titulo, texto string) {
	pMessageBox.Call(0, uintptr(unsafe.Pointer(u16(texto))), uintptr(unsafe.Pointer(u16(titulo))), 0x10)
}

func unicaInstancia() bool {
	_, _, err := pCreateMutex.Call(0, 0, uintptr(unsafe.Pointer(u16(`Local\GestOS.unica`))))
	if errno, ok := err.(syscall.Errno); ok && errno == 183 {
		pAllowSetForeground.Call(^uintptr(0))
		pPostMessage.Call(0xffff, msgMostrar, 0, 0)
		return false
	}
	return true
}

func (a *app) engancharVentana() {
	actual = a
	procViejo, _, _ = pSetWindowLongPtr.Call(a.hwnd, ^uintptr(3), syscall.NewCallback(procVentana))
}

func procVentana(h, msg, wp, lp uintptr) uintptr {
	a := actual
	if a != nil {
		switch {
		case msg == wmClose:
			a.mu.Lock()
			quedar := !a.saliendo && a.trayOK
			avisar := quedar && !a.avisado
			a.avisado = a.avisado || avisar
			a.mu.Unlock()
			if quedar {
				pShowWindow.Call(h, swHide)
				if avisar {
					go a.avisar("AgentHive sigue en la bandeja y los empleados siguen trabajando. Para cerrarlo del todo: clic derecho en el ícono y Salir.")
				}
				return 0
			}
		case msgMostrar != 0 && msg == msgMostrar:
			a.mostrarYa()
			return 0
		}
	}
	r, _, _ := pCallWindowProc.Call(procViejo, h, msg, wp, lp)
	return r
}

func (a *app) mostrarYa() {
	pShowWindow.Call(a.hwnd, swShow)
	if r, _, _ := pIsIconic.Call(a.hwnd); r != 0 {
		pShowWindow.Call(a.hwnd, swRestore)
	}
	pSetForegroundWindow.Call(a.hwnd)
}

func (a *app) mostrar() { a.w.Dispatch(a.mostrarYa) }

func (a *app) ocultar() { a.w.Dispatch(func() { pShowWindow.Call(a.hwnd, swHide) }) }

func (a *app) ponerIcono(u string) bool {
	b := pngDeDataURL(u)
	if b == nil {
		return false
	}
	_ = os.WriteFile(a.icoPath, icoDePNG(b), 0o644)
	h, _, _ := pCreateIconFromRes.Call(uintptr(unsafe.Pointer(&b[0])), uintptr(len(b)), 1, 0x00030000, 0, 0, 0)
	if h == 0 {
		return false
	}
	a.w.Dispatch(func() {
		pSendMessage.Call(a.hwnd, wmSetIcon, 1, h)
		pSendMessage.Call(a.hwnd, wmSetIcon, 0, h)
	})
	return true
}

func iconoBase() []byte {
	img := image.NewNRGBA(image.Rect(0, 0, 32, 32))
	fondo, marca := color.NRGBA{0x1c, 0x1f, 0x24, 0xff}, color.NRGBA{0xf2, 0x5c, 0x2a, 0xff}
	for y := 0; y < 32; y++ {
		for x := 0; x < 32; x++ {
			c := fondo
			if dx, dy := x-16, y-16; dx*dx+dy*dy <= 64 {
				c = marca
			}
			img.Set(x, y, c)
		}
	}
	var b bytes.Buffer
	_ = png.Encode(&b, img)
	return icoDePNG(b.Bytes())
}

func (a *app) trayListo() {
	if ico, err := os.ReadFile(a.icoPath); err == nil {
		systray.SetIcon(ico)
	} else {
		systray.SetIcon(iconoBase())
	}
	systray.SetTooltip("AgentHive")
	systray.SetOnTapped(a.mostrar)
	a.mu.Lock()
	a.trayOK = true
	a.mu.Unlock()
	a.ponerTray("", "AgentHive", []itemTray{{Label: "Mostrar AgentHive", Enabled: true}})
}

func (a *app) ponerTray(icono, tip string, items []itemTray) {
	clave := fmt.Sprintf("%s|%s|%v", icono, tip, items)
	a.mu.Lock()
	if clave == a.trayKey {
		a.mu.Unlock()
		return
	}
	a.trayKey = clave
	a.mu.Unlock()
	if b := pngDeDataURL(icono); b != nil {
		systray.SetIcon(icoDePNG(b))
	}
	systray.SetTooltip(tip)
	systray.ResetMenu()
	for i, it := range items {
		if it.Sep {
			systray.AddSeparator()
			continue
		}
		mi := systray.AddMenuItem(it.Label, "")
		if !it.Enabled {
			mi.Disable()
		}
		i := i
		go func() {
			for range mi.ClickedCh {
				if len(items) == 1 && items[0].Label == "Mostrar AgentHive" && i == 0 && icono == "" {
					a.mostrar()
					continue
				}
				a.eval(fmt.Sprintf("__gx.tray(%d)", i))
			}
		}()
	}
	systray.AddSeparator()
	salir := systray.AddMenuItem("Salir de AgentHive", "")
	go func() {
		for range salir.ClickedCh {
			a.salir()
		}
	}()
}
