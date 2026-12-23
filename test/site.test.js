// Publishes the landing page to a real sshd with scripts/site.mjs. The build is replaced by a
// small folder, and `ssh` by a script that points the real one at the test server.
import { execFileSync, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { SSHD, makeKey, startSshd } from './support/sshd.js'

const PAGE = '<title>CSC Central Server Control</title>'

describe.skipIf(!SSHD || process.platform === 'win32')('publishing the landing page', () => {
  const dir = mkdtempSync(join(tmpdir(), 'csc-site-'))
  const home = join(dir, 'home')
  const bin = join(dir, 'bin')
  const folder = join(dir, 'www', 'csc')
  const saved = join(home, '.csc-site.json')
  const dist = join(dir, 'landing', 'dist')
  let server
  let target

  const script = (name, text) => {
    writeFileSync(join(bin, name), `#!/bin/sh\n${text}\n`)
    chmodSync(join(bin, name), 0o755)
  }
  function site(...args) {
    const env = { ...process.env, HOME: home, PATH: `${bin}:${process.env.PATH}` }
    const { status, stdout, stderr } = spawnSync(process.execPath, [join(dir, 'scripts', 'site.mjs'), ...args], { env, encoding: 'utf8' })
    return { status, text: stdout + stderr }
  }
  function build(version, index = `${PAGE}${version}`) {
    rmSync(dist, { recursive: true, force: true })
    mkdirSync(join(dist, 'assets'), { recursive: true })
    writeFileSync(join(dist, 'index.html'), index)
    writeFileSync(join(dist, 'assets', `${version}.js`), version)
  }

  beforeAll(async () => {
    for (const path of [home, bin, join(dir, 'scripts')]) mkdirSync(path, { recursive: true })
    cpSync('scripts/site.mjs', join(dir, 'scripts', 'site.mjs'))
    const own = makeKey(join(dir, 'own'))
    server = await startSshd({ authorized: [own] })
    target = `${server.username}@127.0.0.1:${server.port}`
    const real = execFileSync('sh', ['-c', 'command -v ssh'], { encoding: 'utf8' }).trim()
    writeFileSync(join(dir, 'config'), `Host *\n  StrictHostKeyChecking no\n  UserKnownHostsFile /dev/null\n  LogLevel ERROR\n  IdentityAgent none\n  IdentityFile ${own}\n`)
    script('ssh', `exec ${real} -F ${join(dir, 'config')} "$@"`)
    script('npm', 'exit 0')
  })
  afterAll(async () => {
    await server?.stop()
    rmSync(dir, { recursive: true, force: true })
  })
  beforeEach(() => {
    rmSync(saved, { force: true })
    rmSync(folder, { recursive: true, force: true })
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, 'index.html'), `${PAGE}old`)
    build('one')
  })

  it('sets up once, then publishes without being told the server', () => {
    const first = site('setup', target, folder)
    expect(first.text).toContain('up to date')
    expect(readFileSync(join(folder, 'index.html'), 'utf8')).toBe(`${PAGE}one`)
    expect(statSync(saved).mode & 0o777).toBe(0o600)

    build('two')
    expect(site().status).toBe(0)
    expect(readFileSync(join(folder, 'index.html'), 'utf8')).toBe(`${PAGE}two`)
    // The last version's script stays for visitors who still have it open.
    expect(readdirSync(join(folder, 'assets')).sort()).toEqual(['one.js', 'two.js'])
    expect(readdirSync(folder).sort()).toEqual(['assets', 'index.html'])
  })

  it('keeps other files in the folder and drops scripts older than a month', () => {
    mkdirSync(join(folder, '.well-known'))
    mkdirSync(join(folder, 'assets'))
    writeFileSync(join(folder, 'assets', 'ancient.js'), '')
    utimesSync(join(folder, 'assets', 'ancient.js'), 1, 1)
    writeFileSync(join(folder, 'robots.txt'), 'mine')
    expect(site('setup', target, folder).status).toBe(0)
    expect(readdirSync(folder).sort()).toEqual(['.well-known', 'assets', 'index.html', 'robots.txt'])
    expect(readdirSync(join(folder, 'assets'))).toEqual(['one.js'])
  })

  it("refuses another site's folder and saves nothing", () => {
    writeFileSync(join(folder, 'index.html'), '<title>Another site</title>')
    const { status, text } = site('setup', target, folder)
    expect(status).toBe(1)
    expect(text).toContain('nothing was changed')
    expect(readFileSync(join(folder, 'index.html'), 'utf8')).toBe('<title>Another site</title>')
    expect(existsSync(saved)).toBe(false)
  })

  it('leaves the old page when the new one is incomplete', () => {
    expect(site('setup', target, folder).status).toBe(0)
    build('broken', '')
    expect(site().status).toBe(1)
    expect(readFileSync(join(folder, 'index.html'), 'utf8')).toBe(`${PAGE}one`)
    expect(readdirSync(folder).sort()).toEqual(['assets', 'index.html'])
  })

  it('makes a key when there is none, and asks for the password only once', async () => {
    const other = await startSshd({ authorized: [] })
    const address = `${other.username}@127.0.0.1:${other.port}`
    try {
      script('ssh-copy-id', 'exit 1')
      const wrong = site('setup', address, folder)
      expect(wrong.status).toBe(1)
      expect(wrong.text).toContain('Could not sign in')
      expect(existsSync(saved)).toBe(false)

      // Stands in for the right password.
      script('ssh-copy-id', `cat "$2" >> ${other.authorizedKeys}`)
      expect(site('setup', address, folder).status).toBe(0)
      script('ssh-copy-id', 'echo asked again; exit 1')
      build('two')
      const next = site()
      expect(next.status).toBe(0)
      expect(next.text).not.toContain('asked again')
      expect(readFileSync(join(folder, 'index.html'), 'utf8')).toBe(`${PAGE}two`)
    } finally {
      await other.stop()
    }
  })

  it('says why when the server does not answer', async () => {
    const gone = await startSshd({ authorized: [join(dir, 'own')] })
    expect(site('setup', `${gone.username}@127.0.0.1:${gone.port}`, folder).status).toBe(0)
    await gone.stop()
    writeFileSync(join(dist, 'assets', 'large.js'), randomBytes(2_000_000))
    const { status, text } = site()
    expect(status).toBe(1)
    expect(text).toContain('Connection refused')
  })

  it.each([['-oProxyCommand=x'], ['root@host;id'], ['']])('refuses the server name %j', (name) => {
    expect(site('setup', name, folder).status).toBe(1)
  })
  it.each([['/'], ['/var'], ['/var/../etc'], ["/var/www/a'b"], ['www/csc']])('refuses the folder %j', (path) => {
    expect(site('setup', target, path).text).toContain('full path')
  })
  it('says what to do when no server is set up', () => {
    expect(site().text).toContain('npm run site -- setup')
  })
})
