import { randomUUID } from 'node:crypto'
import { CscError } from '../../shared/errors.js'
import { createJsonStore } from './json-store.js'

const HISTORY_PER_PROJECT = 30
const EMPTY = { projects: [], groups: [], history: [] }

const isValid = (value) =>
  Array.isArray(value?.projects) && Array.isArray(value.groups) && Array.isArray(value.history)

/** `projects.json`: projects, deploy groups and deploy history. It holds no secrets. */
export function createProjects(file) {
  const store = createJsonStore({ file, defaultValue: EMPTY, isValid })
  const of = (list, serverId) => list.filter((item) => item.serverId === serverId)

  return {
    async list(serverId) {
      const data = await store.read()
      return {
        projects: of(data.projects, serverId),
        groups: of(data.groups, serverId),
        history: of(data.history, serverId),
      }
    },

    async get(serverId, id) {
      const data = await store.read()
      const project = data.projects.find((item) => item.serverId === serverId && item.id === id)
      if (!project) throw new CscError('INVALID_INPUT', 'That project is not saved.')
      return project
    },

    async save(serverId, id, fields) {
      const project = { ...fields, id: id ?? randomUUID(), serverId }
      await store.update((data) => {
        const at = data.projects.findIndex((item) => item.serverId === serverId && item.id === project.id)
        if (id && at === -1) throw new CscError('INVALID_INPUT', 'That project is not saved.')
        const projects = [...data.projects]
        if (at === -1) projects.push(project)
        else projects[at] = project
        return { ...data, projects }
      })
      return project
    },

    remove: (serverId, id) =>
      store.update((data) => {
        const other = (item) => item.serverId !== serverId || item.id !== id
        return {
          projects: data.projects.filter(other),
          groups: data.groups.map((group) =>
            group.serverId === serverId
              ? { ...group, projectIds: group.projectIds.filter((each) => each !== id) }
              : group,
          ),
          history: data.history.filter((item) => item.serverId !== serverId || item.projectId !== id),
        }
      }),

    async saveGroup(serverId, { id, name, projectIds }) {
      const title = typeof name === 'string' ? name.trim() : ''
      if (!title || title.length > 80) throw new CscError('INVALID_INPUT', 'Give the group a name.')
      const group = { id: id ?? randomUUID(), serverId, name: title, projectIds: [] }
      await store.update((data) => {
        const known = new Set(of(data.projects, serverId).map((item) => item.id))
        group.projectIds = [...new Set(Array.isArray(projectIds) ? projectIds : [])].filter((each) => known.has(each))
        if (!group.projectIds.length) throw new CscError('INVALID_INPUT', 'Choose at least one project.')
        const groups = data.groups.filter((item) => item.serverId !== serverId || item.id !== group.id)
        return { ...data, groups: [...groups, group] }
      })
      return group
    },

    removeGroup: (serverId, id) =>
      store.update((data) => ({
        ...data,
        groups: data.groups.filter((item) => item.serverId !== serverId || item.id !== id),
      })),

    async group(serverId, id) {
      const group = (await store.read()).groups.find((item) => item.serverId === serverId && item.id === id)
      if (!group) throw new CscError('INVALID_INPUT', 'That group is not saved.')
      return group
    },

    /** Adds a deploy to the history, or replaces the entry with the same id. */
    record: (entry) =>
      store.update((data) => {
        const rest = data.history.filter((item) => item.id !== entry.id)
        const same = (item) => item.serverId === entry.serverId && item.projectId === entry.projectId
        const kept = new Set([entry, ...rest.filter(same)].slice(0, HISTORY_PER_PROJECT))
        return { ...data, history: [entry, ...rest].filter((item) => !same(item) || kept.has(item)) }
      }),
  }
}
