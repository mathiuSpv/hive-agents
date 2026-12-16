//go:build windows

package win32

import (
	"bytes"
	"strings"
	"testing"
)

func TestUtf16le(t *testing.T) {
	if g := utf16le("aé🐝"); !bytes.Equal(g, []byte{'a', 0, 0xe9, 0, 0x3d, 0xd8, 0x1d, 0xdc}) {
		t.Errorf("% x", g)
	}
}

func TestPowerShellRecibeDatosPorEntorno(t *testing.T) {
	out, err := PowerShell("Write-Output $env:GX_T", `GX_T=a"b; exit 3`).Output()
	if g := strings.TrimSpace(string(out)); err != nil || g != `a"b; exit 3` {
		t.Errorf("%q %v", g, err)
	}
}
