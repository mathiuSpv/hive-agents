package entorno

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"syscall"
	"time"
)

// local busca con el PATH de una terminal de la persona y lo deja también para HiveAgents: abierta desde el menú del
// escritorio no tiene lo que agrega el perfil, y ahí suelen estar claude, node, gh y az.
func local(home string) Deteccion {
	// Antes que nada: si lo que sigue falla, tampoco tienen que quedar carpetas relativas.
	_ = os.Setenv("PATH", unirPath(os.Getenv("PATH")))
	ctx, fin := context.WithTimeout(context.Background(), 20*time.Second)
	defer fin()
	c := exec.CommandContext(ctx, "/bin/sh", "-c", scriptDetectar)
	// En otra sesión: una consola interactiva se frenaría si HiveAgents se abrió desde una terminal.
	c.SysProcAttr = &syscall.SysProcAttr{Setsid: true}
	c.WaitDelay = time.Second
	out, err := c.Output()
	d := leer(string(out) + "\x1ecasa=" + home + "\x1e\n")
	if err != nil {
		d.Falla = "no pude mirar: " + err.Error()
		return d
	}
	d.Home = home
	d.Path = unirPath(d.Path, os.Getenv("PATH"))
	_ = os.Setenv("PATH", d.Path)
	if d.Git == "" {
		d.Git, _ = exec.LookPath("git")
	}
	return d
}

// unirPath junta las carpetas sin repetir. Deja afuera las relativas: correrían un gh o un git que esté en la carpeta del repo.
func unirPath(L ...string) string {
	var r []string
	for _, p := range filepath.SplitList(strings.Join(L, ":")) {
		if filepath.IsAbs(p) && !slices.Contains(r, p) {
			r = append(r, p)
		}
	}
	return strings.Join(r, ":")
}
