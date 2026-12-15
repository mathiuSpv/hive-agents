<p align="center"><img src="assets/icon.png" width="128" alt="HiveAgents"></p>

# HiveAgents

App de escritorio para Windows que reparte trabajo entre sesiones de Claude Code. Le hablás a un orquestador por chat y él crea tareas, las asigna a agentes y te trae solo lo que necesita tu decisión.

## Cómo funciona

- **Orquestador:** traduce lo que pedís en acciones sobre el tablero.
- **Ephemeral tasks:** pedidos de un solo paso que no cambian nada (leer un ticket, buscar algo, definir un criterio). Corren enseguida, no van al tablero y la respuesta vuelve al chat.
- **Tasks:** trabajo de varios pasos que edita archivos. Van al tablero, su agente puede armar un equipo en paralelo y, al terminar, pasan por el comité de aprobación.
- **Comité de aprobación:** agentes por sector (seguridad, calidad de código, funcional y otros opcionales) revisan los cambios en paralelo. Si piden cambios, el trabajo vuelve al agente antes de llegarte.
- **Consultas:** cada agente escala a su responsable, a un panel que vota las dudas técnicas o al orquestador. Las consultas críticas (producción, datos, credenciales, publicar, alcance, costos) van directo a vos.

Cada agente es un proceso `claude -p` que corre en la carpeta de su proyecto.

## Requisitos

- Windows 10 u 11 con el runtime de Microsoft Edge WebView2
- [Claude Code](https://docs.anthropic.com/claude-code) instalado y con sesión iniciada
- Go (para compilar)

## Compilar

```
go build -ldflags "-H windowsgui -s -w" -o HiveAgents.exe .
```

El ícono del ejecutable sale de `rsrc_windows_amd64.syso`. Si cambiás `assets/icon.png`, regeneralo con:

```
go run github.com/tc-hib/go-winres@latest simply --icon assets/icon.png --manifest none --product-name HiveAgents --file-description HiveAgents --copyright "© 2026 Matias Ignacio Pomareda Vasquez" --product-version 0.1.0 --file-version 0.1.0
```

## Datos

Todo queda en tu máquina, en `~/.gestos`: estado (`state.json`), logs de cada tarea, configuración e índice del historial (`indice.db`). La interfaz se sirve solo en `127.0.0.1`.

## Estructura

- `main.go`, `win.go`: ventana WebView2, bandeja del sistema e instancia única
- `bridge.go`, `shim.js`: puente entre la página y Windows (archivos, procesos, notificaciones)
- `drop.go`: rutas reales de archivos arrastrados o pegados
- `indice.go`: índice local del historial (SQLite con texto completo) para relacionar tareas y proyectos
- `sesiones.go`: sesiones de navegador compartidas con los agentes (copia local del perfil)
- `lector/`, `pty/`: lectura de artifacts de claude.ai mediante una sesión interactiva oculta de Claude Code
- `web/index.html`: interfaz y lógica del orquestador
- `assets/icon.png`: ícono (también es el de respaldo de la bandeja)

## Licencia

MIT © 2026 Matias Ignacio Pomareda Vasquez. El ícono es un diseño propio.
