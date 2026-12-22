import { randomUUID } from 'node:crypto'
import { copyFile } from 'node:fs/promises'
import { CscError } from '../../shared/errors.js'
import { ENDPOINT_FIELDS, validateServer } from '../../shared/servers.js'
import { createJsonStore } from './json-store.js'

/**
 * @typedef {object} Server
 * @property {string} id
 * @property {string} name
 * @property {string} host
 * @property {number} port
 * @property {string} username
 * @property {'auto'|'key'|'password'} auth
 * @property {string} [keyPath]
 * @property {string} [group]
 * @property {string} createdAt
 */

/** Entries of the file that can be used, repaired where possible. The rest are left out. */
function readable(entries) {
  const seen = new Set()
  const servers = []
  for (const entry of entries) {
    const { value, errors } = validateServer(entry)
    if (Object.keys(errors).length > 0) continue
    if (typeof entry.id !== 'string' || !entry.id || seen.has(entry.id)) continue
    seen.add(entry.id)
    servers.push({ id: entry.id, ...value, createdAt: entry.createdAt })
  }
  return servers
}

const sameConnection = (a, b) =>
  a.name === b.name && a.host === b.host && a.port === b.port && a.username === b.username

export function createServers(file) {
  const store = createJsonStore({ file, defaultValue: [], isValid: Array.isArray })

  /** Every write goes through here, so that nothing left out on load is lost unnoticed. */
  const change = (edit) =>
    store.update(async (entries) => {
      const servers = readable(entries)
      const next = await edit(servers)
      if (servers.length !== entries.length) {
        await copyFile(file, `${file}.invalid-${Date.now()}-${randomUUID().slice(0, 8)}`)
      }
      return next
    })

  const list = async () => readable(await store.read())

  return {
    /** @returns {Promise<Server[]>} */
    list,
    /** @returns {Promise<Server | null>} */
    getServer: async (id) => (await list()).find((server) => server.id === id) ?? null,

    /**
     * Adds a server, or changes the one with `input.id`.
     * `onChange(before, after)` runs before the new version is written.
     *
     * @param {any} input
     * @param {{ onChange?: (before: Server, after: Server) => Promise<void> }} [options]
     * @returns {Promise<Server>}
     */
    async save(input, { onChange } = {}) {
      const { value, errors } = validateServer(input)
      const [problem] = Object.values(errors)
      if (problem) throw new CscError('INVALID_INPUT', problem)

      let saved
      await change(async (servers) => {
        if (!input.id) {
          saved = { id: randomUUID(), ...value, createdAt: new Date().toISOString() }
          return [...servers, saved]
        }
        const before = servers.find((server) => server.id === input.id)
        if (!before) throw new CscError('INVALID_INPUT', 'That server no longer exists.')
        saved = { id: before.id, ...value, createdAt: before.createdAt }
        await onChange?.(before, saved)
        return servers.map((server) => (server.id === before.id ? saved : server))
      })
      return saved
    },

    /**
     * @param {string} id
     * @param {{ onDelete?: () => Promise<void> }} [options]
     */
    async remove(id, { onDelete } = {}) {
      await change(async (servers) => {
        if (!servers.some((server) => server.id === id)) return servers
        await onDelete?.()
        return servers.filter((server) => server.id !== id)
      })
    },

    /**
     * Adds several servers in one write, ignoring any that are already saved.
     * @returns {Promise<{ added: number, duplicates: number }>}
     */
    async addMany(inputs) {
      let added = 0
      let duplicates = 0
      await change((servers) => {
        const next = [...servers]
        for (const input of inputs) {
          const { value, errors } = validateServer(input)
          if (Object.keys(errors).length > 0) continue
          if (next.some((server) => sameConnection(server, value))) {
            duplicates += 1
            continue
          }
          next.push({ id: randomUUID(), ...value, createdAt: new Date().toISOString() })
          added += 1
        }
        return next
      })
      return { added, duplicates }
    },
  }
}

export const endpointChanged = (before, after) =>
  ENDPOINT_FIELDS.some((field) => before[field] !== after[field])
