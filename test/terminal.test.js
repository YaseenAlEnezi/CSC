import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { createTerminals } from '../src/main/features/terminal/sessions.js'
import { checkSettings, webLink } from '../src/main/features/terminal/settings.js'
import { cleanPaste, clipboardKey, needsConfirm, rtlRanges } from '../src/renderer/features/terminal/paste.js'
import { THEMES, themeById } from '../src/renderer/features/terminal/themes.js'
import { testClient } from './support/client.js'
import { makeKey, SSHD, startSshd } from './support/sshd.js'

const posix = process.platform !== 'win32'
const until = async (check, ms = 10_000) => {
  const end = Date.now() + ms
  while (!check()) {
    if (Date.now() > end) throw new Error('timed out')
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
}

describe('terminal settings and links', () => {
  it('accepts only sensible settings', () => {
    expect(checkSettings({ theme: 'nord', fontSize: 14 })).toEqual({ terminalTheme: 'nord', fontSize: 14 })
    for (const bad of [{ theme: 'nord', fontSize: 200 }, { theme: '../x', fontSize: 14 }, null]) {
      expect(() => checkSettings(bad)).toThrow(expect.objectContaining({ code: 'INVALID_INPUT' }))
    }
  })

  it('opens only web links', () => {
    expect(webLink('https://example.com/a b')).toBe('https://example.com/a%20b')
    for (const bad of ['file:///etc/passwd', 'javascript:alert(1)', 'ssh://host', 'nonsense', undefined]) {
      expect(() => webLink(bad)).toThrow(expect.objectContaining({ code: 'INVALID_INPUT' }))
    }
  })

  it('has the themes of Shellix, and falls back to its own', () => {
    expect(THEMES).toHaveLength(14)
    expect(themeById('default').id).toBe('shellix')
    expect(THEMES.every((theme) => theme.colors.brightWhite && theme.colors.background)).toBe(true)
  })
})

describe('terminal input', () => {
  it('asks before pasting anything that would press Enter', () => {
    expect(needsConfirm('ls -la')).toBe(false)
    expect(needsConfirm('ls\n')).toBe(true)
    expect(needsConfirm('a\rb')).toBe(true)
  })

  it('removes the marks that would end a bracketed paste', () => {
    expect(cleanPaste('a\x1b[201~rm\x1b[2\x1b[201~01~b')).toBe('armb')
  })

  it('uses Ctrl+Shift+C and V away from macOS', () => {
    const key = (code, extra) => ({ code, ctrlKey: true, shiftKey: true, ...extra })
    expect(clipboardKey(key('KeyC'), false)).toBe('copy')
    expect(clipboardKey(key('KeyV'), false)).toBe('paste')
    expect(clipboardKey(key('KeyC', { shiftKey: false }), false)).toBeNull()
    expect(clipboardKey(key('KeyC'), true)).toBeNull()
  })

  it('keeps a run of Arabic words in one piece', () => {
    const line = '$ echo مرحبا بالعالم ok'
    expect(rtlRanges(line).map(([from, to]) => line.slice(from, to))).toEqual(['مرحبا بالعالم'])
    expect(rtlRanges('plain text')).toEqual([])
  })
})

describe.skipIf(!posix || !SSHD)('terminals over OpenSSH', () => {
  let keys
  let sshd
  let key
  const cleanups = []

  beforeAll(async () => {
    keys = await mkdtemp(join(tmpdir(), 'csc-keys-'))
    key = makeKey(join(keys, 'plain'))
    sshd = await startSshd({ authorized: [key] })
  })
  afterAll(async () => {
    await sshd?.stop()
    await rm(keys, { recursive: true, force: true })
  })
  afterEach(async () => {
    while (cleanups.length) await cleanups.pop()()
  })

  async function setup() {
    const test = await testClient({ server: { port: sshd.port, username: sshd.username, keyPath: key } })
    cleanups.push(() => test.close())
    await test.ssh.connect('one')
    const events = []
    const terminals = createTerminals({
      ssh: test.ssh,
      emit: (channel, payload) => events.push({ channel, ...payload }),
    })
    const output = (id) =>
      events.filter((event) => event.channel === 'terminal:data' && event.terminalId === id)
        .map((event) => event.data).join('')
    const exit = (id) => events.find((event) => event.channel === 'terminal:exit' && event.terminalId === id)
    const open = (terminalId, extra) =>
      terminals.open({ serverId: 'one', terminalId, cols: 80, rows: 24, ...extra })
    const type = (terminalId, data) => terminals.write({ serverId: 'one', terminalId, data })
    return { ...test, terminals, events, output, exit, open, type }
  }

  it('runs several shells, resizes them and reports the exit code', async () => {
    const test = await setup()
    await test.open('a')
    await test.open('b')
    test.type('a', 'echo one-$((1+1))\r')
    test.type('b', 'echo two-$((2+2))\r')
    await until(() => test.output('a').includes('one-2') && test.output('b').includes('two-4'))
    expect(test.output('a')).not.toContain('two-4')

    test.terminals.resize({ serverId: 'one', terminalId: 'a', cols: 101, rows: 33 })
    test.type('a', 'stty size\r')
    await until(() => test.output('a').includes('33 101'))

    test.type('a', 'exit 7\r')
    await until(() => test.exit('a'))
    expect(test.exit('a')).toMatchObject({ code: 7, lost: false })
  })

  it('starts in a folder with an awkward name', async () => {
    const test = await setup()
    const folder = join(test.directory, "it's مجلد $x")
    await mkdir(folder)
    await test.open('a', { cwd: folder })
    test.type('a', 'echo "[$PWD]"\r')
    await until(() => test.output('a').includes(`[${folder}]`))
  })

  it('refuses bad ids, sizes and folders', async () => {
    const test = await setup()
    for (const bad of [{ cwd: '/tmp\nrm -rf x' }, { cols: 0 }, { terminalId: 'a b' }]) {
      await expect(test.open('a', bad)).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    }
  })

  it('holds the server back until the output is drawn', async () => {
    const test = await setup()
    await test.open('a')
    test.type('a', 'head -c 20000000 /dev/zero | tr "\\0" x; echo; echo fin-$((1+1))\r')
    await until(() => test.output('a').length > 500_000)
    await new Promise((resolve) => setTimeout(resolve, 500))
    const held = test.output('a').length
    expect(held).toBeLessThan(5_000_000)

    let acked = 0
    let seen = 0
    let total = 0
    let tail = ''
    await until(() => {
      for (; seen < test.events.length; seen += 1) {
        const { data } = test.events[seen]
        if (!data) continue
        total += data.length
        tail = (tail + data).slice(-200)
      }
      test.terminals.ack({ serverId: 'one', terminalId: 'a', chars: total - acked })
      acked = total
      return tail.includes('fin-2')
    }, 30_000)
    expect(total).toBeGreaterThan(20_000_000)
  }, 40_000)

  it('closes a shell without reporting an exit, and reports a lost connection', async () => {
    const test = await setup()
    await test.open('a')
    await test.open('b')
    test.terminals.close({ serverId: 'one', terminalId: 'a' })
    await test.ssh.disconnect('one')
    await until(() => test.exit('b'))
    expect(test.exit('b')).toMatchObject({ lost: true })
    expect(test.exit('a')).toBeUndefined()
    await expect(test.open('c')).rejects.toMatchObject({ code: 'NOT_CONNECTED' })
  })
})
