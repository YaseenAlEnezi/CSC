import { CscError } from '../../../shared/errors.js'
import { logCommands } from './commands.js'

export function register({ ipc, ssh }) {
  // The output arrives as `stream:data` and `stream:end`; `stream:stop` ends it.
  ipc.handle('logs:start', async (payload) => {
    const { probe, follow, missing } = logCommands(payload?.source, payload?.lines)
    const { stdout, stderr } = await ssh.exec(payload.serverId, probe)
    const access = stdout.trim()
    if (access === 'missing') throw missing
    if (access !== 'plain' && access !== 'sudo') {
      throw new CscError('COMMAND_FAILED', `Could not open the log. ${stderr.trim().slice(0, 300)}`)
    }
    return ssh.openStream(payload.serverId, follow, {
      sudo: access === 'sudo',
      streamId: payload.streamId,
    })
  })
}
