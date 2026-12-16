package ventana

import "gestos/internal/win32"

const scriptAviso = `[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] > $null
$t = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)
$x = $t.GetElementsByTagName('text'); $x.Item(0).AppendChild($t.CreateTextNode('HiveAgents')) > $null; $x.Item(1).AppendChild($t.CreateTextNode($env:GX_MSG)) > $null
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\WindowsPowerShell\v1.0\powershell.exe').Show([Windows.UI.Notifications.ToastNotification]::new($t))`

// Avisar muestra una notificación de Windows con hasta 300 caracteres.
func (v *Ventana) Avisar(msg string) {
	if len([]rune(msg)) > 300 {
		msg = string([]rune(msg)[:300])
	}
	c := win32.PowerShell(scriptAviso, "GX_MSG="+msg)
	_ = c.Start()
	go func() { _ = c.Wait() }()
}
