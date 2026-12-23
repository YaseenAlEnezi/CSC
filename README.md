# CSC (Central Server Control)

A desktop app to manage your Linux servers over SSH from one place. All data stays on
your computer, and nothing is installed on the servers.

It saves your servers, connects to them and has screens for the overview, projects,
services, Docker, PM2, Nginx, files, logs and a terminal. The plan it was built from is in
[docs/PLAN.md](docs/PLAN.md).

## Install

Get the installers from the **Installers** workflow (Actions tab, *Run workflow*, or push a
tag such as `v0.1.0`). Each run keeps them for one day. You can also build the ones for your
own system with `npm run dist`; they land in `dist/`.

The builds are not signed with a paid certificate, so macOS and Windows warn on first open.

| System | File | First open |
|---|---|---|
| macOS | `.dmg` (`arm64` for Apple Silicon, `x64` for Intel) | Drag CSC to Applications and open it. When macOS blocks it, go to System Settings, Privacy & Security, and press **Open Anyway**. |
| Windows | `.exe` | On "Windows protected your PC", press **More info**, then **Run anyway**. |
| Debian, Ubuntu | `.deb` | `sudo apt install ./CSC-*.deb`, then run `csc` or open it from the menu. |
| Other Linux | `.AppImage` | `chmod +x CSC-*.AppImage`, then run it. |

On Ubuntu use the `.deb`. Ubuntu 24.04 and newer block the sandbox inside an AppImage, and
the AppImage launcher then starts the app **without** it.

On Linux, saving passwords needs a keyring (GNOME Keyring or KWallet). Without one CSC keeps
them only until it closes.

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
| `npm run test:smoke` | Builds, launches the app and opens every screen. On a Linux machine without a display: `xvfb-run -a npm run test:smoke`. Set `CSC_APP` to an installed executable and run `node test/smoke/smoke.mjs` to test a packaged build |
| `npm run dist` | Installers for the current system, in `dist/` |

## Layout

```
src/main       Electron main process: window, IPC, stores, SSH, one folder per feature
src/preload    exposes window.csc, nothing else
src/shared     channel names and error codes
src/renderer   React: app shell, shared components (ui/), one folder per screen
landing        the website: static files, no build step, not part of the app or its installers
```

### Adding a feature operation

1. List `<feature>:<operation>` in `src/shared/channels/<feature>.js`.
2. Handle it in `src/main/features/<feature>/index.js` with `ipc.handle(...)`.
3. Call it from the screen with `call('<feature>:<operation>', { serverId })`.

Unlisted channels are refused. Throw `CscError` to show a message to the person; other
errors are logged and replaced by a general message.

## Projects and deploys

The Projects tab keeps projects and their deploy history on this computer
(`projects.json`); database passwords go to the encrypted secrets file. **Add from PM2** lists the projects PM2 runs, and **Choose from server** lists all the
projects that are already there, found from PM2, the listening ports, Nginx, Docker Compose
and the folders, with each one's port and domain where they can be found. Looking changes
nothing on the server, and of a `.env` file only the `PORT` number is read. A server that
has vps-pilot's `~/.vps-pilot.json` can also be imported from there. A deploy runs, in order:
database backup, `git pull --ff-only`, install, Prisma generate and `migrate deploy`,
build, `pm2 restart`, `nginx -t` and reload. It stops at the first failure.
Before the first step it checks that the tools and the PM2 process are there. In a monorepo
the install runs at the top of the workspace with its own package manager, and a failed
build puts the previous `.next` or `dist` folder back.

The Nginx tab works with `sites-available` and `sites-enabled` (Debian and Ubuntu). A change
that fails `nginx -t` is undone.

## Landing page

`landing/` is the website. Open `landing/index.html` in a browser to see it, and copy the
folder to any web server to publish it. On a new release, change the version, file names and
sizes near `const base=` in `index.html`, and the version under the main title.
