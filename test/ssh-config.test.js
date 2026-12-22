import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import { parseSshConfig, readSshConfig } from '../src/main/ssh-config.js'

const fixture = await readFile(new URL('./fixtures/ssh_config', import.meta.url), 'utf8')
const parse = (text) => parseSshConfig(text, { home: '/home/me', localUser: 'me' })

describe('ssh config import', () => {
  const result = parse(fixture)
  const named = (name) => result.servers.find((server) => server.name === name)

  it('reads HostName, User, Port and IdentityFile', () => {
    expect(named('web')).toEqual({
      name: 'web',
      host: '203.0.113.10',
      port: 2222,
      username: 'deploy',
      auth: 'key',
      keyPath: '/home/me/.ssh/web_ed25519',
    })
  })

  it('takes the first value from every matching block, then Host *', () => {
    expect(named('api.prod')).toMatchObject({
      host: 'api.prod.example.com',
      username: 'release',
      port: 22,
      keyPath: '/home/me/.ssh/id_release',
    })
    expect(named('db.prod').host).toBe('db.prod.example.com')
  })

  it('keeps quoted paths and treats ProxyJump none as direct', () => {
    expect(named('direct')).toMatchObject({ username: 'root', keyPath: '/home/me/.ssh/my key' })
  })

  it('counts what it skips', () => {
    expect(result.servers.map((server) => server.name)).toEqual(['web', 'api.prod', 'db.prod', 'direct'])
    expect(result).toMatchObject({
      skippedProxy: 2,
      skippedWildcard: 1,
      skippedInvalid: 1,
      includes: 1,
    })
  })

  it('applies a ProxyJump from a wildcard block', () => {
    const jumped = parse('Host a\n HostName 10.0.0.1\nHost *\n ProxyJump j\n')
    expect(jumped).toMatchObject({ servers: [], skippedProxy: 1 })
  })

  it('drops a key path it cannot expand, and uses the local user', () => {
    const [server] = parse('Host a\n IdentityFile %C\n').servers
    expect(server).toEqual({ name: 'a', host: 'a', port: 22, username: 'me', auth: 'auto' })
  })

  it('says so when there is no config file', async () => {
    await expect(readSshConfig('/nonexistent/config')).rejects.toMatchObject({ code: 'INVALID_INPUT' })
  })
})
