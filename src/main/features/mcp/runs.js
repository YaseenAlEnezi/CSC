// Everything an AI asks to change is a run: it waits for the person, then runs.
import { randomUUID } from 'node:crypto'
import { CscError } from '../../../shared/errors.js'
import { visible } from '../../../shared/mcp/visible.js'

const MAX_WAITING = 5
const KEPT = 50
// A little more than what is shown, so that a secret cut in half is never in view.
const OUTPUT_KEPT = 68 * 1024

export const FINAL = Object.freeze(['success', 'failed', 'denied', 'expired', 'cancelled'])

/**
 * @param {{ allowed: (run: any) => Promise<boolean>, onAsk: (run: any) => void,
 *   onChange: () => void, onEnd: (run: any) => void, expiryMs?: number }} options
 *   `allowed` is asked again right before the work starts.
 */
export function createRuns({ allowed, onAsk, onChange, onEnd, expiryMs = 5 * 60_000 }) {
  const runs = new Map()
  /** What "Allow until CSC closes" covers. */
  const grants = new Set()
  const waiting = () => [...runs.values()].filter((run) => run.state === 'waiting_for_approval')

  function set(run, state, message = null) {
    if (FINAL.includes(run.state)) return
    run.state = state
    run.message = message
    if (FINAL.includes(state)) {
      clearTimeout(run.timer)
      run.finishedAt = new Date().toISOString()
      onEnd(run)
    }
    run.listeners.forEach((listener) => listener())
    onChange()
  }

  function forget() {
    const finished = [...runs.values()].filter((run) => FINAL.includes(run.state))
    for (const run of finished.slice(0, Math.max(0, runs.size - KEPT))) runs.delete(run.id)
  }

  async function execute(run) {
    set(run, 'running')
    try {
      if (!(await allowed(run))) {
        return set(run, 'cancelled', 'AI access to this server was turned off before it started.')
      }
      if (run.stopped) return set(run, 'cancelled')
      const result = await run.start(run)
      set(run, run.stopped && result.state !== 'success' ? 'cancelled' : result.state, result.message ?? null)
    } catch (error) {
      if (!(error instanceof CscError)) console.error('[mcp] run:', error)
      const message = error instanceof CscError ? error.message : 'Something went wrong in CSC. See its log.'
      set(run, run.stopped ? 'cancelled' : 'failed', message)
    }
  }

  return {
    /**
     * @param {{ key: string, grant: string | null, app: any, connection: string, serverId: string,
     *   serverName: string, tool: string, target: string, title: string, facts: [string, string][],
     *   code?: { label: string, text: string }, sudo?: boolean, note?: string,
     *   start: (run: any) => Promise<{ state: string, message?: string }> }} request
     *   `key` is the same for the same request, so that asking twice shows one question.
     */
    request({ connection, ...request }) {
      const same = waiting().find((run) => run.key === request.key)
      if (same) {
        same.connections.add(connection)
        return same
      }
      const granted = request.grant !== null && grants.has(request.grant)
      if (!granted && waiting().length >= MAX_WAITING) {
        throw new CscError('COMMAND_FAILED', 'Too many requests are waiting for the person. Wait until they are answered.')
      }
      const run = {
        ...request,
        id: randomUUID(),
        connections: new Set([connection]),
        state: 'waiting_for_approval',
        message: null,
        output: '',
        createdAt: new Date().toISOString(),
        expiresAt: Date.now() + expiryMs,
        finishedAt: null,
        listeners: new Set(),
        stopped: false,
        stop: null,
      }
      run.append = (text) => {
        run.output = (run.output + text).slice(-OUTPUT_KEPT)
      }
      runs.set(run.id, run)
      forget()
      if (granted) execute(run)
      else {
        run.timer = setTimeout(() => set(run, 'expired', 'Nobody answered within 5 minutes.'), expiryMs)
        run.timer.unref?.()
        onChange()
        onAsk(run)
      }
      return run
    },

    /** The person's answer: `deny`, `once` or `session`. */
    answer(id, answer) {
      const run = runs.get(id)
      if (run?.state !== 'waiting_for_approval') return
      if (answer !== 'once' && answer !== 'session') return set(run, 'denied', 'The person denied it.')
      if (answer === 'session' && run.grant !== null) grants.add(run.grant)
      clearTimeout(run.timer)
      execute(run)
    },

    get: (id) => runs.get(id) ?? null,
    list: () => [...runs.values()].reverse(),

    /** Resolves when the run ends, or after `ms`. With `anyChange`, at the next change. */
    wait(run, ms, { anyChange = false } = {}) {
      if (FINAL.includes(run.state) || ms <= 0) return Promise.resolve()
      return new Promise((resolve) => {
        const done = () => {
          clearTimeout(timer)
          run.listeners.delete(listener)
          resolve()
        }
        const listener = () => (anyChange || FINAL.includes(run.state)) && done()
        const timer = setTimeout(done, ms)
        run.listeners.add(listener)
      })
    },

    /** Returns whether there was anything to stop. */
    cancel(id) {
      const run = runs.get(id)
      if (!run || FINAL.includes(run.state)) return false
      if (run.state === 'waiting_for_approval') {
        set(run, 'cancelled')
        return true
      }
      run.stopped = true
      run.stop?.()
      return true
    },

    /** Drops questions and permissions of a server or an app, or all of them. Running work goes on. */
    revoke({ serverId, appId } = {}) {
      const matches = (server, app) => (!serverId || server === serverId) && (!appId || app === appId)
      for (const grant of grants) {
        const [app, server] = JSON.parse(grant)
        if (matches(server, app)) grants.delete(grant)
      }
      for (const run of waiting()) {
        if (matches(run.serverId, run.app.id)) set(run, 'cancelled', 'AI access was changed in CSC.')
      }
    },

    /** An AI app closed. Its questions go, unless another copy of it asks the same. */
    drop(connection) {
      for (const run of waiting()) {
        run.connections.delete(connection)
        if (!run.connections.size) set(run, 'cancelled', 'The AI app closed.')
      }
    },

    /** The questions, as the window shows them. */
    pending: () =>
      waiting().map((run) => ({
        id: run.id,
        app: run.app.name,
        serverName: run.serverName,
        title: run.title,
        facts: run.facts.map(([label, value]) => [label, visible(value)]),
        code: run.code ? { label: run.code.label, text: visible(run.code.text) } : null,
        sudo: Boolean(run.sudo),
        note: run.note ?? null,
        canRemember: run.grant !== null,
        expiresAt: run.expiresAt,
      })),

    close() {
      for (const run of waiting()) set(run, 'cancelled', 'CSC is closing.')
      grants.clear()
    },
  }
}
