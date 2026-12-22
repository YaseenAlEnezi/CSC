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

export function register({ ipc, stores, ssh }) {
  ipc.handle('servers:list', () => stores.servers.list())

  ipc.handle('servers:save', (payload) =>
    stores.servers.save(payload?.server, {
      async onChange(before, after) {
        const moved = endpointChanged(before, after)
        if (moved || before.auth !== after.auth) await ssh.disconnect?.(before.id)
        // Removed before the new address is written: a saved secret never follows it.
        if (moved) await stores.secrets.deleteSecrets(before.id)
      },
    }),
  )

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
