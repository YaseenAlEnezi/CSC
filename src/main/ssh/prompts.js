import { randomUUID } from 'node:crypto'
import { CscError } from '../../shared/errors.js'

/**
 * Questions for the person. Each one is sent as `prompt:request` and resolved by
 * `prompt:answer`. A question that no longer matters is sent again with `closed: true`.
 *
 * @param {(channel: string, payload: unknown) => void} emit
 */
export function createPrompts(emit) {
  const open = new Map()

  function close(id) {
    const prompt = open.get(id)
    if (!prompt) return null
    open.delete(id)
    emit('prompt:request', { id, closed: true })
    return prompt
  }

  return {
    /**
     * @param {{ serverId: string, kind: 'hostkey'|'password'|'passphrase'|'keyboard'|'sudo' } & Record<string, unknown>} question
     * @returns {Promise<{ values: string[], remember: boolean }>}
     */
    ask(question) {
      const id = randomUUID()
      return new Promise((resolve, reject) => {
        open.set(id, { serverId: question.serverId, resolve, reject })
        emit('prompt:request', { ...question, id })
      })
    },

    answer(payload) {
      const prompt = close(payload?.id)
      if (!prompt) return
      if (payload.cancelled) return prompt.reject(new CscError('CANCELLED', 'Cancelled.'))
      const values = Array.isArray(payload.values) ? payload.values.map(String) : []
      prompt.resolve({ values, remember: payload.remember === true })
    },

    /** Drops every open question of a server, when its connection ends. */
    cancel(serverId, error = new CscError('CANCELLED', 'Cancelled.')) {
      for (const [id, prompt] of open) {
        if (prompt.serverId !== serverId) continue
        close(id)
        prompt.reject(error)
      }
    },
  }
}
