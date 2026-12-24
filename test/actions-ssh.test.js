// Quick actions over a real sshd: the output, the markers and stopping a run.
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { register } from '../src/main/features/actions/index.js'
import { createActions } from '../src/main/store/actions.js'
import { testClient } from './support/client.js'
import { makeKey, SSHD, startSshd } from './support/sshd.js'

const posix = process.platform !== 'win32'
if (process.env.CI && !SSHD) throw new Error('CI needs sshd for the SSH tests.')

describe.skipIf(!posix || !SSHD)('quick actions over OpenSSH', () => {
  let dir
  let sshd
  let test
  let feature
  const handlers = new Map()
  const events = []
  const invoke = (channel, payload) => handlers.get(channel)({ serverId: 'one', ...payload })
  const output = (runId) => events.filter((e) => e.runId === runId).map((e) => e.data ?? '').join('')

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'csc-actions-'))
    const key = makeKey(join(dir, 'key'))
    sshd = await startSshd({ authorized: [key] })
    test = await testClient({ server: { port: sshd.port, username: sshd.username, keyPath: key } })
    feature = register({
      ipc: {
        handle: (channel, handler) => handlers.set(channel, handler),
        emit: (_channel, event) => events.push(event),
      },
      stores: { actions: createActions(join(dir, 'actions.json')) },
      ssh: test.ssh,
    })
    await test.ssh.connect('one')
  }, 30_000)

  afterAll(async () => {
    await test?.close()
    await sshd?.stop()
    await rm(dir, { recursive: true, force: true })
  })

  const save = (steps) => invoke('actions:save', { action: { name: 'x', steps } })

  it('keeps the folder from one command to the next', async () => {
    const action = await save(['cd /usr', 'pwd', 'read answer'])
    await invoke('actions:run', { runId: 'a', id: action.id })
    await feature.wait('a')
    expect(output('a')).toContain('$ pwd\n/usr\n')
    // Nothing can be typed, so `read` fails at once.
    expect(events.at(-1)).toMatchObject({ runId: 'a', status: 'failed' })
  })

  it('stops a running command', async () => {
    const action = await save(['echo started', 'sleep 30', 'echo never'])
    await invoke('actions:run', { runId: 'b', id: action.id })
    await expect.poll(() => output('b')).toContain('$ sleep 30')
    await expect(invoke('actions:delete', { id: action.id })).rejects.toThrow('running')
    await invoke('actions:cancel', { runId: 'b' })
    await feature.wait('b')
    expect(events.at(-1)).toMatchObject({ runId: 'b', status: 'cancelled' })
    expect(output('b')).not.toContain('$ echo never')
  }, 20_000)
})
