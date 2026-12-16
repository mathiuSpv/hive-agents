package ventana

import (
	"fmt"
	"os"
	"regexp"
	"strconv"

	"golang.org/x/sys/windows/registry"

	"gestos/internal/win32"
)

// El clic en un aviso abre hiveagents:tarea/<id>. Windows arranca otra instancia con esa dirección y ella le pasa la
// tarea a la que está abierta (UnicaInstancia). Así anda también desde el centro de notificaciones.
const esquemaURL = "hiveagents"

const scriptAviso = `[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] > $null
$t = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)
$x = $t.GetElementsByTagName('text'); $x.Item(0).AppendChild($t.CreateTextNode('HiveAgents')) > $null; $x.Item(1).AppendChild($t.CreateTextNode($env:GX_MSG)) > $null
if ($env:GX_URL) { $t.DocumentElement.SetAttribute('activationType', 'protocol'); $t.DocumentElement.SetAttribute('launch', $env:GX_URL) }
`
const mostrarAviso = `[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\WindowsPowerShell\v1.0\powershell.exe').Show([Windows.UI.Notifications.ToastNotification]::new($t))`

// Avisar muestra una notificación de Windows con hasta 300 caracteres. Con una tarea, el clic la abre.
func (v *Ventana) Avisar(msg, tarea string) {
	if len([]rune(msg)) > 300 {
		msg = string([]rune(msg)[:300])
	}
	url := ""
	if tarea != "" {
		url = esquemaURL + ":tarea/" + tarea
	}
	c := win32.PowerShell(scriptAviso+mostrarAviso, "GX_MSG="+msg, "GX_URL="+url)
	_ = c.Start()
	go func() { _ = c.Wait() }()
}

var reURLTarea = regexp.MustCompile(`^` + esquemaURL + `:tarea/([0-9a-f]{8})(-[0-9a-f-]*)?$`)

// tareaDe busca la dirección de una tarea en los argumentos y devuelve los primeros 8 dígitos de su id como número,
// que es lo que entra en un mensaje de Windows. 0 si no hay.
func tareaDe(args []string) uintptr {
	for _, a := range args {
		if m := reURLTarea.FindStringSubmatch(a); m != nil {
			n, _ := strconv.ParseUint(m[1], 16, 32)
			return uintptr(n)
		}
	}
	return 0
}

// abrirTarea le pide a la página que muestre la tarea de tareaDe.
func (v *Ventana) abrirTarea(n uintptr) {
	if n != 0 {
		v.Ejecutar(fmt.Sprintf(`__gx.abrirTarea("%08x")`, n))
	}
}

// registrarEsquema asocia las direcciones del esquema con el programa, solo para este usuario.
func registrarEsquema(esquema, exe string) error {
	for _, x := range [][3]string{
		{"", "", "URL:HiveAgents"},
		{"", "URL Protocol", ""},
		{`\shell\open\command`, "", `"` + exe + `" "%1"`},
	} {
		k, _, err := registry.CreateKey(registry.CURRENT_USER, `Software\Classes\`+esquema+x[0], registry.SET_VALUE)
		if err != nil {
			return err
		}
		err = k.SetStringValue(x[1], x[2])
		k.Close()
		if err != nil {
			return err
		}
	}
	return nil
}

func idEsquema() {
	if exe, err := os.Executable(); err == nil {
		_ = registrarEsquema(esquemaURL, exe)
	}
}
