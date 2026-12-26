// The tools that only look. Each returns fields picked by name, never a stored object.
import { readLog } from './snapshots.js'

const pick = (object, keys) => Object.fromEntries(keys.map((key) => [key, object[key]]))

const PROJECT = ['name', 'folder', 'type', 'branch', 'pm2Name', 'port', 'domain', 'build', 'prisma', 'nginx']

/** @param {{ call: Function, ssh: any }} context `call` reaches the allowed channels only. */
export function createReads({ call, ssh }) {
  const processes = async (serverId) => (await call('pm2:list', { serverId })).processes

  return {
    async get_overview(serverId) {
      const found = await call('overview:read', { serverId })
      return { data: pick(found, ['system', 'cpu', 'memory', 'disks', 'load', 'uptime']) }
    },
    async list_projects(serverId) {
      const { projects, history } = await call('projects:list', { serverId })
      return {
        data: {
          projects: projects.map((project) => {
            const last = history.find((entry) => entry.projectId === project.id)
            return {
              id: project.id,
              ...pick(project, PROJECT),
              backup: Boolean(project.backup),
              deploying: project.deploying,
              lastDeploy: last ? pick(last, ['status', 'startedAt', 'finishedAt', 'step', 'before', 'after']) : null,
            }
          }),
        },
      }
    },
    async discover_projects(serverId) {
      const { projects, unplaced, notes } = await call('projects:discover', { serverId })
      return {
        data: {
          projects: projects
            .filter((project) => !project.savedId)
            .map((project) => pick(project, [...PROJECT.filter((key) => key !== 'nginx'), 'running', 'sources'])),
          unplacedPm2Processes: unplaced,
          notes,
        },
      }
    },
    async list_processes(serverId, { kind }) {
      if (kind === 'docker') return { data: { containers: await call('docker:list', { serverId }) } }
      if (kind === 'service') return { data: await call('services:list', { serverId }) }
      return { data: await call('pm2:list', { serverId }) }
    },
    async list_sites(serverId) {
      return { data: { sites: await call('nginx:list', { serverId }) } }
    },
    async list_actions(serverId) {
      const actions = await call('actions:list', { serverId })
      return {
        data: {
          actions: actions.map((action) => pick(action, ['id', 'name', 'steps', 'running', 'lastRun'])),
        },
        fromServer: false,
      }
    },
    async read_logs(serverId, args) {
      return { output: await readLog(ssh, serverId, args, () => processes(serverId)) }
    },
  }
}
