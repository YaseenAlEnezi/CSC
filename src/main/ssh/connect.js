import ssh2 from 'ssh2'
import { CscError } from '../../shared/errors.js'
import { createAuth } from './auth.js'
import { hostId, preferredAlgorithms, verifyHostKey } from './hostkeys.js'

/**
 * Opens one authenticated connection.
 *
 * ssh2's own ready timeout is off: ours pauses while the person is answering.
 *
 * @returns {{ ready: Promise<any>, abort: (error: Error) => void }}
 */
export function openConnection({ server, secrets, knownHosts, ask, timeoutMs, keepaliveMs, agent, home }) {
  const client = new ssh2.Client()
  let failure = null
  let timer = null
  let waiting = 0
  let settled = false
  let reject_ = () => {}

  const abort = (error) => {
    if (settled) return
    failure ??= error
    finish()
    client.end()
    client._sock?.destroy()
    reject_(failure)
  }
  const stopTimer = () => clearTimeout(timer)
  const startTimer = () => {
    stopTimer()
    if (settled || waiting > 0) return
    timer = setTimeout(
      () => abort(new CscError('TIMEOUT', `${hostId(server)} did not answer in time.`)),
      timeoutMs,
    )
  }
  const finish = () => {
    settled = true
    stopTimer()
  }
  const pausingAsk = async (question) => {
    waiting += 1
    stopTimer()
    try {
      return await ask(question)
    } finally {
      waiting -= 1
      startTimer()
    }
  }

  const auth = createAuth({ server, secrets, ask: pausingAsk, abort, agent, home })

  const ready = new Promise((resolve, reject) => {
    reject_ = reject
    knownHosts.read().then((hosts) => {
      if (settled) return
      const saved = hosts[hostId(server)]

      client.on('ready', async () => {
        finish()
        for (const { kind, value } of auth.accepted()) {
          await secrets.save(kind, value).catch((error) => console.error('[ssh] secret not saved', error.code))
        }
        resolve(client)
      })
      client.on('error', (error) => {
        // A missing or broken agent is not the end: the next method is tried.
        if (error.level !== 'agent') abort(translate(error, server, auth))
      })
      client.on('close', () =>
        abort(new CscError('NOT_CONNECTED', `${hostId(server)} closed the connection.`)),
      )

      startTimer()
      try {
        client.connect({
          host: server.host,
          port: server.port,
          username: server.username,
          readyTimeout: 0,
          keepaliveInterval: keepaliveMs,
          keepaliveCountMax: 3,
          algorithms: { serverHostKey: preferredAlgorithms(saved) },
          authHandler: auth.handler,
          hostVerifier: (key, verify) => {
            verifyHostKey({ server, key, saved, knownHosts, ask: pausingAsk }).then(
              () => verify(true),
              (error) => {
                abort(error)
                verify(false)
              },
            )
          },
        })
      } catch (error) {
        abort(translate(error, server, auth))
      }
    }, abort)
  })

  return { ready, abort }
}

function translate(error, server, auth) {
  if (error instanceof CscError) return error
  if (error.level === 'client-authentication' || /authentication/i.test(error.message)) {
    return auth.failure()
  }
  const reason = error.code ?? error.message
  return new CscError('NOT_CONNECTED', `Could not connect to ${hostId(server)} (${reason}).`)
}
