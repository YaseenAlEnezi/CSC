// IPC operations of the "docker" feature.
import { CscError } from '../../../shared/errors.js'
import * as commands from './commands.js'
import { parseContainers, parseStats } from './parse.js'

const NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,254}$/
const DENIED = /permission denied.*docker|docker.*permission denied/i

function serverOf(payload) {
  if (typeof payload?.serverId !== 'string' || !payload.serverId) {
    throw new CscError('INVALID_INPUT', 'No server was chosen.')
  }
  return payload.serverId
}

function containerOf(payload) {
  if (typeof payload.id !== 'string' || !NAME.test(payload.id)) {
    throw new CscError('INVALID_INPUT', 'That is not a container.')
  }
  return payload.id
}

function failure({ code, stderr }) {
  if (code === 127) return new CscError('TOOL_MISSING', 'Docker is not installed on this server.')
  const detail = stderr.trim().slice(0, 300) || `exit code ${code}`
  return new CscError(DENIED.test(stderr) ? 'PERMISSION_DENIED' : 'COMMAND_FAILED', `Docker: ${detail}`)
}

export function register({ ipc, ssh }) {
  /** Runs without sudo first, and with it only if the Docker socket is denied. */
  async function run(serverId, script, options) {
    let sudo = false
    let result = await ssh.exec(serverId, script, options)
    if (result.code !== 0 && DENIED.test(result.stderr)) {
      sudo = true
      result = await ssh.exec(serverId, script, { ...options, sudo })
    }
    if (result.code !== 0) throw failure(result)
    return { ...result, sudo }
  }

  ipc.handle('docker:list', async (payload) => {
    const { stdout } = await run(serverOf(payload), commands.list)
    return parseContainers(stdout)
  })

  // Separate from the list, because `docker stats` takes a few seconds.
  ipc.handle('docker:stats', async (payload) => {
    const { stdout } = await run(serverOf(payload), commands.stats)
    return parseStats(stdout)
  })

  ipc.handle('docker:action', async (payload) => {
    const serverId = serverOf(payload)
    if (!Object.hasOwn(commands.ACTIONS, payload.action)) {
      throw new CscError('INVALID_INPUT', 'Unknown action.')
    }
    // Stopping waits for the container, which can take a while.
    await run(serverId, commands.action(payload.action, containerOf(payload)), { timeoutMs: 120_000 })
  })

  ipc.handle('docker:logs', async (payload) => {
    const serverId = serverOf(payload)
    const container = containerOf(payload)
    const { sudo } = await run(serverId, commands.check(container))
    return ssh.openStream(serverId, commands.logs(container), { sudo, streamId: payload.streamId })
  })
}
