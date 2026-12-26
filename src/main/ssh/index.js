import { randomUUID } from 'node:crypto'
import { CscError } from '../../shared/errors.js'
import { collect, lost, start } from './channel.js'
import { openConnection } from './connect.js'
import { hostId } from './hostkeys.js'
import { createLimiter } from './limiter.js'
import { createPrompts } from './prompts.js'
import { quote } from './quote.js'

const COMMANDS_AT_ONCE = 4
const SUDO_TRIES = 3

const notConnected = () => new CscError('NOT_CONNECTED', 'Connect to the server first.')

/**
 * One connection per server, shared by commands, SFTP and terminals.
 *
 * Features use:
 *   exec(serverId, script, { sudo, timeoutMs, input }) -> { code, stdout, stderr }
 *     A non-zero `code` is returned, not thrown. `code` is null if a signal ended it.
 *   stream(serverId, script, { sudo, onData(text, source), onEnd({ code, signal, error }) }) -> { stop() }
 *   openStream(serverId, script, { sudo, streamId }) -> { streamId }
 *     Like `stream`, but reports to the renderer as `stream:data` and `stream:end`.
 *   sftp(serverId) -> shared SFTP session
 *   shell(serverId, window) -> interactive channel, for terminals
 *   quote(value) -> single-quoted for POSIX sh
 *
 * @param {{ stores: any, emit: (channel: string, payload: unknown) => void, secrets?: any,
 *   agent?: string | null, home?: string, timeoutMs?: number, keepaliveMs?: number }} options
 */
export function createSsh({
  stores,
  emit,
  secrets = stores.secrets,
  agent,
  home,
  timeoutMs = 20_000,
  keepaliveMs = 15_000,
}) {
  const connections = new Map()
  const streams = new Map()
  // Secrets for this run of the app, used where they cannot be stored safely.
  const memory = new Map()
  const prompts = createPrompts(emit)
  // Every password and passphrase used since CSC opened, so that output can be cleaned of them.
  const used = new Map()
  const remember = (serverId, value) => {
    if (typeof value !== 'string' || !value) return value
    if (!used.has(serverId)) used.set(serverId, new Set())
    used.get(serverId).add(value)
    return value
  }

  const status = (serverId, state, error = null) => {
    emit('ssh:status', {
      serverId,
      state,
      error: error && { code: error.code, message: error.message },
    })
  }

  function secretsFor(server) {
    const prefix = `${server.id}\n${server.username}@${hostId(server)}\n${server.keyPath ?? ''}\n`
    return {
      get: async (kind) =>
        remember(server.id, memory.get(prefix + kind) ?? (await secrets.getSecret(server.id, kind))),
      async save(kind, value) {
        remember(server.id, value)
        if (await secrets.canPersist()) await secrets.saveSecret(server.id, kind, value)
        else memory.set(prefix + kind, value)
      },
    }
  }

  async function question(server, details) {
    const canPersist = details.canRemember ? await secrets.canPersist() : false
    const answer = await prompts.ask({
      ...details,
      serverId: server.id,
      serverName: server.name,
      target: `${server.username}@${hostId(server)}`,
      canPersist,
    })
    for (const value of answer.values) remember(server.id, value)
    return answer
  }

  function end(entry, error) {
    if (connections.get(entry.serverId) !== entry) return
    connections.delete(entry.serverId)
    prompts.cancel(entry.serverId, error ?? undefined)
    status(entry.serverId, error ? 'error' : 'disconnected', error)
  }

  async function connect(serverId) {
    const existing = connections.get(serverId)
    if (existing) {
      if (existing.client) status(serverId, 'connected')
      return existing.ready
    }
    const entry = { serverId, client: null, run: createLimiter(COMMANDS_AT_ONCE) }
    connections.set(serverId, entry)
    status(serverId, 'connecting')

    let stop = null
    entry.abort = (error) => stop?.(error)
    entry.ready = (async () => {
      const server = await stores.servers.getServer(serverId)
      if (!server) throw new CscError('INVALID_INPUT', 'That server is not saved.')
      if (connections.get(serverId) !== entry) throw new CscError('CANCELLED', 'Cancelled.')
      const opening = openConnection({
        server,
        secrets: secretsFor(server),
        knownHosts: stores.knownHosts,
        ask: (details) => question(server, details),
        timeoutMs,
        keepaliveMs,
        agent,
        home,
      })
      stop = (error) => {
        prompts.cancel(serverId, error)
        opening.abort(error)
      }
      const client = await opening.ready
      // Disconnected in the moment between signing in and getting here.
      if (connections.get(serverId) !== entry) {
        client.end()
        throw new CscError('CANCELLED', 'Cancelled.')
      }
      entry.server = server
      entry.client = client
      let problem = null
      client.on('error', (error) => {
        problem = new CscError('NOT_CONNECTED', `The connection was lost (${error.code ?? error.message}).`)
      })
      client.on('close', () => end(entry, problem ?? lost()))
      status(serverId, 'connected')
    })()

    try {
      await entry.ready
    } catch (error) {
      const known = error instanceof CscError ? error : new CscError('COMMAND_FAILED', 'Could not connect.')
      if (!(error instanceof CscError)) console.error('[ssh] connect:', error)
      end(entry, known.code === 'CANCELLED' ? null : known)
      throw known
    }
  }

  async function disconnect(serverId) {
    const entry = connections.get(serverId)
    if (!entry) return
    connections.delete(serverId)
    if (entry.client) entry.client.end()
    else entry.abort(new CscError('CANCELLED', 'Cancelled.'))
    prompts.cancel(serverId)
    status(serverId, 'disconnected')
  }

  function connected(serverId) {
    const entry = connections.get(serverId)
    if (!entry?.client) throw notConnected()
    return entry
  }

  const isRoot = (entry) => {
    entry.root ??= collect(entry.client, 'id -u', { timeoutMs }).then(
      ({ stdout }) => stdout.trim() === '0',
    )
    return entry.root
  }

  /** Finds how to use sudo, asking for the password once for all who wait. */
  function sudoAccess(entry) {
    entry.sudo ??= (async () => {
      if (await isRoot(entry)) return null
      const probe = (password) =>
        collect(entry.client, ':', { sudo: { password }, timeoutMs }).then(
          () => true,
          (error) => {
            if (error.code === 'SUDO_REQUIRED') return false
            throw error
          },
        )
      if (await probe(null)) return { password: null }
      for (let tries = 0; tries < SUDO_TRIES; tries += 1) {
        const { values } = await question(entry.server, { kind: 'sudo', retry: tries > 0 })
        const password = values[0] ?? ''
        if (await probe(password)) return { password }
      }
      throw new CscError('SUDO_REQUIRED', 'sudo did not accept the password.')
    })()
    // A failure is not remembered: the next command asks again.
    entry.sudo.catch(() => {
      entry.sudo = null
    })
    return entry.sudo
  }

  async function exec(serverId, script, { sudo = false, timeoutMs: limit = 30_000, input } = {}) {
    const entry = connected(serverId)
    const once = async () => {
      const access = sudo ? await sudoAccess(entry) : null
      return entry.run(() => {
        if (connections.get(serverId) !== entry) throw lost()
        return collect(entry.client, script, { sudo: access, input, timeoutMs: limit })
      })
    }
    try {
      return await once()
    } catch (error) {
      // The script never started, so it is safe to find the password again.
      if (!sudo || error.code !== 'SUDO_REQUIRED') throw error
      entry.sudo = null
      return once()
    }
  }

  function stream(serverId, script, { sudo = false, onData = () => {}, onEnd = () => {} } = {}) {
    const entry = connected(serverId)
    let handle = null
    let stopped = false
    const done = (result) => onEnd({ code: null, signal: null, error: null, ...result })
    const begin = (access) => {
      if (stopped) return done({})
      handle = start(entry.client, script, {
        sudo: access,
        onData,
        done: (result) => done(stopped ? {} : result),
      })
    }
    if (sudo) sudoAccess(entry).then(begin, (error) => done({ error }))
    else begin(null)
    return {
      stop() {
        stopped = true
        handle?.stop()
      },
    }
  }

  function openStream(serverId, script, { sudo = false, streamId = randomUUID() } = {}) {
    if (typeof streamId !== 'string' || !/^[\w-]{1,64}$/.test(streamId) || streams.has(streamId)) {
      throw new CscError('INVALID_INPUT', 'Bad stream id.')
    }
    let ended = false
    const handle = stream(serverId, script, {
      sudo,
      onData: (data, source) => emit('stream:data', { streamId, serverId, data, source }),
      onEnd: ({ code, error }) => {
        ended = true
        streams.delete(streamId)
        emit('stream:end', {
          streamId,
          serverId,
          code,
          error: error && { code: error.code, message: error.message },
        })
      },
    })
    if (!ended) streams.set(streamId, handle)
    return { streamId }
  }

  function sftp(serverId) {
    const entry = connected(serverId)
    entry.sftp ??= new Promise((resolve, reject) => {
      entry.client.sftp((error, session) => {
        if (error) {
          entry.sftp = null
          return reject(new CscError('COMMAND_FAILED', 'The server did not open a file session (SFTP).'))
        }
        session.on('close', () => {
          entry.sftp = null
        })
        resolve(session)
      })
    })
    return entry.sftp
  }

  function shell(serverId, window = {}) {
    const entry = connected(serverId)
    return new Promise((resolve, reject) => {
      entry.client.shell({ term: 'xterm-256color', ...window }, (error, channel) => {
        if (error) reject(new CscError('COMMAND_FAILED', 'The server did not open a terminal.'))
        else resolve(channel)
      })
    })
  }

  return {
    connect,
    disconnect,
    disconnectAll: () => Promise.all([...connections.keys()].map(disconnect)),
    exec: async (...args) => exec(...args),
    stream,
    openStream,
    stopStream: (streamId) => streams.get(streamId)?.stop(),
    sftp: async (serverId) => sftp(serverId),
    shell: async (serverId, window) => shell(serverId, window),
    /** `connected`, `connecting` or `disconnected`. */
    state(serverId) {
      const entry = connections.get(serverId)
      if (!entry) return 'disconnected'
      return entry.client ? 'connected' : 'connecting'
    },
    /** A function that replaces every secret CSC knows for this server. */
    async redactor(serverId) {
      const secretValues = new Set(used.get(serverId))
      const kinds = ['password', 'passphrase', 'sudo']
      const projects = (await stores.projects?.list(serverId))?.projects ?? []
      for (const kind of [...kinds, ...projects.map((project) => `db:${project.id}`)]) {
        secretValues.add(await secrets.getSecret(serverId, kind))
      }
      // Longest first, so that one secret inside another does not leave the rest behind.
      const hidden = [...secretValues]
        .filter((value) => typeof value === 'string' && value.length >= 3)
        .sort((a, b) => b.length - a.length)
      return (text) => hidden.reduce((result, value) => result.replaceAll(value, '[hidden]'), String(text))
    },
    /** Drops what a prompt remembered, so that a password saved since then is the one used. */
    forgetPassword(serverId) {
      for (const key of memory.keys()) {
        if (key.startsWith(`${serverId}\n`) && key.endsWith('\npassword')) memory.delete(key)
      }
    },
    answerPrompt: (payload) => prompts.answer(payload),
    async hostKey(serverId) {
      const server = await stores.servers.getServer(serverId)
      if (!server) return null
      const saved = (await stores.knownHosts.read())[hostId(server)]
      return saved ? { type: saved.type, fingerprint: saved.fingerprint } : null
    },
    async forgetHostKey(serverId) {
      const server = await stores.servers.getServer(serverId)
      if (!server) throw new CscError('INVALID_INPUT', 'That server is not saved.')
      await stores.knownHosts.update((hosts) => {
        const rest = { ...hosts }
        delete rest[hostId(server)]
        return rest
      })
    },
    quote,
  }
}
