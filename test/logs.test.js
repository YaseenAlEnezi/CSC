import { execFileSync } from 'node:child_process'
import { appendFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { logCommands } from '../src/main/features/logs/commands.js'
import { register } from '../src/main/features/logs/index.js'
import { createLineBuffer } from '../src/renderer/features/logs/lineBuffer.js'
import { testClient } from './support/client.js'
import { makeKey, SSHD, startSshd } from './support/sshd.js'

const posix = process.platform !== 'win32'

describe('log sources', () => {
  it('builds the journal and service commands', () => {
    expect(logCommands({ type: 'journal' }).follow).toContain('journalctl --no-pager -o short-iso -n 500 -f')
    expect(logCommands({ type: 'service', unit: 'nginx.service' }, 100).follow).toContain(
      "-n 100 -f --unit='nginx.service'",
    )
    expect(logCommands({ type: 'nginx-error' }).follow).toContain("'/var/log/nginx/error.log'")
  })

  it.each([
    [{ type: 'file', path: 'relative.log' }],
    [{ type: 'file', path: '/a\nb' }],
    [{ type: 'service', unit: '--help' }],
    [{ type: 'shell' }],
    [{ type: 'constructor' }],
    [undefined],
  ])('refuses %j', (source) => expect(() => logCommands(source)).toThrow())

  it('refuses a line count out of range', () => {
    expect(() => logCommands({ type: 'journal' }, '1; id')).toThrow()
    expect(() => logCommands({ type: 'journal' }, 100_000)).toThrow()
  })

  it.skipIf(!posix)('tells a missing file from one that exists', () => {
    const probe = (path) =>
      execFileSync('sh', ['-c', logCommands({ type: 'file', path }).probe], { encoding: 'utf8' }).trim()
    expect(probe('/etc/hosts')).toBe('plain')
    expect(probe('/nowhere/at/all.log')).toBe('missing')
  })
})

describe('line buffer', () => {
  it('joins chunks into lines and keeps the newest', () => {
    const buffer = createLineBuffer(3)
    buffer.push('one\ntw')
    buffer.push('a warning\n', 'stderr')
    buffer.push('o\nthree\r\n\x1b[31mred\x1b[0m\nrest')
    expect(buffer.lines()).toEqual(['two', 'three', 'red'])
    buffer.end()
    expect(buffer.lines()).toEqual(['three', 'red', 'rest'])
  })

  it('breaks output that never ends a line', () => {
    const buffer = createLineBuffer()
    buffer.push('x'.repeat(20_000))
    expect(buffer.lines().map((line) => line.length)).toEqual([8000, 8000])
  })
})

describe.skipIf(!posix || !SSHD)('following a file over SSH', () => {
  let dir
  let sshd
  let client
  let start

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'csc-logs-'))
    const key = makeKey(join(dir, 'key'))
    sshd = await startSshd({ authorized: [key] })
    client = await testClient({ server: { port: sshd.port, username: sshd.username, keyPath: key } })
    await client.ssh.connect('one')
    register({ ipc: { handle: (_channel, handler) => (start = handler) }, ssh: client.ssh })
  })
  afterAll(async () => {
    await client?.close()
    await sshd?.stop()
    await rm(dir, { recursive: true, force: true })
  })

  const until = async (check) => {
    const end = Date.now() + 8000
    while (!check()) {
      if (Date.now() > end) throw new Error('timed out')
      await new Promise((resolve) => setTimeout(resolve, 25))
    }
  }
  const text = (streamId) =>
    client.events
      .filter((event) => event.channel === 'stream:data' && event.streamId === streamId)
      .map((event) => event.data)
      .join('')
  const ended = (streamId) =>
    client.events.find((event) => event.channel === 'stream:end' && event.streamId === streamId)
  const tails = (path) => {
    try {
      execFileSync('pgrep', ['-f', `tail -n .*${path}`])
      return true
    } catch {
      return false
    }
  }

  it('follows new lines of a file with an awkward name, and stops the remote process', async () => {
    const path = join(dir, "app's سجل -1.log")
    await writeFile(path, 'first\n')
    await start({ serverId: 'one', source: { type: 'file', path }, streamId: 'a' })
    await until(() => text('a').includes('first'))
    await appendFile(path, 'سطر جديد\n')
    await until(() => text('a').includes('سطر جديد'))

    client.ssh.stopStream('a')
    await until(() => ended('a'))
    await until(() => !tails(dir))
    expect(ended('a').error).toBeNull()
  })

  it('refuses a missing file and ends on a folder', async () => {
    await expect(
      start({ serverId: 'one', source: { type: 'file', path: join(dir, 'no.log') }, streamId: 'b' }),
    ).rejects.toThrow('does not exist')

    await mkdir(join(dir, 'folder'))
    await start({ serverId: 'one', source: { type: 'file', path: join(dir, 'folder') }, streamId: 'c' })
    await until(() => ended('c'))
    expect(ended('c').code).toBe(1)
  })
})
