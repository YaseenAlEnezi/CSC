// The last lines of a log, read once. Unlike the screens, nothing here follows a
// log or takes a file path from the caller: with sudo that could read anything.
import { CscError } from '../../../shared/errors.js'
import * as docker from '../docker/commands.js'
import { logCommands } from '../logs/commands.js'
import * as pm2 from '../pm2/commands.js'
import { unitName } from '../services/commands.js'

const DENIED = /permission denied.*docker|docker.*permission denied/i
const CONTAINER = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,254}$/

const invalid = (message) => new CscError('INVALID_INPUT', message)

function failed({ code, stdout, stderr }, what) {
  const detail = `${stderr}\n${stdout}`.trim().slice(0, 300) || `exit code ${code}`
  return new CscError('COMMAND_FAILED', `Could not read the log of ${what}. ${detail}`)
}

async function pm2Log(ssh, serverId, name, lines, processes) {
  const list = await processes()
  const found = list.find((item) => item.name === name) ?? list.find((item) => String(item.id) === name)
  if (!found) throw invalid('There is no PM2 process with that name or id.')
  const script = pm2.check + `\nexec pm2 logs ${Number(found.id)} --lines ${lines} --raw --nostream 2>&1`
  const result = await ssh.exec(serverId, script, { timeoutMs: 30_000 })
  if (result.code !== 0) throw failed(result, found.name)
  return result.stdout
}

async function dockerLog(ssh, serverId, name, lines) {
  if (!CONTAINER.test(name)) throw invalid('That is not a container.')
  let sudo = false
  let found = await ssh.exec(serverId, docker.check(name))
  if (found.code !== 0 && DENIED.test(found.stderr)) {
    sudo = true
    found = await ssh.exec(serverId, docker.check(name), { sudo })
  }
  if (found.code !== 0) throw failed(found, name)
  const script = docker.logs(name).replace('--tail 500 --follow', `--tail ${lines}`) + ' 2>&1'
  const result = await ssh.exec(serverId, script, { sudo, timeoutMs: 30_000 })
  if (result.code !== 0) throw failed(result, name)
  return result.stdout
}

/** Services and the Nginx logs, with the same checks as the Logs screen. */
async function systemLog(ssh, serverId, source, lines) {
  const { probe, follow, missing } = logCommands(source, lines)
  const access = (await ssh.exec(serverId, probe)).stdout.trim()
  if (access === 'missing') throw missing
  const script = follow.replace(' -F -- ', ' -- ').replace(/ -f(?=$| )/, '')
  const result = await ssh.exec(serverId, `${script} 2>&1`, { sudo: access === 'sudo', timeoutMs: 30_000 })
  if (result.code !== 0) throw failed(result, source.unit ?? source.type)
  return result.stdout
}

/** `processes` lists PM2's processes, to turn a name into an id. */
export async function readLog(ssh, serverId, { source, name = '', lines = 100 }, processes) {
  if (source === 'nginx-access' || source === 'nginx-error') {
    return systemLog(ssh, serverId, { type: source }, lines)
  }
  if (!name) throw invalid('Give the name of what to read the log of.')
  if (source === 'service') return systemLog(ssh, serverId, { type: 'service', unit: unitName(name) }, lines)
  if (source === 'docker') return dockerLog(ssh, serverId, name, lines)
  return pm2Log(ssh, serverId, name, lines, processes)
}
