// IPC operations of the "pm2" feature.
import { CscError } from '../../../shared/errors.js'
import * as commands from './commands.js'
import { parseProcesses } from './parse.js'

const NO_DAEMON = /^csc-no-daemon$/m

function serverOf(payload) {
  if (typeof payload?.serverId !== 'string' || !payload.serverId) {
    throw new CscError('INVALID_INPUT', 'No server was chosen.')
  }
  return payload.serverId
}

function processOf(payload) {
  if (!Number.isSafeInteger(payload.id) || payload.id < 0) {
    throw new CscError('INVALID_INPUT', 'That is not a PM2 process.')
  }
  return payload.id
}

const missing = () => new CscError('TOOL_MISSING', 'PM2 is not installed for this user on the server.')
const stopped = () => new CscError('COMMAND_FAILED', 'PM2 is not running on this server.')

export function register({ ipc, ssh }) {
  async function run(serverId, script) {
    const { code, stdout, stderr } = await ssh.exec(serverId, script, { timeoutMs: 120_000 })
    if (code === 127) throw missing()
    if (code !== 0) {
      // Only PM2's own error lines: the rest of the output is not ours to show.
      const detail = `${stdout}\n${stderr}`
        .split('\n')
        .filter((line) => line.includes('[ERROR]'))
        .join(' ')
        .slice(0, 300)
      throw new CscError('COMMAND_FAILED', detail || `PM2 failed with exit code ${code}.`)
    }
    return stdout
  }

  async function change(serverId, script) {
    if (NO_DAEMON.test(await run(serverId, script))) throw stopped()
  }

  ipc.handle('pm2:list', async (payload) => {
    const output = await run(serverOf(payload), commands.list)
    if (NO_DAEMON.test(output)) return { running: false, processes: [] }
    return { running: true, processes: parseProcesses(output) }
  })

  ipc.handle('pm2:action', async (payload) => {
    const serverId = serverOf(payload)
    if (!commands.ACTIONS.includes(payload.action)) {
      throw new CscError('INVALID_INPUT', 'Unknown action.')
    }
    await change(serverId, commands.action(payload.action, processOf(payload)))
  })

  ipc.handle('pm2:save', (payload) => change(serverOf(payload), commands.save))

  ipc.handle('pm2:logs', async (payload) => {
    const serverId = serverOf(payload)
    const id = processOf(payload)
    await change(serverId, commands.check)
    return ssh.openStream(serverId, commands.logs(id), { streamId: payload.streamId })
  })
}
