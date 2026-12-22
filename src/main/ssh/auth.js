import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import ssh2 from 'ssh2'
import { CscError } from '../../shared/errors.js'

const DEFAULT_KEYS = ['id_ed25519', 'id_ecdsa', 'id_rsa']
const TRIES = 3

export function defaultAgent() {
  if (process.platform === 'win32') return '\\\\.\\pipe\\openssh-ssh-agent'
  return process.env.SSH_AUTH_SOCK || null
}

const expand = (path, home) => (/^~($|[/\\])/.test(path) ? join(home, path.slice(1)) : path)

async function readKey(path) {
  try {
    const data = await readFile(path)
    const parsed = ssh2.utils.parseKey(data)
    if (!(parsed instanceof Error)) return { data, encrypted: false }
    if (/passphrase|encrypted/i.test(parsed.message)) return { data, encrypted: true }
    return { problem: `${path} is not a private key that CSC can read.` }
  } catch (error) {
    return { problem: `Could not read ${path} (${error.code ?? error.message}).` }
  }
}

/**
 * ssh2's authHandler, in this order: SSH agent, key file or default keys, saved
 * password, then ask. A key file named for the server that needs no passphrase
 * goes before the agent, so that a full agent cannot use up the server's attempts.
 *
 * Secrets are only handed back through `accepted()`, which the caller reads after
 * the server has let us in.
 */
export function createAuth({ server, secrets, ask, abort, agent = defaultAgent(), home = homedir() }) {
  const username = server.username
  const method = server.auth ?? 'auto'
  const fromServer = { left: null, partial: false }
  const kept = []
  let current = null
  let problem = null

  const allowed = (name) => !fromServer.left || fromServer.left.includes(name)

  /** Offers one attempt and reports whether the server took it as a step forward. */
  async function* attempt(value, secret = null) {
    current = secret
    yield value
    const partial = fromServer.partial
    if (partial && current) kept.push(current)
    current = null
    return partial
  }

  async function* key(path, named) {
    const file = await readKey(path)
    if (file.problem) {
      if (named) problem = file.problem
      return false
    }
    const value = { type: 'publickey', username, key: file.data }
    if (!file.encrypted) return yield* attempt(value)

    const opens = (passphrase) => !(ssh2.utils.parseKey(file.data, passphrase) instanceof Error)
    const saved = await secrets.get('passphrase')
    if (saved && opens(saved)) return yield* attempt({ ...value, passphrase: saved })
    for (let tries = 0; tries < TRIES; tries += 1) {
      const answer = await ask({ kind: 'passphrase', keyPath: path, retry: tries > 0, canRemember: true })
      const passphrase = answer.values[0] ?? ''
      if (!opens(passphrase)) continue
      const secret = answer.remember ? { kind: 'passphrase', value: passphrase } : null
      return yield* attempt({ ...value, passphrase }, secret)
    }
    problem = `The passphrase for ${path} was not correct.`
    return false
  }

  async function* keys() {
    const named = server.keyPath ? expand(server.keyPath, home) : null
    const paths = named ? [named] : DEFAULT_KEYS.map((name) => join(home, '.ssh', name))
    let progressed = false
    const agentAttempt = () => attempt({ type: 'agent', username, agent })
    let namedIsOpen = false
    if (named) {
      const file = await readKey(named)
      namedIsOpen = !file.problem && !file.encrypted
    }
    if (agent && !namedIsOpen && allowed('publickey')) progressed = yield* agentAttempt()
    for (const path of paths) {
      if (progressed || !allowed('publickey')) break
      progressed = yield* key(path, Boolean(named))
    }
    if (agent && namedIsOpen && !progressed && allowed('publickey')) progressed = yield* agentAttempt()
    return progressed
  }

  function interactive(saved, used) {
    return {
      type: 'keyboard-interactive',
      username,
      prompt: (name, instructions, _language, prompts, finish) => {
        if (prompts.length === 0) return finish([])
        const isPassword =
          prompts.length === 1 && !prompts[0].echo && /password/i.test(prompts[0].prompt)
        if (isPassword && saved && !used.saved) {
          used.saved = true
          return finish([saved])
        }
        ask({
          kind: 'keyboard',
          title: name,
          instructions,
          prompts: prompts.map(({ prompt, echo }) => ({ prompt, echo: Boolean(echo) })),
          canRemember: isPassword,
        }).then(({ values, remember }) => {
          if (isPassword && remember) current = { kind: 'password', value: values[0] ?? '' }
          finish(values)
        }, abort)
      },
    }
  }

  async function* passwords() {
    const saved = await secrets.get('password')
    const used = { saved: false }
    if (saved && allowed('password')) {
      used.saved = true
      if (yield* attempt({ type: 'password', username, password: saved })) return true
    }
    for (let tries = 0; tries < TRIES && allowed('password'); tries += 1) {
      const retry = tries > 0 || used.saved
      const { values, remember } = await ask({ kind: 'password', retry, canRemember: true })
      const password = values[0] ?? ''
      const secret = remember ? { kind: 'password', value: password } : null
      if (yield* attempt({ type: 'password', username, password }, secret)) return true
    }
    // Reached when the server only takes keyboard-interactive, or wants it as well.
    for (let tries = 0; tries < TRIES && allowed('keyboard-interactive'); tries += 1) {
      if (yield* attempt(interactive(saved, used))) return true
    }
    return false
  }

  async function* plan() {
    // Costs no attempt, and tells us which methods the server accepts.
    yield { type: 'none', username }
    // A server can ask for several methods in a row, in any order.
    for (let step = 0; step < 4; step += 1) {
      let progressed = false
      if (method !== 'password') progressed = yield* keys()
      if (!progressed && (method !== 'key' || fromServer.partial)) progressed = yield* passwords()
      if (!progressed) return
    }
  }

  const steps = plan()

  return {
    handler(methodsLeft, partialSuccess, callback) {
      fromServer.left = methodsLeft
      fromServer.partial = Boolean(partialSuccess)
      steps.next().then(({ done, value }) => callback(done ? false : value), abort)
    },
    /** Secrets the server accepted and the person asked to remember. */
    accepted: () => (current ? [...kept, current] : [...kept]),
    failure: () =>
      new CscError(
        'AUTH_FAILED',
        problem ?? `The server did not accept the sign-in for ${username}.`,
      ),
  }
}
