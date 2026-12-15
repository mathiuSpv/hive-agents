// Agrupado en la barra de tareas: le da a la ventana principal, a la del chat aparte y a los accesos directos
// el mismo AppUserModelID, para que Windows los muestre como una sola app con el ícono de HiveAgents.
// La ventana del chat la crea WebView2 en otro proceso: se la busca por título y se le ponen ID e ícono.
package main

import (
	"os"
	"path/filepath"
	"syscall"
	"time"
	"unsafe"
)

const appID = "HiveAgents.App"

var (
	shell32           = syscall.NewLazyDLL("shell32.dll")
	ole32             = syscall.NewLazyDLL("ole32.dll")
	pSetProcessAUMID  = shell32.NewProc("SetCurrentProcessExplicitAppUserModelID")
	pStoreForWindow   = shell32.NewProc("SHGetPropertyStoreForWindow")
	pStoreFromParsing = shell32.NewProc("SHGetPropertyStoreFromParsingName")
	pKnownFolder      = shell32.NewProc("SHGetKnownFolderPath")
	pCoTaskMemFree    = ole32.NewProc("CoTaskMemFree")
	pFindWindow       = user32.NewProc("FindWindowW")
	iidPropertyStore  = guid{0x886D8EEB, 0x8CF2, 0x4446, [8]byte{0x8D, 0x02, 0xCD, 0xBA, 0x1D, 0xBD, 0xCF, 0x99}}
	fmtAppUserModel   = guid{0x9F4C2855, 0x9F79, 0x4B39, [8]byte{0xA8, 0xD0, 0xE1, 0xD4, 0x2D, 0xE1, 0xD5, 0xF3}}
	folderDesktop     = guid{0xB4BFCC3A, 0xDB2C, 0x424C, [8]byte{0xB0, 0x29, 0x7F, 0xE9, 0x9A, 0x87, 0xC6, 0x41}}
	folderPrograms    = guid{0xA77F5D77, 0x2E2B, 0x44C3, [8]byte{0xA6, 0xA2, 0xAB, 0xA6, 0x01, 0x05, 0x4A, 0x51}}
	iconoVentana      uintptr
)

type guid struct {
	D1 uint32
	D2 uint16
	D3 uint16
	D4 [8]byte
}

type propKey struct {
	Fmt guid
	Pid uint32
}

type propVar struct {
	Vt      uint16
	r1      uint16
	r2      uint16
	r3      uint16
	Val     uintptr
	relleno uintptr
}

func idProceso() { pSetProcessAUMID.Call(uintptr(unsafe.Pointer(u16(appID)))) }

func ponerPropiedades(store unsafe.Pointer, props map[uint32]string, guardar bool) {
	if store == nil {
		return
	}
	vt := *(**[8]uintptr)(store)
	for pid, v := range props {
		k := propKey{fmtAppUserModel, pid}
		pv := propVar{Vt: 31, Val: uintptr(unsafe.Pointer(u16(v)))}
		syscall.SyscallN(vt[6], uintptr(store), uintptr(unsafe.Pointer(&k)), uintptr(unsafe.Pointer(&pv)))
	}
	if guardar {
		syscall.SyscallN(vt[7], uintptr(store))
	}
	syscall.SyscallN(vt[2], uintptr(store))
}

func propsApp() map[uint32]string {
	exe, _ := os.Executable()
	return map[uint32]string{5: appID, 2: `"` + exe + `"`, 3: exe + ",0", 4: "HiveAgents"}
}

func idVentana(hwnd uintptr) {
	var store unsafe.Pointer
	if r, _, _ := pStoreForWindow.Call(hwnd, uintptr(unsafe.Pointer(&iidPropertyStore)), uintptr(unsafe.Pointer(&store))); r == 0 {
		ponerPropiedades(store, propsApp(), false)
	}
}

func carpetaConocida(id *guid) string {
	var p *uint16
	if r, _, _ := pKnownFolder.Call(uintptr(unsafe.Pointer(id)), 0, 0, uintptr(unsafe.Pointer(&p))); r != 0 || p == nil {
		return ""
	}
	defer pCoTaskMemFree.Call(uintptr(unsafe.Pointer(p)))
	return syscall.UTF16ToString(unsafe.Slice(p, 32768))
}

func idAccesos() {
	for _, f := range []*guid{&folderDesktop, &folderPrograms} {
		d := carpetaConocida(f)
		if d == "" {
			continue
		}
		lnk := filepath.Join(d, "HiveAgents.lnk")
		if _, err := os.Stat(lnk); err != nil {
			continue
		}
		var store unsafe.Pointer
		if r, _, _ := pStoreFromParsing.Call(uintptr(unsafe.Pointer(u16(lnk))), 0, 2, uintptr(unsafe.Pointer(&iidPropertyStore)), uintptr(unsafe.Pointer(&store))); r == 0 {
			ponerPropiedades(store, map[uint32]string{5: appID}, true)
		}
	}
}

func (a *app) ventanaChat(titulo string) bool {
	for i := 0; i < 50; i++ {
		h, _, _ := pFindWindow.Call(0, uintptr(unsafe.Pointer(u16(titulo))))
		if h != 0 {
			a.w.Dispatch(func() { idVentana(h) })
			if iconoVentana == 0 && len(iconoPNG) > 0 {
				iconoVentana, _, _ = pCreateIconFromRes.Call(uintptr(unsafe.Pointer(&iconoPNG[0])), uintptr(len(iconoPNG)), 1, 0x00030000, 0, 0, 0)
			}
			for _, espera := range []time.Duration{0, 500, 1500, 3000} {
				time.Sleep(espera * time.Millisecond)
				if iconoVentana != 0 {
					pSendMessage.Call(h, wmSetIcon, 1, iconoVentana)
					pSendMessage.Call(h, wmSetIcon, 0, iconoVentana)
				}
			}
			return true
		}
		time.Sleep(100 * time.Millisecond)
	}
	return false
}
