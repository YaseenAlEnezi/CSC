// CSC without Electron, with AI access on, and real MCP clients talking to it
// through the bridge, over stdio.
import { userInfo } from 'node:os'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { registerFeatures } from '../../src/main/features/index.js'
import { createIpc } from '../../src/main/ipc.js'
import { createSsh } from '../../src/main/ssh/index.js'
import { createStores } from '../../src/main/store/index.js'
import { memorySecrets } from './client.js'
import { makeKey, startSshd } from './sshd.js'

const bridge = fileURLToPath(new URL('../../src/mcp/bridge.js', import.meta.url))

export async function startCsc({ env, deadlineMs, nginxRoot } = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'csc-mcp-'))
  const key = makeKey(join(directory, 'key'))
  const sshd = await startSshd({ authorized: [key], env })
  const secrets = memorySecrets()
  const stores = { ...createStores(directory), secrets }
  const handlers = new Map()
  const events = []
  const attention = []
  const ipc = createIpc({
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    isTrustedSender: () => true,
    send: (channel, payload) => events.push({ channel, ...payload }),
  })
  const ssh = createSsh({ stores, emit: ipc.emit, agent: null, home: directory })
  const host = {
    directory,
    command: process.execPath,
    script: bridge,
    appData: join(directory, 'appdata'),
    home: directory,
    platform: process.platform,
    version: '0.0.0',
  }
  const ui = { ensureWindow: async () => {}, attention: (title, body) => attention.push(body) }
  // Nginx's folder is moved aside, and no test needs sudo.
  const nginx = nginxRoot ? { root: nginxRoot, sudo: false } : {}
  const { mcp } = registerFeatures({ ipc, stores, ssh, ui, host, deadlineMs, ...nginx })

  /** As the window calls it. */
  const invoke = async (channel, payload) => {
    const result = await handlers.get(channel)({}, payload)
    if (!result.ok) throw Object.assign(new Error(result.error.message), { code: result.error.code })
    return result.data
  }

  const server = await stores.servers.save({
    name: 'Test',
    host: '127.0.0.1',
    port: sshd.port,
    username: userInfo().username,
    auth: 'key',
    keyPath: key,
  })
  const stopPrompts = ipc.on('prompt:request', (prompt) => {
    if (!prompt.closed && prompt.kind === 'hostkey') ssh.answerPrompt({ id: prompt.id, values: [] })
  })
  await ssh.connect(server.id)
  stopPrompts()

  const clients = []
  /** An AI app, added the way the window adds one. */
  async function aiApp(name = 'Tester') {
    const added = await invoke('mcp:add-app', { kind: 'other', name })
    const entry = JSON.parse(added.text).mcpServers.csc
    const client = new Client({ name: 'csc-test', version: '1.0.0' })
    await client.connect(new StdioClientTransport({ command: entry.command, args: entry.args, env: entry.env }))
    clients.push(client)
    const ask = async (tool, args = {}) => {
      const result = await client.callTool({ name: tool, arguments: args })
      return { error: Boolean(result.isError), text: result.content[0].text }
    }
    return { client, ask, entry }
  }

  return {
    directory,
    stores,
    ssh,
    ipc,
    invoke,
    server,
    secrets,
    events,
    attention,
    mcp,
    aiApp,
    async close() {
      await Promise.all(clients.map((client) => client.close()))
      await mcp.close()
      await ssh.disconnectAll()
      await sshd.stop()
      await rm(directory, { recursive: true, force: true })
    },
  }
}
