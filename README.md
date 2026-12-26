# CSC (Central Server Control)

A desktop app to manage your Linux servers over SSH from one place. All data stays on
your computer, and nothing is installed on the servers.

It saves your servers, connects to them and has screens for the overview, projects, quick actions (saved commands
you run with one click),
services, Docker, PM2, Nginx, files, logs and a terminal. AI apps on your computer can use it too
([AI access](#ai-access)). The plan it was built from is in
[docs/PLAN.md](docs/PLAN.md).

## Install

Download the files from the [latest release](https://github.com/YaseenAlEnezi/CSC/releases/latest).

The builds are not signed with a paid certificate, so macOS and Windows warn on first open.

| System | File | First open |
|---|---|---|
| macOS | `.zip` (`arm64` for Apple Silicon, `x64` for Intel) | Unzip, move CSC to Applications, then run `xattr -dr com.apple.quarantine /Applications/CSC.app` once. |
| Windows | `.zip` (unzip and run `CSC.exe`) | On "Windows protected your PC", press **More info**, then **Run anyway**. |
| Debian, Ubuntu | `.deb` | `sudo apt install ./CSC-*.deb`, then run `csc` or open it from the menu. |
| Other Linux | `.AppImage` | `chmod +x CSC-*.AppImage`, then run it. |

On Ubuntu use the `.deb`. Ubuntu 24.04 and newer block the sandbox inside an AppImage, and
the AppImage launcher then starts the app **without** it.

On Linux, saving passwords needs a keyring (GNOME Keyring or KWallet). Without one CSC keeps
them only until it closes.

## Publish a new version

From your Mac, on an up-to-date `main`:

```sh
npm run release              # 0.1.0 -> 0.1.1
npm run release -- minor     # 0.1.0 -> 0.2.0
npm run release -- --dry-run # build only
```

It raises the version, checks that the app starts, builds the files for macOS, Windows and
Linux, commits and pushes the version, and publishes the GitHub release. It needs the GitHub
CLI once (`brew install gh`, then `gh auth login`). If an upload is cut off, run it again and
it continues. At the end it also updates the [landing page](#landing-page), if its server is
set up.

### Updates

An installed copy looks for a new release when it opens and every six hours. On macOS,
**Update** downloads it, checks it and restarts into it. Where that cannot work (Windows, Linux,
or a Mac copy outside Applications), the app says why and offers the download page. Versions 0.1.0 and 0.1.1 cannot do this, so install the next one by hand.

The first release creates `~/.csc-release-key.pem` and puts its public half in the app. Macs
install only what is signed with it, so **keep a copy of that file**: without it, everyone has
to install the next version by hand.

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
landing        the website: its own small React project, not part of the app or its installers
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

## AI access

Claude Code, Claude Desktop, Cursor and other AI apps **on the same computer** can use CSC
through MCP. It is off until you turn it on under **AI access** in the sidebar, and CSC must
be open.

1. Turn it on.
2. Choose what AI may do with each server: **Off** (the default), **Read**, or **Read and act**.
3. Press **Add** for your app. For Claude Code, run the copied command once. Claude Desktop is
   set up for you (restart it). For Cursor and others, paste the settings.

| With | The AI can |
|---|---|
| Read | See the server's state, saved projects, processes, containers, services, sites, Quick Actions and the last lines of logs |
| Read and act | Also ask to deploy, start, stop or restart, run a Quick Action, save a project, create an Nginx site and run a command |

Every change waits for you in the CSC window, which shows exactly what will run. For deploys,
process controls and Quick Actions you can allow the same thing until CSC closes. Commands, new
projects and new sites are asked about every time. A question nobody answers expires after
5 minutes.

The AI never receives saved passwords or keys, and there is no tool to read files or to add or
edit servers. Output is cleaned of the secrets CSC knows and of common secret patterns, but a
log or command can print one in a form nobody expects, and what the AI reads goes to the
company that runs it.

Cloud AI (claude.ai in a browser, phone apps, cloud sessions) cannot reach CSC: that would
need a door from the internet to your servers. On Linux use the `.deb`, not the AppImage,
whose path changes on every start. On macOS, move CSC to Applications first.

Checked on Linux, with the source and the packaged app. Not yet tried on macOS or Windows, or
with Claude Desktop or Cursor themselves.

## Landing page

`landing/` is the website, in React with Vite. It has its own packages, so run these inside it:

```sh
cd landing
npm install
npm run dev     # work on it
npm run build   # makes landing/dist
```

To publish it, set your server up once. This asks for the server's password one time, unless
you already sign in with a key:

```sh
npm run site -- setup root@SERVER   # the page is in /var/www/csc
```

From then on every `npm run release` updates the page too, and `npm run site` updates it
without a release. The server's address stays in `~/.csc-site.json` on your computer. Only that
folder changes, and only if it already holds this page. If you had no key, setup makes
`~/.ssh/csc_site_ed25519`, which can sign in as that user without a password, so keep it private.

The version and the download links need no publishing: the page reads the latest release from
GitHub.
