<p align="center"><img src="assets/icon.png" width="128" alt="HiveAgents"></p>

# HiveAgents

Windows desktop app that splits work across Claude Code sessions. You talk to an orchestrator over chat, and it creates tasks, assigns them to agents and brings you only what needs your decision.

## How it works

- **Orchestrator:** turns what you ask for into actions on the board.
- **Ephemeral tasks:** single-step requests that change nothing (reading a ticket, looking something up, defining a criterion). They run right away and get their own card, marked with a lightning bolt, with the full answer inside. Failed ones can be retried. When you finalize a card it is deleted: no committee, no git checks, and it never goes to Done.
- **Tasks:** multi-step work that edits files. They go on the board, their agent can put together a team that works in parallel and, when finished, they go through the approval committee.
- **Approval committee:** agents for each area (security, code quality, functional and other optional ones) review the changes in parallel. If they request changes, the work goes back to the agent before it reaches you.
- **Questions:** each agent escalates to its lead, to a panel that votes on technical questions, or to the orchestrator. Critical questions (production, data, credentials, publishing, scope, costs) go straight to you.
- **Outside this machine:** the orchestrator can read GitHub and Azure DevOps on its own, through a fixed list of read-only `gh` and `az` commands that HiveAgents runs. Anything that writes or publishes waits for your OK: use the buttons or just answer "ok" or "no" in the chat.

Each agent is a `claude -p` process running in its project's folder.

## Requirements

- Windows 10 or 11 with the Microsoft Edge WebView2 runtime
- [Claude Code](https://docs.anthropic.com/claude-code) installed and signed in, on Windows or in a WSL distro
- git, and `gh` or `az` to check for pull requests, in the same place as Claude Code
- Go (only to build from source)
- Node 24 or later (only to change the interface: type checking and tests)

`HiveAgents.exe` is self-contained: the interface and the icon are embedded, so it runs on its own without the source code.

## Windows or WSL

Each project has an environment: Windows or a WSL distro. Its agents, its committee, git, the worktrees, `~/.claude/agents` and `~/.claude.json` all come from there. HiveAgents picks it when you add the project:

- A folder inside a distro (`\\wsl.localhost\<distro>\...`) uses that distro, unless Claude Code is only installed on Windows.
- A folder on a Windows drive uses Windows, or the first distro with Claude Code if Windows doesn't have it. The distro sees it under `/mnt/c`.

The Orchestrator has its own environment, chosen the same way. You can change any of them in Settings → Advanced, which also shows what was found in each place. Tasks that already started stay where their session is.

In WSL, Claude Code is looked up with the `PATH` of your interactive shell, so installs through nvm or `~/.local/bin` work. Two limits: the saved browser sessions are encrypted by Windows, so agents in WSL don't get them, and Windows drives must be mounted under `/mnt` (the default).

## Build

```
go generate ./web
go build -trimpath -ldflags "-H windowsgui -s -w" -o HiveAgents.exe .
```

To build it from Linux, macOS or WSL, set the target first:

```
go generate ./web
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags "-H windowsgui -s -w" -o HiveAgents.exe .
```

`go generate ./web` compiles the interface (TypeScript and CSS) into `web/dist`, which is embedded in the executable. It only needs Go. Run it again whenever you change the interface.

To check the interface, run this in `web/`:

```
npm ci
npm run tipos
npx playwright-core install chromium-headless-shell
npm test
```

The executable's icon comes from `rsrc_windows_amd64.syso`. If you change `assets/icon.png`, regenerate it with:

```
go run github.com/tc-hib/go-winres@latest simply --icon assets/icon.png --manifest none --product-name HiveAgents --file-description HiveAgents --copyright "© 2026 Matias Ignacio Pomareda Vasquez" --product-version 0.1.0 --file-version 0.1.0
```

## Data

Everything stays on your machine, in `~/.gestos`: state (`state.json`), logs for each task, settings and the history index (`indice.db`). The interface is served only on `127.0.0.1`. On startup the app registers the `hiveagents:` link type for your Windows user, so that clicking a notification opens its task.

## Structure

`main.go` puts the pieces together. The Windows side is in `internal/`:

- `ventana`: WebView2 window, single instance, system tray, icons, notifications and real paths of dropped files
- `puente`: the methods the page can call. Its test compares them with `web/src/puente/contrato.ts`
- `procesos`: commands, long-running processes and terminals
- `wsl`: starting, listing and closing programs inside a WSL distro
- `entorno`: finding claude and git on Windows and in each distro
- `archivos`: file operations
- `indice`: local history index (SQLite with full-text search) used to relate tasks and projects
- `navegador`: browser sessions shared with the agents (local copy of the profile)
- `lector`, `pty`: reading claude.ai artifacts through a hidden interactive Claude Code session
- `win32`, `errno`: helpers shared by the rest

The interface is in `web/`: `index.html`, `css/` and `src/`. Each layer only imports the ones listed before it, which a test checks:

- `src/base`: text, dates, Markdown and the event bus
- `src/dominio`: types, state and rules, with no access to the page or the disk
- `src/puente`: typed calls to Go. `src/shim.ts` is the script that connects them to the window
- `src/servicios`: agents, queue, orchestrator, saving and history
- `src/vista`: rendering and user events

`tests/` has the interface tests. They run the page in a headless browser against a simulated bridge.

`assets/icon.png` is the icon, also used as the tray's fallback.

## License

MIT © 2026 Matias Ignacio Pomareda Vasquez. The icon is an original design.
