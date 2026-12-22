import { notBuilt } from '../not-built.js'

// T2 owns the server library operations.
export function register({ ipc, stores }) {
  ipc.handle('servers:list', () => stores.servers.list())
  for (const channel of ['servers:save', 'servers:delete', 'servers:import-ssh-config']) {
    ipc.handle(channel, notBuilt)
  }
}
