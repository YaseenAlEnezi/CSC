import { EVENT_CHANNELS, INVOKE_CHANNELS } from '../shared/channels.js'
import { CscError } from '../shared/errors.js'

const failure = (code, message) => ({ ok: false, error: { code, message } })

/**
 * The only way a handler gets onto ipcMain. It refuses unlisted channels, checks
 * who is asking, and turns every outcome into `{ ok, data }` or `{ ok, error }`.
 *
 * @param {{ ipcMain: any, isTrustedSender: (event: any) => boolean, send: (channel: string, payload: unknown) => void }} options
 */
export function createIpc({ ipcMain, isTrustedSender, send }) {
  const handlers = new Map()
  const listeners = new Map()
  return {
    handle(channel, handler) {
      if (!INVOKE_CHANNELS.includes(channel)) throw new Error(`Unlisted channel: ${channel}`)
      handlers.set(channel, handler)
      ipcMain.handle(channel, async (event, payload) => {
        if (!isTrustedSender(event)) return failure('PERMISSION_DENIED', 'Request refused.')
        try {
          return { ok: true, data: await handler(payload) }
        } catch (error) {
          if (error instanceof CscError) return failure(error.code, error.message)
          // Unknown errors can carry paths or command text, so they stay in the main process.
          console.error(`[ipc] ${channel}:`, error)
          return failure('COMMAND_FAILED', 'Something went wrong. See the app log for details.')
        }
      })
    },
    emit(channel, payload) {
      if (!EVENT_CHANNELS.includes(channel)) throw new Error(`Unlisted event: ${channel}`)
      send(channel, payload)
      for (const listener of listeners.get(channel) ?? []) listener(payload)
    },
    /** Runs a handler for the main process itself. It throws what the handler throws. */
    async call(channel, payload) {
      const handler = handlers.get(channel)
      if (!handler) throw new Error(`No handler: ${channel}`)
      return handler(payload)
    },
    /** Hears an event in the main process. Returns a function that stops it. */
    on(channel, listener) {
      if (!EVENT_CHANNELS.includes(channel)) throw new Error(`Unlisted event: ${channel}`)
      if (!listeners.has(channel)) listeners.set(channel, new Set())
      listeners.get(channel).add(listener)
      return () => listeners.get(channel).delete(listener)
    },
  }
}
