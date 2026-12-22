// The SSH engine with stores in a temporary folder and a scripted person.
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir, userInfo } from 'node:os'
import { join } from 'node:path'
import { createSsh } from '../../src/main/ssh/index.js'
import { createJsonStore } from '../../src/main/store/json-store.js'

export function memorySecrets({ canPersist = true } = {}) {
  const values = new Map()
  return {
    values,
    canPersist: async () => canPersist,
    getSecret: async (id, kind) => values.get(`${id}/${kind}`) ?? null,
    saveSecret: async (id, kind, value) => void values.set(`${id}/${kind}`, value),
    deleteSecrets: async () => values.clear(),
  }
}

/**
 * @param {{ server: object, answers?: Record<string, any>, secrets?: any, options?: object }} setup
 *   `answers` maps a prompt kind to `{ values, remember }`, a list of them for
 *   successive prompts, or `'cancel'`. A kind without an answer is left open.
 */
export async function testClient({ server, answers = {}, secrets = memorySecrets(), options = {} }) {
  const directory = await mkdtemp(join(tmpdir(), 'csc-client-'))
  const saved = { id: 'one', name: 'Test', host: '127.0.0.1', auth: 'auto', username: userInfo().username, ...server }
  const prompts = []
  const events = []
  const knownHosts = createJsonStore({ file: join(directory, 'known_hosts.json'), defaultValue: {} })
  const stores = { servers: { getServer: async (id) => (id === saved.id ? saved : null) }, knownHosts, secrets }
  const counts = {}
  const ssh = createSsh({
    stores,
    agent: null,
    home: directory,
    ...options,
    emit(channel, payload) {
      events.push({ channel, ...payload })
      if (channel !== 'prompt:request' || payload.closed) return
      prompts.push(payload)
      let answer = answers[payload.kind]
      if (Array.isArray(answer)) {
        const turn = counts[payload.kind] ?? 0
        counts[payload.kind] = turn + 1
        answer = answer[turn]
      }
      if (payload.kind === 'hostkey') answer ??= { values: [] }
      if (!answer) return
      const reply = answer === 'cancel' ? { cancelled: true } : answer
      queueMicrotask(() => ssh.answerPrompt({ id: payload.id, ...reply }))
    },
  })
  return {
    ssh,
    server: saved,
    prompts,
    events,
    secrets,
    knownHosts,
    directory,
    states: () => events.filter((event) => event.channel === 'ssh:status').map((event) => event.state),
    async close() {
      await ssh.disconnectAll()
      await rm(directory, { recursive: true, force: true })
    },
  }
}
