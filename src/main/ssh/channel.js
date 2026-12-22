import { randomBytes } from 'node:crypto'
import { StringDecoder } from 'node:string_decoder'
import { CscError } from '../../shared/errors.js'
import { elevated, killGroup, plain } from './script.js'

const MAX_OUTPUT = 20 * 1024 * 1024
const CLOSE_GRACE_MS = 1000

export const lost = () => new CscError('NOT_CONNECTED', 'The connection to the server was lost.')

/**
 * Asks the remote process to end. If that does nothing, it is killed from a second
 * channel, under sudo when the script ran under sudo, and the channel is closed.
 */
function terminate(client, channel, pid, sudo) {
  try {
    channel.signal('TERM')
  } catch {
    // The server or an old channel may not take signals. The kill below still applies.
  }
  const timer = setTimeout(() => {
    const close = () => channel.close()
    if (!pid) return close()
    start(client, killGroup(pid), { sudo, onData: () => {}, done: close })
  }, CLOSE_GRACE_MS)
  channel.once('close', () => clearTimeout(timer))
}

const SUDO_PASSWORD = /password is required|terminal is required|try again|incorrect password/i
const SUDO_REFUSED = /not in the sudoers|not allowed to (execute|run)|may not run sudo/i

function sudoFailure(stderr, code) {
  if (SUDO_PASSWORD.test(stderr)) {
    return new CscError('SUDO_REQUIRED', 'sudo needs your password.')
  }
  if (SUDO_REFUSED.test(stderr)) {
    return new CscError('PERMISSION_DENIED', 'This user is not allowed to use sudo on the server.')
  }
  if (code === 127) return new CscError('TOOL_MISSING', 'sudo is not installed on the server.')
  return new CscError('COMMAND_FAILED', `sudo failed: ${stderr.trim().slice(0, 300)}`)
}

/**
 * Starts a script and reports its output as text.
 *
 * `sudo` is null for a plain run, or `{ password }` where a null password means
 * `sudo -n`. `done` receives `{ code, signal }` or `{ error }`.
 */
export function start(client, script, { sudo = null, input, onData, done }) {
  const marker = `csc-${randomBytes(8).toString('hex')}`
  const password = sudo?.password ?? null
  const command = sudo
    ? elevated({ script, marker, password: password !== null, input: input !== undefined })
    : plain({ script, marker })

  let channel = null
  let pid = null
  let stopped = false
  let finished = false

  const finish = (result) => {
    if (finished) return
    finished = true
    client.removeListener('close', onLost)
    done(result)
  }
  const onLost = () => finish({ error: lost() })
  client.on('close', onLost)

  const run = (error, opened) => {
    if (error) {
      const busy = /open failed|channel open/i.test(error.message)
      return finish({
        error: busy
          ? new CscError('COMMAND_FAILED', 'The server refused another session. Close some terminals or logs.')
          : lost(),
      })
    }
    channel = opened
    let started = false
    let head = ''
    let refusal = ''
    let exit = { code: null, signal: null }
    const out = new StringDecoder('utf8')
    const err = new StringDecoder('utf8')

    const feed = () => {
      if (input !== undefined) channel.end(input)
    }
    channel.on('data', (chunk) => {
      let text = out.write(chunk)
      if (!started) {
        head += text
        const at = head.indexOf(`${marker} `)
        const end = at === -1 ? -1 : head.indexOf('\n', at)
        if (end === -1) return
        started = true
        pid = Number(head.slice(at + marker.length + 1, end)) || null
        text = head.slice(end + 1)
        if (sudo && input !== undefined) channel.write(`${marker}\n`)
        if (sudo) feed()
        // Errors that overtook the marker.
        if (refusal) onData(refusal, 'stderr')
        if (stopped) terminate(client, channel, pid, sudo)
      }
      if (text) onData(text, 'stdout')
    })
    channel.stderr.on('data', (chunk) => {
      const text = err.write(chunk)
      if (started) return onData(text, 'stderr')
      refusal += text
      // A wrong password makes sudo wait for another one: end the input instead.
      if (password !== null && /try again/i.test(refusal)) channel.end()
    })
    channel.on('exit', (code, signal) => {
      exit = typeof code === 'number' ? { code, signal: null } : { code: null, signal: signal ?? null }
    })
    channel.on('close', () => {
      if (!started && !stopped) {
        const output = refusal + head
        return finish({
          error: sudo
            ? sudoFailure(output, exit.code)
            : new CscError('COMMAND_FAILED', `The server did not run the command: ${output.trim().slice(0, 300)}`),
        })
      }
      // No exit status means that the channel died with the connection.
      if (exit.code === null && exit.signal === null && !stopped) return finish({ error: lost() })
      finish(exit)
    })

    if (password !== null) channel.write(`${password}\n`)
    if (input === undefined) channel.end()
    else if (!sudo) feed()
  }

  try {
    client.exec(command, run)
  } catch {
    finish({ error: lost() })
  }

  return {
    stop() {
      if (stopped || finished) return
      stopped = true
      // Before the marker there is no process id yet: it is ended once that arrives.
      if (channel && pid) terminate(client, channel, pid, sudo)
      else if (channel) setTimeout(() => !pid && channel.close(), CLOSE_GRACE_MS)
    },
  }
}

/** Runs a script to the end and collects its output. */
export function collect(client, script, { sudo, input, timeoutMs }) {
  return new Promise((resolve, reject) => {
    const parts = { stdout: [], stderr: [] }
    let size = 0
    let problem = null
    let timer = null
    const handle = start(client, script, {
      sudo,
      input,
      onData(text, source) {
        size += text.length
        if (size > MAX_OUTPUT) return fail(new CscError('COMMAND_FAILED', 'The command printed too much.'))
        parts[source].push(text)
      },
      done({ code, error }) {
        clearTimeout(timer)
        if (problem) return
        if (error) return reject(error)
        resolve({ code, stdout: parts.stdout.join(''), stderr: parts.stderr.join('') })
      },
    })
    function fail(error) {
      if (problem) return
      problem = error
      handle.stop()
      clearTimeout(timer)
      reject(error)
    }
    if (timeoutMs > 0) {
      timer = setTimeout(
        () => fail(new CscError('TIMEOUT', 'The server took too long to answer.')),
        timeoutMs,
      )
    }
  })
}
