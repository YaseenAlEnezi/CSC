// A real OpenSSH server on a free local port, with temporary keys. It runs as the
// current user and accepts only public keys.
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { connect, createServer } from 'node:net'
import { tmpdir, userInfo } from 'node:os'
import { join } from 'node:path'

export const SSHD = ['/usr/sbin/sshd', '/usr/local/sbin/sshd'].find(existsSync) ?? null

export const freePort = () =>
  new Promise((resolve) => {
    const server = createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })

export function makeKey(path, { type = 'ed25519', passphrase = '' } = {}) {
  execFileSync('ssh-keygen', ['-q', '-t', type, '-N', passphrase, '-f', path])
  return path
}

function answers(port) {
  return new Promise((resolve) => {
    const socket = connect(port, '127.0.0.1')
    socket.once('data', () => resolve(true))
    socket.once('error', () => resolve(false))
    socket.once('close', () => resolve(false))
  })
}

/**
 * @param {{ authorized: string[], env?: Record<string, string> }} options
 *   `authorized` holds paths of private keys that may sign in. `env` is set in every session.
 */
export async function startSshd({ authorized, env }) {
  const dir = await mkdtemp(join(tmpdir(), 'csc-sshd-'))
  const hostKeys = [makeKey(join(dir, 'host_ed25519')), makeKey(join(dir, 'host_rsa'), { type: 'rsa' })]
  const keys = await Promise.all(authorized.map((path) => readFile(`${path}.pub`, 'utf8')))
  await writeFile(join(dir, 'authorized_keys'), keys.join(''), { mode: 0o600 })
  const port = await freePort()
  await writeFile(
    join(dir, 'sshd_config'),
    [
      `Port ${port}`,
      'ListenAddress 127.0.0.1',
      ...hostKeys.map((key) => `HostKey ${key}`),
      `AuthorizedKeysFile ${join(dir, 'authorized_keys')}`,
      `PidFile ${join(dir, 'sshd.pid')}`,
      'PasswordAuthentication no',
      'KbdInteractiveAuthentication no',
      'PermitRootLogin yes',
      'StrictModes no',
      'UsePAM no',
      'Subsystem sftp internal-sftp',
      // One line, because sshd keeps only the first SetEnv.
      ...(env ? [`SetEnv ${Object.entries(env).map(([key, value]) => `${key}=${value}`).join(' ')}`] : []),
    ].join('\n'),
  )
  // sshd refuses to start as root without its privilege separation folder.
  if (process.getuid() === 0) mkdirSync('/run/sshd', { recursive: true })

  const child = spawn(SSHD, ['-D', '-e', '-f', join(dir, 'sshd_config')], { stdio: 'ignore' })
  for (let attempt = 0; !(await answers(port)); attempt += 1) {
    if (attempt > 100 || child.exitCode !== null) throw new Error('sshd did not start')
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  return {
    port,
    authorizedKeys: join(dir, 'authorized_keys'),
    username: userInfo().username,
    async stop() {
      child.kill()
      await rm(dir, { recursive: true, force: true })
    },
  }
}
