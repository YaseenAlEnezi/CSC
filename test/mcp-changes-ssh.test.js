// The changes an AI asks for: each one is shown to the person, and runs only if
// they allow it. A real MCP client, sshd, git and npm; stand-ins for pm2 and Nginx.
import { execFileSync } from 'node:child_process'
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { startCsc } from './support/mcp.js'
import { SSHD } from './support/sshd.js'

const posix = process.platform !== 'win32'

describe.skipIf(!posix || !SSHD)('changes by AI', () => {
  let csc
  let dir
  let app
  let daemon
  const id = () => csc.server.id
  const ran = () => readFile(join(dir, 'ran'), 'utf8').catch(() => '')
  const git = (cwd, ...args) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, stdio: 'pipe' })
  const pending = () => csc.invoke('mcp:pending')
  const question = () => vi.waitFor(async () => (await pending())[0] ?? Promise.reject(new Error('none')), { timeout: 5000 })
  const answer = async (choice) => {
    const asked = await question()
    await csc.invoke('mcp:answer', { id: asked.id, answer: choice })
    return asked
  }
  const runId = (text) => /"run_id": "([^"]+)"/.exec(text)[1]

  /** Calls a tool and answers its question. */
  async function change(tool, args, choice = 'once') {
    const reply = app.ask(tool, args)
    const asked = await answer(choice)
    return { asked, ...(await reply) }
  }

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'csc-changes-'))
    const bin = join(dir, 'bin')
    await mkdir(bin)
    await writeFile(
      join(bin, 'pm2'),
      `#!/bin/sh\necho "pm2 $*" >> ${join(dir, 'ran')}\n[ "$1" = jlist ] && cat ${join(dir, 'jlist')}\nexit 0\n`,
    )
    await chmod(join(bin, 'pm2'), 0o755)
    await writeFile(join(dir, 'jlist'), '[{"pm_id":3,"name":"api","pm2_env":{"status":"online"}}]')
    await writeFile(join(bin, 'nginx'), '#!/bin/sh\nexit 0\n')
    await writeFile(join(bin, 'systemctl'), '#!/bin/sh\nexit 0\n')
    await chmod(join(bin, 'nginx'), 0o755)
    await chmod(join(bin, 'systemctl'), 0o755)
    await mkdir(join(dir, 'nginx/sites-available'), { recursive: true })
    await mkdir(join(dir, 'nginx/sites-enabled'))
    await writeFile(join(dir, 'pm2.pid'), `${process.pid}\n`)
    daemon = createServer().listen(join(dir, 'rpc.sock'))

    const origin = join(dir, 'origin')
    await mkdir(origin)
    git(origin, 'init', '-q', '-b', 'main')
    await writeFile(join(origin, 'package.json'), JSON.stringify({ name: 's', version: '1.0.0', scripts: { build: 'echo built' } }))
    await writeFile(join(origin, '.gitignore'), 'node_modules\npackage-lock.json\n')
    git(origin, 'add', '-A')
    git(origin, 'commit', '-qm', 'first')

    csc = await startCsc({ env: { PATH: `${bin}:${process.env.PATH}`, PM2_HOME: dir }, deadlineMs: 4000, nginxRoot: join(dir, 'nginx') })
    await csc.invoke('mcp:set-enabled', { enabled: true })
    await csc.invoke('mcp:set-access', { serverId: id(), level: 'act' })
    app = await csc.aiApp()
  }, 30_000)

  afterAll(async () => {
    await csc?.close()
    daemon?.close()
    await rm(dir, { recursive: true, force: true })
  })

  it('refuses to change a server that is open for reading only', async () => {
    await csc.invoke('mcp:set-access', { serverId: id(), level: 'read' })
    const reply = await app.ask('run_command', { server_id: id(), command: 'echo no' })
    expect(reply.error).toBe(true)
    expect(reply.text).toContain('reading only')
    expect(await pending()).toEqual([])
    await csc.invoke('mcp:set-access', { serverId: id(), level: 'act' })
  })

  it('shows the whole command, and runs it only when allowed', async () => {
    const command = `echo shown > ${join(dir, 'mark')} # \u202Eevil`
    const denied = await change('run_command', { server_id: id(), command }, 'deny')
    expect(denied.asked.code.text).toBe(`echo shown > ${join(dir, 'mark')} # \\u{202E}evil`)
    expect(denied.asked.canRemember).toBe(false)
    expect(denied.text).toContain('"state": "denied"')
    await expect(readFile(join(dir, 'mark'))).rejects.toThrow()

    const allowed = await change('run_command', { server_id: id(), command: 'echo hello; echo "TOKEN=abc123456"' })
    expect(allowed.text).toContain('"state": "success"')
    expect(allowed.text).toContain('hello')
    expect(allowed.text).not.toContain('abc123456')
  })

  it('takes a repository to a saved and deployed project', async () => {
    const folder = join(dir, 'app')
    const cloned = await change('run_command', { server_id: id(), command: `git clone -q ${join(dir, 'origin')} ${folder}` })
    expect(cloned.text).toContain('"state": "success"')

    const saved = await change('save_project', {
      server_id: id(),
      name: 'Shop',
      folder,
      type: 'node',
      pm2Name: 'api',
      build: true,
    })
    expect(saved.asked.facts).toContainEqual(['Folder', folder])
    const projectId = /project_id: ([\w-]+)/.exec(saved.text)[1]

    const reply = app.ask('deploy_project', { server_id: id(), project_id: projectId })
    const asked = await answer('session')
    expect(asked.code.text).toContain('Git pull')
    let { text } = await reply
    while (text.includes('"state": "running"')) {
      ;({ text } = await app.ask('get_run', { run_id: runId(text), wait_seconds: 4 }))
    }
    expect(text).toContain('"state": "success"')
    expect(text).toContain('built')
    expect(await ran()).toContain('pm2 restart')

    // Allowed until CSC closes: no second question, until the project changes.
    const again = await app.ask('deploy_project', { server_id: id(), project_id: projectId })
    expect(again.text).not.toContain('waiting_for_approval')
    await vi.waitFor(async () => {
      expect((await app.ask('get_run', { run_id: runId(again.text) })).text).toContain('"state": "success"')
    }, { timeout: 15_000 })

    const project = (await csc.invoke('projects:list', { serverId: id() })).projects[0]
    await csc.invoke('projects:save', { serverId: id(), project: { ...project, branch: 'other' } })
    const changed = await change('deploy_project', { server_id: id(), project_id: projectId }, 'deny')
    expect(changed.asked.facts).toContainEqual(['Branch', 'other'])
  }, 60_000)

  it('creates an Nginx site with exactly what was shown', async () => {
    const args = { server_id: id(), name: 'shop.example.com', domain: 'shop.example.com', kind: 'proxy', port: 3000 }
    const made = await change('create_site', args)
    expect(made.asked.sudo).toBe(true)
    expect(made.text).toContain('"state": "success"')
    const written = await readFile(join(dir, 'nginx/sites-available/shop.example.com'), 'utf8')
    expect(written).toBe(made.asked.code.text)
    expect(written).toContain('proxy_pass http://127.0.0.1:3000')
    // It never writes over a site that is there.
    const again = await change('create_site', args)
    expect(again.text).toContain('"state": "failed"')
  })

  it('refuses a project edited while the question was open', async () => {
    const project = (await csc.invoke('projects:list', { serverId: id() })).projects[0]
    const reply = app.ask('deploy_project', { server_id: id(), project_id: project.id })
    const asked = await question()
    await csc.invoke('projects:save', { serverId: id(), project: { ...project, name: 'Renamed' } })
    await csc.invoke('mcp:answer', { id: asked.id, answer: 'once' })
    expect((await reply).text).toContain('changed since this was asked')
  })

  it('restarts a process, and runs a saved action', async () => {
    const restarted = await change('control_process', { server_id: id(), kind: 'pm2', name: 'api', operation: 'restart' })
    expect(restarted.text).toContain('"state": "success"')
    expect(await ran()).toContain('pm2 restart 3')

    // A change connects the server itself when needed.
    await csc.ssh.disconnect(id())
    const action = await csc.invoke('actions:save', { serverId: id(), action: { name: 'Hi', steps: ['echo from-action'] } })
    const done = await change('run_action', { server_id: id(), action_id: action.id })
    expect(done.asked.code.text).toBe('echo from-action')
    expect(done.text).toContain('from-action')
  })

  it('shows one question for a repeated request, and lets the app cancel it', async () => {
    const args = { server_id: id(), command: 'echo twice' }
    const first = app.ask('run_command', args)
    const second = app.ask('run_command', args)
    await question()
    expect(await pending()).toHaveLength(1)
    // No answer within the time of one call: the run is returned as it is.
    const [a, b] = await Promise.all([first, second])
    expect(a.text).toContain('waiting_for_approval')
    expect(runId(a.text)).toBe(runId(b.text))
    const cancelled = await app.ask('cancel_run', { run_id: runId(a.text) })
    expect(cancelled.text).toContain('"state": "cancelled"')
    expect(await pending()).toEqual([])
  }, 15_000)

  it('stops a command that is running', async () => {
    const reply = await change('run_command', { server_id: id(), command: 'echo started; sleep 30' })
    expect(reply.text).toContain('"state": "running"')
    const stopped = await app.ask('cancel_run', { run_id: runId(reply.text) })
    expect(stopped.text).toContain('"state": "cancelled"')
  }, 20_000)

  it('keeps one app’s runs from another', async () => {
    const mine = await change('run_command', { server_id: id(), command: 'echo mine' })
    const other = await csc.aiApp('Other')
    expect((await other.ask('get_run', { run_id: runId(mine.text) })).error).toBe(true)
    expect((await other.ask('cancel_run', { run_id: runId(mine.text) })).error).toBe(true)
  })

  it('drops the question when access is removed or the AI app closes', async () => {
    const reply = app.ask('run_command', { server_id: id(), command: 'echo gone' })
    await question()
    await csc.invoke('mcp:set-access', { serverId: id(), level: 'read' })
    expect((await reply).text).toContain('"state": "cancelled"')
    await csc.invoke('mcp:set-access', { serverId: id(), level: 'act' })

    const leaving = await csc.aiApp('Leaving')
    leaving.ask('run_command', { server_id: id(), command: 'echo bye' }).catch(() => {})
    await question()
    await leaving.client.close()
    await vi.waitFor(async () => expect(await pending()).toEqual([]))
  }, 15_000)

  it('logs each change with how it ended, without output', async () => {
    const { calls } = await csc.invoke('mcp:state')
    expect(calls.some((call) => call.tool === 'deploy_project' && call.result === 'success')).toBe(true)
    expect(calls.some((call) => call.tool === 'run_command' && call.result === 'denied')).toBe(true)
    expect(calls.map((call) => call.result)).not.toContain('running')
    expect(JSON.stringify(calls)).not.toContain('from-action')
  })
})
