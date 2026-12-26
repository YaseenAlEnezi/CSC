// The parts of AI access that need no server.
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { addToDesktop, claudeCodeCommand, desktopConfigFile, unusable } from '../src/main/features/mcp/clients.js'
import { ALLOWED, guarded } from '../src/main/features/mcp/guard.js'
import { format, tail } from '../src/main/features/mcp/output.js'
import { scrub } from '../src/main/features/mcp/redact.js'
import { INVOKE_CHANNELS } from '../src/shared/channels.js'

describe('what AI access may call', () => {
  it('never includes passwords, servers, files, terminals or answers', () => {
    const forbidden = /^(servers|files|terminal|termius|prompt|ssh|mcp|update):/
    expect(ALLOWED.filter((channel) => forbidden.test(channel))).toEqual([])
    for (const channel of ALLOWED) expect(INVOKE_CHANNELS).toContain(channel)
    const call = guarded({ call: () => 'reached' })
    expect(() => call('servers:reveal-password', {})).toThrow('may not')
    expect(() => call('mcp:answer', {})).toThrow('may not')
    expect(call('pm2:list', {})).toBe('reached')
  })
})

describe('cleaning output', () => {
  it('hides keys, passwords in addresses and secret values', () => {
    const text = [
      '-----BEGIN OPENSSH PRIVATE KEY-----\nAAAAB3Nz\n-----END OPENSSH PRIVATE KEY-----',
      'mysql://root:p4ssw0rd@localhost/db',
      'DB_PASSWORD=abc123',
      '"client_secret": "zzz999"',
      'Authorization: Bearer eyJhbGciOi',
      'cmd --password qwerty',
    ].join('\n')
    const clean = scrub(text)
    for (const secret of ['AAAAB3Nz', 'p4ssw0rd', 'abc123', 'zzz999', 'eyJhbGciOi', 'qwerty']) {
      expect(clean).not.toContain(secret)
    }
    expect(clean).toContain('mysql://root:[hidden]@localhost/db')
  })

  it('keeps the end of long output, within the size of a result', async () => {
    const long = Array.from({ length: 5000 }, (_, index) => `line ${index}`).join('\n')
    expect(tail(long, 100)).toContain('line 4999')
    const text = await format({ output: long }, async (value) => value)
    expect(Buffer.byteLength(text)).toBeLessThan(26 * 1024)
    expect(text).toContain('line 4999')
    const list = await format({ data: { items: Array(5000).fill('x'.repeat(50)) } }, async (value) => value)
    expect(Buffer.byteLength(list)).toBeLessThan(26 * 1024)
    expect(list).toContain('items are not shown')
  })
})

describe('setting up an app', () => {
  const host = (extra = {}) => ({
    platform: 'darwin',
    command: '/Applications/CSC.app/Contents/MacOS/CSC',
    script: '/Applications/CSC.app/Contents/Resources/app.asar/out/main/bridge.js',
    directory: '/Users/me/Library/Application Support/csc',
    ...extra,
  })

  it('refuses a path that would stop working', () => {
    expect(unusable(host())).toBeNull()
    expect(unusable(host({ command: '/private/var/AppTranslocation/x/CSC' }))).toContain('Applications')
    expect(unusable(host({ platform: 'linux', appImage: true }))).toContain('.deb')
  })

  it('quotes the Claude Code command', () => {
    expect(claudeCodeCommand(host(), 'tok')).toContain("-e 'CSC_USER_DATA=/Users/me/Library/Application Support/csc'")
  })

  it('adds to Claude Desktop without losing what is there, and leaves a broken file alone', async () => {
    const appData = await mkdtemp(join(tmpdir(), 'csc-desktop-'))
    const at = host({ appData })
    const file = await addToDesktop(at, 'one')
    expect(file).toBe(desktopConfigFile(at))
    await writeFile(file, JSON.stringify({ theme: 'dark', mcpServers: { files: { command: 'x' } } }))
    await addToDesktop(at, 'two')
    const written = JSON.parse(await readFile(file, 'utf8'))
    expect(written.theme).toBe('dark')
    expect(Object.keys(written.mcpServers)).toEqual(['files', 'csc'])
    expect(await readFile(`${file}.csc-backup`, 'utf8')).toContain('files')

    await writeFile(file, '{ not json')
    await expect(addToDesktop(at, 'three')).rejects.toThrow('did not change')
    expect(await readFile(file, 'utf8')).toBe('{ not json')
    await rm(appData, { recursive: true, force: true })
  })
})
