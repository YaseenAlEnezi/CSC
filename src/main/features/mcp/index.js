// IPC operations of AI access, and the answers to what AI apps ask through the bridge.
import { CscError } from '../../../shared/errors.js'
import { TOOLS } from '../../../shared/mcp/tools.js'
import { createAccess } from './access.js'
import { addToDesktop, claudeCodeCommand, KINDS, otherSettings, unusable } from './clients.js'
import { createConnector } from './connect.js'
import { guarded } from './guard.js'
import { format } from './output.js'
import { createReads } from './reads.js'
import { createSocket } from './socket.js'

const NO_SERVER = 'There is no server with that id, or AI access to it is off. Call list_servers.'
const OFF = 'AI access is turned off in CSC. Ask the person to turn it on under AI access.'
const UNKNOWN = 'CSC does not know this app any more. Ask the person to add it again under AI access.'

const failed = (text) => ({ error: true, text })

export function register({ ipc, stores, ssh, ui, host, deadlineMs }) {
  const access = createAccess({ stores })
  const call = guarded(ipc)
  const connector = createConnector({ ipc, ssh, ui, stores, deadlineMs })
  const reads = createReads({ call, ssh })
  let status = 'off'
  let socket = null
  const changed = () => ipc.emit('mcp:changed', {})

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

  async function note(app, tool, args, result) {
    const server = args.server_id ? await stores.servers.getServer(args.server_id) : null
    const target = [args.kind, args.source, args.name].filter(Boolean).join(' ').slice(0, 200)
    await stores.mcpLog.add({
      time: new Date().toISOString(),
      app: app.name,
      server: server?.name ?? '',
      tool,
      target,
      result,
    })
    changed()
  }

  async function answer(app, tool, args) {
    if (tool === 'list_servers') return format(await listServers(), async (text) => text)
    const serverId = args.server_id
    const level = await access.level(serverId)
    if (level === 'off' || !(await stores.servers.getServer(serverId))) throw new CscError('INVALID_INPUT', NO_SERVER)
    const result = await connector.reach(serverId, async () => {
      // Turned off while CSC was connecting.
      if ((await access.level(serverId)) === 'off') throw new CscError('INVALID_INPUT', NO_SERVER)
      return reads[tool](serverId, args)
    })
    return format(result, (text) => ssh.redact(serverId, text))
  }

  /** One request from the bridge. */
  async function handle(message) {
    const app = await access.appOf(message.token)
    if (!app) return failed(UNKNOWN)
    if (!(await access.read()).enabled) return failed(OFF)
    const tool = Object.hasOwn(TOOLS, message.tool) ? TOOLS[message.tool] : null
    if (!tool) return failed('CSC has no such tool. Restart this AI app after updating CSC.')
    const parsed = tool.input.safeParse(message.args ?? {})
    if (!parsed.success) return failed(`Bad arguments: ${parsed.error.issues.map((issue) => issue.message).join(', ')}`)
    const args = parsed.data
    try {
      const text = await answer(app, message.tool, args)
      await note(app, message.tool, args, 'ok')
      return { text }
    } catch (error) {
      await note(app, message.tool, args, 'failed')
      if (!(error instanceof CscError)) {
        console.error(`[mcp] ${message.tool}:`, error)
        return failed('Something went wrong in CSC. See its log.')
      }
      // Error text can quote the server, so it is cleaned like any output.
      const clean = args.server_id ? (text) => ssh.redact(args.server_id, text) : async (text) => text
      return failed(await format({ output: undefined, data: { error: error.message }, fromServer: false }, clean))
    }
  }

  async function open() {
    socket ??= createSocket({ directory: host.directory, platform: host.platform, handle })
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
      calls: (await stores.mcpLog.list()).slice(0, 100),
    }
  }

  ipc.handle('mcp:state', state)

  ipc.handle('mcp:set-enabled', async ({ enabled } = {}) => {
    await access.setEnabled(enabled)
    await (enabled ? open() : shut())
    changed()
  })

  ipc.handle('mcp:set-access', async ({ serverId, level } = {}) => {
    await access.setLevel(serverId, level)
    changed()
  })

  // The token is in the answer and nowhere else: CSC keeps only its hash.
  ipc.handle('mcp:add-app', async ({ kind, name } = {}) => {
    if (!Object.hasOwn(KINDS, kind)) throw new CscError('INVALID_INPUT', 'Unknown kind of app.')
    const blocked = unusable(host)
    if (blocked) throw new CscError('INVALID_INPUT', blocked)
    const label = (typeof name === 'string' && name.trim().slice(0, 40)) || KINDS[kind]
    const desktop = kind === 'claude-desktop'
    const { app, token } = await access.addApp({ name: label, kind, replace: desktop })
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
    changed()
  })

  ipc.handle('mcp:pending', () => [])
  ipc.handle('mcp:answer', () => {})
  ipc.handle('mcp:run', () => null)
  ipc.handle('mcp:cancel-run', () => {})

  return {
    handle,
    async start() {
      if ((await access.read()).enabled) await open()
    },
    close: shut,
    get status() {
      return status
    },
  }
}
