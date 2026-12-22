// Discovery over a real sshd, with a real listening process and stand-ins for pm2 and docker.
import { spawn } from 'node:child_process'
import { chmod, mkdir, mkdtemp, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { discover } from '../src/main/features/projects/discover.js'
import { testClient } from './support/client.js'
import { freePort, makeKey, SSHD, startSshd } from './support/sshd.js'

describe.skipIf(process.platform !== 'linux' || !SSHD)('project discovery over OpenSSH', () => {
  let dir
  let sshd
  let test
  let app
  let socket
  let port

  beforeAll(async () => {
    dir = await realpath(await mkdtemp(join(tmpdir(), 'csc-find-')))
    const bin = join(dir, 'bin')
    const home = join(dir, 'home')
    const shop = join(home, "my shop ' متجر")
    for (const folder of [bin, join(home, '.pm2'), join(shop, '.git'), join(shop, 'dist'), join(home, 'stack')]) {
      await mkdir(folder, { recursive: true })
    }
    await writeFile(join(shop, '.git/HEAD'), 'ref: refs/heads/live\n')
    await writeFile(join(shop, 'package.json'), JSON.stringify({ devDependencies: { vite: '1' } }))
    await writeFile(join(shop, '.env'), 'SECRET=fake-secret\nexport PORT="4321"\n')
    await writeFile(join(home, 'stack/compose.yml'), 'services: {}\n')

    port = await freePort()
    app = spawn(process.execPath, ['-e', `require('net').createServer().listen(${port}, () => console.log('up'))`], { cwd: join(shop, 'dist') })
    await new Promise((resolve) => app.stdout.once('data', resolve))

    socket = createServer()
    await new Promise((resolve) => socket.listen(join(home, '.pm2/rpc.sock'), resolve))
    await writeFile(join(home, '.pm2/pm2.pid'), String(process.pid))
    const list = [{ name: 'shop', pid: app.pid, pm2_env: { status: 'online', pm_cwd: shop, TOKEN: 'fake-secret' } }]
    await writeFile(join(dir, 'jlist.json'), JSON.stringify(list))
    const tool = async (name, body) => {
      await writeFile(join(bin, name), `#!/bin/sh\n${body}\n`)
      await chmod(join(bin, name), 0o755)
    }
    await tool('pm2', `cat ${join(dir, 'jlist.json')}`)
    await tool('docker', `echo 'permission denied while trying to connect to the Docker daemon socket' >&2; exit 1`)

    const key = makeKey(join(dir, 'key'))
    sshd = await startSshd({ authorized: [key], env: { PATH: `${bin}:/usr/bin:/bin`, PM2_HOME: join(home, '.pm2'), HOME: home } })
    test = await testClient({ server: { port: sshd.port, username: sshd.username, keyPath: key } })
    await test.ssh.connect('one')
  }, 30_000)

  afterAll(async () => {
    app?.kill()
    socket?.close()
    await test?.close()
    await sshd?.stop()
    await rm(dir, { recursive: true, force: true })
  })

  it('finds the projects with their ports, and changes nothing', async () => {
    const before = await readdir(dir, { recursive: true })
    const result = await discover(test.ssh, 'one')
    const shop = result.projects.find((project) => project.folder.endsWith('متجر'))
    expect(shop, JSON.stringify(result)).toMatchObject({ type: 'vite', pm2Name: 'shop', port, branch: 'live', running: true })
    expect(result.projects.find((project) => project.folder.endsWith('/stack'))).toMatchObject({ type: 'docker' })
    expect(result.notes).toEqual([expect.stringContaining('Docker could not be read')])
    expect(JSON.stringify(result)).not.toContain('fake-secret')
    expect(await readdir(dir, { recursive: true })).toEqual(before)
  }, 60_000)
})
