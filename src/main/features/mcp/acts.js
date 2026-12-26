// The tools that change something. Each one is prepared into what the person is
// shown and what runs if they allow it. What runs is what was shown: a project or
// action that changed in between is refused.
import { randomBytes } from 'node:crypto'
import { CscError } from '../../../shared/errors.js'
import { actionScript, markerReader } from '../actions/script.js'
import { NAME as SITE_NAME } from '../nginx/commands.js'
import { stepsOf } from '../projects/deploy.js'
import { projectFields } from '../projects/validate.js'
import { unitName } from '../services/commands.js'

export const COMMAND_LIMIT_MS = 10 * 60_000
const MAX_COMMAND = 8000

const invalid = (message) => new CscError('INVALID_INPUT', message)
const asked = (what) => invalid(`${what} changed since this was asked. Ask again.`)
const yes = (value) => (value ? 'yes' : 'no')
const CANCELLED = Object.freeze({ state: 'cancelled' })

/**
 * @param {{ call: Function, on: Function, ssh: any, stores: any, connector: any }} context
 *   `call` reaches the allowed channels only, and `on` hears events.
 */
export function createActs({ call, on, ssh, stores, connector }) {
  /** Connects if needed. False when the run was cancelled while that took place. */
  async function ready(run, serverId) {
    await connector.connect(serverId)
    return !run.stopped
  }

  /** Starts something that reports by events, and resolves when it ends. */
  function follow(channel, runId, start, onEvent) {
    return new Promise((resolve, reject) => {
      const off = on(channel, (event) => {
        if (event.runId !== runId) return
        const result = onEvent(event)
        if (result) {
          off()
          resolve(result)
        }
      })
      start().catch((error) => {
        off()
        reject(error)
      })
    })
  }

  async function deploy_project(serverId, { project_id: projectId, stash_local_changes: stash = false }) {
    const project = await stores.projects.get(serverId, projectId)
    const shown = JSON.stringify(project)
    const steps = stepsOf(project).map(({ id, label }, index) => `${index + 1}. ${id === 'pull' && stash ? 'Git stash, then pull' : label}`)
    return {
      target: project.name,
      title: `Deploy ${project.name}`,
      facts: [
        ['Project', project.name],
        ['Folder', project.folder],
        ['Branch', project.branch],
        ...(project.pm2Name ? [['PM2', project.pm2Name]] : []),
      ],
      code: { label: 'Steps', text: steps.join('\n') },
      note: stash
        ? 'Local changes on the server are stashed first. A deploy runs whatever is on the branch.'
        : 'A deploy runs whatever is on the branch, including its scripts.',
      // Stashing is asked about every time.
      grant: stash ? null : ['deploy_project', projectId, shown],
      key: [projectId, stash],
      async start(run) {
        if (!(await ready(run, serverId))) return CANCELLED
        if (JSON.stringify(await stores.projects.get(serverId, projectId)) !== shown) throw asked('The project')
        run.stop = () => call('projects:cancel', { runId: run.id }).catch(() => {})
        return follow(
          'projects:event',
          run.id,
          () => call('projects:deploy', { serverId, runId: run.id, projectId, stash: stash ? projectId : undefined }),
          (event) => {
            if (event.type === 'output') run.append(event.data)
            if (event.type === 'project') event.steps.length && run.append(`Deploying ${event.name}\n`)
            if (event.type === 'step' && event.state === 'running') {
              run.append(`\n== ${stepsOf(project).find((step) => step.id === event.step)?.label ?? event.step} ==\n`)
            }
            if (event.type !== 'end') return null
            const { failure } = event
            const hint = failure?.localChanges
              ? ' The server has local changes. Ask again with stash_local_changes if the person wants them stashed.'
              : ''
            return { state: event.status, message: failure ? `${failure.message}${hint}` : null }
          },
        )
      },
    }
  }

  async function run_action(serverId, { action_id: actionId }) {
    const action = await stores.actions.get(serverId, actionId)
    const shown = JSON.stringify([action.name, action.steps])
    return {
      target: action.name,
      title: `Run the action ${action.name}`,
      facts: [['Action', action.name]],
      code: { label: 'Commands', text: action.steps.join('\n') },
      grant: ['run_action', actionId, shown],
      key: [actionId, shown],
      async start(run) {
        if (!(await ready(run, serverId))) return CANCELLED
        const now = await stores.actions.get(serverId, actionId)
        if (JSON.stringify([now.name, now.steps]) !== shown) throw asked('The action')
        run.stop = () => call('actions:cancel', { runId: run.id }).catch(() => {})
        return follow(
          'actions:event',
          run.id,
          () => call('actions:run', { serverId, runId: run.id, id: actionId }),
          (event) => {
            if (event.type === 'output') run.append(event.data)
            return event.type === 'end' ? { state: event.status, message: event.message } : null
          },
        )
      },
    }
  }

  /** Finds a PM2 process or a container by its name or id. */
  async function processOf(serverId, kind, wanted) {
    if (kind === 'service') return { id: unitName(wanted), name: wanted }
    if (kind === 'docker') {
      const list = await call('docker:list', { serverId })
      const found = list.find((item) => item.name === wanted) ?? list.find((item) => item.id === wanted)
      if (!found) throw invalid('There is no container with that name or id.')
      return { id: found.name, name: found.name, same: found.id }
    }
    const { processes } = await call('pm2:list', { serverId })
    const found = processes.find((item) => item.name === wanted) ?? processes.find((item) => String(item.id) === wanted)
    if (!found) throw invalid('There is no PM2 process with that name or id.')
    return { id: found.id, name: found.name, same: found.id }
  }

  async function control_process(serverId, { kind, name, operation }) {
    const found = await connector.reach(serverId, () => processOf(serverId, kind, name))
    const what = { pm2: 'PM2 process', docker: 'container', service: 'service' }[kind]
    return {
      target: `${operation} ${found.name}`,
      title: `${operation[0].toUpperCase()}${operation.slice(1)} the ${what} ${found.name}`,
      facts: [
        ['What', what],
        ['Name', found.name],
        ...(kind === 'pm2' ? [['PM2 id', String(found.id)]] : []),
        ['Operation', operation],
      ],
      grant: ['control_process', kind, found.name, operation],
      key: [kind, found.name, operation],
      async start(run) {
        if (!(await ready(run, serverId))) return CANCELLED
        // PM2 gives ids away again, so the name must still have the same one.
        const now = await processOf(serverId, kind, found.name)
        if (now.name !== found.name || now.same !== found.same) throw asked('The process')
        const channel = { pm2: 'pm2:action', docker: 'docker:action', service: 'services:action' }[kind]
        const target = kind === 'service' ? { name: found.id } : { id: found.id }
        await call(channel, { serverId, action: operation, ...target })
        run.append(`${operation} ${found.name}: done\n`)
        return { state: 'success' }
      },
    }
  }

  async function save_project(serverId, { backup, ...input }) {
    const fields = projectFields({ ...input, port: input.port ?? null, backup: backup ?? null })
    const facts = [
      ['Name', fields.name],
      ['Folder', fields.folder],
      ['Type', fields.type],
      ['Branch', fields.branch],
      ['PM2', fields.pm2Name || 'none'],
      ['Port', fields.port === null ? 'none' : String(fields.port)],
      ['Domain', fields.domain || 'none'],
      ['Build', yes(fields.build)],
      ['Prisma', yes(fields.prisma)],
      ['Nginx reload', yes(fields.nginx)],
    ]
    if (fields.backup) {
      const { type, database, user, host, folder } = fields.backup
      facts.push(['Backup', `${type} ${database} as ${user}${host ? ` at ${host}` : ''} into ${folder}`])
    }
    return {
      target: fields.name,
      title: `Save the project ${fields.name}`,
      facts,
      note: 'Saved in CSC only. Nothing on the server changes.',
      grant: null,
      key: [fields],
      async start(run) {
        const saved = await call('projects:save', { serverId, project: fields })
        run.append(`Saved. project_id: ${saved.id}\n`)
        return { state: 'success' }
      },
    }
  }

  async function create_site(serverId, { name, domain, kind, port, folder, spa = false, enable = true }) {
    if (!SITE_NAME.test(name)) throw invalid('A site name has letters, digits and - _ . only.')
    const template = () => call('nginx:template', { serverId, domain, kind, port, folder, spa })
    // A static site's folder is looked at on the server.
    const { content, warning } = kind === 'static' ? await connector.reach(serverId, template) : await template()
    return {
      target: name,
      title: `Create the Nginx site ${name}`,
      facts: [
        ['Site', name],
        ['Domain', domain],
        ['Turned on', yes(enable)],
        ...(warning ? [['Warning', warning]] : []),
      ],
      code: { label: 'Configuration', text: content },
      note: 'Tested with nginx -t before Nginx reloads, and undone if the test fails. Needs sudo.',
      sudo: true,
      grant: null,
      key: [name, content, enable],
      async start(run) {
        if (!(await ready(run, serverId))) return CANCELLED
        await call('nginx:write', { serverId, name, content, hash: null, enable })
        run.append(`Created the site ${name}${enable ? ' and reloaded Nginx' : ''}.\n`)
        return { state: 'success', message: warning }
      },
    }
  }

  async function run_command(serverId, { command, sudo = false }) {
    const text = command.trim()
    if (!text || text.length > MAX_COMMAND || text.includes('\0') || text.includes('\x01')) {
      throw invalid(`Give a command of up to ${MAX_COMMAND} characters.`)
    }
    return {
      target: text.split('\n')[0].slice(0, 120),
      title: sudo ? 'Run a command as root' : 'Run a command',
      facts: [],
      code: { label: 'Command', text },
      sudo,
      note: 'What it prints goes to the AI. CSC hides the secrets it knows, but cannot recognise every one.',
      grant: null,
      key: [text, sudo],
      async start(run) {
        if (!(await ready(run, serverId))) return CANCELLED
        const marker = `csc-step-${randomBytes(8).toString('hex')}`
        const reader = markerReader(marker, { onText: run.append, onStep() {} })
        return new Promise((resolve) => {
          let late = false
          const handle = ssh.stream(serverId, actionScript([text], marker), {
            sudo,
            onData: reader.push,
            onEnd({ code, error }) {
              clearTimeout(timer)
              reader.end()
              if (late) return resolve({ state: 'failed', message: 'Stopped after 10 minutes.' })
              if (error) return resolve({ state: 'failed', message: error.message })
              if (code !== 0) return resolve({ state: 'failed', message: `Exit code ${code ?? 'unknown'}.` })
              resolve({ state: 'success' })
            },
          })
          const timer = setTimeout(() => {
            late = true
            handle.stop()
          }, COMMAND_LIMIT_MS)
          run.stop = () => handle.stop()
        })
      },
    }
  }

  const acts = { deploy_project, run_action, control_process, save_project, create_site, run_command }

  return {
    has: (tool) => Object.hasOwn(acts, tool),
    prepare: (tool, serverId, args) => acts[tool](serverId, args),
  }
}
