import { CscError } from '../../../shared/errors.js'
import { actionScript, listScript } from './commands.js'
import { parseServices } from './parse.js'

// systemd itself gives a unit 90 seconds to stop.
const ACTION_TIMEOUT_MS = 100_000

export function register({ ipc, ssh }) {
  ipc.handle('services:list', async (payload) => {
    const { code, stdout, stderr } = await ssh.exec(payload?.serverId, listScript)
    if (code !== 0) {
      throw new CscError('COMMAND_FAILED', `Could not list services. ${stderr.trim().slice(0, 300)}`)
    }
    return parseServices(stdout)
  })

  ipc.handle('services:action', async (payload) => {
    const script = actionScript(payload?.action, payload?.name)
    const { code, stderr } = await ssh.exec(payload.serverId, script, {
      sudo: true,
      timeoutMs: ACTION_TIMEOUT_MS,
    })
    if (code !== 0) {
      throw new CscError(
        'COMMAND_FAILED',
        stderr.trim().slice(0, 300) || `systemctl ${payload.action} failed.`,
      )
    }
  })
}
