package ventana

import (
	"fmt"
	"os"

	"fyne.io/systray"
)

// Item es una opción del menú de la bandeja. Al tocarla, la página recibe __gx.tray(posición).
type Item struct {
	Label   string `json:"label"`
	Enabled bool   `json:"enabled"`
	Sep     bool   `json:"sep"`
}

// IniciarBandeja pone el ícono con un menú mínimo hasta que la página mande el suyo.
func (v *Ventana) IniciarBandeja() {
	if !hayBandeja() {
		v.terminarBandeja = func() {}
		return
	}
	var iniciar func()
	iniciar, v.terminarBandeja = systray.RunWithExternalLoop(v.trayListo, func() {})
	iniciar()
}

func (v *Ventana) trayListo() {
	if ico, err := os.ReadFile(v.icoPath); err == nil {
		systray.SetIcon(ico)
	} else {
		systray.SetIcon(iconoBandeja(v.icono))
	}
	systray.SetTooltip("HiveAgents")
	systray.SetOnTapped(v.Mostrar)
	v.mu.Lock()
	v.trayOK = true
	v.mu.Unlock()
	v.PonerBandeja("", "HiveAgents", []Item{{Label: "Mostrar HiveAgents", Enabled: true}})
}

// PonerBandeja cambia el ícono, el texto y el menú.
func (v *Ventana) PonerBandeja(icono, tip string, items []Item) {
	if !hayBandeja() {
		return
	}
	clave := fmt.Sprintf("%s|%s|%v", icono, tip, items)
	v.mu.Lock()
	if clave == v.trayKey {
		v.mu.Unlock()
		return
	}
	v.trayKey = clave
	v.mu.Unlock()
	if b := pngDeDataURL(icono); b != nil {
		systray.SetIcon(iconoBandeja(b))
	}
	systray.SetTooltip(tip)
	systray.ResetMenu()
	for i, it := range items {
		if it.Sep {
			systray.AddSeparator()
			continue
		}
		mi := systray.AddMenuItem(it.Label, "")
		if !it.Enabled {
			mi.Disable()
		}
		go func() {
			for range mi.ClickedCh {
				if len(items) == 1 && items[0].Label == "Mostrar HiveAgents" && i == 0 && icono == "" {
					v.Mostrar()
					continue
				}
				v.Ejecutar(fmt.Sprintf("__gx.tray(%d)", i))
			}
		}()
	}
	systray.AddSeparator()
	salir := systray.AddMenuItem("Salir de HiveAgents", "")
	go func() {
		for range salir.ClickedCh {
			v.Salir()
		}
	}()
}
