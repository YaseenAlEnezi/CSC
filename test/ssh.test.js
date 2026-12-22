import { execFileSync } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { quote } from '../src/main/ssh/quote.js'
import { memorySecrets, testClient } from './support/client.js'
import { newHostKey, startFakeServer } from './support/fake-server.js'
import { makeKey, SSHD, startSshd } from './support/sshd.js'

// The test server runs commands with /bin/sh, so this needs Linux or macOS.
const posix = process.platform !== 'win32'
if (process.env.CI && !SSHD) throw new Error('CI needs sshd for the SSH tests.')

const cleanups = []
const client = async (setup) => {
  const made = await testClient(setup)
  cleanups.push(() => made.close())
  return made
}
const fake = async (options) => {
  const server = await startFakeServer(options)
  cleanups.push(() => server.stop())
  return server
}
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()()
})

const running = (marker) => {
  try {
    execFileSync('pgrep', ['-f', marker])
    return true
  } catch {
    return false
  }
}
const until = async (check, ms = 5000) => {
  const end = Date.now() + ms
  while (!check()) {
    if (Date.now() > end) throw new Error('timed out')
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
}

describe.skipIf(!posix || !SSHD)('with OpenSSH', () => {
  let keys
  let plainKey
  let lockedKey
  let sshd

  beforeAll(async () => {
    keys = await mkdtemp(join(tmpdir(), 'csc-keys-'))
    plainKey = makeKey(join(keys, 'plain'))
    lockedKey = makeKey(join(keys, 'locked'), { passphrase: 'open sesame' })
    sshd = await startSshd({ authorized: [plainKey, lockedKey] })
  })
  afterAll(async () => {
    await sshd?.stop()
    await rm(keys, { recursive: true, force: true })
  })

  const at = (extra) => ({ port: sshd.port, username: sshd.username, keyPath: plainKey, ...extra })

  it('signs in with a key, after asking to trust the host', async () => {
    const test = await client({ server: at() })
    await test.ssh.connect('one')
    expect(test.states()).toEqual(['connecting', 'connected'])
    expect(test.prompts).toMatchObject([{ kind: 'hostkey', keyType: 'ssh-ed25519' }])
    expect(test.prompts[0].fingerprint).toMatch(/^SHA256:/)

    await test.ssh.disconnect('one')
    await test.ssh.connect('one')
    expect(test.prompts).toHaveLength(1)
  })

  it('asks for the saved type of host key first', async () => {
    const test = await client({ server: at() })
    await test.knownHosts.write({})
    await test.ssh.connect('one')
    const first = (await test.knownHosts.read())[`127.0.0.1:${sshd.port}`]
    await test.ssh.disconnect('one')

    // Trust the RSA key instead: the server has both, and must not look changed.
    const { default: ssh2 } = await import('ssh2')
    const rsa = await new Promise((resolve, reject) => {
      const probe = new ssh2.Client()
      probe.on('error', () => {})
      probe.on('close', () => reject(new Error('no key')))
      probe.connect({
        host: '127.0.0.1',
        port: sshd.port,
        username: sshd.username,
        algorithms: { serverHostKey: ['rsa-sha2-512'] },
        hostVerifier: (key) => (resolve(key), false),
      })
    })
    expect(first.type).toBe('ssh-ed25519')
    await test.knownHosts.write({
      [`127.0.0.1:${sshd.port}`]: { type: 'ssh-rsa', publicKey: rsa.toString('base64'), fingerprint: 'x' },
    })
    await test.ssh.connect('one')
    expect(test.prompts).toHaveLength(1)
  })

  it('opens an encrypted key and remembers the passphrase', async () => {
    const test = await client({
      server: at({ keyPath: lockedKey }),
      answers: { passphrase: [{ values: ['wrong'] }, { values: ['open sesame'], remember: true }] },
    })
    await test.ssh.connect('one')
    expect(test.prompts.filter((prompt) => prompt.kind === 'passphrase')).toMatchObject([
      { retry: false },
      { retry: true },
    ])
    expect(test.secrets.values.get('one/passphrase')).toBe('open sesame')

    await test.ssh.disconnect('one')
    await test.ssh.connect('one')
    expect(test.prompts).toHaveLength(3)
  })

  it('finds a default key when none is named', async () => {
    const test = await client({ server: at({ keyPath: undefined }) })
    await mkdir(join(test.directory, '.ssh'))
    await copyFile(plainKey, join(test.directory, '.ssh', 'id_ed25519'))
    await test.ssh.connect('one')
    expect(test.states()).toContain('connected')
  })

  it('runs commands, with quoting, exit codes, input and an extended PATH', async () => {
    const test = await client({ server: at() })
    await test.ssh.connect('one')
    const awkward = `it's "quoted" $HOME \`id\` \\n مرحبا -x`
    expect(await test.ssh.exec('one', `printf '%s' ${quote(awkward)}`)).toEqual({
      code: 0,
      stdout: awkward,
      stderr: '',
    })
    expect(await test.ssh.exec('one', 'echo no >&2; exit 3')).toMatchObject({ code: 3, stderr: 'no\n' })
    expect((await test.ssh.exec('one', 'cat', { input: 'from stdin' })).stdout).toBe('from stdin')
    expect((await test.ssh.exec('one', 'echo "$PATH"')).stdout).toContain('/.bun/bin')
  })

  it('runs more commands than it allows at once', async () => {
    const test = await client({ server: at() })
    await test.ssh.connect('one')
    const all = await Promise.all(
      Array.from({ length: 12 }, (_, index) => test.ssh.exec('one', `sleep 0.1; echo ${index}`)),
    )
    expect(all.map((result) => Number(result.stdout))).toEqual([...Array(12).keys()])
  })

  it('stops a command that takes too long', async () => {
    const test = await client({ server: at() })
    await test.ssh.connect('one')
    const marker = `7${process.pid}1`
    await expect(test.ssh.exec('one', `sleep ${marker}`, { timeoutMs: 500 })).rejects.toMatchObject({
      code: 'TIMEOUT',
    })
    await until(() => !running(`^sleep ${marker}`))
  })

  it('leaves no process behind after a stream is stopped', async () => {
    const test = await client({ server: at() })
    await test.ssh.connect('one')
    const file = join(test.directory, 'followed.log')
    await test.ssh.exec('one', `echo first > ${quote(file)}`)
    let text = ''
    let ended
    const stream = test.ssh.stream('one', `tail -F ${quote(file)}`, {
      onData: (data) => (text += data),
      onEnd: (result) => (ended = result),
    })
    await until(() => text.includes('first'))
    expect(running(`tail -F ${file}`)).toBe(true)
    stream.stop()
    await until(() => ended && !running(`tail -F ${file}`))
    expect(ended.error).toBeNull()
  })

  it('reports a stream to the renderer and stops it by id', async () => {
    const test = await client({ server: at() })
    await test.ssh.connect('one')
    expect(test.ssh.openStream('one', 'echo hi; sleep 4321; echo end', { streamId: 'abc' })).toEqual({ streamId: 'abc' })
    await until(() => test.events.some((event) => event.channel === 'stream:data'))
    test.ssh.stopStream('abc')
    await until(() => test.events.some((event) => event.channel === 'stream:end'))
    await until(() => !running('^sleep 4321'))
    expect(test.events.find((event) => event.channel === 'stream:data')).toMatchObject({
      streamId: 'abc',
      data: 'hi\n',
    })
  })

  it('shares one SFTP session', async () => {
    const test = await client({ server: at() })
    await test.ssh.connect('one')
    const [one, two] = await Promise.all([test.ssh.sftp('one'), test.ssh.sftp('one')])
    expect(one).toBe(two)
  })

  it('refuses work when not connected', async () => {
    const test = await client({ server: at() })
    await expect(test.ssh.exec('one', 'true')).rejects.toMatchObject({ code: 'NOT_CONNECTED' })
  })

  it('cancels when the person does not trust the host', async () => {
    const test = await client({ server: at(), answers: { hostkey: 'cancel' } })
    await expect(test.ssh.connect('one')).rejects.toMatchObject({ code: 'CANCELLED' })
    expect(test.states()).toEqual(['connecting', 'disconnected'])
    expect(await test.knownHosts.read()).toEqual({})
  })
})

describe.skipIf(!posix)('with passwords and host keys', () => {
  const password = 'pa ss’word'

  it('asks for a password and saves it only when asked to', async () => {
    const server = await fake({ password })
    const test = await client({ server, answers: { password: { values: [password], remember: true } } })
    await test.ssh.connect('one')
    expect(test.secrets.values.get('one/password')).toBe(password)

    await test.ssh.disconnect('one')
    await test.ssh.connect('one')
    expect(test.prompts.filter((prompt) => prompt.kind === 'password')).toHaveLength(1)
  })

  it('does not save a password unless ticked', async () => {
    const server = await fake({ password })
    const test = await client({ server, answers: { password: { values: [password] } } })
    await test.ssh.connect('one')
    expect(test.secrets.values.size).toBe(0)
  })

  it('keeps a remembered password in memory where it cannot be stored', async () => {
    const server = await fake({ password })
    const secrets = memorySecrets({ canPersist: false })
    const test = await client({
      server,
      secrets,
      answers: { password: { values: [password], remember: true } },
    })
    await test.ssh.connect('one')
    await test.ssh.disconnect('one')
    await test.ssh.connect('one')
    expect(secrets.values.size).toBe(0)
    expect(test.prompts.filter((prompt) => prompt.kind === 'password')).toMatchObject([{ canPersist: false }])
  })

  it('fails after three wrong passwords, and saves none of them', async () => {
    const server = await fake({ password })
    const wrong = { values: ['nope'], remember: true }
    const test = await client({ server, answers: { password: [wrong, wrong, wrong] } })
    await expect(test.ssh.connect('one')).rejects.toMatchObject({ code: 'AUTH_FAILED' })
    expect(test.states()).toEqual(['connecting', 'error'])
    expect(test.secrets.values.size).toBe(0)
  })

  it('asks again when the saved password is wrong', async () => {
    const server = await fake({ password })
    const test = await client({ server, answers: { password: { values: [password], remember: true } } })
    await test.secrets.saveSecret('one', 'password', 'old')
    await test.ssh.connect('one')
    expect(test.prompts.find((prompt) => prompt.kind === 'password').retry).toBe(true)
    expect(test.secrets.values.get('one/password')).toBe(password)
  })

  it('answers keyboard-interactive questions', async () => {
    const server = await fake({ password, methods: ['keyboard-interactive'] })
    const test = await client({ server, answers: { keyboard: { values: [password], remember: true } } })
    await test.ssh.connect('one')
    expect(test.prompts.find((prompt) => prompt.kind === 'keyboard').prompts).toEqual([
      { prompt: 'Password: ', echo: false },
    ])
    await test.ssh.disconnect('one')
    await test.ssh.connect('one')
    expect(test.prompts.filter((prompt) => prompt.kind === 'keyboard')).toHaveLength(1)
  })

  it('does not count the time the person takes to answer', async () => {
    const server = await fake({ password })
    const test = await client({ server, options: { timeoutMs: 1000 } })
    const connecting = test.ssh.connect('one')
    await until(() => test.prompts.some((prompt) => prompt.kind === 'password'))
    await new Promise((resolve) => setTimeout(resolve, 1500))
    test.ssh.answerPrompt({ id: test.prompts.at(-1).id, values: [password] })
    await connecting
  })

  it('closes the question when the person disconnects', async () => {
    const server = await fake({ password })
    const test = await client({ server })
    const connecting = expect(test.ssh.connect('one')).rejects.toMatchObject({ code: 'CANCELLED' })
    await until(() => test.prompts.some((prompt) => prompt.kind === 'password'))
    await test.ssh.disconnect('one')
    await connecting
    expect(test.events.at(-2)).toMatchObject({ channel: 'prompt:request', closed: true })
  })

  it('blocks a changed host key until the saved one is removed', async () => {
    const first = await fake({ password })
    const test = await client({ server: first, answers: { password: { values: [password] } } })
    await test.ssh.connect('one')
    await test.ssh.disconnect('one')
    await first.stop()
    await fake({ password, port: first.port, hostKey: newHostKey() })
    test.prompts.length = 0

    await expect(test.ssh.connect('one')).rejects.toMatchObject({ code: 'HOST_KEY_CHANGED' })
    expect(test.prompts).toEqual([])

    await test.ssh.forgetHostKey('one')
    await test.ssh.connect('one')
    expect(test.prompts.map((prompt) => prompt.kind)).toEqual(['hostkey', 'password'])
  })

  it('reports a lost connection and does not reconnect', async () => {
    const server = await fake({ password })
    const test = await client({ server, answers: { password: { values: [password] } } })
    await test.ssh.connect('one')
    const command = expect(test.ssh.exec('one', 'sleep 2')).rejects.toMatchObject({ code: 'NOT_CONNECTED' })
    await new Promise((resolve) => setTimeout(resolve, 200))
    server.drop()
    await command
    await until(() => test.states().at(-1) === 'error')
    expect(test.states()).toEqual(['connecting', 'connected', 'error'])
  })

  it('gives up on a server that is not there', async () => {
    const test = await client({ server: { port: 1 } })
    await expect(test.ssh.connect('one')).rejects.toMatchObject({ code: 'NOT_CONNECTED' })
  })
})

describe.skipIf(!posix || process.getuid?.() === undefined)('sudo', () => {
  let bin

  beforeAll(async () => {
    bin = await mkdtemp(join(tmpdir(), 'csc-sudo-'))
    await copyFile(new URL('./support/fake-sudo.sh', import.meta.url), join(bin, 'sudo'))
    execFileSync('chmod', ['755', join(bin, 'sudo')])
  })
  afterAll(() => rm(bin, { recursive: true, force: true }))

  /** A server where the user is not root and sudo is the stand-in. */
  async function sudoClient(sudoPassword, answers) {
    const id = join(bin, 'id')
    execFileSync('sh', ['-c', `printf '#!/bin/sh\\necho 1000\\n' > ${quote(id)}; chmod 755 ${quote(id)}`])
    const server = await fake({
      env: { PATH: `${bin}:${process.env.PATH}`, FAKE_SUDO_PASSWORD: sudoPassword },
    })
    const test = await client({ server, answers: { password: { values: ['secret'] }, ...answers } })
    await test.ssh.connect('one')
    return test
  }
  const sudoPrompts = (test) => test.prompts.filter((prompt) => prompt.kind === 'sudo')

  it('runs without asking when sudo needs no password', async () => {
    const test = await sudoClient('', {})
    expect(await test.ssh.exec('one', 'echo done', { sudo: true })).toEqual({
      code: 0,
      stdout: 'done\n',
      stderr: '',
    })
    expect(sudoPrompts(test)).toEqual([])
    // The command's own stdin is closed, or is exactly the input.
    expect((await test.ssh.exec('one', 'cat', { sudo: true })).stdout).toBe('')
    expect((await test.ssh.exec('one', 'cat', { sudo: true, input: 'data' })).stdout).toBe('data')
  })

  it('asks once for the password and never lets the command read it', async () => {
    const test = await sudoClient('hunter2', { sudo: [{ values: ['bad'] }, { values: ['hunter2'] }] })
    const results = await Promise.all([
      test.ssh.exec('one', 'cat; echo one', { sudo: true }),
      test.ssh.exec('one', 'cat', { sudo: true, input: 'two\nlines\n' }),
      test.ssh.exec('one', 'echo fail >&2; exit 5', { sudo: true }),
    ])
    expect(results.map((result) => result.stdout)).toEqual(['one\n', 'two\nlines\n', ''])
    expect(results[2]).toMatchObject({ code: 5, stderr: 'fail\n' })
    expect(sudoPrompts(test)).toMatchObject([{ retry: false }, { retry: true }])
    expect([...test.secrets.values]).toEqual([])
  })

  it('streams through sudo', async () => {
    const test = await sudoClient('hunter2', { sudo: { values: ['hunter2'] } })
    let text = ''
    let ended
    test.ssh.stream('one', 'echo a; echo b', {
      sudo: true,
      onData: (data) => (text += data),
      onEnd: (result) => (ended = result),
    })
    await until(() => ended)
    expect(text).toBe('a\nb\n')
    expect(ended).toMatchObject({ code: 0, error: null })
  })

  it('gives up when the person cancels', async () => {
    const test = await sudoClient('hunter2', { sudo: 'cancel' })
    await expect(test.ssh.exec('one', 'true', { sudo: true })).rejects.toMatchObject({ code: 'CANCELLED' })
  })
})
