import { EVENT_CHANNELS, INVOKE_CHANNELS } from './channels.js'

const refused = (channel) => ({
  ok: false,
  error: { code: 'INVALID_INPUT', message: `Unknown channel: ${String(channel)}` },
})

/** Builds the `window.csc` object from Electron's ipcRenderer. */
export function createBridge(ipcRenderer) {
  return Object.freeze({
    invoke(channel, payload) {
      if (!INVOKE_CHANNELS.includes(channel)) return Promise.resolve(refused(channel))
      return ipcRenderer.invoke(channel, payload)
    },
    on(channel, handler) {
      if (!EVENT_CHANNELS.includes(channel)) throw new Error(refused(channel).error.message)
      const listener = (_event, payload) => handler(payload)
      ipcRenderer.on(channel, listener)
      return () => ipcRenderer.removeListener(channel, listener)
    },
  })
}
