// Who may ask, and for which servers.
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { CscError } from '../../../shared/errors.js'

export const LEVELS = Object.freeze(['off', 'read', 'act'])

const hashOf = (token) => createHash('sha256').update(token).digest()

export function createAccess({ stores }) {
  const read = () => stores.mcp.read()

  return {
    read,
    async level(serverId) {
      const data = await read()
      return data.enabled && Object.hasOwn(data.access, serverId) ? data.access[serverId] : 'off'
    },
    /** The app a token belongs to, or null. */
    async appOf(token) {
      if (typeof token !== 'string' || !token) return null
      const given = hashOf(token)
      const { apps } = await read()
      return apps.find((app) => timingSafeEqual(given, Buffer.from(app.tokenHash, 'hex'))) ?? null
    },
    setEnabled: (enabled) => stores.mcp.update((data) => ({ ...data, enabled: Boolean(enabled) })),
    async setLevel(serverId, level) {
      if (!LEVELS.includes(level)) throw new CscError('INVALID_INPUT', 'Unknown access level.')
      if (!(await stores.servers.getServer(serverId))) {
        throw new CscError('INVALID_INPUT', 'That server is not saved.')
      }
      await stores.mcp.update((data) => ({ ...data, access: { ...data.access, [serverId]: level } }))
    },
    /**
     * Adds an app and returns its token, which is not kept. With `replace`, earlier
     * apps of the same kind are removed: their settings were written over.
     */
    async addApp({ name, kind, replace = false }) {
      const token = randomBytes(32).toString('base64url')
      const app = {
        id: randomUUID(),
        name,
        kind,
        tokenHash: hashOf(token).toString('hex'),
        createdAt: new Date().toISOString(),
      }
      const removed = []
      await stores.mcp.update((data) => {
        const apps = data.apps.filter((each) => !(replace && each.kind === kind))
        removed.push(...data.apps.filter((each) => !apps.includes(each)).map((each) => each.id))
        return { ...data, apps: [...apps, app] }
      })
      return { app, token, removed }
    },
    removeApp: (id) => stores.mcp.update((data) => ({ ...data, apps: data.apps.filter((app) => app.id !== id) })),
  }
}
