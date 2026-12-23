import { homedir } from 'node:os'
import { join } from 'node:path'
import { CscError } from '../../shared/errors.js'
import { readSshConfig } from '../ssh-config.js'
import { endpointChanged } from './servers.js'

const requireId = (payload) => {
  if (typeof payload?.serverId !== 'string' || !payload.serverId) {
    throw new CscError('INVALID_INPUT', 'No server was named.')
  }
  return payload.serverId
}

/** `undefined` leaves the saved password as it is, `null` removes it. */
function requirePassword(password) {
  if (password === undefined || password === null) return password
  if (typeof password !== 'string' || !password || password.length > 1024) {
    throw new CscError('INVALID_INPUT', 'That password cannot be saved.')
  }
  return password
}

export function register({ ipc, stores, ssh }) {
  ipc.handle('servers:list', () => stores.servers.list())

  // Only says whether there is one. The password itself goes to the window in
  // `servers:reveal-password`, when the person asks to see or copy it.
  ipc.handle('servers:password-info', async (payload) => ({
    saved:
      typeof payload?.serverId === 'string' &&
      (await stores.secrets.getSecret(payload.serverId, 'password')) !== null,
    canPersist: await stores.secrets.canPersist(),
  }))

  ipc.handle('servers:reveal-password', (payload) =>
    stores.secrets.getSecret(requireId(payload), 'password'),
  )

  ipc.handle('servers:save', async (payload) => {
    const password = requirePassword(payload?.password)
    const saved = await stores.servers.save(payload?.server, {
      async onChange(before, after) {
        const moved = endpointChanged(before, after)
        if (moved || before.auth !== after.auth) await ssh.disconnect?.(before.id)
        // Removed before the new address is written: a saved secret never follows it.
        if (moved) await stores.secrets.deleteSecrets(before.id)
      },
    })
    if (password !== undefined) ssh.forgetPassword?.(saved.id)
    try {
      if (password === null) await stores.secrets.deleteSecret(saved.id, 'password')
      else if (password) await stores.secrets.saveSecret(saved.id, 'password', password)
    } catch (error) {
      // The server is already written, so failing here would make a retry add it twice.
      console.error('[servers] password:', error)
      return { ...saved, passwordFailed: true }
    }
    return saved
  })

  ipc.handle('servers:delete', async (payload) => {
    const serverId = requireId(payload)
    await stores.servers.remove(serverId, {
      async onDelete() {
        await ssh.disconnect?.(serverId)
        await stores.secrets.deleteSecrets(serverId)
      },
    })
  })

  ipc.handle('servers:import-ssh-config', async () => {
    const { servers, ...skipped } = await readSshConfig()
    return { ...(await stores.servers.addMany(servers)), ...skipped }
  })

  ipc.handle('servers:choose-key-file', async () => {
    const { BrowserWindow, dialog } = await import('electron')
    const { canceled, filePaths } = await dialog.showOpenDialog(BrowserWindow.getFocusedWindow(), {
      title: 'Choose an SSH key file',
      defaultPath: join(homedir(), '.ssh'),
      properties: ['openFile', 'showHiddenFiles'],
    })
    return canceled ? null : filePaths[0]
  })
}
