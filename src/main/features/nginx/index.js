// IPC operations of the "nginx" feature.
import { createHash } from 'node:crypto'
import { CscError } from '../../../shared/errors.js'
import { domains, port } from '../projects/validate.js'
import * as commands from './commands.js'

const MAX_SITE = 256 * 1024
const hashOf = (text) => createHash('sha256').update(text).digest('hex')

function failure({ code, stdout, stderr }, name) {
  const { EXIT } = commands
  const detail = `${stderr}\n${stdout}`.trim().slice(0, 600)
  const known = {
    127: ['TOOL_MISSING', 'Nginx is not installed on this server.'],
    [EXIT.layout]: ['TOOL_MISSING', 'This server does not use the sites-available layout of Debian and Ubuntu.'],
    [EXIT.invalid]: ['COMMAND_FAILED', `nginx -t failed, so nothing was changed.\n${detail}`],
    [EXIT.exists]: ['INVALID_INPUT', `There is already something called ${name} in Nginx.`],
    [EXIT.missing]: ['COMMAND_FAILED', `The site ${name} is not on the server any more.`],
    [EXIT.changed]: ['COMMAND_FAILED', 'The file changed on the server since you opened it. Open it again.'],
    [EXIT.reload]: ['COMMAND_FAILED', `The change is saved and passed the test, but Nginx did not reload.\n${detail}`],
  }
  if (known[code]) return new CscError(...known[code])
  return new CscError('COMMAND_FAILED', `Nginx: ${detail || `exit code ${code}`}`)
}

/** `root` and `sudo` are changed only by tests. */
export function register({ ipc, ssh, root = '/etc/nginx', sudo = true }) {
  const handle = (channel, operation) =>
    ipc.handle(channel, (payload) => {
      if (typeof payload?.serverId !== 'string' || !payload.serverId) {
        throw new CscError('INVALID_INPUT', 'No server was chosen.')
      }
      return operation(payload)
    })

  const siteName = (value) => {
    if (typeof value !== 'string' || !commands.NAME.test(value)) {
      throw new CscError('INVALID_INPUT', 'A site name has letters, digits and - _ . only.')
    }
    return value
  }

  async function run(serverId, script, name, options) {
    const result = await ssh.exec(serverId, script, { timeoutMs: 60_000, ...options })
    if (result.code !== 0) throw failure(result, name)
    return result.stdout
  }

  handle('nginx:list', async ({ serverId }) => {
    const output = await run(serverId, commands.list(root))
    return output
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const at = line.indexOf(' ')
        const name = line.slice(at + 1)
        return { name, enabled: line.slice(0, at) === 'on', editable: commands.NAME.test(name) }
      })
  })

  handle('nginx:read', async ({ serverId, name }) => {
    const content = await run(serverId, commands.read(root, siteName(name)), name)
    return { content, hash: hashOf(content) }
  })

  handle('nginx:template', (payload) => ({
    content: commands.proxySite({ domain: domains(payload.domain), port: port(payload.port) }),
  }))

  // `hash` is null for a new site, which must not exist yet.
  handle('nginx:write', async ({ serverId, name, content, hash = null, enable = false }) => {
    siteName(name)
    if (typeof content !== 'string' || !content.trim() || content.length > MAX_SITE || content.includes('\0')) {
      throw new CscError('INVALID_INPUT', 'That is not a site configuration.')
    }
    if (hash !== null && !/^[0-9a-f]{64}$/.test(hash)) throw new CscError('INVALID_INPUT', 'Open the site again.')
    const script = commands.write(root, name, { hash, enable: Boolean(enable) })
    await run(serverId, script, name, { sudo, input: content })
    return { hash: hashOf(content) }
  })

  handle('nginx:enable', async ({ serverId, name }) => {
    await run(serverId, commands.enable(root, siteName(name)), name, { sudo })
  })

  handle('nginx:disable', async ({ serverId, name }) => {
    await run(serverId, commands.disable(root, siteName(name)), name, { sudo })
  })
}
