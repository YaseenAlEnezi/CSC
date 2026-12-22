import { StringDecoder } from 'node:string_decoder'
import { CscError } from '../../../shared/errors.js'

// Characters sent to the renderer and not yet drawn. Above HIGH the channel is
// paused, so that the server waits, and below LOW it runs again.
const HIGH = 512 * 1024
const LOW = 128 * 1024
// Output is collected for a moment, to send fewer and larger messages.
const BATCH_MS = 8
const BATCH_CHARS = 64 * 1024
const MAX_WRITE = 4 * 1024 * 1024

const invalid = (message) => new CscError('INVALID_INPUT', message)

function size(cols, rows) {
  const valid = (value) => Number.isInteger(value) && value >= 1 && value <= 1000
  if (!valid(cols) || !valid(rows)) throw invalid('Bad terminal size.')
  return { cols, rows }
}

// A folder is typed into the shell, where a control character would act as a key.
function folder(cwd) {
  if (cwd === undefined || cwd === null) return null
  // eslint-disable-next-line no-control-regex
  if (typeof cwd !== 'string' || !cwd || cwd.length > 4096 || /[\x00-\x1f\x7f]/.test(cwd)) {
    throw invalid('That folder cannot be opened in a terminal.')
  }
  return cwd
}

/**
 * The interactive shells of all servers. The renderer picks each `terminalId`, so
 * that it can listen before the first output arrives.
 *
 * @param {{ ssh: any, emit: (channel: string, payload: unknown) => void }} options
 */
export function createTerminals({ ssh, emit }) {
  const sessions = new Map()

  async function open({ serverId, terminalId, cols, rows, cwd }) {
    if (typeof serverId !== 'string' || !serverId) throw invalid('No server was chosen.')
    if (typeof terminalId !== 'string' || !/^[\w-]{1,64}$/.test(terminalId) || sessions.has(terminalId)) {
      throw invalid('Bad terminal id.')
    }
    const window = size(cols, rows)
    const start = folder(cwd)
    const session = { serverId, channel: null, closed: false }
    sessions.set(terminalId, session)

    let channel
    try {
      channel = await ssh.shell(serverId, window)
    } catch (error) {
      sessions.delete(terminalId)
      throw error
    }
    // Closed while the server was opening it.
    if (session.closed) return discard(channel)
    session.channel = channel
    attach(terminalId, session, channel)
    // The leading space keeps it out of the shell history on most servers.
    if (start) channel.write(` cd -- ${ssh.quote(start)} && clear\r`)
  }

  function attach(terminalId, session, channel) {
    const { serverId } = session
    const decoders = [new StringDecoder('utf8'), new StringDecoder('utf8')]
    let batch = ''
    let timer = null
    let unread = 0
    let code = null

    const flush = () => {
      clearTimeout(timer)
      timer = null
      if (!batch || session.closed) return
      const data = batch
      batch = ''
      emit('terminal:data', { terminalId, serverId, data })
    }
    const receive = (decoder) => (chunk) => {
      const text = decoder.write(chunk)
      batch += text
      unread += text.length
      if (unread > HIGH) channel.pause()
      if (batch.length >= BATCH_CHARS) flush()
      else timer ??= setTimeout(flush, BATCH_MS)
    }
    session.ack = (chars) => {
      unread = Math.max(0, unread - chars)
      if (unread < LOW && channel.isPaused()) channel.resume()
    }
    channel.on('data', receive(decoders[0]))
    channel.stderr.on('data', receive(decoders[1]))
    channel.on('exit', (status) => {
      code = typeof status === 'number' ? status : -1
    })
    channel.on('error', () => {})
    channel.on('close', () => {
      if (session.closed) return
      flush()
      sessions.delete(terminalId)
      // No exit status means that the connection went away under the shell.
      emit('terminal:exit', { terminalId, serverId, code, lost: code === null })
    })
  }

  function discard(channel) {
    channel.on('error', () => {})
    // Unread output would hold back the close.
    channel.removeAllListeners('data')
    channel.stderr.removeAllListeners('data')
    channel.resume()
    channel.stderr.resume()
    channel.close()
  }

  // Input and resizes for a shell that has just ended are dropped silently.
  const find = ({ serverId, terminalId }) => {
    const session = sessions.get(terminalId)
    return session && session.serverId === serverId ? session : null
  }

  function close(payload) {
    const session = find(payload)
    if (!session) return
    session.closed = true
    sessions.delete(payload.terminalId)
    if (session.channel) discard(session.channel)
  }

  return {
    open,
    close,
    write(payload) {
      const { data, binary } = payload
      if (typeof data !== 'string' || data.length > MAX_WRITE) throw invalid('That is too much to paste at once.')
      // Mouse reports of old programs are raw bytes, not text.
      find(payload)?.channel?.write(binary ? Buffer.from(data, 'latin1') : data)
    },
    resize(payload) {
      const { cols, rows } = size(payload.cols, payload.rows)
      find(payload)?.channel?.setWindow(rows, cols, 0, 0)
    },
    ack(payload) {
      if (!Number.isInteger(payload.chars) || payload.chars < 0) throw invalid('Bad count.')
      find(payload)?.ack?.(payload.chars)
    },
  }
}
