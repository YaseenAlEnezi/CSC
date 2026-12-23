// A deploy and the Nginx scripts over a real sshd, with real git and npm and
// stand-ins for pm2, pg_dump, nginx and systemctl.
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { chmod, mkdir, mkdtemp, readdir, readFile, readlink, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { register as nginx } from '../src/main/features/nginx/index.js'
import { register as projects } from '../src/main/features/projects/index.js'
import { createProjects } from '../src/main/store/projects.js'
import { testClient } from './support/client.js'
import { makeKey, SSHD, startSshd } from './support/sshd.js'

const posix = process.platform !== 'win32'
const PNPM = existsSync(join(dirname(process.execPath), 'pnpm'))
if (process.env.CI && !SSHD) throw new Error('CI needs sshd for the SSH tests.')

describe.skipIf(!posix || !SSHD)('projects and nginx over OpenSSH', () => {
  let dir
  let origin
  let app
  let sshd
  let test
  let deployer
  let runs = 0
  const handlers = new Map()
  const events = []
  const passwords = new Map()
  const invoke = (channel, payload) => handlers.get(channel)({ serverId: 'one', ...payload })
  const ran = () => readFile(join(dir, 'ran'), 'utf8').catch(() => '')
  const git = (cwd, ...args) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, stdio: 'pipe' }).toString()

  async function deploy(payload) {
    const runId = `run${(runs += 1)}`
    await invoke('projects:deploy', { runId, ...payload })
    await deployer.wait(runId)
    const mine = events.filter((event) => event.runId === runId)
    return {
      end: mine.at(-1),
      output: mine.map((event) => event.data ?? '').join(''),
      steps: mine.filter((event) => event.type === 'step' && event.state !== 'running').map((e) => `${e.step}:${e.state}`),
    }
  }

  async function publish(files, message) {
    for (const [name, content] of Object.entries(files)) await writeFile(join(origin, name), content)
    git(origin, 'add', '-A')
    git(origin, 'commit', '-qm', message)
  }

  const manifest = (buildScript) =>
    JSON.stringify({ name: 'sample', version: '1.0.0', private: true, scripts: { build: buildScript } })

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "csc deploy ' مشروع-"))
    const bin = join(await mkdtemp(join(tmpdir(), 'csc-bin-')))
    const tool = async (name, body) => {
      await writeFile(join(bin, name), `#!/bin/sh\necho "${name} $*" >> "$CSC_RAN"\n${body}\n`)
      await chmod(join(bin, name), 0o755)
    }
    await tool('pm2', '[ "$1 $2" != "describe missing-one" ]')
    await tool('pg_dump', 'cat "$PGPASSFILE" >> "$CSC_RAN"; stat -c %a "$PGPASSFILE" >> "$CSC_RAN"; echo "-- dump"')
    await tool('systemctl', '')
    await tool('nginx', 'if grep -Rq BROKEN "$CSC_SITES"; then echo "nginx: [emerg] broken" >&2; exit 1; fi')

    origin = join(dir, 'origin')
    await mkdir(origin)
    git(origin, 'init', '-q', '-b', 'main')
    await publish({ 'package.json': manifest('echo built'), 'notes.txt': 'one\n', '.gitignore': 'node_modules\npackage-lock.json\n' }, 'first')
    app = join(dir, 'app')
    git(dir, 'clone', '-q', origin, app)

    await mkdir(join(dir, 'nginx/sites-available'), { recursive: true })
    await mkdir(join(dir, 'nginx/sites-enabled'))

    const key = makeKey(join(await mkdtemp(join(tmpdir(), 'csc-key-')), 'key'))
    // SetEnv cannot hold the spaces of the test folder, so these go through links.
    const links = await mkdtemp(join(tmpdir(), 'csc-links-'))
    await symlink(dir, join(links, 'd'))
    sshd = await startSshd({
      authorized: [key],
      env: {
        PATH: `${bin}:${dirname(process.execPath)}:/usr/bin:/bin`,
        CSC_RAN: join(links, 'd/ran'),
        CSC_SITES: join(links, 'd/nginx/sites-enabled/'),
      },
    })
    test = await testClient({ server: { port: sshd.port, username: sshd.username, keyPath: key } })
    const ipc = {
      handle: (channel, handler) => handlers.set(channel, handler),
      emit: (channel, payload) => events.push(payload),
    }
    const secrets = {
      canPersist: async () => true,
      getSecret: async (id, kind) => passwords.get(kind) ?? null,
      saveSecret: async (id, kind, value) => void passwords.set(kind, value),
      deleteSecret: async (id, kind) => void passwords.delete(kind),
    }
    ;({ deployer } = projects({ ipc, stores: { projects: createProjects(join(dir, 'data/projects.json')), secrets }, ssh: test.ssh }))
    nginx({ ipc, ssh: test.ssh, root: join(dir, 'nginx'), sudo: false })
    await test.ssh.connect('one')
  }, 30_000)

  afterAll(async () => {
    await test?.close()
    await sshd?.stop()
    await rm(dir, { recursive: true, force: true })
  })

  let project

  it('deploys a project end to end, with a backup that leaves no password behind', async () => {
    project = await invoke('projects:save', {
      project: {
        name: 'sample',
        folder: app,
        type: 'node',
        pm2Name: 'sample',
        build: true,
        backup: { type: 'postgres', database: 'shop', user: 'app', folder: join(dir, 'backups') },
      },
      password: 'hunter2',
    })
    await publish({ 'notes.txt': 'two\n' }, 'second')
    const result = await deploy({ projectId: project.id })
    expect(result.end, result.output).toMatchObject({ type: 'end', status: 'success' })
    expect(result.steps).toEqual(['check:done', 'backup:done', 'pull:done', 'install:done', 'build:done', 'restart:done'])
    expect(result.output).toContain('built')
    expect(await readFile(join(app, 'notes.txt'), 'utf8')).toBe('two\n')

    const log = await ran()
    expect(log).toContain('*:*:*:app:hunter2\n600\n')
    expect(log.split('\n').find((line) => line.startsWith('pg_dump '))).not.toContain('hunter2')
    expect(log).toContain('pm2 restart sample --update-env')
    const [backup] = await readdir(join(dir, 'backups'))
    expect(backup).toMatch(/^backup_shop_\d{8}_\d{6}\.sql$/)
    const left = execFileSync('sh', ['-c', "grep -ls hunter2 /tmp/tmp.* || true"]).toString()
    expect(left).toBe('')

    const { history, projects: list } = await invoke('projects:list')
    expect(history[0]).toMatchObject({ status: 'success' })
    expect(history[0].after).not.toBe(history[0].before)
    expect(list[0]).toMatchObject({ hasPassword: true })
    expect(JSON.stringify(list)).not.toContain('hunter2')
    expect(await readFile(join(dir, 'data/projects.json'), 'utf8')).not.toContain('hunter2')
  }, 60_000)

  it.skipIf(!PNPM)('installs a monorepo with pnpm from its top, and builds what an app uses', async () => {
    const mono = join(dir, 'mono')
    const write = async (path, value) => {
      await mkdir(dirname(join(mono, path)), { recursive: true })
      await writeFile(join(mono, path), typeof value === 'string' ? value : JSON.stringify(value))
    }
    const pkg = (name, extra) => ({
      name,
      version: '1.0.0',
      private: true,
      scripts: { build: `echo built-${name}` },
      ...extra,
    })
    await write('package.json', { name: 'mono', private: true })
    await write('pnpm-workspace.yaml', 'packages:\n  - apps/*\n  - packages/*\n')
    await write('apps/admin/package.json', pkg('admin', { dependencies: { shared: 'workspace:*' } }))
    await write('apps/other/package.json', pkg('other'))
    await write('packages/shared/package.json', pkg('shared'))
    // What a failed `npm install` or an old setup may have left in the app.
    await write('apps/admin/package-lock.json', {})
    git(mono, 'init', '-q', '-b', 'main')
    git(mono, 'add', '-A')
    git(mono, 'commit', '-qm', 'first')
    const remote = join(dir, 'mono-origin')
    git(dir, 'clone', '-q', '--bare', mono, remote)
    git(mono, 'remote', 'add', 'origin', remote)

    const admin = await invoke('projects:save', {
      project: { name: 'admin', folder: join(mono, 'apps/admin'), type: 'node', build: true },
    })
    const result = await deploy({ projectId: admin.id })
    expect(result.end, result.output).toMatchObject({ status: 'success' })
    expect(result.output).toContain('Installing with pnpm in ')
    expect(result.output.indexOf('built-shared')).toBeGreaterThan(-1)
    expect(result.output.indexOf('built-admin')).toBeGreaterThan(result.output.indexOf('built-shared'))
    expect(result.output).not.toContain('built-other')
  }, 60_000)

  it('sets a rewritten lockfile aside, and puts the old build output back when a build fails', async () => {
    const lock = (version) => `${JSON.stringify({ name: 'sample', version, lockfileVersion: 3, packages: {} })}\n`
    await publish({ '.gitignore': 'node_modules\ndist\n', 'package-lock.json': lock('1.0.0') }, 'lockfile')
    await rm(join(app, 'package-lock.json'), { force: true })
    git(app, 'pull', '-q')
    await mkdir(join(app, 'dist'), { recursive: true })
    await writeFile(join(app, 'dist/index.js'), 'old')
    await writeFile(join(app, 'package-lock.json'), lock('0.0.1'))
    await publish(
      { 'package.json': manifest('rm -rf dist && mkdir dist && exit 1'), 'package-lock.json': lock('1.0.1') },
      'breaks the build',
    )
    const plain = await invoke('projects:save', {
      project: { name: 'plain', folder: app, type: 'node', build: true },
    })

    const result = await deploy({ projectId: plain.id })
    expect(result.end, result.output).toMatchObject({ status: 'failed', failure: { step: 'build' } })
    expect(result.output).toContain('Setting aside the lockfile')
    expect(git(app, 'stash', 'list')).toContain('lockfile changed')
    expect(result.output).toContain('The previous dist folder was put back.')
    expect(await readFile(join(app, 'dist/index.js'), 'utf8')).toBe('old')

    git(origin, 'rm', '-q', 'package-lock.json')
    await publish({ '.gitignore': 'node_modules\npackage-lock.json\ndist\n' }, 'no lockfile')
    git(app, 'checkout', '-q', '--', '.')
    git(app, 'pull', '-q')
  }, 60_000)

  it('stops before changing anything when PM2 does not know the process', async () => {
    const lost = await invoke('projects:save', {
      project: { name: 'lost', folder: app, type: 'node', pm2Name: 'missing-one' },
    })
    const before = git(app, 'rev-parse', 'HEAD')
    const result = await deploy({ projectId: lost.id })
    expect(result.end).toMatchObject({ status: 'failed', failure: { step: 'check' } })
    expect(result.end.failure.message).toContain('no process called missing-one')
    expect(git(app, 'rev-parse', 'HEAD')).toBe(before)
  }, 60_000)

  it('stops at a failing build and does not restart PM2', async () => {
    await rm(join(dir, 'ran'))
    await publish({ 'package.json': manifest('exit 1') }, 'broken build')
    const result = await deploy({ projectId: project.id })
    expect(result.end).toMatchObject({ status: 'failed', failure: { step: 'build', localChanges: false } })
    expect(await ran()).not.toContain('pm2 restart')
  }, 60_000)

  it('stops on local changes and stashes them only when asked', async () => {
    await writeFile(join(app, 'notes.txt'), 'edited on the server\n')
    await publish({ 'package.json': manifest('echo fixed'), 'notes.txt': 'three\n' }, 'third')
    const blocked = await deploy({ projectId: project.id })
    expect(blocked.end).toMatchObject({ status: 'failed', failure: { step: 'pull', localChanges: true } })
    expect(await readFile(join(app, 'notes.txt'), 'utf8')).toBe('edited on the server\n')

    const retried = await deploy({ projectId: project.id, stash: project.id })
    expect(retried.end, retried.output).toMatchObject({ status: 'success' })
    expect(git(app, 'stash', 'list')).toContain('CSC: before deploy')
  }, 60_000)

  it('cancels a deploy and frees the project', async () => {
    await publish({ 'package.json': manifest('sleep 60') }, 'slow')
    const running = deploy({ projectId: project.id })
    await expect
      .poll(() => events.some((event) => event.step === 'build' && event.runId === `run${runs}`), { timeout: 30_000 })
      .toBe(true)
    await expect(invoke('projects:deploy', { runId: 'again', projectId: project.id })).rejects.toThrow(/already/)
    await invoke('projects:cancel', { runId: `run${runs}` })
    expect((await running).end).toMatchObject({ status: 'cancelled' })
    expect(deployer.isBusy('one', project.id)).toBe(false)
  }, 60_000)

  it('imports from vps-pilot once', async () => {
    const home = process.env.HOME
    // The test server runs as this user, so the file is only written when there is none.
    const file = join(home, '.vps-pilot.json')
    await writeFile(
      file,
      JSON.stringify({ projects: [{ id: 'a', name: 'A', path: app, pm2Name: 'a', type: 'express' }] }),
      { flag: 'wx' },
    )
    try {
      expect(await invoke('projects:import')).toMatchObject({ added: 1, skipped: 0 })
      expect(await invoke('projects:import')).toMatchObject({ added: 0, skipped: 1 })
    } finally {
      await rm(file)
    }
  })

  it('creates, edits, disables and enables a site, and undoes an invalid one', async () => {
    const root = join(dir, 'nginx')
    const file = join(root, 'sites-available/shop')
    const { content } = await invoke('nginx:template', { domain: 'shop.example.com', port: 3000 })

    await expect(invoke('nginx:write', { name: 'shop', content: 'BROKEN', enable: true })).rejects.toThrow(/nginx -t failed/)
    expect(await readdir(join(root, 'sites-available'))).toEqual([])
    expect(await readdir(join(root, 'sites-enabled'))).toEqual([])

    await rm(join(dir, 'ran'), { force: true })
    await invoke('nginx:write', { name: 'shop', content, enable: true })
    expect(await readlink(join(root, 'sites-enabled/shop'))).toContain('sites-available/shop')
    expect(await ran()).toContain('systemctl reload nginx')
    await expect(invoke('nginx:write', { name: 'shop', content })).rejects.toThrow(/already/)

    const opened = await invoke('nginx:read', { name: 'shop' })
    expect(opened.content).toBe(content)
    await rm(join(dir, 'ran'))
    await expect(invoke('nginx:write', { name: 'shop', content: 'BROKEN', hash: opened.hash })).rejects.toThrow(/nginx -t failed/)
    expect(await readFile(file, 'utf8')).toBe(content)
    expect(await ran()).not.toContain('systemctl')

    await writeFile(file, `${content}# changed elsewhere\n`)
    await expect(invoke('nginx:write', { name: 'shop', content, hash: opened.hash })).rejects.toThrow(/changed on the server/)

    await invoke('nginx:disable', { name: 'shop' })
    expect(await invoke('nginx:list')).toEqual([{ name: 'shop', enabled: false, editable: true }])
    // A disabled site is tested too.
    const now = await invoke('nginx:read', { name: 'shop' })
    await expect(invoke('nginx:write', { name: 'shop', content: 'BROKEN', hash: now.hash })).rejects.toThrow(/nginx -t failed/)
    await writeFile(file, 'BROKEN')
    await expect(invoke('nginx:enable', { name: 'shop' })).rejects.toThrow(/nginx -t failed/)
    expect(await readdir(join(root, 'sites-enabled'))).toEqual([])
  })
})
