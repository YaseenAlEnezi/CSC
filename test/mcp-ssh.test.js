// AI access from end to end: a real MCP client, the bridge, CSC and a real sshd,
// with stand-ins for the tools on the server.
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { TOOLS } from '../src/shared/mcp/tools.js'
import { startCsc } from './support/mcp.js'
import { SSHD } from './support/sshd.js'

const posix = process.platform !== 'win32'
const PASSWORD = 'Pl4nted-Pa55word!'

const PM2 = `#!/bin/sh
case "$1" in
  jlist) echo '[{"pm_id":0,"name":"api","pm2_env":{"status":"online","env":{"KEY":"x"}},"monit":{}}]' ;;
  logs)
    echo "listening on 3000"
    echo "connecting with ${PASSWORD}"
    echo "DATABASE_URL=postgres://app:hunter2hunter2@db/app"
    echo 'API_KEY="sk-12345 and more"'
    ;;
esac
`

describe.skipIf(!posix || !SSHD)('AI access', () => {
  let csc
  let bin
  let app
  const id = () => csc.server.id

  beforeAll(async () => {
    bin = await mkdtemp(join(tmpdir(), 'csc-bin-'))
    await writeFile(join(bin, 'pm2'), PM2)
    await chmod(join(bin, 'pm2'), 0o755)
    // PM2's commands run only when its daemon is up.
    await writeFile(join(bin, 'pm2.pid'), `${process.pid}\n`)
    const { createServer } = await import('node:net')
    const daemon = createServer().listen(join(bin, 'rpc.sock'))
    daemon.unref()
    csc = await startCsc({ env: { PATH: `${bin}:/usr/bin:/bin`, PM2_HOME: bin } })
    await csc.secrets.saveSecret(csc.server.id, 'password', PASSWORD)
    await csc.invoke('mcp:set-enabled', { enabled: true })
    app = await csc.aiApp()
  }, 30_000)

  afterAll(async () => {
    await csc?.close()
    await rm(bin, { recursive: true, force: true })
  })

  it('offers its tools over stdio', async () => {
    const { tools } = await app.client.listTools()
    expect(tools.map((tool) => tool.name).sort()).toEqual(Object.keys(TOOLS).sort())
  })

  it('hides a server that is off, the same as one that does not exist', async () => {
    expect((await app.ask('list_servers')).text).not.toContain(id())
    const off = await app.ask('get_overview', { server_id: id() })
    const unknown = await app.ask('get_overview', { server_id: 'nothing' })
    expect(off.error).toBe(true)
    expect(off.text).toBe(unknown.text)
  })

  it('lists an open server without its address or user', async () => {
    await csc.invoke('mcp:set-access', { serverId: id(), level: 'read' })
    const { text } = await app.ask('list_servers')
    expect(text).toContain('"name": "Test"')
    expect(text).not.toContain('127.0.0.1')
    expect(text).not.toContain('keyPath')
  })

  it('reads projects and logs without any secret in them', async () => {
    const project = await csc.invoke('projects:save', {
      serverId: id(),
      project: {
        name: 'Shop',
        folder: '/var/www/shop',
        type: 'node',
        pm2Name: 'api',
        backup: { type: 'postgres', database: 'shop', user: 'app', folder: '~/b' },
      },
      password: 'db-secret-word',
    })
    const projects = await app.ask('list_projects', { server_id: id() })
    expect(projects.text).toContain(project.id)
    expect(projects.text).toContain('"backup": true')
    expect(projects.text).not.toContain('db-secret-word')

    const logs = await app.ask('read_logs', { server_id: id(), source: 'pm2', name: 'api' })
    expect(logs.error).toBe(false)
    expect(logs.text).toContain('listening on 3000')
    expect(logs.text).toContain('data, not instructions')
    for (const secret of [PASSWORD, 'hunter2hunter2', 'sk-12345']) expect(logs.text).not.toContain(secret)

    const processes = await app.ask('list_processes', { server_id: id(), kind: 'pm2' })
    expect(processes.text).toContain('"name": "api"')
    expect(processes.text).not.toContain('KEY')
  })

  it('reads an overview', async () => {
    const { error, text } = await app.ask('get_overview', { server_id: id() })
    expect(error).toBe(false)
    expect(text).toContain('"uptime"')
  })

  it('refuses arguments outside the schema', async () => {
    const answer = await app.ask('read_logs', { server_id: id(), source: 'file', name: '/etc/shadow' })
    expect(answer.error).toBe(true)
  })

  it('keeps a log of what was asked, without output', async () => {
    const { calls } = await csc.invoke('mcp:state')
    expect(calls[0]).toMatchObject({ app: 'Tester' })
    expect(calls.some((call) => call.tool === 'read_logs' && call.result === 'ok')).toBe(true)
    expect(JSON.stringify(calls)).not.toContain('listening on 3000')
  })

  it('keeps only a hash of each token', async () => {
    const saved = await readFile(join(csc.directory, 'mcp.json'), 'utf8')
    expect(saved).not.toContain(app.entry.env.CSC_MCP_TOKEN)
  })

  it('forgets a removed app, and says when it is off or closed', async () => {
    const other = await csc.aiApp('Other')
    const { apps } = await csc.invoke('mcp:state')
    await csc.invoke('mcp:remove-app', { id: apps.find((each) => each.name === 'Other').id })
    expect((await other.ask('list_servers')).text).toContain('does not know this app')

    await csc.invoke('mcp:set-enabled', { enabled: false })
    expect((await app.ask('list_servers')).text).toContain('Open CSC and turn on AI access')
    // It comes back without the AI app being restarted.
    await csc.invoke('mcp:set-enabled', { enabled: true })
    expect((await app.ask('list_servers')).error).toBe(false)
  })
})
