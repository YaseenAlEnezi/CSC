// `mcp.json`: the AI access switch, the level of each server and the connected apps,
// with only a hash of each app's token. `mcp-log.json`: what the apps asked for.
import { createJsonStore } from './json-store.js'

const LOG_KEPT = 500
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)

export function createMcpStores(file, logFile) {
  const log = createJsonStore({
    file: logFile,
    defaultValue: { calls: [] },
    isValid: (value) => Array.isArray(value?.calls),
  })
  return {
    mcp: createJsonStore({
      file,
      defaultValue: { enabled: false, access: {}, apps: [] },
      isValid: (value) => typeof value?.enabled === 'boolean' && isObject(value.access) && Array.isArray(value.apps),
    }),
    mcpLog: {
      list: async () => (await log.read()).calls,
      /** Newest first. */
      add: (call) => log.update(({ calls }) => ({ calls: [call, ...calls].slice(0, LOG_KEPT) })),
      /** For a run, whose end comes after its line was written. */
      setResult: (id, result) =>
        log.update(({ calls }) => ({ calls: calls.map((call) => (call.id === id ? { ...call, result } : call)) })),
    },
  }
}
