// An SSH server built on ssh2, for what a real sshd cannot do without root:
// passwords, keyboard-interactive and a changing host key. Commands run locally.
import { spawn } from 'node:child_process'
import { generateKeyPairSync } from 'node:crypto'
import ssh2 from 'ssh2'
import { freePort } from './sshd.js'

export const newHostKey = () =>
  generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
    publicKeyEncoding: { type: 'pkcs1', format: 'pem' },
  }).privateKey

/**
 * @param {{ password?: string, methods?: ('password'|'keyboard-interactive')[],
 *   hostKey?: string, port?: number, env?: Record<string, string> }} options
 */
export async function startFakeServer({
  password = 'secret',
  methods = ['password'],
  hostKey = newHostKey(),
  port,
  env = {},
} = {}) {
  const clients = new Set()
  const tried = []
  const server = new ssh2.Server({ hostKeys: [hostKey] }, (client) => {
    clients.add(client)
    client.on('close', () => clients.delete(client))
    client.on('error', () => {})
    client.on('authentication', (context) => {
      if (context.method !== 'none') tried.push(context.method)
      if (!methods.includes(context.method)) return context.reject(methods)
      if (context.method === 'password') {
        return context.password === password ? context.accept() : context.reject(methods)
      }
      context.prompt([{ prompt: 'Password: ', echo: false }], (values) =>
        values?.[0] === password ? context.accept() : context.reject(methods),
      )
    })
    client.on('session', (accept) => {
      const session = accept()
      let child = null
      session.on('signal', (acceptSignal, _reject, { name }) => {
        acceptSignal?.()
        if (child) process.kill(-child.pid, `SIG${name}`)
      })
      session.on('exec', (acceptExec, _reject, { command }) => {
        const channel = acceptExec()
        child = spawn('sh', ['-c', command], { detached: true, env: { ...process.env, ...env } })
        channel.pipe(child.stdin)
        child.stdin.on('error', () => {})
        child.stdout.pipe(channel, { end: false })
        child.stderr.pipe(channel.stderr, { end: false })
        child.on('close', (code, signal) => {
          if (signal) channel.exit(signal.slice(3))
          else channel.exit(code)
          channel.end()
        })
      })
    })
  })
  const chosen = port ?? (await freePort())
  await new Promise((resolve) => server.listen(chosen, '127.0.0.1', resolve))
  return {
    port: chosen,
    /** The authentication methods that were offered, in order. */
    tried,
    drop: () => clients.forEach((client) => client.end()),
    stop() {
      clients.forEach((client) => client.end())
      return new Promise((resolve) => server.close(resolve))
    },
  }
}
