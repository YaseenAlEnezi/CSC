// Runs work on a server that may first have to connect, which can need the person:
// a password, a host key, sudo. The AI is then told to wait instead of being left hanging.
import { CscError } from '../../../shared/errors.js'

export const WAITING =
  'CSC is waiting for the person to answer a question about this server. Ask them to look at the CSC window, then try again.'
const SLOW = 'The server has not answered yet. Try again in a moment.'

export function createConnector({ ipc, ssh, ui, stores, deadlineMs = 45_000 }) {
  /** Open questions, by their id. */
  const open = new Map()
  const listeners = new Set()

  ipc.on('prompt:request', (prompt) => {
    if (prompt.closed) return void open.delete(prompt.id)
    open.set(prompt.id, prompt.serverId)
    for (const listener of listeners) listener(prompt.serverId)
  })

  const asked = (serverId) => [...open.values()].includes(serverId)

  /** Connects if needed. A window is opened for it, so that a question can be seen. */
  async function connect(serverId) {
    if (ssh.state(serverId) !== 'connected') await ui.ensureWindow()
    await ssh.connect(serverId)
  }

  /** Resolves with what `work` resolves with, unless a question or the deadline comes first. */
  async function reach(serverId, work, { limit = deadlineMs } = {}) {
    const blocked = async () => {
      const server = await stores.servers.getServer(serverId)
      ui.attention('CSC needs you', `Answer a question about ${server?.name ?? 'a server'} for the AI.`)
      return new CscError('CANCELLED', WAITING)
    }
    if (asked(serverId)) throw await blocked()
    let listener
    let timer
    const interrupted = new Promise((_resolve, reject) => {
      listener = (id) => id === serverId && blocked().then(reject, reject)
      listeners.add(listener)
      timer = setTimeout(() => reject(new CscError('TIMEOUT', SLOW)), limit)
    })
    const done = connect(serverId).then(work)
    // The work goes on after a question, and its failure has no one left to tell.
    done.catch(() => {})
    try {
      return await Promise.race([done, interrupted])
    } finally {
      clearTimeout(timer)
      listeners.delete(listener)
    }
  }

  return { connect, reach, asked }
}
