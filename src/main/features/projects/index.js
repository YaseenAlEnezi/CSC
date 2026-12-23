// IPC operations of the "projects" feature.
import { CscError } from '../../../shared/errors.js'
import { createDeployer } from './deploy.js'
import { discover } from './discover.js'
import * as importer from './import.js'
import { projectFields } from './validate.js'

export function register({ ipc, stores, ssh }) {
  const { projects, secrets } = stores
  const deployer = createDeployer({ ssh, projects, secrets, emit: ipc.emit })
  const secretKind = (id) => `db:${id}`

  const handle = (channel, operation) =>
    ipc.handle(channel, (payload) => {
      if (typeof payload?.serverId !== 'string' || !payload.serverId) {
        throw new CscError('INVALID_INPUT', 'No server was chosen.')
      }
      return operation(payload)
    })

  function idle(serverId, id) {
    if (deployer.isBusy(serverId, id)) throw new CscError('COMMAND_FAILED', 'This project is being deployed.')
  }

  handle('projects:list', async ({ serverId }) => {
    const data = await projects.list(serverId)
    const list = await Promise.all(
      data.projects.map(async (project) => ({
        ...project,
        // Only whether there is one: the password itself stays here.
        hasPassword: project.backup ? (await secrets.getSecret(serverId, secretKind(project.id))) !== null : false,
        deploying: deployer.isBusy(serverId, project.id),
      })),
    )
    const history = data.history.map((entry) =>
      entry.status === 'running' && !deployer.isBusy(serverId, entry.projectId)
        ? { ...entry, status: 'interrupted' }
        : entry,
    )
    return { projects: list, groups: data.groups, history, canPersist: await secrets.canPersist() }
  })

  handle('projects:save', async ({ serverId, project, password }) => {
    const fields = projectFields(project)
    if (project.id) idle(serverId, project.id)
    if (typeof password === 'string' && /[\r\n]/.test(password)) {
      throw new CscError('INVALID_INPUT', 'A database password cannot contain a line break.')
    }
    const before = project.id ? await projects.get(serverId, project.id) : null
    const saved = await projects.save(serverId, project.id, fields)
    // A saved password belongs to one database and one user.
    const moved = ['type', 'database', 'user', 'host'].some((key) => before?.backup?.[key] !== saved.backup?.[key])
    if (before && moved) await secrets.deleteSecret(serverId, secretKind(saved.id))
    if (saved.backup && typeof password === 'string' && password) {
      await secrets.saveSecret(serverId, secretKind(saved.id), password)
    }
    return saved
  })

  handle('projects:delete', async ({ serverId, id }) => {
    idle(serverId, id)
    await projects.remove(serverId, id)
    await secrets.deleteSecret(serverId, secretKind(id))
  })

  handle('projects:discover', async ({ serverId }) => {
    const { home, vpsPilot, projects: found, unplaced, notes } = await discover(ssh, serverId)
    const saved = (await projects.list(serverId)).projects
    const absolute = (folder) => folder.replace(/^~(?=\/|$)/, home)
    const list = found.map((project) => {
      const same = saved.find((item) => absolute(item.folder) === project.folder)
      if (!same) return { ...project, savedId: null, missing: {} }
      // What is known now and was left empty when the project was saved.
      const missing = Object.fromEntries(
        ['pm2Name', 'port', 'domain'].filter((key) => !same[key] && project[key]).map((key) => [key, project[key]]),
      )
      return { ...project, savedId: same.id, missing }
    })
    return { projects: list, unplaced, notes, vpsPilot }
  })

  handle('projects:import', async ({ serverId }) => {
    const read = await ssh.exec(serverId, importer.readConfig)
    if (read.code !== 0) throw new CscError('PERMISSION_DENIED', '~/.vps-pilot.json could not be read.')
    const { entries, invalid, groups } = importer.parseConfig(read.stdout)
    const found = await ssh.exec(serverId, importer.findPrisma(entries.map((entry) => entry.fields.folder)))
    const withPrisma = new Set(found.stdout.split('\n').filter(Boolean).map(Number))

    const existing = (await projects.list(serverId)).projects
    const ids = new Map()
    let added = 0
    let skipped = 0
    for (const [index, { oldId, fields, password }] of entries.entries()) {
      const same = existing.find((item) => item.folder === fields.folder && item.pm2Name === fields.pm2Name)
      if (same) {
        ids.set(oldId, same.id)
        skipped += 1
        continue
      }
      const saved = await projects.save(serverId, undefined, { ...fields, prisma: withPrisma.has(index) })
      existing.push(saved)
      ids.set(oldId, saved.id)
      added += 1
      if (password && !/[\r\n]/.test(password)) await secrets.saveSecret(serverId, secretKind(saved.id), password)
    }

    const names = new Set((await projects.list(serverId)).groups.map((group) => group.name))
    for (const [name, oldIds] of groups) {
      const projectIds = oldIds.map((id) => ids.get(id)).filter(Boolean)
      if (!names.has(name) && projectIds.length) await projects.saveGroup(serverId, { name, projectIds })
    }
    return { added, skipped, invalid }
  })

  handle('projects:save-group', ({ serverId, group }) => projects.saveGroup(serverId, group ?? {}))
  handle('projects:delete-group', async ({ serverId, id }) => {
    await projects.removeGroup(serverId, id)
  })

  handle('projects:deploy', async ({ serverId, runId, projectId, groupId, stash }) => {
    const ids = groupId ? (await projects.group(serverId, groupId)).projectIds : [projectId]
    const list = await Promise.all(ids.map((id) => projects.get(serverId, id)))
    if (!list.length) throw new CscError('INVALID_INPUT', 'There is nothing to deploy.')
    deployer.start(serverId, runId, list, { stash })
  })

  ipc.handle('projects:cancel', (payload) => {
    deployer.cancel(payload?.runId)
  })

  return { deployer }
}
