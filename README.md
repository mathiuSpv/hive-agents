<p align="center"><img src="assets/icon.png" width="128" alt="HiveAgents"></p>

# HiveAgents

Desktop app for Windows and Linux (experimental) that splits work across Claude Code sessions. You talk to an orchestrator over chat, and it creates tasks, assigns them to agents and brings you only what needs your decision.

## How it works

- **Orchestrator:** turns what you ask for into actions on the board.
- **Ephemeral tasks:** single-step requests that change nothing (reading a ticket, looking something up, defining a criterion). They run right away and get their own card, marked with a lightning bolt, with the full answer inside. Failed ones can be retried. When you finalize a card it is deleted: no committee, no git checks, and it never goes to Done.
- **Tasks:** multi-step work that edits files. They go on the board, their agent can put together a team that works in parallel and, when finished, they go through the approval committee.
- **Loops:** a task that repeats on its own until a condition is met, within limits you approve. See [Loops](#loops).
- **Workflows:** a plan of fixed steps that you approve before it starts, each one done by a new agent. See [Workflows](#workflows).
- **Approval committee:** agents for each area (security, code quality, functional and other optional ones) review the changes in parallel. If they request changes, the work goes back to the agent before it reaches you. Each reviewer is a Markdown file you can edit. See [Approval committee](#approval-committee).
- **Questions:** each agent escalates to its lead, to a panel that votes on technical questions, or to the orchestrator. Critical questions (production, data, credentials, publishing, scope, costs) go straight to you.
- **Outside this machine:** the orchestrator can read GitHub and Azure DevOps on its own, through a fixed list of read-only `gh` and `az` commands that HiveAgents runs. Anything that writes or publishes waits for your OK: use the buttons or just answer "ok" or "no" in the chat.

Each agent is a `claude -p` process running in its project's folder.

## Download and install

You don't need Go or this repository. The program is a single file with the interface and the icon inside.

| System | Download |
| --- | --- |
| Windows 10 or 11 (x64), also to work in WSL | [HiveAgents.exe](https://github.com/mathiuSpv/hive-agents/releases/latest/download/HiveAgents.exe) |
| Linux (x64), experimental | [hiveagents-linux-x64](https://github.com/mathiuSpv/hive-agents/releases/latest/download/hiveagents-linux-x64) |

All versions are in [Releases](https://github.com/mathiuSpv/hive-agents/releases).

### Windows

1. Install [git](https://git-scm.com/downloads/win) and [Claude Code](https://code.claude.com/docs/en/setup). In PowerShell:

   ```
   winget install Git.Git
   irm https://claude.ai/install.ps1 | iex
   ```

2. Open a new terminal, run `claude` once and sign in.
3. Download `HiveAgents.exe`, put it in a folder where it can stay and open it. There is no installer.

The window uses the Microsoft Edge WebView2 runtime. Windows 11 includes it and almost every Windows 10 has it. If HiveAgents says it is missing, [install it from Microsoft](https://developer.microsoft.com/microsoft-edge/webview2/consumer/).

**"Windows protected your PC".** The program isn't signed with a paid certificate, so SmartScreen doesn't know who made it and warns the first time you open it. [Check the file](#check-the-download) and then choose **More info → Run anyway**. Your browser may also warn when you download it: choose to keep the file. If Smart App Control is on in Windows 11, it blocks unsigned programs and has no "Run anyway": you would have to turn it off or build HiveAgents yourself.

### Windows with WSL

Use this if your projects or your Claude Code are in a WSL distro. HiveAgents still runs on Windows: download `HiveAgents.exe`, not the Linux file.

1. If you don't have a distro yet, run `wsl --install` in PowerShell and restart.
2. In the distro's terminal, install git and Claude Code, and sign in. On Ubuntu or Debian:

   ```
   sudo apt update && sudo apt install -y git curl
   curl -fsSL https://claude.ai/install.sh | bash
   ```

   Then open a new terminal and run `claude` once.

3. Open `HiveAgents.exe` on Windows, as in step 3 [above](#windows). You don't need Claude Code or git on Windows too.
4. Ask the Orchestrator to add your project with its Windows path, such as `\\wsl.localhost\Ubuntu\home\you\project`. [Windows or WSL](#windows-or-wsl) explains which environment each project uses.

### Linux

It needs a desktop and Google Chrome, Chromium or Microsoft Edge. Read the [Linux notes](#linux-notes) first: it is experimental, and some things change.

1. Install git, `curl` and `xdg-utils` with your package manager. On Ubuntu or Debian:

   ```
   sudo apt update && sudo apt install -y git curl xdg-utils
   ```

2. Install Claude Code, open a new terminal, run `claude` once and sign in:

   ```
   curl -fsSL https://claude.ai/install.sh | bash
   ```

3. Download HiveAgents and open it. After the first time it is also in your applications menu:

   ```
   mkdir -p ~/.local/bin
   curl -fL -o ~/.local/bin/hiveagents https://github.com/mathiuSpv/hive-agents/releases/latest/download/hiveagents-linux-x64
   chmod +x ~/.local/bin/hiveagents
   ~/.local/bin/hiveagents
   ```

### Check the download

Each Release has a `SHA256SUMS.txt` with the SHA-256 of both files. Yours must match. In PowerShell:

```
Get-FileHash .\HiveAgents.exe
```

On Linux: `sha256sum ~/.local/bin/hiveagents`

### Update or remove

To update, close HiveAgents and replace the file. On Windows, closing the window leaves it in the tray: right-click its icon and choose **Salir de HiveAgents**. Your data is in `~/.gestos`, not next to the program. To remove HiveAgents, delete the file and that folder.

## Requirements

- Windows 10 or 11 with the Microsoft Edge WebView2 runtime, or a Linux desktop with Google Chrome, Chromium or Microsoft Edge
- [Claude Code](https://code.claude.com/docs/en/setup) installed and signed in. On Windows it can also be in a WSL distro
- git, and `gh` or `az` to check for pull requests, in the same place as Claude Code
- Go (only to build from source)
- Node 24 or later (only to change the interface: type checking and tests)

## Loops

Ask the Orchestrator for something like "fix the tests until they all pass, 10 rounds at most" or "check the CI every 10 minutes until it finishes". It answers with a card showing the condition, the pace, the limit, the model and the request. Nothing runs until you approve it, with the button or by answering "ok".

Each round starts a new Claude session with the original request, the condition, the notes from the previous round and anything you wrote in between. Rounds run one after another, or a number of minutes after the previous one ends, so two never run at once and missed ones don't pile up.

| When | What happens |
| --- | --- |
| The agent says the condition is met and shows evidence | Committee and review, once, like any task |
| It reaches the maximum number of rounds | Goes to review, with the reason |
| 3 rounds in a row without progress (only one after another) | Pauses |
| 2 rounds in a row that fail or don't report how they ended | Pauses |
| Your plan's usage is at 75% or more | Waits until it goes down or resets, whatever its priority |
| It needs an answer, a permission or a login | Waits for you without using up rounds |
| You close HiveAgents | Paused when you open it again, until you resume it |

- **Limits:** the maximum is required, from 1 to 50 rounds. The shortest interval is 5 minutes. Raising a limit asks for your OK again.
- **Controls:** open the card to pause (the current round finishes), resume, start the next round now, or stop (the current round is cut). The Loop tab of the summary has the permissions and the history, with the tokens of each round.
- **Permissions:** what you approve is valid for that round. **Para todas las vueltas** (for all rounds) saves that exact command for the whole loop, and you can remove it later.
- **Publishing is blocked:** push, pull requests, merges on GitHub or Azure DevOps, package publishing and deploys don't run inside a loop, not even in the mode without permissions. MCP tools that do the same are hidden from the agent. It is a list of known commands and tool names: it lowers the risk, but a script can get around it, and now and then it blocks something harmless (such as `git -C folder commit -m "add push"`). Once the loop ends, the task can publish as usual.

Claude Code's own `/loop`, `/schedule`, scheduled wakeups and workflows are turned off for every agent and for the Orchestrator. HiveAgents closes each session shortly after its turn ends, so they would never fire.

Before going back to a HiveAgents version without loops, pause them: that version would run a waiting loop once, as a normal task.

## Workflows

Use one when you know the steps beforehand: "first analyze it, then change it, and have someone else review it". For work that can't be planned, create a normal task: its agent can put together a team as it goes.

The Orchestrator answers with a card showing every step: what it does, its role and model, whether it can edit, what it waits for and which step it checks. Nothing runs until you approve it, with the button or by answering "ok". The approved plan can't be changed: ask for another one. A plan with a cycle, a missing dependency or more than 12 steps is rejected with the reason, and so is one where a check depends on a step that has to wait for that check. A role that isn't installed where the project runs is shown and run as `general`.

Each step starts a new Claude session with the goal, its own instructions and what the steps it depends on reported. A step never starts before them.

- **In parallel:** up to 3 read-only steps run at once. A step that edits runs alone, because they all share one folder. With a worktree, there is one for the whole workflow.
- **Checks:** a step can check another. If it rejects the work, that step fixes it in its own session and every step that checks it looks again. Nothing that depends on it starts until it is approved. After 2 rejections of the same step, from any of its checks, the workflow stops and tells you. **Reintentar** gives it 2 more. Only the checked step is redone, not the ones it depends on.
- **Failures:** if a step fails, the ones already running finish, nothing new starts and you get a notification.
- **Committee:** it reviews all the changes once, at the end. If it requests changes, or you write to the card, a new session gets what every step reported.

There is one card on the board, such as `2/5 pasos`. Open it to see each step with its status, dependencies and tokens, and to open its conversation:

| Button | What it does |
| --- | --- |
| **Pausar** / **Reanudar** | What is running finishes and nothing else starts, until you resume |
| **Reintentar** | The failed step goes on in the same session. Finished steps are not repeated |
| **Desde acá** | Redoes that step and the ones that wait for it, in new sessions. It doesn't undo their changes in the files |
| **Cortar** | Stops what is running and leaves the task for you to review |

Closing HiveAgents pauses the workflow: when you open it again nothing starts until you resume, and the results are kept. New steps also wait while your plan's usage is at 75% or more.

Steps can't publish, the same as [loops](#loops) and with the same limits. Read-only steps don't have the editing tools, but they can still run commands, and a command can change files: they are told not to, it isn't enforced. While the repository has uncommitted changes, marking the task as done asks you first. In a workflow they all count, because a step can change files with commands without HiveAgents knowing which ones.

**Templates:** ask the Orchestrator to save a workflow with a name, and then to use it in any project, with another request if you want. It shows the plan and waits for your OK every time.

Before going back to a HiveAgents version without workflows, finish or stop them: that version would treat them as a team.

## Roles

A task can work as one of your Claude Code agents: HiveAgents starts it with `claude --agent <name>`. Besides `general` (plain Claude Code), the roles are the agents that Claude Code itself would find for that task, read from the disk of the project's environment (Windows, the WSL distro or Linux):

| Where | Name | Applies to |
| --- | --- | --- |
| `<project>/.claude/agents/**/*.md` | its `name` | Only that project's tasks. Like Claude Code, it also looks in the folders above, up to the root of the repository, and the nearest one wins |
| `~/.claude/agents/**/*.md` | its `name` | All your projects in that environment |
| Each installed and enabled plugin: its `agents/` folder, or the files its `.claude-plugin/plugin.json` lists in `agents` | `plugin:name`, with subfolders in between (`rompedor:seguridad`, `rompedor:web:humo`). Without `name`, the file name | The projects where it's enabled |

A plugin counts if it's in `~/.claude/plugins/installed_plugins.json` and enabled in `enabledPlugins`: of your `~/.claude/settings.json`, the project's `.claude/settings.json` and `.claude/settings.local.json`, and the managed settings (`C:\Program Files\ClaudeCode\managed-settings.json` on Windows, `/etc/claude-code/managed-settings.json` on Linux and in each distro). For each plugin the last one that mentions it wins, in that order, as in Claude Code. A plugin that a project enables only shows up as a role in that project.

**Same name.** The project's agent wins, then yours, then the plugin's, which is the order Claude Code uses, and the chat tells you which one is used.

**A file or plugin that doesn't work breaks nothing.** An agent without `name` or `description`, with a `name` that has `:` or that YAML reads as something other than text (`true`, `123`, a list) unless it's in quotes, or with a broken header, a plugin enabled but not installed, without its folder or with an invalid `plugin.json`, and an unreadable `installed_plugins.json` or settings file are skipped: the rest of the list stays and the chat says what and why, once per session. A `.md` without a `---` header is a note, as for Claude Code, and is skipped quietly.

The Orchestrator gets every role with its description, where it comes from and where it applies. The list is read when HiveAgents starts and when you change an environment in Settings; if the Orchestrator asks for a role that isn't on it, the project and your folder are read again, so an agent added while the app is open can be used right away. Before starting a task HiveAgents checks again in the folder where it works: if the agent isn't there (a worktree on a branch without it, or a plugin removed since), `claude --agent` wouldn't start, so the task works as `general` and the chat says so.

Not supported: plugins loaded only with `--plugin-dir`, and moving the configuration with `CLAUDE_CONFIG_DIR` or `CLAUDE_CODE_PLUGIN_CACHE_DIR`: HiveAgents reads `~/.claude`.

## Approval committee

When a task finishes with changes, a reviewer for each area reads the diff in parallel (read-only) and votes. If one rejects it for a medium or high severity problem, the work goes back to the agent with the findings; if it is still rejected after the last round, it reaches you with the votes. In Settings → Committee you choose which reviewers run, the model, the rounds (1 to 5, default 2) and the maximum number of reviewers per task (1 to 12, default 6).

Each reviewer is a Markdown file in the format of Claude Code subagents. The built-in ones come inside the app (`web/src/dominio/revisores/`): Security, Code quality and Functional run by default; Tests, Performance and Data and migrations are optional. Without any file of your own, everything works as it does out of the box.

**Where your reviewers go.** HiveAgents reads them every time the committee starts, so a change counts without restarting:

| Folder | Applies to |
| --- | --- |
| `~/.claude/hiveagents/revisores/*.md` | All your projects in that environment. As with `~/.claude/agents`, it's the home folder of the project's environment: on Windows `%USERPROFILE%\.claude\hiveagents\revisores`, in WSL `/home/<you>/.claude/hiveagents/revisores` inside the distro, on Linux your home |
| `<project>/.claude/hiveagents/revisores/*.md` | Only that project, and only if it's a git repository: they're read from git, committed (see below). The whole team uses the same reviewers |

They're kept apart from `.claude/agents` on purpose: those are [roles](#roles) that the Orchestrator offers to agents, and a reviewer there would show up as a role (and a role as a reviewer). Claude Code doesn't load anything from `.claude/hiveagents`.

A file whose `name` matches another reviewer replaces it in its place: yours replace the built-in ones and a project's replace yours. If it doesn't say `por-defecto`, it keeps the one of the reviewer it replaces. A new `name` adds a reviewer at the end of the list. To remove one, write a file with its `name` and `quitar: true`.

**Format:**

```markdown
---
name: accesibilidad            # required: lowercase letters, numbers and hyphens. It's the key that replaces another
titulo: Accesibilidad          # optional: how it's shown. Default: the name
description: contraste, navegación con teclado, textos alternativos y lectores de pantalla   # required: its focus
model: sonnet                  # optional: sonnet, opus, haiku, fable or inherit. Default: the committee model in Settings
por-defecto: true              # optional: whether it reviews when you haven't chosen reviewers in Settings. Default: the one of the reviewer it replaces, or false
---
Revisá solo tu sector: contraste de colores, que todo se pueda usar con teclado, textos alternativos en imágenes y etiquetas para lectores de pantalla en los cambios de interfaz.
```

The body is the reviewer's instructions. They go in the prompt right after "sector <titulo>.", between the task, the request and the agent's summary that HiveAgents adds, and the instructions to look at the diff with git and answer with a `veredicto` block, which stay in the app because the vote is read from it. Other subagent fields, such as `tools`, `color` or lists and maps, are ignored.

**Which ones review.** The ones you check in Settings that still exist or, if you leave the ones marked by default, the ones with `por-defecto: true` (a new one with `por-defecto: true` joins on its own). A project's reviewers with `por-defecto: true` also review in that project, even if you chose others in Settings. If there are more than the maximum, the first ones in the list review and the task's activity says which were left out. If your files and your choice leave the committee with no reviewers, the built-in default ones review and the chat tells you. Settings shows the built-in reviewers and yours from every environment in use; a project's reviewers show up in its committee.

**A file that doesn't work breaks nothing.** An empty file, one without the `---` header, without `name`, `description` or instructions, or with an invalid `model` or `por-defecto`, is ignored: the reviewer it would have replaced stays, and the chat says which file and why, once per session. If a folder exists but can't be read (a distro that doesn't answer, for example), the reviewers read before are kept.

**A task doesn't review itself with reviewers it changed.** Agents can write files, including a project's reviewers. That's why the committee doesn't read them from the disk: when a task first starts, before its agent can do anything, HiveAgents copies the project's reviewers from the current commit (with git, ignoring `git replace`) into the task, and its committee uses that copy. Anything changed afterwards (uncommitted, in the task's worktree or in new commits) doesn't count for that task, whatever the files' dates say, and the chat lists it, as well as reviewers that are on the disk but not in the commit (ignored by `.gitignore`, links, or a folder whose case differs in git). For a change to count, commit it before the task starts. If the project folder isn't a git repository, had no commits when the task started, or the task started with an older version, the project's reviewers aren't used and the chat says so. This protects the committee from what a task changes while it works; it isn't a barrier against an agent set on skipping it, which could, for example, change HiveAgents' settings. Your own reviewers, in your home folder, are read from the disk each time.

## Windows or WSL

Each project has an environment: Windows or a WSL distro. Its agents, its committee, git, the worktrees, its [roles](#roles) (`~/.claude/agents` and the plugins) and `~/.claude.json` all come from there. HiveAgents picks it when you add the project:

- A folder inside a distro (`\\wsl.localhost\<distro>\...`) uses that distro, unless Claude Code is only installed on Windows.
- A folder on a Windows drive uses Windows, or the first distro with Claude Code if Windows doesn't have it. The distro sees it under `/mnt/c`.

The Orchestrator has its own environment, chosen the same way. You can change any of them in Settings → Advanced, which also shows what was found in each place. Tasks that already started stay where their session is.

In WSL, Claude Code is looked up with the `PATH` of your interactive shell, so installs through nvm or `~/.local/bin` work. Two limits: the saved browser sessions are encrypted by Windows, so agents in WSL don't get them, and Windows drives must be mounted under `/mnt` (the default).

## Linux notes

**Experimental:** it has automated tests, but it has not been tried on a real GNOME or KDE desktop yet.

The window is Chrome, Chromium or Edge in app mode, with its own profile in `~/.gestos/ventana`. What changes compared to Windows:

- **Closing the window closes the app.** The page runs the agents, and Chrome can't hide it in the tray. If an agent is working, a loop is active (even between rounds), a workflow is running or something is still being saved, it asks first. Interrupted tasks can be resumed the next time. Minimizing is fine.
- There is no spell checker: Chrome would download its dictionary from Google. Its other background connections are off too.
- The tray icon needs a desktop that shows them: KDE, XFCE and Cinnamon do; GNOME needs the AppIndicator extension.
- Claude Code, git, `gh` and `az` are looked up with the `PATH` of your interactive shell, so installs through nvm or `~/.local/bin` work even if you open HiveAgents from the menu.
- Opening files needs `xdg-open` (package `xdg-utils`), and following a session by hand needs a terminal such as gnome-terminal, konsole or xterm.
- Saved browser sessions are kept in `~/.gestos/sesiones` without the keyring, so that the agents' headless browser can read them: anyone who can read your files can use them. They don't work with Chromium from snap, which can't write to hidden folders. The HiveAgents window does.

The page talks to the program through a WebSocket that can run commands, so it only listens on `127.0.0.1`, only accepts processes of your own user, and requires the exact origin and a random key that changes every time the app starts.

On startup it adds HiveAgents to your applications menu (`~/.local/share/applications/hiveagents.desktop`).

## Build

On Windows:

```
go generate ./web
go build -trimpath -ldflags "-H windowsgui -s -w" -o HiveAgents.exe .
```

On Linux:

```
go generate ./web
CGO_ENABLED=0 go build -trimpath -ldflags "-s -w" -o hiveagents .
```

Neither needs cgo, so each one can be built from any system. To build the Windows version from Linux, macOS or WSL, set the target first (for the Linux version, `GOOS=linux`):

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

On Linux, `npm test` also builds the app and tests it as a whole, in a temporary home folder and with no visible window. That needs two more things:

- `go` in your `PATH`. If `go version` fails, add it first: `export PATH="$PATH:/usr/local/go/bin"` (or wherever Go is)
- The full browser: `npx playwright-core install chromium`

Tests that lack something are skipped, and then `npm test` fails and says what is missing. The summary must end with `skipped 0`. To run only the ones you can, use `SALTEAR=1 npm test`.

The Go tests run with `go test ./...`. From WSL, `GOOS=windows go test ./...` runs the Windows ones on Windows. On Windows, the WSL tests need a distro and are skipped without one. On Linux they use a fake `wsl.exe`. The test that connects as another user needs `sudo` without a password, and is skipped without it.

GitHub Actions runs all of this on Windows and Linux for each pull request. To publish a version, see [RELEASING.md](RELEASING.md).

The executable's icon comes from `rsrc_windows_amd64.syso`. If you change `assets/icon.png`, regenerate it with:

```
go run github.com/tc-hib/go-winres@latest simply --icon assets/icon.png --manifest none --product-name HiveAgents --file-description HiveAgents --copyright "© 2026 Matias Ignacio Pomareda Vasquez" --product-version 0.1.0 --file-version 0.1.0
```

## Data

Everything stays on your machine, in `~/.gestos`: state (`state.json`), logs for each task, settings and the history index (`indice.db`). The interface is served only on `127.0.0.1` and loads nothing from the internet: its fonts are inside the program. On Windows, the app registers the `hiveagents:` link type for your user on startup, so that clicking a notification opens its task.

## Structure

`main.go` puts the pieces together. The system side is in `internal/`. What differs between systems is in files ending in `_windows.go` and `_linux.go`:

- `ventana`: window (WebView2 or Chrome), single instance, system tray, icons, notifications and real paths of dropped files. `servidor_linux.go` is the WebSocket
- `puente`: the methods the page can call. Its test compares them with `web/src/puente/contrato.ts`
- `procesos`: commands, long-running processes and terminals
- `wsl`: starting, listing and closing programs inside a WSL distro
- `entorno`: finding claude and git on this system and in each WSL distro
- `archivos`: file operations
- `indice`: local history index (SQLite with full-text search) used to relate tasks and projects
- `navegador`: browser sessions shared with the agents (local copy of the profile)
- `lector`, `pty`: reading claude.ai artifacts through a hidden interactive Claude Code session
- `win32`, `errno`: helpers shared by the rest (`win32` is only for Windows)

The interface is in `web/`: `index.html`, `css/` and `src/`. Each layer only imports the ones listed before it, which a test checks:

- `src/base`: text, dates, Markdown and the event bus
- `src/dominio`: types, state and rules, with no access to the page or the disk. `src/dominio/revisores/` has the built-in committee reviewers, embedded in the build as text
- `src/puente`: typed calls to Go. `src/shim.ts` is the script that connects them to the window and, on Linux, `src/enlace.ts` the one that opens the WebSocket
- `src/servicios`: agents, queue, orchestrator, saving and history
- `src/vista`: rendering and user events

`tests/` has the interface tests. They run the page in a headless browser against a simulated bridge.

`assets/icon.png` is the icon, also used as the tray's fallback.

## License

MIT © 2026 Matias Ignacio Pomareda Vasquez. The icon is an original design.

The Inter and Inter Tight fonts (`web/css/fuentes`) are by The Inter Project Authors, under the SIL Open Font License 1.1. Its text is next to the fonts and inside the executable.
