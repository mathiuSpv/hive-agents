package navegador

import (
	"strings"

	"gestos/internal/win32"
)

const scriptProcs = `$f = $env:GX_F.ToLower().Replace('/', '')
@(Get-CimInstance Win32_Process -Filter "Name='chrome.exe' OR Name='msedge.exe'" | Where-Object { $_.CommandLine -and $_.CommandLine.ToLower().Replace('/', '').Contains($f) } | ForEach-Object { [pscustomobject]@{ pid = $_.ProcessId; cmd = $_.CommandLine } }) | ConvertTo-Json -Compress`

// ConTexto busca los Chrome y Edge abiertos cuya línea de comando contiene filtro. Devuelve el JSON de PowerShell.
func ConTexto(filtro string) (string, error) {
	out, err := win32.PowerShell(scriptProcs, "GX_F="+filtro).Output()
	return strings.TrimSpace(string(out)), err
}
