// Package pty abre un proceso dentro de una pseudoconsola de Windows (ConPTY) sin ventana,
// para manejar programas interactivos por stdin/stdout. Uso: p, err := pty.Start(programa y argumentos, dir, 160, 50); p.Write(...); p.Close().
package pty

import (
	"io"
	"os"
	"sync"
	"unsafe"

	"golang.org/x/sys/windows"
)

type Proc struct {
	hpc     windows.Handle
	proc    windows.Handle
	Pid     int
	in      *os.File
	out     *os.File
	cerrado sync.Once
}

func Start(args []string, dir string, cols, filas int16) (*Proc, error) {
	var inR, inW, outR, outW windows.Handle
	if err := windows.CreatePipe(&inR, &inW, nil, 0); err != nil {
		return nil, err
	}
	if err := windows.CreatePipe(&outR, &outW, nil, 0); err != nil {
		windows.CloseHandle(inR)
		windows.CloseHandle(inW)
		return nil, err
	}
	var hpc windows.Handle
	if err := windows.CreatePseudoConsole(windows.Coord{X: cols, Y: filas}, inR, outW, 0, &hpc); err != nil {
		for _, h := range []windows.Handle{inR, inW, outR, outW} {
			windows.CloseHandle(h)
		}
		return nil, err
	}
	windows.CloseHandle(inR)
	windows.CloseHandle(outW)
	attr, err := windows.NewProcThreadAttributeList(1)
	if err != nil {
		windows.ClosePseudoConsole(hpc)
		return nil, err
	}
	defer attr.Delete()
	if err := attr.Update(windows.PROC_THREAD_ATTRIBUTE_PSEUDOCONSOLE, *(*unsafe.Pointer)(unsafe.Pointer(&hpc)), unsafe.Sizeof(hpc)); err != nil {
		windows.ClosePseudoConsole(hpc)
		return nil, err
	}
	si := &windows.StartupInfoEx{ProcThreadAttributeList: attr.List()}
	si.Cb = uint32(unsafe.Sizeof(*si))
	si.Flags = windows.STARTF_USESTDHANDLES
	cl, _ := windows.UTF16PtrFromString(windows.ComposeCommandLine(args))
	var d *uint16
	if dir != "" {
		d, _ = windows.UTF16PtrFromString(dir)
	}
	var pi windows.ProcessInformation
	if err := windows.CreateProcess(nil, cl, nil, nil, false, windows.EXTENDED_STARTUPINFO_PRESENT|windows.CREATE_UNICODE_ENVIRONMENT, nil, d, &si.StartupInfo, &pi); err != nil {
		windows.ClosePseudoConsole(hpc)
		windows.CloseHandle(inW)
		windows.CloseHandle(outR)
		return nil, err
	}
	windows.CloseHandle(pi.Thread)
	return &Proc{hpc: hpc, proc: pi.Process, Pid: int(pi.ProcessId), in: os.NewFile(uintptr(inW), "pty-in"), out: os.NewFile(uintptr(outR), "pty-out")}, nil
}

func (p *Proc) Write(b []byte) (int, error) { return p.in.Write(b) }

func (p *Proc) Reader() io.Reader { return p.out }

func (p *Proc) Wait() {
	windows.WaitForSingleObject(p.proc, windows.INFINITE)
}

func (p *Proc) Close() {
	p.cerrado.Do(func() {
		windows.ClosePseudoConsole(p.hpc)
		p.in.Close()
		p.out.Close()
		windows.CloseHandle(p.proc)
	})
}
