// The Docker and PM2 scripts over a real sshd, with stand-ins for the two tools.
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { register as docker } from '../src/main/features/docker/index.js'
import { register as pm2 } from '../src/main/features/pm2/index.js'
import { testClient } from './support/client.js'
import { makeKey, SSHD, startSshd } from './support/sshd.js'

const posix = process.platform !== 'win32'
if (process.env.CI && !SSHD) throw new Error('CI needs sshd for the SSH tests.')

describe.skipIf(!posix || !SSHD)('docker and pm2 over OpenSSH', () => {
  let dir
  let sshd
  let test
  let socket
  const handlers = new Map()
  const ran = () => readFile(join(dir, 'ran'), 'utf8').catch(() => '')
  const invoke = (channel, payload) => handlers.get(channel)({ serverId: 'one', ...payload })

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'csc-tools-'))
    const tool = async (name, body) => {
      await writeFile(join(dir, name), `#!/bin/sh\necho "${name} $*" >> ${dir}/ran\n${body}\n`)
      await chmod(join(dir, name), 0o755)
    }
    await tool(
      'docker',
      `case "$1" in
  ps) echo '{"ID":"abc","Names":"web","Image":"nginx","State":"running","Status":"Up","Labels":""}' ;;
  logs) echo 'first line'; exec sleep 60 ;;
esac`,
    )
    await tool('pm2', `if [ "$1" = jlist ]; then echo '[{"pm_id":0,"name":"api","pm2_env":{"status":"online"}}]'; fi`)
    const key = makeKey(join(dir, 'key'))
    sshd = await startSshd({
      authorized: [key],
      env: { PATH: `${dir}:/usr/bin:/bin`, PM2_HOME: dir },
    })
    test = await testClient({ server: { port: sshd.port, username: sshd.username, keyPath: key } })
    const ipc = { handle: (channel, handler) => handlers.set(channel, handler) }
    docker({ ipc, ssh: test.ssh })
    pm2({ ipc, ssh: test.ssh })
    await test.ssh.connect('one')
  })

  afterAll(async () => {
    socket?.close()
    await test?.close()
    await sshd?.stop()
    await rm(dir, { recursive: true, force: true })
  })

  it('lists containers and follows a log until stopped', async () => {
    expect(await invoke('docker:list')).toMatchObject([{ name: 'web', state: 'running' }])
    await invoke('docker:logs', { id: 'web', streamId: 'log1' })
    const seen = () => test.events.filter((event) => event.streamId === 'log1')
    await expect.poll(() => seen().map((event) => event.data).join('')).toContain('first line')
    test.ssh.stopStream('log1')
    await expect.poll(() => seen().at(-1).channel, { timeout: 8000 }).toBe('stream:end')
  })

  it('does not run pm2 while there is no daemon', async () => {
    expect(await invoke('pm2:list')).toEqual({ running: false, processes: [] })
    // A socket left behind by a daemon that died.
    socket = createServer()
    await new Promise((resolve) => socket.listen(join(dir, 'rpc.sock'), resolve))
    await writeFile(join(dir, 'pm2.pid'), '999999999')
    expect(await invoke('pm2:list')).toEqual({ running: false, processes: [] })
    expect(await ran()).not.toContain('pm2 ')
  })

  it('lists and restarts processes once the daemon is there', async () => {
    await writeFile(join(dir, 'pm2.pid'), String(process.pid))
    expect((await invoke('pm2:list')).processes).toMatchObject([{ name: 'api', status: 'online' }])
    await invoke('pm2:action', { id: 0, action: 'restart' })
    expect(await ran()).toContain('pm2 restart 0')
  })
})
