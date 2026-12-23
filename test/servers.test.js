import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createIpc } from '../src/main/ipc.js'
import { createSecrets } from '../src/main/store/secrets.js'
import { register } from '../src/main/store/servers.ipc.js'
import { createServers } from '../src/main/store/servers.js'
import { groupServers } from '../src/renderer/features/servers/groups.js'
import { validateServer } from '../src/shared/servers.js'
import { fakeSafeStorage } from './support/safe-storage.js'

const WEB = { name: 'web', host: '203.0.113.10', port: '22', username: 'deploy', auth: 'auto' }

let directory
let file
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'csc-servers-'))
  file = join(directory, 'servers.json')
})
afterEach(() => rm(directory, { recursive: true, force: true }))

describe('server validation', () => {
  it('trims, unbrackets IPv6 and makes the port a number', () => {
    const { value, errors } = validateServer({ ...WEB, name: ' سيرفر ', host: '[2001:db8::1]', group: ' عمل ' })
    expect(errors).toEqual({})
    expect(value).toMatchObject({ name: 'سيرفر', host: '2001:db8::1', port: 22, group: 'عمل' })
  })

  it.each([
    ['name', { name: ' ' }],
    ['name', { name: 'a\nb' }],
    ['host', { host: '-oProxyCommand=x' }],
    ['host', { host: 'a b' }],
    ['host', { host: '2001:db8::zz' }],
    ['port', { port: '0' }],
    ['port', { port: '65536' }],
    ['port', { port: '22.5' }],
    ['username', { username: 'a b' }],
    ['auth', { auth: 'agent' }],
    ['keyPath', { auth: 'key' }],
    ['keyPath', { keyPath: 'id_rsa' }],
  ])('marks the %s field: %o', (field, change) => {
    expect(Object.keys(validateServer({ ...WEB, ...change }).errors)).toEqual([field])
  })

  it('accepts a Windows key path', () => {
    expect(validateServer({ ...WEB, auth: 'key', keyPath: 'C:\\Users\\me\\.ssh\\id' }).errors).toEqual({})
  })
})

describe('server store', () => {
  it('keeps servers across a restart', async () => {
    const saved = await createServers(file).save(WEB)
    const reopened = createServers(file)
    expect(await reopened.list()).toEqual([saved])
    expect(await reopened.getServer(saved.id)).toEqual(saved)
  })

  it('changes a server in place', async () => {
    const store = createServers(file)
    const saved = await store.save(WEB)
    const edited = await store.save({ ...saved, name: 'web 2' })
    expect(edited).toEqual({ ...saved, name: 'web 2' })
    expect(await store.list()).toEqual([edited])
  })

  it('refuses invalid input and unknown ids', async () => {
    const store = createServers(file)
    await expect(store.save({ ...WEB, port: 'x' })).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    await expect(store.save({ ...WEB, id: 'gone' })).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    expect(await store.list()).toEqual([])
  })

  it('adds no duplicates on a second import', async () => {
    const store = createServers(file)
    expect(await store.addMany([WEB])).toEqual({ added: 1, duplicates: 0 })
    expect(await store.addMany([WEB])).toEqual({ added: 0, duplicates: 1 })
    expect(await store.list()).toHaveLength(1)
  })

  it('copies the file aside before dropping entries it cannot read', async () => {
    const content = JSON.stringify([{ id: 'ok', ...WEB }, { id: 'bad', name: 'x' }])
    await writeFile(file, content)
    const store = createServers(file)
    expect(await store.list()).toHaveLength(1)
    await store.save({ ...WEB, name: 'second' })
    const backup = (await readdir(directory)).find((name) => name.startsWith('servers.json.invalid-'))
    expect(await readFile(join(directory, backup), 'utf8')).toBe(content)
  })
})

describe('server operations', () => {
  async function setup() {
    const handlers = new Map()
    const ipc = createIpc({
      ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
      isTrustedSender: () => true,
      send: () => {},
    })
    const secrets = createSecrets(join(directory, 'secrets.json'), { safeStorage: fakeSafeStorage() })
    const ssh = { disconnect: vi.fn() }
    register({ ipc, stores: { servers: createServers(file), secrets }, ssh })
    const run = (channel, payload) => handlers.get(channel)({}, payload)
    const { data: server } = await run('servers:save', { server: WEB })
    await secrets.saveSecret(server.id, 'password', 'hunter2')
    return { run, secrets, ssh, server }
  }

  it.each([
    { host: '203.0.113.11' },
    { port: 2200 },
    { username: 'root' },
    { keyPath: '/home/me/.ssh/id' },
  ])('forgets secrets and disconnects when the endpoint changes: %o', async (change) => {
    const { run, secrets, ssh, server } = await setup()
    await run('servers:save', { server: { ...server, ...change } })
    expect(await secrets.getSecret(server.id, 'password')).toBeNull()
    expect(ssh.disconnect).toHaveBeenCalledWith(server.id)
  })

  it('keeps secrets when only the name or group changes', async () => {
    const { run, secrets, ssh, server } = await setup()
    await run('servers:save', { server: { ...server, name: 'new', group: 'g' } })
    expect(await secrets.getSecret(server.id, 'password')).toBe('hunter2')
    expect(ssh.disconnect).not.toHaveBeenCalled()
  })

  it('saves a typed password, never returns it, and removes it on null', async () => {
    const { run, secrets } = await setup()
    const added = await run('servers:save', { server: { ...WEB, name: 'db' }, password: 's3cret' })
    expect(JSON.stringify(added)).not.toContain('s3cret')
    const { id } = added.data
    expect(await secrets.getSecret(id, 'password')).toBe('s3cret')
    expect((await run('servers:password-info', { serverId: id })).data).toEqual({ saved: true, canPersist: true })

    await run('servers:save', { server: added.data })
    expect(await secrets.getSecret(id, 'password')).toBe('s3cret')
    await run('servers:save', { server: added.data, password: null })
    expect(await secrets.getSecret(id, 'password')).toBeNull()
  })

  it('reveals the saved password only on request', async () => {
    const { run, server } = await setup()
    const info = await run('servers:password-info', { serverId: server.id })
    expect(JSON.stringify(info)).not.toContain('hunter2')
    expect((await run('servers:reveal-password', { serverId: server.id })).data).toBe('hunter2')
    expect((await run('servers:reveal-password', { serverId: 'other' })).data).toBeNull()
    expect((await run('servers:reveal-password', {})).error.code).toBe('INVALID_INPUT')
  })

  it('keeps the password typed together with a new address', async () => {
    const { run, secrets, server } = await setup()
    await run('servers:save', { server: { ...server, host: '203.0.113.11' }, password: 'next' })
    expect(await secrets.getSecret(server.id, 'password')).toBe('next')
  })

  it('refuses a password that is not text, before writing the server', async () => {
    const { run } = await setup()
    const result = await run('servers:save', { server: { ...WEB, name: 'db' }, password: 5 })
    expect(result.error.code).toBe('INVALID_INPUT')
    expect((await run('servers:list')).data).toHaveLength(1)
  })

  it('removes a deleted server with its secrets', async () => {
    const { run, secrets, ssh, server } = await setup()
    expect(await run('servers:delete', { serverId: server.id })).toEqual({ ok: true, data: undefined })
    expect((await run('servers:list')).data).toEqual([])
    expect(await secrets.getSecret(server.id, 'password')).toBeNull()
    expect(ssh.disconnect).toHaveBeenCalledWith(server.id)
  })
})

describe('grouping', () => {
  it('sorts groups and servers, and searches every field', () => {
    const list = [
      { name: 'b', host: 'h1', username: 'u', group: 'Work' },
      { name: 'z', host: 'h2', username: 'u' },
      { name: 'a', host: 'h3', username: 'u', group: 'Work' },
    ]
    expect(groupServers(list).map((g) => [g.name, g.servers.map((s) => s.name)])).toEqual([
      ['', ['z']],
      ['Work', ['a', 'b']],
    ])
    expect(groupServers(list, 'H2')).toHaveLength(1)
    expect(groupServers(list, 'work')[0].servers).toHaveLength(2)
  })
})
