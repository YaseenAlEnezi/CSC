import { clipboard, shell } from 'electron'
import { createTerminals } from './sessions.js'
import { checkSettings, webLink } from './settings.js'

export function register({ ipc, stores, ssh }) {
  const terminals = createTerminals({ ssh, emit: ipc.emit })

  ipc.handle('terminal:open', (payload) => terminals.open(payload))
  ipc.handle('terminal:write', (payload) => terminals.write(payload))
  ipc.handle('terminal:resize', (payload) => terminals.resize(payload))
  ipc.handle('terminal:ack', (payload) => terminals.ack(payload))
  ipc.handle('terminal:close', (payload) => terminals.close(payload))

  ipc.handle('terminal:settings', async () => {
    const { terminalTheme, fontSize } = await stores.settings.read()
    return { theme: terminalTheme, fontSize }
  })
  ipc.handle('terminal:save-settings', async (payload) => {
    const next = checkSettings(payload)
    await stores.settings.update((settings) => ({ ...settings, ...next }))
  })

  ipc.handle('terminal:open-link', (payload) => shell.openExternal(webLink(payload?.url)))
  // The renderer has no clipboard read permission, so both go through here.
  ipc.handle('terminal:copy', (payload) => clipboard.writeText(String(payload?.text ?? '')))
  ipc.handle('terminal:paste', () => clipboard.readText())
}
