<p align="center"><img src="assets/icon.png" width="128" alt="HiveAgents"></p>

# HiveAgents

Windows desktop app that splits work across Claude Code sessions. You talk to an orchestrator over chat, and it creates tasks, assigns them to agents and brings you only what needs your decision.

## How it works

- **Orchestrator:** turns what you ask for into actions on the board.
- **Ephemeral tasks:** single-step requests that change nothing (reading a ticket, looking something up, defining a criterion). They run right away, stay off the board, and the answer comes back to the chat.
- **Tasks:** multi-step work that edits files. They go on the board, their agent can put together a team that works in parallel and, when finished, they go through the approval committee.
- **Approval committee:** agents for each area (security, code quality, functional and other optional ones) review the changes in parallel. If they request changes, the work goes back to the agent before it reaches you.
- **Questions:** each agent escalates to its lead, to a panel that votes on technical questions, or to the orchestrator. Critical questions (production, data, credentials, publishing, scope, costs) go straight to you.

Each agent is a `claude -p` process running in its project's folder.

## Requirements

- Windows 10 or 11 with the Microsoft Edge WebView2 runtime
- [Claude Code](https://docs.anthropic.com/claude-code) installed and signed in
- Go (only to build from source)

`HiveAgents.exe` is self-contained: the interface and the icon are embedded, so it runs on its own without the source code.

## Build

```
go build -trimpath -ldflags "-H windowsgui -s -w" -o HiveAgents.exe .
```

To build it from Linux, macOS or WSL, set the target first:

```
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags "-H windowsgui -s -w" -o HiveAgents.exe .
```

The executable's icon comes from `rsrc_windows_amd64.syso`. If you change `assets/icon.png`, regenerate it with:

```
go run github.com/tc-hib/go-winres@latest simply --icon assets/icon.png --manifest none --product-name HiveAgents --file-description HiveAgents --copyright "© 2026 Matias Ignacio Pomareda Vasquez" --product-version 0.1.0 --file-version 0.1.0
```

## Data

Everything stays on your machine, in `~/.gestos`: state (`state.json`), logs for each task, settings and the history index (`indice.db`). The interface is served only on `127.0.0.1`.

## Structure

- `main.go`, `win.go`: WebView2 window, system tray and single instance
- `bridge.go`, `shim.js`: bridge between the page and Windows (files, processes, notifications)
- `drop.go`: real paths of dropped or pasted files
- `indice.go`: local history index (SQLite with full-text search) used to relate tasks and projects
- `sesiones.go`: browser sessions shared with the agents (local copy of the profile)
- `lector/`, `pty/`: reading claude.ai artifacts through a hidden interactive Claude Code session
- `web/index.html`: interface and orchestrator logic
- `assets/icon.png`: icon (also the tray's fallback icon)

## License

MIT © 2026 Matias Ignacio Pomareda Vasquez. The icon is an original design.
