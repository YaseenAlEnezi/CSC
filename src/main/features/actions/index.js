// IPC operations of the "actions" feature: saved lists of commands, run in order.
import { randomBytes } from 'node:crypto'
import { CscError } from '../../../shared/errors.js'
import { actionScript, markerReader } from './script.js'
import { actionFields } from './validate.js'

export function register({ ipc, stores, ssh }) {
  const { actions } = stores
  /** Runs in progress, by their id. */
  const runs = new Map()
  const isRunning = (serverId, id) =>
    [...runs.values()].some((run) => run.serverId === serverId && run.actionId === id)

  const handle = (channel, operation) =>
    ipc.handle(channel, (payload) => {
      if (typeof payload?.serverId !== 'string' || !payload.serverId) {
        throw new CscError('INVALID_INPUT', 'No server was chosen.')
      }
      return operation(payload)
    })

  function idle(serverId, id) {
    if (isRunning(serverId, id)) throw new CscError('COMMAND_FAILED', 'This action is running.')
  }

  handle('actions:list', async ({ serverId }) =>
    (await actions.list(serverId)).map((action) => ({ ...action, running: isRunning(serverId, action.id) })),
  )

  handle('actions:save', ({ serverId, action }) => {
    const fields = actionFields(action)
    if (action.id) idle(serverId, action.id)
    return actions.save(serverId, action.id, fields)
  })

  handle('actions:delete', async ({ serverId, id }) => {
    idle(serverId, id)
    await actions.remove(serverId, id)
  })

  // Starts in the background. Progress arrives as `actions:event`.
  handle('actions:run', async ({ serverId, runId, id }) => {
    const action = await actions.get(serverId, id)
    if (typeof runId !== 'string' || !/^[\w-]{1,64}$/.test(runId) || runs.has(runId)) {
      throw new CscError('INVALID_INPUT', 'Bad run id.')
    }
    idle(serverId, id)

    const marker = `csc-step-${randomBytes(8).toString('hex')}`
    const send = (event) => ipc.emit('actions:event', { runId, serverId, ...event })
    const run = { serverId, actionId: id, cancelled: false, step: 0 }
    const reader = markerReader(marker, {
      onText: (data) => send({ type: 'output', data }),
      onStep(index) {
        run.step = index
        send({ type: 'step', index })
      },
    })

    async function finish({ code, error }) {
      reader.end()
      const passed = !error && code === 0 && run.step === action.steps.length
      const status = run.cancelled ? 'cancelled' : passed ? 'success' : 'failed'
      let message = null
      if (status === 'failed') {
        if (error) message = error instanceof CscError ? error.message : 'Something went wrong. See the app log.'
        else if (code === 0) message = 'A command ended the run early with "exit".'
        else message = `Command ${run.step + 1} failed with exit code ${code ?? 'unknown'}.`
        if (error && !(error instanceof CscError)) console.error('[actions]', error)
      }
      try {
        await actions.ran(serverId, id, { status, at: new Date().toISOString() })
      } catch (failure) {
        console.error('[actions]', failure)
      } finally {
        runs.delete(runId)
        send({ type: 'end', status, message })
      }
    }

    let ended
    run.done = new Promise((resolve) => {
      ended = resolve
    })
    runs.set(runId, run)
    try {
      run.handle = ssh.stream(serverId, actionScript(action.steps, marker), {
        onData: reader.push,
        onEnd: (result) => finish(result).then(ended),
      })
    } catch (error) {
      runs.delete(runId)
      throw error
    }
  })

  ipc.handle('actions:cancel', (payload) => {
    const run = runs.get(payload?.runId)
    if (!run) return
    run.cancelled = true
    run.handle.stop()
  })

  return { wait: (runId) => runs.get(runId)?.done }
}
