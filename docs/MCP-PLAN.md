# Let AI use CSC: plan for an MCP server

## Summary

- **What:** CSC gets an MCP server, so Claude Code, Claude Desktop, Cursor and other AI apps on the same computer can see the chosen servers, read logs, deploy projects and run commands.
- **Where:** it runs inside CSC on your computer. Nothing is installed on a server and no port is opened. CSC must be open.
- **Safety:** it is off until you turn it on, and each server is chosen separately. The AI never receives saved passwords or keys. Anything that changes a server waits for your approval in the CSC window.
- **Limit:** AI that runs in the cloud (claude.ai in a browser, phone apps, Claude cloud sessions) cannot reach it. That would need a door from the internet to your servers, which this plan leaves out on purpose.
- **Work:** four pieces, M1 to M4, in order.

The rest is written for the implementer. The rules in [PLAN.md](PLAN.md) (JavaScript only, quoting, tests, no secrets in output) still apply, except that this work is committed straight to `main`, as yaseen asked for CSC.

## How an AI connects

```
AI app  --stdio (MCP)-->  bridge  --local socket-->  CSC main process  --SSH-->  server
                          (CSC's own program,        (checks access, asks the
                           started by the AI app)     person, runs the work)
```

- **Transport: stdio.** Claude Desktop starts local MCP servers as programs, and the other apps support that too. A localhost HTTP server would add an open port that any web page could try to reach.
- **Bridge:** `src/mcp/bridge.js`, built into one file, `out/main/bridge.js`. The AI app starts CSC's own executable with `ELECTRON_RUN_AS_NODE=1` and that file, so the person needs no Node.js.
- **The bridge is the MCP server; CSC is not.** It answers `initialize` and `tools/list` by itself and forwards each `tools/call`. So an AI app can start before CSC, and survives CSC restarting or updating. When CSC is closed or MCP is off, a call returns `isError` with "Open CSC and turn on AI access, then try again." The bridge never launches CSC.
- **Socket:** `mcp.sock` in the user data folder (mode 0600) on macOS and Linux, a named pipe with a random name on Windows. The bridge gets the data folder in `CSC_USER_DATA` and reads the address from `mcp-address.json` there. One JSON message per line, at most 1 MB, with a `version` number that CSC checks.
- **Token:** each connected app gets its own random token, passed in `CSC_MCP_TOKEN`. CSC stores only its SHA-256 hash, shows the app's name in approvals, and can remove one app without the others. It does not stop a malicious program already running as the same user, which could read the token. The approval step is what limits that.
- **Two copies of CSC:** if the socket answers, the second copy leaves it alone and says that AI access is served by the other one. A socket file that does not answer is replaced.
- **SDK:** `@modelcontextprotocol/server` 2.5.0 with `zod` 4, both as devDependencies, because they are bundled into the bridge.

Add the entry to `electron.vite.config.mjs`:

```js
main: { build: { rollupOptions: { input: { index: 'src/main/index.js', bridge: 'src/mcp/bridge.js' } } } },
```

### Setting up an app

A new **AI access** item in the sidebar, under Home, has the on/off switch, the servers, the connected apps and the activity.

| App | How |
|---|---|
| Claude Code | CSC shows a command to copy: `claude mcp add csc --scope user -e ELECTRON_RUN_AS_NODE=1 -e CSC_USER_DATA=... -e CSC_MCP_TOKEN=... -- <CSC program> <bridge.js>` |
| Claude Desktop | **Add** button. Merges a `csc` entry into `claude_desktop_config.json`, keeps every other entry, saves a backup first, and refuses a file it cannot parse. Then says to restart Claude Desktop. |
| Cursor and others | The same settings as JSON to copy |

Refuse to give a setup when the path would stop working, and say why: a Mac copy running from `/AppTranslocation/` (move CSC to Applications; see `appBundle` in `update/install.js`) and an AppImage (use the `.deb`), because its path changes on every start.

## Access

Per server, stored in `mcp.json`, never in `servers.json`:

| Level | The AI can |
|---|---|
| Off (default, also for new servers) | Nothing. The server is not listed. |
| Read | See state, projects, processes, logs, sites |
| Read and act | Also ask to deploy, restart and run commands |

Access is checked in the main process on every call and again right before the work starts.

## Tools

Every tool except `list_servers`, `get_run` and `cancel_run` takes `server_id`. Inputs have a strict zod schema in `src/shared/mcp/tools.js`. The bridge publishes it and CSC checks it again.

**Read, no approval**

| Tool | Returns | Reuses |
|---|---|---|
| `list_servers` | id, name, group, connected or not, access level. No address, username or key path. | `stores.servers.list` |
| `get_overview` | CPU, memory, disk, uptime | `overview:read` |
| `list_projects` | Saved projects, last deploy, whether one is running | `projects:list` |
| `discover_projects` | Projects found on the server that are not saved | `projects:discover` |
| `list_processes` | `kind`: pm2, docker or service | `pm2:list`, `docker:list`, `services:list` |
| `list_sites` | Nginx sites and whether they are on | `nginx:list` |
| `list_actions` | Quick Actions with their commands | `actions:list` |
| `read_logs` | Last 1 to 500 lines of a PM2 process, container, service, or the Nginx logs | new snapshot scripts |
| `get_run` | State and recent output of a run | run registry |

**Act, needs approval**

| Tool | Does | Reuses |
|---|---|---|
| `deploy_project` | Deploys a saved project with CSC's normal steps. `stash_local_changes` is optional. | `projects:deploy` |
| `control_process` | start, stop or restart one PM2 process, container or service. No removing. | `pm2:action`, `docker:action`, `services:action` |
| `run_action` | Runs a saved Quick Action | `actions:run` |
| `save_project` | Saves a new project in CSC. Cannot set a database password or change an existing project. | `projects:save` |
| `create_site` | Creates a new Nginx site, proxy or static, from CSC's templates | `nginx:template`, `nginx:write` |
| `run_command` | Runs a shell command, optionally with sudo | `ssh.exec` / `ssh.stream` |

`cancel_run` needs no approval, but only works on runs of the same app.

There is no tool to read or write a file, add or edit a server, or reveal a password. A file tool would hand over `.env` files without anyone noticing. `run_command` covers those needs where the person sees the exact command first. That, with `save_project`, `create_site` and `deploy_project`, is also how an AI sets up a new project from nothing (clone, first `pm2 start`).

Set `readOnlyHint` and `destructiveHint` correctly on each tool. They are hints for the AI app and never replace CSC's own checks.

## Approvals

1. An acting tool creates a **run** in state `waiting_for_approval`.
2. CSC opens a dialog: which app, which server, and exactly what will happen. For a deploy that is the project, folder, branch and steps; for a Quick Action its commands; for `run_command` the whole command, with sudo marked in the danger colour.
3. If CSC is in the background, a system notification and a dock or taskbar signal call for attention. On macOS with the window closed, open it. The window asks for waiting approvals when it loads, not only through events.
4. The person picks **Deny** (focused), **Allow once**, or **Allow until CSC closes**. No answer in 5 minutes means expired.

**Allow until CSC closes** is offered for `deploy_project`, `control_process` and `run_action` only, and covers that app, server, tool and target (for `control_process`, also that operation). It is never offered for `run_command`, `save_project`, `create_site` or a deploy that stashes changes. A deploy runs whatever is on the branch, so allowing it repeatedly trusts the code in that repository.

Details that matter:

- What runs is what was shown. Keep a copy of the project, action or command at the moment of asking, and refuse if the saved one differs when it starts.
- Show control, invisible and right-to-left characters in commands as visible escapes. Never shorten a command; make it scroll.
- Approvals are answered only over the trusted window's IPC. Neither the socket nor MCP elicitation can answer one, since the AI app would then control the answer.
- The same app repeating the same request while one waits gets the existing run, not a second dialog. At most 5 wait at once.
- Turning access off, lowering a server's level or removing an app cancels its waiting approvals and its "until CSC closes" permissions. A deploy already running finishes, because stopping in the middle of a migration is worse. The person can cancel it from the activity list.

## Long work

Some AI apps end a tool call after about 60 seconds, whatever the server asks. So every call answers within **45 seconds**:

- An acting tool waits up to 45 seconds, then returns the run as it is: `waiting_for_approval`, `running`, `success`, `failed`, `denied`, `expired` or `cancelled`, with the last output and a line that says to call `get_run`.
- `get_run` takes `wait_seconds` (0 to 45) and answers early when the state changes.
- Closing the AI app cancels its waiting approvals. A run that has started continues.
- CSC keeps the last 50 runs in memory, each with its last 64 KB of output. A tool result holds at most 24 KB and says when it was cut. `run_command` stops after 10 minutes.

## Keeping secrets away from the AI

- **By design:** the MCP code gets a short list of allowed channels, not the whole IPC. `servers:reveal-password`, `servers:*`, `files:*`, `terminal:*`, `termius:*` and `prompt:answer` are not on it, and a test asserts that.
- **Passwords are typed only in CSC.** A read or approved action connects the server when needed. If that asks for a password, key passphrase, host key or sudo, the existing dialog appears and the AI only gets "CSC is waiting for the person to answer a question about this server."
- **Picked fields:** each tool returns named fields, never a whole stored object. `backup` in a project becomes true or false.
- **Output is cleaned** before it leaves the main process. `ssh.redact(serverId, text)` replaces that server's saved password, passphrase, sudo password and its projects' database passwords. A second pass covers private key blocks, passwords inside URLs, and values of names such as `PASSWORD`, `SECRET`, `TOKEN` and `API_KEY`. Clean the joined output, not each chunk, so a secret split across two chunks is still caught.
- **What this cannot promise:** a log or command can print a secret in a form nobody expects, and that text goes to the AI's provider. Say so on the AI access screen and in the `run_command` approval.
- **Logs are untrusted.** A visitor can write instructions for an AI into an Nginx log by requesting a URL. Wrap output in a note that it is data, and rely on approvals for the rest.

## Changes to existing code

| File | Change |
|---|---|
| `src/main/ipc.js` | Keep registered handlers in a map. Add `call(channel, payload)` and `on(channel, listener)` for the main process. `call` throws the `CscError` itself. The window's sender check stays as it is. |
| `src/main/ssh/index.js` | Add `state(serverId)` and `redact(serverId, text)` |
| `logs`, `pm2`, `docker` commands | Add snapshot versions without follow (`--nostream`, no `-f`). Arbitrary file paths stay out: with sudo they could read anything. |
| `src/main/index.js` | Start and stop the socket; let an approval open the window |
| `src/main/store/index.js` | Add `mcp.json` (switch, access, apps with token hashes) and `mcp-log.json` (last 500 calls: time, app, server, tool, target, result, no output) |
| `Shell.jsx`, `navigation.jsx` | The AI access item, and an `ApprovalHost` next to `PromptHost` |
| Projects screen | Refresh when a deploy started by an AI ends. `useDeploy` ignores runs it did not start, so their output shows under AI access. |

New: `src/main/features/mcp/` (`index.js`, `socket.js`, `access.js`, `approvals.js`, `runs.js`, `tools.js`, `redact.js`, `clients.js`), `src/mcp/bridge.js`, `src/shared/mcp/tools.js`, `src/shared/channels/mcp.js`, `src/renderer/features/mcp/`.

Reusing the existing handlers through `call` keeps one implementation of validation, sudo, deploy locking and history. A project that a person is already deploying is refused for the AI, and the other way round.

## Pieces of work

One thread, in this order, one commit or more per piece. Each leaves `main` working.

**M1. Connect and read.** Bridge, socket, tokens, access levels, read tools, redaction, the AI access screen with app setup.
*Done when:* a real MCP client over stdio lists tools with CSC closed, and reads projects and logs from the test sshd with CSC open. A server that is Off looks the same as one that does not exist. A planted password never appears in any tool result.

**M2. Approve and deploy.** Runs, approvals, `deploy_project`, `control_process`, `run_action`, `get_run`, `cancel_run`, activity list and log.
*Done when:* an MCP client deploys a test project after a click in the real window. Tests cover deny, expiry, a repeated request, a project edited while waiting, access removed while waiting, and the AI app closing.

**M3. Set up new projects.** `run_command`, `save_project`, `create_site`.
*Done when:* an MCP client takes a repository to a running site on the test server using only these tools, with each approval showing exactly what runs.

**M4. Package and document.** Extend the smoke test to start the bridge from the packaged app. Add a README section with setup, what the AI sees and what it cannot do.
*Done when:* the packaged Linux app passes, and the README lists what was not tested on macOS and Windows.

Ship after M2 if that is wanted sooner; it already covers deploying.

## Checked, and not checked

Tried on 2026-12-26 in a throwaway copy of CSC on Linux:

- electron-vite builds the bridge next to `index.js` (about 950 KB, with the SDK bundled).
- The packaged Linux program runs it from inside `app.asar` with `ELECTRON_RUN_AS_NODE=1`. It answered `initialize`, `tools/list` and `tools/call` within 0.3 seconds, for clients on protocol `2025-11-25` and `2025-06-18`.
- A tool call reached a separate process through a Unix socket, and gave the "CSC is closed" answer without one.
- `claude mcp add` (2.1.358) accepts the command above, including a data folder with a space.

Not tried: macOS, Windows (named pipe, and stdio of a windowed program), a full session in Claude Code, Claude Desktop or Cursor. yaseen's Mac is the first real test, so do it right after M1.

Sources: [MCP TypeScript SDK](https://ts.sdk.modelcontextprotocol.io/v2/), [Claude Code MCP](https://code.claude.com/docs/en/mcp), [Claude connectors](https://support.claude.com/en/articles/11175166-about-custom-connectors-remote-mcp), [60 second limit reports](https://claudeissues.com/issue/63379-bug-desktop-app-cancels-stdio-mcp-tool-calls-at-60s-and-ignores-mcp-tool-timeout).

## Defaults the person can change

| Choice | Default in this plan |
|---|---|
| Deploys | Ask in CSC, with "Allow until CSC closes" |
| `run_command` | Available, asks every time |
| New servers | Off for AI |
| CSC closed | The AI is told to ask for it to be opened |
| Cloud AI | Not supported |
