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

// T2 adds saving, deleting and validation.
export function createServers(file) {
  const store = createJsonStore({ file, defaultValue: [], isValid: Array.isArray })
  return {
    /** @returns {Promise<Server[]>} */
    list: () => store.read(),
    /** @returns {Promise<Server | null>} */
    getServer: async (id) => (await store.read()).find((server) => server.id === id) ?? null,
  }
}
