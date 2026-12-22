import { SUMMARY_SCRIPT } from '../overview/commands.js'
import { parseSummary } from '../overview/parse.js'

export function register({ ipc, ssh }) {
  ipc.handle('home:read', async ({ serverId } = {}) => {
    const { stdout } = await ssh.exec(serverId, SUMMARY_SCRIPT, { timeoutMs: 20_000 })
    return parseSummary(stdout)
  })
}
