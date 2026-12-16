package ventana

import (
	"bytes"
	"testing"
	"time"
)

func TestIcoDePNG(t *testing.T) {
	png := bytes.Repeat([]byte{7}, 300)
	ico := icoDePNG(png)
	if len(ico) != 22+300 || !bytes.Equal(ico[22:], png) || ico[14] != 44 || ico[15] != 1 || ico[18] != 22 {
		t.Errorf("encabezado inesperado: % x", ico[:22])
	}
}

func TestPngDeDataURL(t *testing.T) {
	if string(pngDeDataURL("data:image/png;base64,aG9sYQ==")) != "hola" || pngDeDataURL("data:image/jpeg;base64,aG9sYQ==") != nil || pngDeDataURL("") != nil {
		t.Error("data URL mal leída")
	}
}

// La página cambia el ícono mientras se abre el chat: tiene que quedar el de la página, no el de respaldo.
func TestIconoPuestoALaVez(t *testing.T) {
	var i iconoPuesto
	listo := make(chan struct{})
	i.oCrear(func() uintptr {
		go func() { i.poner(2); close(listo) }()
		time.Sleep(50 * time.Millisecond)
		return 1
	})
	<-listo
	if g := i.oCrear(func() uintptr { return 3 }); g != 2 {
		t.Errorf("quedó %d", g)
	}
}
