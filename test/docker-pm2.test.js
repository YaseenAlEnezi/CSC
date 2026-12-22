// Parsers against real output, and the IPC handlers with a scripted SSH engine.
import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import { register as docker } from '../src/main/features/docker/index.js'
import { parseContainers, parseStats } from '../src/main/features/docker/parse.js'
import { register as pm2 } from '../src/main/features/pm2/index.js'
import { createIpc } from '../src/main/ipc.js'
import { byProject } from '../src/renderer/features/docker/groups.js'
import { addChunk } from '../src/renderer/features/docker/logLines.js'
import { formatBytes, formatUptime } from '../src/renderer/features/pm2/format.js'

const fixture = (path) => readFile(new URL(`./fixtures/${path}`, import.meta.url), 'utf8')
const ok = (stdout = '') => ({ code: 0, stdout, stderr: '' })
const fail = (code, stderr = '') => ({ code, stdout: '', stderr })
const DENIED =
  'permission denied while trying to connect to the Docker daemon socket at unix:///var/run/docker.sock'

/** The real IPC layer over a fake SSH engine, so results are what the renderer gets. */
function setup(register, answer) {
  const handlers = new Map()
  const calls = []
  const ipc = createIpc({
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    isTrustedSender: () => true,
    send: () => {},
  })
  const ssh = {
    async exec(serverId, script, options = {}) {
      calls.push({ script, sudo: options.sudo ?? false })
      return answer(script, options)
    },
    openStream(serverId, script, { sudo, streamId }) {
      calls.push({ script, sudo: sudo ?? false, stream: true })
      return { streamId }
    },
  }
  register({ ipc, ssh })
  const invoke = (channel, payload) => handlers.get(channel)({}, { serverId: 'one', ...payload })
  return { calls, invoke }
}

describe('docker', () => {
  it('reads containers with their Compose project, without commands or labels', async () => {
    const containers = parseContainers(await fixture('docker/ps.jsonl'))
    expect(containers.map((item) => [item.name, item.project, item.service]).sort()).toEqual([
      ['demo-cache-1', 'demo', 'cache'],
      ['demo-web-1', 'demo', 'web'],
      ['lone', null, null],
    ])
    expect(containers.find((item) => item.name === 'demo-web-1').ports).toContain('18081->80/tcp')
    expect(JSON.stringify(containers)).not.toContain('working_dir')
    expect(byProject(containers).map((group) => group.project)).toEqual(['demo', null])
  })

  it('reads CPU and memory', async () => {
    const stats = parseStats(await fixture('docker/stats.jsonl'))
    expect(stats.length).toBeGreaterThan(0)
    expect(stats[0]).toMatchObject({ cpu: expect.stringMatching(/%$/) })
    expect(stats[0].memory).not.toContain('/')
  })

  it('uses sudo only when the socket is denied, also for logs', async () => {
    const test = setup(docker, (script, { sudo }) => (sudo ? ok() : fail(1, DENIED)))
    expect(await test.invoke('docker:list')).toEqual({ ok: true, data: [] })
    expect(test.calls.map((call) => call.sudo)).toEqual([false, true])

    await test.invoke('docker:logs', { id: 'web', streamId: 's1' })
    expect(test.calls.at(-1)).toMatchObject({ stream: true, sudo: true })
  })

  it('reports a server without Docker', async () => {
    const test = setup(docker, () => fail(127))
    expect((await test.invoke('docker:list')).error.code).toBe('TOOL_MISSING')
  })

  it('refuses names and actions that are not plain', async () => {
    const test = setup(docker, () => ok())
    for (const payload of [
      { id: 'a; rm -rf /', action: 'stop' },
      { id: '--force', action: 'remove' },
      { id: 'web', action: 'kill' },
      { id: 'web', action: 'toString' },
    ]) {
      expect((await test.invoke('docker:action', payload)).error.code).toBe('INVALID_INPUT')
    }
    expect(test.calls).toEqual([])
    await test.invoke('docker:action', { id: 'web', action: 'remove' })
    expect(test.calls[0].script).toContain("docker rm -- 'web'")
  })
})

describe('pm2', () => {
  it('never sends an environment variable to the renderer', async () => {
    const output = `csc-now ${Math.floor(Date.now() / 1000)}\n${await fixture('pm2/jlist.txt')}`
    expect(output).toContain('fake-pm2-secret')
    const test = setup(pm2, () => ok(output))
    const result = await test.invoke('pm2:list')
    expect(result.data.processes).toMatchObject([{ id: 0, name: 'api', status: 'online' }])
    expect(JSON.stringify(result)).not.toMatch(/fake-pm2-secret|fake-db-password|DATABASE_URL/)
  })

  it('does not quote the output when it cannot be read', async () => {
    const broken = '[{"pm2_env":{"API_SECRET":"fake-pm2-secret"'
    const logged = []
    const original = console.error
    console.error = (...args) => logged.push(args.join(' '))
    try {
      for (const answer of [ok(broken), fail(1, `${broken}\n[PM2][ERROR] it failed`)]) {
        const result = await setup(pm2, () => answer).invoke('pm2:list')
        expect(result.ok).toBe(false)
        expect(JSON.stringify(result)).not.toContain('fake-pm2-secret')
      }
    } finally {
      console.error = original
    }
    expect(logged.join()).not.toContain('fake-pm2-secret')
  })

  it('says when PM2 is not running or not installed', async () => {
    const idle = setup(pm2, () => ok('csc-no-daemon\n'))
    expect((await idle.invoke('pm2:list')).data).toEqual({ running: false, processes: [] })
    expect((await idle.invoke('pm2:save')).ok).toBe(false)
    expect((await idle.invoke('pm2:logs', { id: 0, streamId: 's' })).ok).toBe(false)
    expect(idle.calls.some((call) => call.stream)).toBe(false)
    expect((await setup(pm2, () => fail(127)).invoke('pm2:list')).error.code).toBe('TOOL_MISSING')
  })

  it('takes only a process number and a known action', async () => {
    const test = setup(pm2, () => ok())
    for (const payload of [{ id: '0; id', action: 'stop' }, { id: -1, action: 'stop' }, { id: 0, action: 'kill' }]) {
      expect((await test.invoke('pm2:action', payload)).error.code).toBe('INVALID_INPUT')
    }
    expect(test.calls).toEqual([])
  })
})

describe('screen helpers', () => {
  it('joins chunks into lines per source and strips colour codes', () => {
    const lines = []
    const partial = {}
    addChunk(lines, partial, { source: 'stdout', data: '\u001b[32mhel' })
    addChunk(lines, partial, { source: 'stderr', data: 'oops\r\n' })
    addChunk(lines, partial, { source: 'stdout', data: 'lo\u001b[0m\nمرحبا\n' })
    expect(lines).toEqual(['oops', 'hello', 'مرحبا'])
    addChunk(lines, partial, { source: 'stdout', data: 'a\nb\n' }, 2)
    expect(lines).toEqual(['a', 'b'])
  })

  it('formats sizes and uptimes', () => {
    expect(formatBytes(50 * 1024 * 1024)).toBe('50.0 MB')
    expect(formatUptime(null)).toBe('–')
    expect(formatUptime(90_061_000)).toBe('1d 1h')
  })
})
