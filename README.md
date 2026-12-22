# CSC (Central Server Control)

A desktop app to manage your Linux servers over SSH from one place. All data stays on
your computer, and nothing is installed on the servers.

**Status:** the foundation and the SSH connection. The app can connect to a saved server,
but the screens for adding servers and for working with them are still being built. The
plan is in [docs/PLAN.md](docs/PLAN.md).

## Run it

Needs Node.js 22.12 or newer.

```sh
npm install
npm run dev
```

| Command | What it does |
|---|---|
| `npm run lint` | ESLint |
| `npm test` | Unit and SSH tests. The SSH ones need `sshd` (`openssh-server`) and Linux or macOS |
| `npm run build` | Builds into `out/` |
| `npm start` | Runs the built app |
| `npm run test:smoke` | Builds, launches the app and opens every screen. On a Linux machine without a display: `xvfb-run -a npm run test:smoke` |
| `npm run dist` | Installer for the current system (finished in a later step) |

## Layout

```
src/main       Electron main process: window, IPC, stores, SSH, one folder per feature
src/preload    exposes window.csc, nothing else
src/shared     channel names and error codes
src/renderer   React: app shell, shared components (ui/), one folder per screen
```

### Adding a feature operation

1. List `<feature>:<operation>` in `src/shared/channels/<feature>.js`.
2. Handle it in `src/main/features/<feature>/index.js` with `ipc.handle(...)`.
3. Call it from the screen with `call('<feature>:<operation>', { serverId })`.

Unlisted channels are refused. Throw `CscError` to show a message to the person; other
errors are logged and replaced by a general message.
