// Rutas de archivos soltados o pegados en la página.
// El JS manda chrome.webview.postMessageWithAdditionalObjects("gx_drop:<id>", files);
// este manejador lee la ruta real de cada File (ICoreWebView2File) y responde
// con window.gx_drop(id, rutas), una ruta por archivo ("" si no tiene ruta).
package main

import (
	"encoding/json"
	"reflect"
	"strings"
	"syscall"
	"unsafe"

	"github.com/jchv/go-webview2/pkg/edge"
	"golang.org/x/sys/windows"
)

var (
	iidArgs2 = windows.GUID{Data1: 0x06fc7ab7, Data2: 0xc90c, Data3: 0x4297, Data4: [8]byte{0x93, 0x89, 0x33, 0xca, 0x01, 0xcf, 0x6d, 0x5e}}
	iidFile  = windows.GUID{Data1: 0xf2c19559, Data2: 0x6bc1, Data3: 0x4583, Data4: [8]byte{0xa7, 0x57, 0x90, 0x02, 0x1b, 0xe9, 0xaf, 0xec}}
)

type comObj struct{ vtbl *[64]uintptr }

func com(p unsafe.Pointer, i int, args ...uintptr) uintptr {
	r, _, _ := syscall.SyscallN((*comObj)(p).vtbl[i], append([]uintptr{uintptr(p)}, args...)...)
	return r
}

func qi(p unsafe.Pointer, iid *windows.GUID) unsafe.Pointer {
	var out unsafe.Pointer
	if com(p, 0, uintptr(unsafe.Pointer(iid)), uintptr(unsafe.Pointer(&out))) != 0 {
		return nil
	}
	return out
}

func soltar(p unsafe.Pointer) {
	if p != nil {
		com(p, 2)
	}
}

func cadenaCom(p *uint16) string {
	if p == nil {
		return ""
	}
	s := windows.UTF16PtrToString(p)
	windows.CoTaskMemFree(unsafe.Pointer(p))
	return s
}

type manejadorDrop struct {
	vtbl *[4]uintptr
	a    *app
}

var (
	vtblDrop = [4]uintptr{
		windows.NewCallback(func(this unsafe.Pointer, iid unsafe.Pointer, out *unsafe.Pointer) uintptr { *out = this; return 0 }),
		windows.NewCallback(func(this unsafe.Pointer) uintptr { return 1 }),
		windows.NewCallback(func(this unsafe.Pointer) uintptr { return 1 }),
		windows.NewCallback(func(this *manejadorDrop, sender, args unsafe.Pointer) uintptr {
			this.recibir(args)
			return 0
		}),
	}
	drop *manejadorDrop
)

func (m *manejadorDrop) recibir(args unsafe.Pointer) {
	var pm *uint16
	if com(args, 5, uintptr(unsafe.Pointer(&pm))) != 0 {
		return
	}
	id, ok := strings.CutPrefix(cadenaCom(pm), "gx_drop:")
	if !ok {
		return
	}
	rutas := []string{}
	if a2 := qi(args, &iidArgs2); a2 != nil {
		var col unsafe.Pointer
		if com(a2, 6, uintptr(unsafe.Pointer(&col))) == 0 && col != nil {
			var n uint32
			com(col, 3, uintptr(unsafe.Pointer(&n)))
			for i := uint32(0); i < n; i++ {
				var u unsafe.Pointer
				ruta := ""
				if com(col, 4, uintptr(i), uintptr(unsafe.Pointer(&u))) == 0 && u != nil {
					if f := qi(u, &iidFile); f != nil {
						var pp *uint16
						if com(f, 3, uintptr(unsafe.Pointer(&pp))) == 0 {
							ruta = cadenaCom(pp)
						}
						soltar(f)
					}
					soltar(u)
				}
				rutas = append(rutas, ruta)
			}
			soltar(col)
		}
		soltar(a2)
	}
	js := "window.gx_drop&&window.gx_drop(" + jsonStr(id) + "," + jsonStr(rutas) + ")"
	m.a.w.Dispatch(func() { m.a.w.Eval(js) })
}

func (a *app) engancharDrop() {
	v := reflect.ValueOf(a.w)
	if v.Kind() != reflect.Pointer {
		return
	}
	f := v.Elem().FieldByName("browser")
	if !f.IsValid() {
		return
	}
	b := reflect.NewAt(f.Type(), unsafe.Pointer(f.UnsafeAddr())).Elem().Interface()
	ch, ok := b.(*edge.Chromium)
	if !ok || ch.GetController() == nil {
		return
	}
	var wv unsafe.Pointer
	if com(unsafe.Pointer(ch.GetController()), 25, uintptr(unsafe.Pointer(&wv))) != 0 || wv == nil {
		return
	}
	drop = &manejadorDrop{vtbl: &vtblDrop, a: a}
	var token int64
	com(wv, 34, uintptr(unsafe.Pointer(drop)), uintptr(unsafe.Pointer(&token)))
	soltar(wv)
}

func jsonStr(v any) string { b, _ := json.Marshal(v); return string(b) }
