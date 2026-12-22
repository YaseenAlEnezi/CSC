import { chmodSync, linkSync, lstatSync, readdirSync, readFileSync, statSync, symlinkSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createBrowser, protectedFolder } from '../src/main/features/files/browse.js'
import { createEditor, MAX_EDIT } from '../src/main/features/files/edit.js'
import { decodeText, encodeText, toEntry } from '../src/main/features/files/parse.js'
import { fileName, modeBits, remotePath } from '../src/main/features/files/paths.js'
import { createTransfers } from '../src/main/features/files/transfer.js'
import { testClient } from './support/client.js'
import { makeKey, SSHD, startSshd } from './support/sshd.js'

describe('parsing and validation', () => {
  it('reads an entry of an OpenSSH listing', () => {
    const entry = toEntry({
      filename: 'ملف 1',
      longname: '-rw-r-----    1 deploy   www-data       12 Dec 22 10:00 ملف 1',
      attrs: { mode: 0o100640, size: 12, mtime: 100, uid: 1000, gid: 33 },
    })
    expect(entry).toMatchObject({ type: 'file', folder: false, mode: '640', owner: 'deploy', group: 'www-data', modified: 100_000 })
  })

  it('keeps line endings and a BOM, and refuses binary content', () => {
    const windows = Buffer.from('\ufeffa\r\nb\r\n')
    const text = decodeText(windows)
    expect(text).toEqual({ content: '\ufeffa\nb\n', eol: 'crlf' })
    expect(encodeText(text.content, text.eol)).toEqual(windows)
    expect(decodeText(Buffer.from('a\r\nb\n'))).toEqual({ content: 'a\r\nb\n', eol: 'lf' })
    expect(decodeText(Buffer.from([65, 0, 66]))).toBeNull()
    expect(decodeText(Buffer.from([0xff, 0xfe, 65]))).toBeNull()
  })

  it('validates paths, names and permissions', () => {
    expect(remotePath('/a//b/../c/')).toBe('/a/c')
    expect(() => remotePath('relative')).toThrow()
    for (const bad of ['', '.', '..', 'a/b', 'a\0b']) expect(() => fileName(bad)).toThrow()
    expect(fileName('-rf')).toBe('-rf')
    expect(modeBits('755')).toBe(0o755)
    expect(() => modeBits('u+x')).toThrow()
  })

  // Fakes only: nothing here can run a command or delete anything.
  it('refuses to delete the root, top-level folders and the home folder', async () => {
    const exec = vi.fn()
    const session = { realpath: (_path, done) => done(null, '/home/me') }
    const browser = createBrowser({ sftp: async () => session, exec })
    for (const path of ['/', '//', '/etc', '/usr/', '/var/..', '/home/me', '/home/me/x/..']) {
      await expect(browser.remove({ serverId: 'one', path })).rejects.toThrow('does not delete')
    }
    expect(exec).not.toHaveBeenCalled()
    expect(protectedFolder('/home/me/app', '/home/me')).toBe(false)
  })
})

const posix = process.platform !== 'win32'
const root = process.getuid?.() === 0
// Names that break careless quoting.
const NAMES = ['with space', `it's "quoted"`, 'ملف عربي.txt', '-rf', '$(echo x) `y`;&']

describe.skipIf(!posix || !SSHD)('over SFTP', () => {
  let keys, key, sshd, test, work, remote, local, browser, editor, transfers, events, chosen, target

  beforeAll(async () => {
    keys = await mkdtemp(join(tmpdir(), 'csc-keys-'))
    key = makeKey(join(keys, 'key'))
    sshd = await startSshd({ authorized: [key] })
  })
  afterAll(async () => {
    await sshd?.stop()
    await rm(keys, { recursive: true, force: true })
  })
  beforeEach(async () => {
    work = await mkdtemp(join(tmpdir(), 'csc-files-'))
    remote = join(work, 'remote')
    local = join(work, 'local')
    await mkdir(remote)
    await mkdir(local)
    test = await testClient({ server: { port: sshd.port, username: sshd.username, keyPath: key } })
    await test.ssh.connect('one')
    browser = createBrowser(test.ssh)
    editor = createEditor(test.ssh)
    events = []
    chosen = []
    transfers = createTransfers({
      ssh: test.ssh,
      emit: (channel, payload) => events.push(payload),
      pickFiles: async () => chosen,
      pickTarget: async () => target,
    })
  })
  afterEach(async () => {
    await test.close()
    await rm(work, { recursive: true, force: true })
  })

  const serverId = 'one'
  const at = (name) => join(remote, name)
  const list = () => browser.list({ serverId, path: remote })
  const open = (name) => editor.read({ serverId, path: at(name) })
  const save = (file, content, extra) => editor.write({ serverId, ...file, content, ...extra })
  const upload = async (...paths) => {
    chosen = paths
    const batch = await transfers.pickUpload({ serverId, directory: remote })
    await transfers.upload({ serverId, token: batch.token })
    await transfers.idle()
    return batch
  }

  it.each(NAMES)('handles the name %s through every operation', async (name) => {
    await browser.mkdir({ serverId, directory: remote, name })
    await writeFile(join(at(name), name), 'one\n')
    const inside = join(at(name), name)

    const file = await editor.read({ serverId, path: inside })
    await save(file, 'two\n')
    expect(readFileSync(inside, 'utf8')).toBe('two\n')

    target = join(local, 'got')
    await transfers.download({ serverId, path: inside })
    await transfers.idle()
    expect(readFileSync(target, 'utf8')).toBe('two\n')

    await writeFile(join(local, name), 'three\n')
    chosen = [join(local, name)]
    const batch = await transfers.pickUpload({ serverId, directory: at(name) })
    expect(batch.files).toMatchObject([{ name, exists: true }])
    await transfers.upload({ serverId, token: batch.token })
    await transfers.idle()
    expect(readFileSync(inside, 'utf8')).toBe('three\n')

    await browser.chmod({ serverId, path: inside, mode: '600' })
    expect(statSync(inside).mode & 0o777).toBe(0o600)
    await browser.rename({ serverId, path: inside, name: `${name}2` })
    expect((await browser.list({ serverId, path: at(name) })).entries.map((e) => e.name)).toEqual([`${name}2`])

    // Removes only the folder this test made inside its temporary folder.
    await browser.remove({ serverId, path: at(name) })
    expect(readdirSync(remote)).toEqual([])
  })

  it('lists links, and deleting one keeps its target', async () => {
    await mkdir(at('real'))
    await writeFile(at('real/keep'), 'x')
    symlinkSync(at('real'), at('shortcut'))
    symlinkSync(at('nowhere'), at('broken'))
    const { entries } = await list()
    expect(entries.map((e) => [e.name, e.type, e.folder])).toEqual([
      ['real', 'folder', true],
      ['shortcut', 'link', true],
      ['broken', 'link', false],
    ])
    await browser.remove({ serverId, path: at('shortcut') })
    expect(readdirSync(at('real'))).toEqual(['keep'])
  })

  it('refuses to replace an existing name', async () => {
    await writeFile(at('a'), 'a')
    await writeFile(at('b'), 'b')
    await expect(browser.rename({ serverId, path: at('a'), name: 'b' })).rejects.toThrow('already exists')
    await expect(browser.mkdir({ serverId, directory: remote, name: 'a' })).rejects.toThrow('already exists')
  })

  it('warns when the file changed, and overwrites only when told to', async () => {
    await writeFile(at('app.conf'), 'a\n')
    const file = await open('app.conf')
    await writeFile(at('app.conf'), 'theirs\n')
    expect(await save(file, 'mine\n')).toEqual({ changed: true })
    expect(readFileSync(at('app.conf'), 'utf8')).toBe('theirs\n')
    await save(file, 'mine\n', { force: true })
    expect(readFileSync(at('app.conf'), 'utf8')).toBe('mine\n')
    expect(readdirSync(remote)).toEqual(['app.conf'])
  })

  it('keeps permissions, symbolic links and hard links when saving', async () => {
    await writeFile(at('run.sh'), 'old')
    chmodSync(at('run.sh'), 0o750)
    symlinkSync(at('run.sh'), at('link'))
    await save(await open('link'), 'new')
    expect(lstatSync(at('link')).isSymbolicLink()).toBe(true)
    expect(statSync(at('run.sh')).mode & 0o777).toBe(0o750)
    expect(readFileSync(at('run.sh'), 'utf8')).toBe('new')

    linkSync(at('run.sh'), at('twin'))
    await save(await open('run.sh'), 'newer')
    expect(readFileSync(at('twin'), 'utf8')).toBe('newer')
  })

  it('refuses large, binary and special files', async () => {
    await writeFile(at('big'), Buffer.alloc(MAX_EDIT + 1, 'a'))
    await writeFile(at('bin'), Buffer.from([1, 0, 2]))
    await expect(open('big')).rejects.toThrow('2 MB')
    await expect(open('bin')).rejects.toThrow('binary')
    await expect(editor.read({ serverId, path: '/dev/null' })).rejects.toThrow('not a regular file')
  })

  // As root this runs the script directly, and as another user it needs passwordless sudo.
  it.runIf(root)('saves through sudo and keeps the permissions', async () => {
    await writeFile(at('owned'), 'a')
    chmodSync(at('owned'), 0o640)
    await save(await open('owned'), 'b', { sudo: true })
    expect(readFileSync(at('owned'), 'utf8')).toBe('b')
    expect(statSync(at('owned')).mode & 0o777).toBe(0o640)
  })

  // Root may write anything, so this needs an ordinary user.
  it.skipIf(root)('reports a denied save without leaving a temporary file', async () => {
    await writeFile(at('locked'), 'a')
    chmodSync(at('locked'), 0o444)
    const file = await open('locked')
    await expect(save(file, 'b')).rejects.toMatchObject({ code: 'PERMISSION_DENIED' })
    expect(readdirSync(remote)).toEqual(['locked'])
  })

  it('copies a file of many chunks both ways, byte for byte', async () => {
    const data = Buffer.alloc(3 * 1024 * 1024 + 17)
    for (let i = 0; i < data.length; i += 1) data[i] = (i * 31 + (i >> 16)) & 0xff
    await writeFile(join(local, 'blob'), data)
    await upload(join(local, 'blob'))
    expect(readFileSync(at('blob')).equals(data)).toBe(true)
    target = join(local, 'back')
    await transfers.download({ serverId, path: at('blob') })
    await transfers.idle()
    expect(readFileSync(target).equals(data)).toBe(true)
    expect(events.at(-1)).toMatchObject({ state: 'done', done: data.length })
  })

  it('leaves no partial file when a transfer is cancelled', async () => {
    await writeFile(join(local, 'blob'), Buffer.alloc(8 * 1024 * 1024))
    await writeFile(at('blob'), 'old')
    chosen = [join(local, 'blob')]
    const batch = await transfers.pickUpload({ serverId, directory: remote })
    await transfers.upload({ serverId, token: batch.token })
    transfers.cancel({ id: events[0].id })
    await transfers.idle()
    expect(events.at(-1).state).toBe('cancelled')
    expect(readFileSync(at('blob'), 'utf8')).toBe('old')
    expect(readdirSync(remote)).toEqual(['blob'])

    await writeFile(at('huge'), Buffer.alloc(8 * 1024 * 1024))
    target = join(local, 'out')
    events.length = 0
    await transfers.download({ serverId, path: at('huge') })
    transfers.cancel({ id: events[0].id })
    await transfers.idle()
    expect(events.at(-1).state).toBe('cancelled')
    expect(readdirSync(local)).toEqual(['blob'])
  })

  it('leaves no partial file when an upload fails', async () => {
    await writeFile(join(local, 'f'), Buffer.alloc(1024 * 1024))
    chosen = [join(local, 'f')]
    const batch = await transfers.pickUpload({ serverId, directory: remote })
    // The file gets shorter after it was chosen.
    await writeFile(join(local, 'f'), 'short')
    await transfers.upload({ serverId, token: batch.token })
    await transfers.idle()
    expect(events.at(-1)).toMatchObject({ state: 'error' })
    expect(readdirSync(remote)).toEqual([])
  })
})
