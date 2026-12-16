# Releasing

Pushing a tag that starts with `v` runs `.github/workflows/release.yml`. It repeats every check from `ci.yml` on Windows and Linux and, only if all of them pass, publishes a Release with `HiveAgents.exe`, `hiveagents-linux-x64` and `SHA256SUMS.txt`.

GitHub's Windows machines have no WSL distro, so nothing there tests Windows and WSL together. That is what this list is for: go through it before every tag.

## 1. Automated tests on a Windows PC with WSL

In the repo, on Windows:

```
go generate ./web
go test -count=1 -v ./internal/procesos ./internal/entorno
```

No test may say `SKIP`: the WSL ones use your default distro. From WSL, put `GOOS=windows` before `go test`.

## 2. Manual tests with WSL

Build `HiveAgents.exe` as the README says, or download it from the last CI run of the commit you are going to tag. If HiveAgents is open, quit it from the tray first: only one can run at a time. Use a test repo, not a real one.

**Finding the environment**

- [ ] Settings (Ajustes → Avanzado) shows Windows and each distro, with the Claude Code and git found in each one.
- [ ] Asking the Orchestrator to add a project in `\\wsl.localhost\<distro>\home\...` assigns it to that distro.
- [ ] Adding one in `C:\...` assigns it to Windows, if Claude Code is installed there.
- [ ] After `wsl --shutdown`, starting a task in the distro works. It only takes longer.
- [ ] Choosing a distro without Claude Code gives a message that says so.

**Working** (with a repo in the distro whose path has a space and an accent, such as `~/Mi Año/repo`)

- [ ] A task that creates and edits a file finishes, and the file is in the distro, owned by your user.
- [ ] Its summary (📊) lists the files it changed, and they open.
- [ ] A request with quotes, `$HOME`, line breaks and emoji reaches the agent as written.
- [ ] A file dragged from Windows into the chat can be read by the agent.
- [ ] "Abrir en terminal" resumes the session inside the distro.
- [ ] A project on `C:\` set to use the distro works too: the agent sees it under `/mnt/c`.

**Stopping and closing**

- [ ] Stop (⏹) a task that is running `sleep 600`. In the distro, `pgrep -af 'claude|sleep 600'` shows neither that agent nor its command.
- [ ] The same after quitting from the tray with a task running.
- [ ] Opening HiveAgents again shows that task as interrupted, and it can be resumed.

**Windows on its own**

- [ ] A task in a Windows project still starts, edits and stops.

## 3. Version and tag

1. If the number changed, regenerate `rsrc_windows_amd64.syso` with it (the command is at the end of the README's Build section) and commit it.
2. Check that CI is green on the commit in `main`.
3. Tag it and push the tag:

   ```
   git tag v0.1.0
   git push origin v0.1.0
   ```

   A tag with a hyphen, such as `v0.1.0-rc1`, publishes a pre-release. It doesn't become the latest version, so the README links don't point to it. Use one to try the whole process.

## 4. After publishing

- [ ] Download both files from the Release and check their SHA-256.
- [ ] Open `HiveAgents.exe` on a PC without Go or the source code, following only the README.

If something is wrong, delete the Release and its tag, fix it and publish a new number. Don't reuse one that people may have downloaded.
