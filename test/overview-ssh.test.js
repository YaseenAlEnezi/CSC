import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir, totalmem } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { register as registerHome } from '../src/main/features/home/index.js'
import { register as registerOverview } from '../src/main/features/overview/index.js'
import { testClient } from './support/client.js'
import { makeKey, SSHD, startSshd } from './support/sshd.js'

if (process.env.CI && !SSHD) throw new Error('CI needs sshd for the SSH tests.')

// The scripts read /proc, so this needs Linux.
describe.skipIf(process.platform !== 'linux' || !SSHD)('reading a server over SSH', () => {
  const handlers = {}
  let keys
  let sshd
  let client

  beforeAll(async () => {
    keys = await mkdtemp(join(tmpdir(), 'csc-keys-'))
    const key = makeKey(join(keys, 'id'))
    sshd = await startSshd({ authorized: [key] })
    client = await testClient({
      server: { port: sshd.port, keyPath: key },
      answers: { hostkey: { values: [] } },
    })
    await client.ssh.connect('one')
    const ipc = { handle: (channel, handler) => (handlers[channel] = handler) }
    registerOverview({ ipc, ssh: client.ssh })
    registerHome({ ipc, ssh: client.ssh })
  })
  afterAll(async () => {
    await client?.close()
    await sshd?.stop()
    await rm(keys, { recursive: true, force: true })
  })

  it('reads the overview', async () => {
    const data = await handlers['overview:read']({ serverId: 'one' })
    expect(data.memory.total).toBeGreaterThan(totalmem() * 0.9)
    expect(data.disks.some((disk) => disk.mount === '/')).toBe(true)
    expect(data.ports.some((port) => port.port === sshd.port)).toBe(true)
    expect(data.processes.length).toBeGreaterThan(0)
    expect(data.uptime).toBeGreaterThan(0)
    expect(data).toMatchObject({ measuring: true, cpu: { percent: null } })

    await new Promise((resolve) => setTimeout(resolve, 600))
    const next = await handlers['overview:read']({ serverId: 'one' })
    expect(next.measuring).toBe(false)
    expect(next.cpu.percent).toBeGreaterThanOrEqual(0)
    expect(next.network.received).toBeGreaterThanOrEqual(0)
  })

  it('reads the summary for the home screen', async () => {
    const data = await handlers['home:read']({ serverId: 'one' })
    expect(data.cpu.cores).toBeGreaterThan(0)
    expect(data.memory.total).toBeGreaterThan(0)
  })

  it('says when there is no connection', async () => {
    await expect(handlers['home:read']({ serverId: 'other' })).rejects.toMatchObject({ code: 'NOT_CONNECTED' })
  })
})
