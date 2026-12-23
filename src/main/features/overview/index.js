import { OVERVIEW_SCRIPT } from './commands.js'
import { createCounters, parseOverview } from './parse.js'

export function register({ ipc, ssh }) {
  const earlierThan = createCounters()
  ipc.handle('overview:read', async ({ serverId } = {}) => {
    const { stdout } = await ssh.exec(serverId, OVERVIEW_SCRIPT, { timeoutMs: 20_000 })
    return parseOverview(stdout, (found) => earlierThan(serverId, found))
  })
}
