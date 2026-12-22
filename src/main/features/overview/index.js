import { OVERVIEW_SCRIPT } from './commands.js'
import { parseOverview } from './parse.js'

export function register({ ipc, ssh }) {
  ipc.handle('overview:read', async ({ serverId } = {}) => {
    const { stdout } = await ssh.exec(serverId, OVERVIEW_SCRIPT, { timeoutMs: 20_000 })
    return parseOverview(stdout)
  })
}
