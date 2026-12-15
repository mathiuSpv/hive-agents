// Operaciones del puente: archivos, comandos, procesos con salida en vivo, avisos, bandeja e ícono.
// Los errores salen con prefijo estilo errno (ENOENT, EEXIST, EPERM, EINVAL, EIO) porque la página los compara así.
package main

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"gestos/lector"
	"io"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync/atomic"
	"syscall"
	"time"
	"unicode/utf8"
)

const sinVentana = 0x08000000

type proc struct {
	cmd    *exec.Cmd
	stdin  io.WriteCloser
	suelto atomic.Bool
}

type procInfo struct {
	Pid    int    `json:"pid"`
	Ppid   int    `json:"ppid"`
	Nombre string `json:"nombre"`
	Cmd    string `json:"cmd"`
	T      int64  `json:"t"`
}

type entrada struct {
	Name           string `json:"name"`
	IsFile         bool   `json:"isFile"`
	IsDirectory    bool   `json:"isDirectory"`
	IsSymbolicLink bool   `json:"isSymbolicLink"`
}

type opcExec struct {
	Cwd     string            `json:"cwd"`
	Env     map[string]string `json:"env"`
	Timeout int               `json:"timeout"`
	Input   string            `json:"input"`
}

type itemTray struct {
	Label   string `json:"label"`
	Enabled bool   `json:"enabled"`
	Sep     bool   `json:"sep"`
}

func arg[T any](v []json.RawMessage, i int) T {
	var t T
	if i < len(v) {
		_ = json.Unmarshal(v[i], &t)
	}
	return t
}

func errno(err error) error {
	if err == nil {
		return nil
	}
	switch {
	case errors.Is(err, fs.ErrNotExist):
		return fmt.Errorf("ENOENT: %v", err)
	case errors.Is(err, fs.ErrExist):
		return fmt.Errorf("EEXIST: %v", err)
	case errors.Is(err, fs.ErrPermission):
		return fmt.Errorf("EPERM: %v", err)
	}
	return fmt.Errorf("EIO: %v", err)
}

func (a *app) ruta(p string) string {
	switch {
	case p == "~":
		return a.home
	case strings.HasPrefix(p, "~/") || strings.HasPrefix(p, `~\`):
		return filepath.Join(a.home, p[2:])
	case p == "":
		return a.home
	case !filepath.IsAbs(p):
		return filepath.Join(a.home, p)
	}
	return filepath.Clean(p)
}

func decodificar(d, enc string) ([]byte, error) {
	if enc == "base64" {
		return base64.StdEncoding.DecodeString(d)
	}
	return []byte(d), nil
}

func (a *app) despachar(m string, v []json.RawMessage) (any, error) {
	s := func(i int) string { return arg[string](v, i) }
	switch m {
	case "homedir":
		return a.home, nil
	case "readFile":
		b, err := os.ReadFile(a.ruta(s(0)))
		if err != nil {
			return nil, errno(err)
		}
		if s(1) == "base64" {
			return base64.StdEncoding.EncodeToString(b), nil
		}
		return string(b), nil
	case "writeFile", "appendFile":
		b, err := decodificar(s(1), s(2))
		if err != nil {
			return nil, fmt.Errorf("EINVAL: %v", err)
		}
		flag := os.O_CREATE | os.O_WRONLY | os.O_TRUNC
		if m == "appendFile" {
			flag = os.O_CREATE | os.O_WRONLY | os.O_APPEND
		}
		f, err := os.OpenFile(a.ruta(s(0)), flag, 0o644)
		if err != nil {
			return nil, errno(err)
		}
		_, err = f.Write(b)
		if cerr := f.Close(); err == nil {
			err = cerr
		}
		return nil, errno(err)
	case "idxSync":
		return a.idxSync(arg[[]docIdx](v, 0))
	case "ultimoUso":
		return a.ultimoUso()
	case "idxArch":
		return a.idxArch(s(0))
	case "idxDirs":
		return a.idxDirs(s(0))
	case "idxRefs":
		return a.idxRefs(s(0))
	case "idxRel":
		return a.idxRel(arg[consultaIdx](v, 0))
	case "readdir":
		es, err := os.ReadDir(a.ruta(s(0)))
		if err != nil {
			return nil, errno(err)
		}
		out := make([]entrada, 0, len(es))
		for _, e := range es {
			out = append(out, entrada{e.Name(), e.Type().IsRegular(), e.IsDir(), e.Type()&fs.ModeSymlink != 0})
		}
		return out, nil
	case "stat":
		st, err := os.Stat(a.ruta(s(0)))
		if err != nil {
			return nil, errno(err)
		}
		ms := float64(st.ModTime().UnixMilli())
		return map[string]any{"size": st.Size(), "mode": uint32(st.Mode()), "mtimeMs": ms, "ctimeMs": ms, "birthtimeMs": ms,
			"isFile": st.Mode().IsRegular(), "isDirectory": st.IsDir(), "isSymbolicLink": st.Mode()&fs.ModeSymlink != 0}, nil
	case "exists":
		_, err := os.Stat(a.ruta(s(0)))
		return err == nil, nil
	case "mkdir":
		if arg[bool](v, 1) {
			return nil, errno(os.MkdirAll(a.ruta(s(0)), 0o755))
		}
		return nil, errno(os.Mkdir(a.ruta(s(0)), 0o755))
	case "rm":
		p := a.ruta(s(0))
		if _, err := os.Lstat(p); err != nil {
			if arg[bool](v, 2) && errors.Is(err, fs.ErrNotExist) {
				return nil, nil
			}
			return nil, errno(err)
		}
		if arg[bool](v, 1) {
			return nil, errno(os.RemoveAll(p))
		}
		return nil, errno(os.Remove(p))
	case "rename":
		return nil, errno(os.Rename(a.ruta(s(0)), a.ruta(s(1))))
	case "copyFile":
		b, err := os.ReadFile(a.ruta(s(0)))
		if err != nil {
			return nil, errno(err)
		}
		return nil, errno(os.WriteFile(a.ruta(s(1)), b, 0o644))
	case "realpath":
		p, err := filepath.EvalSymlinks(a.ruta(s(0)))
		return p, errno(err)
	case "exec":
		return a.ejecutar(s(0), arg[opcExec](v, 1))
	case "spawn":
		return a.lanzar(s(0), s(1), arg[[]string](v, 2), arg[opcExec](v, 3))
	case "stdin":
		return nil, a.entradaProc(s(0), s(1), arg[bool](v, 2))
	case "kill":
		a.matar(s(0))
		return nil, nil
	case "soltar":
		a.soltar(s(0))
		return nil, nil
	case "arbol":
		return arbolDe(arg[int](v, 0))
	case "openPath":
		return nil, oculto("cmd.exe", `cmd.exe /d /c start "" "`+a.ruta(s(0))+`"`).Start()
	case "showItem":
		return nil, oculto("explorer.exe", `explorer.exe /select,"`+a.ruta(s(0))+`"`).Start()
	case "trash":
		return nil, fmt.Errorf("ENOSYS: la papelera no está disponible")
	case "notify":
		a.avisar(s(0))
		return nil, nil
	case "launch":
		c := exec.Command(s(0), arg[[]string](v, 1)...)
		if err := c.Start(); err != nil {
			return nil, err
		}
		go func() { _ = c.Wait() }()
		return nil, nil
	case "procs":
		return navegadoresCon(s(0))
	case "artifact":
		return lector.Leer(a.home, s(0), s(1))
	case "killpid":
		matarArbol(arg[int](v, 0))
		return nil, nil
	case "perfilCopia":
		return nil, copiarPerfil(s(0), s(1))
	case "perfilEstado":
		return estadoPerfil(s(0)), nil
	case "show":
		a.mostrar()
		return nil, nil
	case "hide":
		a.ocultar()
		return nil, nil
	case "ventanaChat":
		return a.ventanaChat(s(0)), nil
	case "setIcon":
		return map[string]bool{"written": a.ponerIcono(s(0))}, nil
	case "tray":
		a.ponerTray(s(0), s(1), arg[[]itemTray](v, 2))
		return true, nil
	}
	return nil, fmt.Errorf("ENOSYS: %s", m)
}

// oculto arma un proceso con la línea de comando tal cual, sin ventana de consola.
func oculto(exe, linea string) *exec.Cmd {
	c := exec.Command(exe)
	c.SysProcAttr = &syscall.SysProcAttr{CmdLine: linea, HideWindow: true, CreationFlags: sinVentana}
	return c
}

func (a *app) entorno(extra map[string]string) []string {
	env := os.Environ()
	for k, v := range extra {
		env = append(env, k+"="+v)
	}
	return env
}

func (a *app) ejecutar(comando string, o opcExec) (any, error) {
	c := oculto(os.Getenv("ComSpec"), `cmd.exe /d /s /c "`+comando+`"`)
	if c.Path == "" {
		c = oculto("cmd.exe", `cmd.exe /d /s /c "`+comando+`"`)
	}
	c.Dir = a.ruta(o.Cwd)
	c.Env = a.entorno(o.Env)
	if o.Input != "" {
		c.Stdin = strings.NewReader(o.Input)
	}
	var out, errb bytes.Buffer
	c.Stdout, c.Stderr = &out, &errb
	if err := c.Start(); err != nil {
		return nil, errno(err)
	}
	listo := make(chan error, 1)
	go func() { listo <- c.Wait() }()
	var senal any
	var err error
	if o.Timeout > 0 {
		select {
		case err = <-listo:
		case <-time.After(time.Duration(o.Timeout) * time.Millisecond):
			matarArbol(c.Process.Pid)
			err = <-listo
			senal = "SIGTERM"
		}
	} else {
		err = <-listo
	}
	code := 0
	var ee *exec.ExitError
	if errors.As(err, &ee) {
		code = ee.ExitCode()
	} else if err != nil {
		return nil, errno(err)
	}
	return map[string]any{"stdout": out.String(), "stderr": errb.String(), "code": code, "signal": senal, "truncated": false}, nil
}

func (a *app) lanzar(id, comando string, args []string, o opcExec) (any, error) {
	c := exec.Command(comando, args...)
	c.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: sinVentana}
	c.Dir = a.ruta(o.Cwd)
	c.Env = a.entorno(o.Env)
	in, err := c.StdinPipe()
	if err != nil {
		return nil, errno(err)
	}
	out, wOut, err := os.Pipe()
	if err != nil {
		return nil, errno(err)
	}
	er, wErr, err := os.Pipe()
	if err != nil {
		out.Close()
		wOut.Close()
		return nil, errno(err)
	}
	c.Stdout, c.Stderr = wOut, wErr
	if err := c.Start(); err != nil {
		out.Close()
		wOut.Close()
		er.Close()
		wErr.Close()
		return nil, errno(err)
	}
	wOut.Close()
	wErr.Close()
	a.mu.Lock()
	a.procs[id] = &proc{cmd: c, stdin: in}
	a.mu.Unlock()
	fin := make(chan struct{}, 2)
	var cerrado atomic.Bool
	leer := func(r io.ReadCloser, tipo string) {
		defer r.Close()
		buf := make([]byte, 32*1024)
		var resto []byte
		for {
			n, err := r.Read(buf)
			if n > 0 && !cerrado.Load() {
				d := append(resto, buf[:n]...)
				corte := finValido(d)
				resto = append([]byte(nil), d[corte:]...)
				if corte > 0 {
					a.emitir(id, tipo, string(d[:corte]))
				}
			}
			if err != nil {
				if len(resto) > 0 && !cerrado.Load() {
					a.emitir(id, tipo, string(resto))
				}
				fin <- struct{}{}
				return
			}
		}
	}
	go leer(out, "stdout")
	go leer(er, "stderr")
	go func() {
		st, err := c.Process.Wait()
		code := -1
		if err == nil {
			code = st.ExitCode()
		}
		espera := time.NewTimer(3 * time.Second)
		for quedan := 2; quedan > 0; {
			select {
			case <-fin:
				quedan--
			case <-espera.C:
				quedan = 0
			}
		}
		espera.Stop()
		cerrado.Store(true)
		_ = in.Close()
		a.mu.Lock()
		delete(a.procs, id)
		a.mu.Unlock()
		a.emitir(id, "exit", []any{code, nil})
		a.emitir(id, "close", []any{code, nil})
	}()
	return map[string]int{"pid": c.Process.Pid}, nil
}

// finValido devuelve hasta dónde el bloque termina en un carácter UTF-8 completo.
func finValido(d []byte) int {
	for i := 1; i <= 3 && i <= len(d); i++ {
		b := d[len(d)-i]
		if b < 0x80 {
			return len(d)
		}
		if b >= 0xC0 {
			if utf8.FullRune(d[len(d)-i:]) {
				return len(d)
			}
			return len(d) - i
		}
	}
	return len(d)
}

func (a *app) entradaProc(id, d string, cerrar bool) error {
	a.mu.Lock()
	p := a.procs[id]
	a.mu.Unlock()
	if p == nil {
		return fmt.Errorf("ESRCH: el proceso ya terminó")
	}
	if d != "" {
		if _, err := io.WriteString(p.stdin, d); err != nil {
			return errno(err)
		}
	}
	if cerrar {
		return errno(p.stdin.Close())
	}
	return nil
}

func matarArbol(pid int) {
	_ = oculto("taskkill.exe", "taskkill.exe /T /F /PID "+strconv.Itoa(pid)).Run()
}

func (a *app) matar(id string) {
	a.mu.Lock()
	p := a.procs[id]
	a.mu.Unlock()
	if p == nil || p.cmd.Process == nil {
		return
	}
	if p.suelto.Load() {
		_ = p.cmd.Process.Kill()
		return
	}
	matarArbol(p.cmd.Process.Pid)
}

func (a *app) soltar(id string) {
	a.mu.Lock()
	p := a.procs[id]
	a.mu.Unlock()
	if p != nil {
		p.suelto.Store(true)
	}
}

const scriptArbol = `@(Get-CimInstance Win32_Process | ForEach-Object { [pscustomobject]@{ pid = [int]$_.ProcessId; ppid = [int]$_.ParentProcessId; nombre = $_.Name; cmd = $_.CommandLine; t = $(if ($_.CreationDate) { $_.CreationDate.ToFileTimeUtc() } else { 0 }) } }) | ConvertTo-Json -Compress`

func arbolDe(raiz int) ([]procInfo, error) {
	if raiz <= 0 {
		return nil, fmt.Errorf("EINVAL: pid inválido")
	}
	enc := base64.StdEncoding.EncodeToString(utf16le(scriptArbol))
	out, err := oculto("powershell.exe", "powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -EncodedCommand "+enc).Output()
	if err != nil {
		return nil, errno(err)
	}
	var todos []procInfo
	if err := json.Unmarshal(bytes.TrimSpace(out), &todos); err != nil {
		return nil, errno(err)
	}
	porPid := map[int]procInfo{}
	hijos := map[int][]procInfo{}
	for _, p := range todos {
		porPid[p.Pid] = p
		if p.Pid != p.Ppid {
			hijos[p.Ppid] = append(hijos[p.Ppid], p)
		}
	}
	res := []procInfo{}
	visto := map[int]bool{raiz: true}
	for cola := []int{raiz}; len(cola) > 0; cola = cola[1:] {
		padre := porPid[cola[0]]
		for _, h := range hijos[cola[0]] {
			if visto[h.Pid] || (padre.T > 0 && h.T > 0 && h.T < padre.T) {
				continue
			}
			visto[h.Pid] = true
			res = append(res, h)
			cola = append(cola, h.Pid)
		}
	}
	return res, nil
}

func (a *app) matarTodo() {
	a.mu.Lock()
	ids := make([]string, 0, len(a.procs))
	for id := range a.procs {
		ids = append(ids, id)
	}
	a.mu.Unlock()
	for _, id := range ids {
		a.matar(id)
	}
}

const scriptAviso = `[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] > $null
$t = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)
$x = $t.GetElementsByTagName('text'); $x.Item(0).AppendChild($t.CreateTextNode('HiveAgents')) > $null; $x.Item(1).AppendChild($t.CreateTextNode($env:GX_MSG)) > $null
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\WindowsPowerShell\v1.0\powershell.exe').Show([Windows.UI.Notifications.ToastNotification]::new($t))`

const scriptProcs = `$f = $env:GX_F.ToLower().Replace('/', '')
@(Get-CimInstance Win32_Process -Filter "Name='chrome.exe' OR Name='msedge.exe'" | Where-Object { $_.CommandLine -and $_.CommandLine.ToLower().Replace('/', '').Contains($f) } | ForEach-Object { [pscustomobject]@{ pid = $_.ProcessId; cmd = $_.CommandLine } }) | ConvertTo-Json -Compress`

func navegadoresCon(filtro string) (any, error) {
	enc := base64.StdEncoding.EncodeToString(utf16le(scriptProcs))
	c := oculto("powershell.exe", "powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -EncodedCommand "+enc)
	c.Env = append(os.Environ(), "GX_F="+filtro)
	out, err := c.Output()
	return strings.TrimSpace(string(out)), err
}

func (a *app) avisar(msg string) {
	if len([]rune(msg)) > 300 {
		msg = string([]rune(msg)[:300])
	}
	enc := base64.StdEncoding.EncodeToString(utf16le(scriptAviso))
	c := oculto("powershell.exe", "powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -EncodedCommand "+enc)
	c.Env = append(os.Environ(), "GX_MSG="+msg)
	_ = c.Start()
	go func() { _ = c.Wait() }()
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
