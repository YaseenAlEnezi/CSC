# CSC (Central Server Control): work map and plan

## الخلاصة

- **شنو نبني:** برنامج desktop بـ Electron و React (JavaScript، مو TypeScript) يجمع فكرة Shellix (مكتبة سيرفرات محفوظة local، و SSH) وفكرة vps-pilot (مشاريع و deploy).
- **الهدف:** تشوف وتدير اللي داخل السيرفر من واجهة: الموارد، الـ services، الـ Docker، الـ PM2، الملفات، الـ logs، الـ Nginx، والـ deploy. الـ terminal يبقى موجود داخل البرنامج.
- **الداتا:** كلها local على جهازك. ماكو حساب ولا cloud، وما ننصب شي على السيرفر.
- **الأجهزة:** macOS و Windows و Linux.
- **التنفيذ:** 10 قطع شغل (T1 إلى T10) ينفذها Sonnet 5.6، كل قطعة بـ thread و pull request. T1 لازم تخلص أول، وبعدها أغلب القطع تمشي بالتوازي.

The rest of this file is written for the threads that implement it.

## Status

No application code exists yet. This file is the only thing in the repository besides `.gitattributes`. The technical choices marked "checked" below were tried in a throwaway project on 2026-12-22, which was not kept.

## Work map

```mermaid
flowchart LR
  T1[T1 Foundation] --> T2[T2 Server library]
  T1 --> T3[T3 SSH engine]
  T2 --> T4[T4 Terminal]
  T3 --> T4
  T2 --> T5[T5 Overview and home]
  T3 --> T5
  T2 --> T6[T6 Services and logs]
  T3 --> T6
  T2 --> T7[T7 Docker and PM2]
  T3 --> T7
  T2 --> T8[T8 Files]
  T3 --> T8
  T7 --> T9[T9 Projects, deploy, Nginx]
  T8 --> T9
  T4 --> T10[T10 Installers and release check]
  T5 --> T10
  T6 --> T10
  T9 --> T10
```

| Wave | Pieces | Starts when | In parallel |
|---|---|---|---|
| 1 | T1 | now | no |
| 2 | T2, T3 | T1 is merged | yes |
| 3 | T4, T5, T6, T7, T8 | T2 and T3 are merged | yes, up to five |
| 4 | T9 | T7 and T8 are merged | may overlap T4 to T6 |
| 5 | T10 | everything else is merged | no |

After wave 3 merges, the app is already useful without T9.

## Rules for every piece

1. One thread, one branch, one pull request into `main`. Start from the latest `main`, after the pieces it depends on are merged.
2. JavaScript and JSX only. No TypeScript files. Use JSDoc where a shape is not obvious.
3. Touch only the folders your piece owns (listed in each piece). T1 creates a placeholder for every feature so that parallel pieces do not edit the same files. If you must change a shared file, keep it minimal and say so in the pull request.
4. No new dependency without a reason in the pull request. Commit `package-lock.json`.
5. `npm run lint`, `npm test` and `npm run build` pass. Parsers get unit tests with real command output as fixtures. Anything that talks SSH gets an integration test (see Testing).
6. Launch the built app and look at your screen before opening the pull request. Attach a screenshot.
7. The interface is in English. Arabic text in names, files and logs must display correctly (`dir="auto"` on user content).
8. Never print or commit a password, passphrase, private key or `.env` value. Tests use generated keys.
9. State in the pull request what you could not test. Do not claim macOS or Windows behaviour that was not run there.

## Decisions

| Topic | Decision | Why |
|---|---|---|
| Shell | Electron 45, electron-vite 6, Vite 8, React 19 | Checked: builds and launches together, with a sandboxed preload |
| Module format | ESM in main and renderer, CommonJS (`.cjs`) output for the preload | Sandboxed preloads cannot be ESM |
| SSH | `ssh2` pinned to exactly `1.17.0` | Checked against OpenSSH. `2.0.0` came out on 2026-12-18, so do not move to it yet |
| Terminal | `@xterm/xterm` 6 and `@xterm/addon-fit` | |
| Packaging | electron-builder 26 | Checked: a Linux AppImage was produced. Windows needs a Windows runner or wine, and macOS needs a Mac |
| Tests | vitest 5, plus Playwright's Electron driver for a small smoke test | |
| State | React context and hooks. No state library | |
| Storage | JSON files in `app.getPath('userData')` | The data is small, and this matches Shellix. No SQLite and no native modules |
| Secrets | Electron `safeStorage`, async methods only | The sync methods are deprecated in Electron 45 |
| Server side | Nothing is installed on the server. Everything runs over SSH and SFTP | |
| Supported servers | Linux, with Ubuntu and Debian first | Missing tools show an empty state, not an error |
| Look | One dark theme built on Shellix's palette | Continuity with the person's own app |
| License of dependencies | Icons from `lucide-react`. Fonts from `@fontsource`: IBM Plex Sans, IBM Plex Sans Arabic, IBM Plex Mono | Works offline and covers Arabic |

Pick patch versions that are at least a week old when you install.

## Architecture

```
src/
  main/
    index.js              window, menu, security settings
    ipc.js                registers handlers, checks the sender, normalises errors
    store/                JSON files, secrets, known hosts           (T1 base, T2)
    ssh/                  connection manager, auth, exec, sudo       (T3)
    features/<name>/      commands.js, parse.js, index.js            (one per feature)
  preload/index.js        exposes window.csc, nothing else
  shared/                 channel names, validation, constants
  renderer/
    app/                  shell, routing, contexts
    ui/                   shared components
    features/<name>/      one folder per screen
test/
  fixtures/               captured command output
  support/                test sshd and helpers
```

The renderer never sees `ssh2`, Node APIs, commands or secrets. It asks for named operations, and the main process builds the command.

### Contract between renderer and main

T1 implements this shape. T3 fills in the SSH parts. Later pieces only add feature operations.

```js
window.csc.invoke(channel, payload)     // Promise of { ok: true, data } or { ok: false, error: { code, message } }
window.csc.on(channel, handler)         // returns an unsubscribe function
```

Both accept only channel names listed in `src/shared/channels.js`.

| Channel | Purpose |
|---|---|
| `servers:list`, `servers:save`, `servers:delete`, `servers:import-ssh-config` | Server library |
| `ssh:connect`, `ssh:disconnect` | `{ serverId }` |
| `ssh:status` (event) | `{ serverId, state, error }`, where state is `disconnected`, `connecting`, `connected` or `error` |
| `prompt:request` (event), `prompt:answer` | Host key trust, password, passphrase, keyboard-interactive, sudo |
| `stream:data`, `stream:end` (events), `stream:stop` | Followed logs and deploy output, keyed by `streamId` |
| `terminal:*` | T4 |
| `<feature>:<operation>` | Always takes `{ serverId, ... }` |

Error codes used everywhere: `NOT_CONNECTED`, `AUTH_FAILED`, `HOST_KEY_CHANGED`, `TIMEOUT`, `CANCELLED`, `SUDO_REQUIRED`, `TOOL_MISSING`, `PERMISSION_DENIED`, `COMMAND_FAILED`, `INVALID_INPUT`.

Main-process helpers that features use, all from T3:

```js
exec(serverId, script, { sudo, timeoutMs, input })   // { code, stdout, stderr }
stream(serverId, script, { sudo, onData, onEnd })    // { stop() }
sftp(serverId)                                       // shared SFTP session
quote(value)                                         // single-quote for POSIX sh
```

### Local files

All are in the app's data folder, with directory mode `0700` and file mode `0600` where the OS supports it. Writes go to a temporary file and are then renamed. A file that cannot be parsed is backed up before it is replaced.

| File | Content |
|---|---|
| `servers.json` | `{ id, name, host, port, username, auth: 'auto'\|'key'\|'password', keyPath, group, createdAt }` |
| `known_hosts.json` | Keyed by `host:port`: key type, public key, SHA-256 fingerprint |
| `secrets.json` | Encrypted values only |
| `projects.json` | Projects and deploy history (T9) |
| `settings.json` | Terminal theme, font size, window size |

## Security rules

- `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, a strict CSP, no remote content, and navigation and new windows blocked. IPC handlers reject any sender except the app's own window.
- Every value placed in a remote command goes through `quote()`, and names are also validated (services, containers, PM2 processes, branches, domains). Put `--` before paths where the tool supports it.
- An unknown host key asks the person and shows the SHA-256 fingerprint. A changed host key blocks the connection and never offers a one-click bypass. The saved key can be removed only from the server's settings.
- Secrets are saved only after the server accepts them and only if the person ticked "Remember". Changing host, port, username or key path deletes them.
- On Linux, when `safeStorage.getSelectedStorageBackend()` returns `basic_text`, do not save secrets. Keep them in memory and tell the person why.
- The sudo password stays in memory for the life of the connection and is never written to disk.
- Stopping, deleting, disabling and overwriting ask for confirmation and name the server and the target.

## Pieces of work

### T1. Foundation

**Depends on:** nothing. **Owns:** everything it creates.

- Project setup: `package.json` with `dev`, `build`, `lint`, `test` and `dist` scripts, electron-vite config, ESLint, `.gitignore`, README.
- Secure window, preload, IPC layer with the contract above, atomic JSON store.
- App shell: server sidebar, tabs per server (Overview, Projects, Services, Docker, PM2, Nginx, Files, Logs, Terminal), a home screen, and a placeholder in `main/features/<name>/` and `renderer/features/<name>/` for each, already registered.
- Shared components: button, input, select, dialog, confirm dialog, toast, table with search, status badge, empty state, error state with retry, log viewer.
- Theme tokens from Shellix's `Sources/Shellix/Theme.swift`: background `#0F1018`, sidebar `#13141E`, panel `#1A1C29`, raised `#232536`, border `#323549`, accent `#BAB3FF`, text `#F0F1FA`, muted `#AAB1C9`, danger `#FFA8B0`, success `#85DBBF`.
- GitHub Actions workflow for pull requests: lint, test, build on Linux. The repository is private, so runner minutes count.

**Done when:** the app opens on every tab without console errors, an unlisted IPC channel is rejected, and store tests cover a corrupt file and an interrupted write.

### T2. Server library

**Depends on:** T1. **Owns:** `main/store/servers*`, `main/store/secrets*`, `main/ssh-config*`, `renderer/features/servers/`.

- Add, edit, delete, search and group servers, with field-level validation. Follow `ServerStore.swift` in Shellix for the rules.
- Import from `~/.ssh/config`: `HostName`, `User`, `Port`, `IdentityFile`, and defaults from `Host *`. Skip wildcard hosts and hosts that need `ProxyJump` or `ProxyCommand`, and show how many were skipped. Follow `SSHConfigImporter.swift`.
- Secrets store with the rules above: `getSecret`, `saveSecret`, `deleteSecrets`, `canPersist`.

**Done when:** servers survive a restart, a second import adds no duplicates, editing an endpoint removes its secrets, and `secrets.json` contains no readable secret.

### T3. SSH engine

**Depends on:** T1. Can run beside T2 by reading servers through the store's `getServer(id)` and accepting an injected secrets object. **Owns:** `main/ssh/`, `renderer/features/connection/`.

- One connection per server, shared by commands, SFTP and terminals. Run at most four commands at once, because OpenSSH allows 10 sessions per connection by default.
- Authentication in order: SSH agent, key file or default keys, saved password, then ask. Support encrypted keys and keyboard-interactive. On Windows the agent is `\\.\pipe\openssh-ssh-agent`.
- Host key trust with prompts. Ask the server for the saved key's type first, so that a server with several host keys does not look changed.
- Set `readyTimeout: 0` and use our own timer that pauses while a prompt is open. Otherwise a slow answer fails the connection.
- `exec`, `stream`, `sftp`, `quote`, keepalive, and clear disconnect handling. Do not reconnect silently.
- Run scripts as `sh -c <quoted script>`, so that the login shell does not matter. Extend `PATH` with nvm, pnpm, bun and `/usr/local/bin` locations, because non-interactive SSH sessions do not load them.
- Sudo (checked): run plainly when the user is root, otherwise try `LC_ALL=C sudo -n`, then `LC_ALL=C sudo -S -p ''` with the password on stdin. The script must start with `exec </dev/null; echo <marker>`. The first part stops an unread password from reaching the script when sudo did not need it. The marker tells a sudo failure from a failure of the command.
- Stopping a stream (checked): `channel.signal('TERM')` ends a remote `tail -F`. Close the channel if it has not ended soon after.

**Done when:** integration tests pass for key login, password login, encrypted key, wrong password, unknown host key, changed host key, sudo with and without a password, a command timeout, and a stream that leaves no process behind.

### T4. Terminal

**Depends on:** T2, T3. **Owns:** `*/features/terminal/`.

- Several terminal tabs per server, resize, reconnect, scrollback, clickable links that open in the system browser after a check for `http` or `https`.
- Tabs stay alive when the person moves to another screen.
- Copy and paste: the usual keys on macOS, Ctrl+Shift+C and Ctrl+Shift+V elsewhere. Ask before pasting several lines.
- Terminal themes from Shellix's `TerminalThemes.swift`, and font size.
- Pause the channel when the renderer falls behind, so that a large `cat` does not freeze the app.
- Other screens can open a terminal in a given folder.

**Done when:** `vim`, `htop` and Arabic text work, and printing a 50 MB file leaves the window responsive.

### T5. Overview and home

**Depends on:** T2, T3. **Owns:** `*/features/overview/`, `*/features/home/`.

- Per server: CPU, memory, disks, load, uptime, network rate, OS, top processes, listening ports.
- Read everything in one script from `/proc`, `df`, `ps` and `ss`. Take two samples inside the script to compute CPU and network rates.
- Refresh every 5 seconds only while visible. Keep recent samples in memory for small trend lines.
- Home: every saved server as a card with its connection state, and live CPU, memory and disk for the connected ones. This is the "one central place" view.
- Warn on nearly full disks and memory.

**Done when:** the numbers match `free`, `df` and `top` on a test machine, and hidden screens send no commands.

### T6. Services and logs

**Depends on:** T2, T3. **Owns:** `*/features/services/`, `*/features/logs/`.

- systemd services with state and enabled status, search, and filters for running and failed.
- Start, stop, restart, enable and disable through sudo. Give a stronger warning for `ssh` and `sshd`, because stopping them can lock the person out.
- Logs: system journal, one service, Nginx access and error logs, or a path the person types. Follow live, pause, filter and copy. Cap the lines kept in memory.
- Expose a log view that Docker, PM2 and deploy can reuse. T7 can start with T1's basic log viewer.

**Done when:** each action is reflected in the list, a server without systemd shows an empty state, and leaving the screen stops the remote process.

### T7. Docker and PM2

**Depends on:** T2, T3. **Owns:** `*/features/docker/`, `*/features/pm2/`.

- Docker: containers grouped by Compose project, state, ports, image, CPU and memory. Start, stop, restart, remove, and follow logs. Use `--format '{{json .}}'`. Load `docker stats` separately, because it is slow. Fall back to sudo when the socket is denied.
- PM2: processes with state, CPU, memory, restarts and uptime. Start, stop, restart, reload, save, and follow logs.
- `pm2 jlist` includes every environment variable of each app. Keep only the needed fields in the main process and never send the rest to the renderer. It can also print text before the JSON.
- Do not start a PM2 daemon just by opening the screen. Check for `~/.pm2/rpc.sock` first.

**Done when:** a test proves that a fake secret in a PM2 environment never reaches the renderer, and missing tools show an empty state.

### T8. Files

**Depends on:** T2, T3. **Owns:** `*/features/files/`.

- Browse over SFTP, with breadcrumbs, a path field and hidden files on request.
- Upload, download with progress and cancel, new folder, rename, delete, and permissions.
- Edit text files up to 2 MB. Detect binary files. Warn if the file changed on the server since it was opened.
- When saving is denied, offer to save with sudo: upload to a `mktemp` file with mode `0600`, then write it over the target with `cat`, which keeps the owner and mode, then remove the temporary file.
- Open a terminal in the current folder, through T4's hook if it is merged.

**Done when:** tests cover names with spaces, quotes, Arabic and a leading dash, and a failed upload leaves no partial file under the final name.

### T9. Projects, deploy and Nginx

**Depends on:** T7, T8. **Owns:** `*/features/projects/`, `*/features/nginx/`.

- A project belongs to a server: name, folder, type (Next.js, Vite, Strapi, Node), PM2 name, port, branch, build step, Prisma step, Nginx, database backup. These follow vps-pilot's fields, plus Prisma.
- Import projects from `~/.vps-pilot.json` on the server. That file can hold a database password, so move it to the secrets store and never to `projects.json`.
- Deploy runs as visible steps with live output, and stops at the first failure: backup, `git pull --ff-only`, install, Prisma (`npx prisma generate`, then `npx prisma migrate deploy`), build, PM2 restart, Nginx test and reload. Skip the steps the project does not use. Pick npm, pnpm or yarn from the lockfile.
- If local changes block the pull, stop and offer "Stash and retry". Do not offer to discard changes.
- Pass database credentials through temporary `0600` option files, never on the command line. Remove them afterwards, also on failure.
- Keep a deploy history with the commit before and after. Do not allow two deploys of one project at the same time.
- Deploy groups: several projects in order, as in vps-pilot.
- Nginx: list sites, edit, create a reverse proxy site from a project, enable and disable. Always run `nginx -t` before a reload, and restore the previous file if the test fails.

**Done when:** a sample Node project deploys end to end on a test server, a failing build does not restart PM2, and an invalid Nginx file never reaches a reload.

### T10. Installers and release check

**Depends on:** all other pieces. **Owns:** `electron-builder.yml`, `build/`, the release workflow.

- App icon, and targets: macOS `dmg` and `zip` for arm64 and x64, Windows `nsis`, Linux `AppImage` and `deb`.
- Set `npmRebuild: false` and leave out `*.node` files. `ssh2` works without its optional native parts, and this avoids a rebuild for each platform.
- Set `publish: null`. Without it the test build failed after producing the AppImage, because no repository was configured.
- A workflow that builds on macOS, Windows and Linux runners. Start it by hand or from a version tag only, since macOS minutes on a private repository are expensive.
- The builds are unsigned at first, so macOS and Windows show a warning on first open. Document how to open them. Signing needs the person's own certificates.
- Go through the whole app once on a real server: connect, each tab, a deploy and the terminal. Fix what breaks and update the README.

**Done when:** installers for the three systems come out of the workflow, and the packaged Linux app passes the smoke test.

## Testing

- **Unit:** parsers, validation, quoting and the store, with fixtures from Ubuntu and Debian.
- **Integration:** `test/support/sshd.js` starts a real `sshd` on a free local port with temporary keys. Password, keyboard-interactive and changed-key cases can use the `Server` class in `ssh2`. T3 builds this helper and the others reuse it.
- **Smoke:** Playwright launches the built app under `xvfb-run` on Linux with a temporary data folder, set through a `CSC_USER_DATA` variable that T1 adds.
- In the cloud container, run Electron with `--no-sandbox` only because it runs as root there. Never put that flag in the app or its installers.

## Left out of the first version

Jump hosts, cloud sync, team accounts, a mobile app, alerts while the app is closed, running one command on many servers, automatic updates, SSL certificate setup and Windows servers. The home screen and the `exec` helper leave room to add many-server commands later.

## Defaults the person can change

| Choice | Default in this plan |
|---|---|
| Interface language | English, with correct display of Arabic content |
| Theme | Dark only, in Shellix's colours |
| First priority after connecting | Wave 3 as a whole. If it must be cut, T4 and T5 come first |
| Existing Shellix servers | Entered through the `~/.ssh/config` import or by hand. Importing Shellix's `servers.json` can be added to T2 |
