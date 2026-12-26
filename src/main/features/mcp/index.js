// IPC operations of AI access, and the answers to what AI apps ask through the bridge.
import { stripVTControlCharacters } from 'node:util'
import { CscError } from '../../../shared/errors.js'
import { TOOLS } from '../../../shared/mcp/tools.js'
import { createAccess } from './access.js'
import { createActs } from './acts.js'
import { addToDesktop, claudeCodeCommand, KINDS, otherSettings, unusable } from './clients.js'
import { createConnector, WAITING } from './connect.js'
import { guarded } from './guard.js'
import { format } from './output.js'
import { createReads } from './reads.js'
import { scrub } from './redact.js'
import { createRuns, FINAL } from './runs.js'
import { createSocket } from './socket.js'

const NO_SERVER = 'There is no server with that id, or AI access to it is off. Call list_servers.'
const OFF = 'AI access is turned off in CSC. Ask the person to turn it on under AI access.'
const UNKNOWN = 'CSC does not know this app any more. Ask the person to add it again under AI access.'

const NO_RUN = 'There is no run with that id for this app. CSC forgets runs when it closes.'
const READ_ONLY = 'This server is open to AI for reading only. The person can change that under AI access in CSC.'

const failed = (text) => ({ error: true, text })
const HINTS = {
  waiting_for_approval: 'Ask the person to approve it in the CSC window, then call get_run.',
  running: 'Still running. Call get_run with wait_seconds.',
}

export function register({ ipc, stores, ssh, ui, host, deadlineMs = 45_000, expiryMs }) {
  const access = createAccess({ stores })
  const call = guarded(ipc)
  const connector = createConnector({ ipc, ssh, ui, stores, deadlineMs })
  const reads = createReads({ call, ssh })
  const acts = createActs({ call, on: ipc.on, ssh, stores, connector })
  let status = 'off'
  let socket = null
  const changed = () => ipc.emit('mcp:changed', {})

  const runs = createRuns({
    expiryMs,
    async allowed(run) {
      if ((await access.level(run.serverId)) !== 'act') return false
      const { apps } = await access.read()
      if (!apps.some((app) => app.id === run.app.id)) return false
      // The same server as when it was asked, not one edited to point elsewhere.
      return run.endpoint === endpointOf(await stores.servers.getServer(run.serverId))
    },
    onAsk(run) {
      ui.ensureWindow()
        .then(() => ui.attention('An AI is asking', `${run.app.name}: ${run.title} on ${run.serverName}`))
        .catch((error) => console.error('[mcp]', error))
    },
    onChange() {
      ipc.emit('mcp:approvals', { approvals: runs.pending() })
      changed()
    },
    onEnd(run) {
      // After the line of this run was written, which can still be on its way.
      Promise.resolve(run.logged)
        .then(() => stores.mcpLog.setResult(run.id, run.state))
        .then(changed)
        .catch((error) => console.error('[mcp] log:', error))
    },
  })

  async function listServers() {
    const { access: levels } = await access.read()
    const servers = await stores.servers.list()
    return {
      data: {
        servers: servers
          .filter((server) => ['read', 'act'].includes(levels[server.id]))
          .map((server) => ({
            id: server.id,
            name: server.name,
            group: server.group ?? '',
            connected: ssh.state(server.id) === 'connected',
            access: levels[server.id] === 'act' ? 'read and act' : 'read',
          })),
      },
      fromServer: false,
    }
  }

  const endpointOf = (server) => server && JSON.stringify([server.host, server.port, server.username])

  async function note(app, tool, args, result, { id, target } = {}) {
    const server = args.server_id ? await stores.servers.getServer(args.server_id) : null
    let what = target ?? [args.kind, args.source, args.name].filter(Boolean).join(' ')
    if (args.server_id) what = scrub((await ssh.redactor(args.server_id))(what))
    await stores.mcpLog.add({
      id,
      time: new Date().toISOString(),
      app: app.name,
      server: server?.name ?? '',
      tool,
      target: what.slice(0, 200),
      result,
    })
    changed()
  }

  /** What an AI app is told about a run. */
  async function view(run) {
    const data = {
      run_id: run.id,
      state: run.state,
      what: run.title,
      server: run.serverName,
      ...(run.message ? { message: run.message } : {}),
      ...(HINTS[run.state] ? { next: HINTS[run.state] } : {}),
      ...(!FINAL.includes(run.state) && connector.asked(run.serverId) ? { waiting: WAITING } : {}),
    }
    const started = run.state !== 'waiting_for_approval' && run.state !== 'denied'
    return format({ data, output: started ? run.output : undefined }, await ssh.redactor(run.serverId))
  }

  async function ownRun(app, id) {
    const run = runs.get(id)
    if (!run || run.app.id !== app.id || (await access.level(run.serverId)) === 'off') {
      throw new CscError('INVALID_INPUT', NO_RUN)
    }
    return run
  }

  /** Puts a change in front of the person, and waits as long as one call may. */
  async function ask(app, tool, args, connection) {
    const began = Date.now()
    const serverId = args.server_id
    const server = await stores.servers.getServer(serverId)
    const { target, key, grant, ...prepared } = await acts.prepare(tool, serverId, args)
    // The AI app may have closed while the server was read.
    if (connection.closed) throw new CscError('CANCELLED', 'The AI app closed.')
    if ((await access.level(serverId)) !== 'act') throw new CscError('INVALID_INPUT', NO_SERVER)
    const endpoint = endpointOf(server)
    const run = runs.request({
      ...prepared,
      app,
      connection: connection.id,
      serverId,
      serverName: server.name,
      endpoint,
      tool,
      target,
      key: JSON.stringify([app.id, serverId, tool, key]),
      grant: grant && JSON.stringify([app.id, serverId, endpoint, ...grant]),
    })
    if (!run.logged) {
      run.logged = note(app, tool, args, run.state, { id: run.id, target })
      await run.logged
    }
    await runs.wait(run, deadlineMs - (Date.now() - began))
    return view(run)
  }

  async function answer(app, tool, args, connection) {
    if (tool === 'list_servers') return format(await listServers())
    if (tool === 'get_run') {
      const run = await ownRun(app, args.run_id)
      await runs.wait(run, Math.min((args.wait_seconds ?? 0) * 1000, deadlineMs), { anyChange: true })
      return view(run)
    }
    if (tool === 'cancel_run') {
      const run = await ownRun(app, args.run_id)
      if (runs.cancel(run.id)) await runs.wait(run, 5000)
      return view(run)
    }
    const serverId = args.server_id
    const level = await access.level(serverId)
    if (level === 'off' || !(await stores.servers.getServer(serverId))) throw new CscError('INVALID_INPUT', NO_SERVER)
    if (acts.has(tool)) {
      if (level !== 'act') throw new CscError('PERMISSION_DENIED', READ_ONLY)
      return ask(app, tool, args, connection)
    }
    const result = await connector.reach(serverId, async () => {
      // Turned off while CSC was connecting.
      if ((await access.level(serverId)) === 'off') throw new CscError('INVALID_INPUT', NO_SERVER)
      return reads[tool](serverId, args)
    })
    return format(result, await ssh.redactor(serverId))
  }

  /** One request from the bridge. */
  async function handle(message, connection = { id: 'direct', closed: false }) {
    const app = await access.appOf(message.token)
    if (!app) return failed(UNKNOWN)
    if (!(await access.read()).enabled) return failed(OFF)
    const tool = Object.hasOwn(TOOLS, message.tool) ? TOOLS[message.tool] : null
    if (!tool) return failed('CSC has no such tool. Restart this AI app after updating CSC.')
    const parsed = tool.input.safeParse(message.args ?? {})
    if (!parsed.success) return failed(`Bad arguments: ${parsed.error.issues.map((issue) => issue.message).join(', ')}`)
    const args = parsed.data
    // Changes log themselves as runs, and following a run is not worth a line.
    const logged = !acts.has(message.tool) && message.tool !== 'get_run' && message.tool !== 'cancel_run'
    try {
      const text = await answer(app, message.tool, args, connection)
      if (logged) await note(app, message.tool, args, 'ok')
      return { text }
    } catch (error) {
      if (message.tool !== 'get_run' && message.tool !== 'cancel_run') await note(app, message.tool, args, 'failed')
      if (!(error instanceof CscError)) {
        console.error(`[mcp] ${message.tool}:`, error)
        return failed('Something went wrong in CSC. See its log.')
      }
      // Error text can quote the server, so it is cleaned like any output.
      const clean = args.server_id ? await ssh.redactor(args.server_id) : undefined
      return failed(format({ data: { error: error.message }, fromServer: false }, clean))
    }
  }

  async function open() {
    socket ??= createSocket({ directory: host.directory, platform: host.platform, handle, onClose: runs.drop })
    try {
      status = await socket.start()
    } catch (error) {
      console.error('[mcp] socket:', error)
      status = 'failed'
    }
  }

  async function shut() {
    await socket?.stop()
    status = 'off'
  }

  async function state() {
    const data = await access.read()
    return {
      enabled: data.enabled,
      status,
      blocked: unusable(host),
      access: data.access,
      apps: data.apps.map(({ id, name, kind, createdAt }) => ({ id, name, kind, createdAt })),
      runs: runs.list().map((run) => ({
        id: run.id,
        app: run.app.name,
        server: run.serverName,
        title: run.title,
        state: run.state,
        createdAt: run.createdAt,
      })),
      calls: (await stores.mcpLog.list()).slice(0, 100),
    }
  }

  ipc.handle('mcp:state', state)

  ipc.handle('mcp:set-enabled', async ({ enabled } = {}) => {
    await access.setEnabled(enabled)
    if (!enabled) runs.revoke()
    await (enabled ? open() : shut())
    changed()
  })

  ipc.handle('mcp:set-access', async ({ serverId, level } = {}) => {
    await access.setLevel(serverId, level)
    if (level !== 'act') runs.revoke({ serverId })
    changed()
  })

  // The token is in the answer and nowhere else: CSC keeps only its hash.
  ipc.handle('mcp:add-app', async ({ kind, name } = {}) => {
    if (!Object.hasOwn(KINDS, kind)) throw new CscError('INVALID_INPUT', 'Unknown kind of app.')
    const blocked = unusable(host)
    if (blocked) throw new CscError('INVALID_INPUT', blocked)
    const label = (typeof name === 'string' && name.trim().slice(0, 40)) || KINDS[kind]
    const desktop = kind === 'claude-desktop'
    const { app, token, removed } = await access.addApp({ name: label, kind, replace: desktop })
    removed.forEach((appId) => runs.revoke({ appId }))
    try {
      if (desktop) return { name: label, kind, file: await addToDesktop(host, token) }
    } catch (error) {
      await access.removeApp(app.id)
      throw error
    } finally {
      changed()
    }
    const text = kind === 'claude-code' ? claudeCodeCommand(host, token) : otherSettings(host, token)
    return { name: label, kind, text }
  })

  ipc.handle('mcp:remove-app', async ({ id } = {}) => {
    await access.removeApp(id)
    if (typeof id === 'string' && id) runs.revoke({ appId: id })
    changed()
  })

  // Questions are answered here only: from CSC's own window, never through the socket.
  ipc.handle('mcp:pending', () => runs.pending())
  ipc.handle('mcp:answer', ({ id, answer: choice } = {}) => runs.answer(id, choice))
  ipc.handle('mcp:run', ({ id } = {}) => {
    const run = runs.get(id)
    return run && { id, title: run.title, state: run.state, message: run.message, output: stripVTControlCharacters(run.output) }
  })
  ipc.handle('mcp:cancel-run', ({ id } = {}) => void runs.cancel(id))

  return {
    handle,
    async start() {
      if ((await access.read()).enabled) await open()
    },
    async close() {
      runs.close()
      await shut()
    },
    get status() {
      return status
    },
  }
}
