import { randomUUID } from 'node:crypto'
import { CscError } from '../../shared/errors.js'
import { createJsonStore } from './json-store.js'

const isValid = (value) => Array.isArray(value?.actions)

/** `actions.json`: the quick actions of every server, in the order they were made. */
export function createActions(file) {
  const store = createJsonStore({ file, defaultValue: { actions: [] }, isValid })
  const missing = () => new CscError('INVALID_INPUT', 'That action is not saved.')
  const is = (serverId, id) => (item) => item.serverId === serverId && item.id === id

  return {
    async list(serverId) {
      return (await store.read()).actions.filter((item) => item.serverId === serverId)
    },

    async get(serverId, id) {
      const action = (await store.read()).actions.find(is(serverId, id))
      if (!action) throw missing()
      return action
    },

    /** Without an `id` the action is new. An edit keeps how the last run ended. */
    async save(serverId, id, fields) {
      let action
      await store.update((data) => {
        const at = id ? data.actions.findIndex(is(serverId, id)) : -1
        if (id && at === -1) throw missing()
        action = { ...fields, id: id ?? randomUUID(), serverId, lastRun: data.actions[at]?.lastRun ?? null }
        const actions = [...data.actions]
        if (at === -1) actions.push(action)
        else actions[at] = action
        return { actions }
      })
      return action
    },

    /** Does nothing for an action that was removed while it ran. */
    ran: (serverId, id, lastRun) =>
      store.update((data) => ({
        actions: data.actions.map((item) => (is(serverId, id)(item) ? { ...item, lastRun } : item)),
      })),

    remove: (serverId, id) =>
      store.update((data) => ({ actions: data.actions.filter((item) => !is(serverId, id)(item)) })),
  }
}
