package ventana

import (
	"bytes"
	"encoding/base64"
	"os"
	"strings"
	"sync"
	"unsafe"
)

// iconoPuesto es el ícono (HICON) de la ventana principal y la del chat. La página puede cambiarlo mientras se abre el chat.
type iconoPuesto struct {
	mu sync.Mutex
	h  uintptr
}

func (i *iconoPuesto) poner(h uintptr) {
	i.mu.Lock()
	defer i.mu.Unlock()
	i.h = h
}

// oCrear devuelve el ícono puesto y, si todavía no hay, pone el que devuelve crear.
func (i *iconoPuesto) oCrear(crear func() uintptr) uintptr {
	i.mu.Lock()
	defer i.mu.Unlock()
	if i.h == 0 {
		i.h = crear()
	}
	return i.h
}

func crearIcono(png []byte) uintptr {
	if len(png) == 0 {
		return 0
	}
	h, _, _ := pCreateIconFromRes.Call(uintptr(unsafe.Pointer(&png[0])), uintptr(len(png)), 1, 0x00030000, 0, 0, 0)
	return h
}

// PonerIcono usa el PNG de una data URL en la ventana y lo guarda para la bandeja. Devuelve false si no es un PNG.
func (v *Ventana) PonerIcono(u string) bool {
	b := pngDeDataURL(u)
	if b == nil {
		return false
	}
	_ = os.WriteFile(v.icoPath, icoDePNG(b), 0o644)
	h := crearIcono(b)
	if h == 0 {
		return false
	}
	v.puesto.poner(h)
	v.w.Dispatch(func() {
		pSendMessage.Call(v.hwnd, wmSetIcon, 1, h)
		pSendMessage.Call(v.hwnd, wmSetIcon, 0, h)
	})
	return true
}

func pngDeDataURL(u string) []byte {
	i := strings.Index(u, ",")
	if !strings.HasPrefix(u, "data:image/png;base64,") || i < 0 {
		return nil
	}
	b, err := base64.StdEncoding.DecodeString(u[i+1:])
	if err != nil {
		return nil
	}
	return b
}

// icoDePNG envuelve un PNG en un .ico de una sola imagen (Windows Vista en adelante lo acepta).
func icoDePNG(png []byte) []byte {
	var b bytes.Buffer
	b.Write([]byte{0, 0, 1, 0, 1, 0})
	b.Write([]byte{0, 0, 0, 0, 1, 0, 32, 0})
	n := uint32(len(png))
	b.Write([]byte{byte(n), byte(n >> 8), byte(n >> 16), byte(n >> 24)})
	b.Write([]byte{22, 0, 0, 0})
	b.Write(png)
	return b.Bytes()
}
