import { join } from 'node:path'
import { createActions } from './actions.js'
import { createJsonStore } from './json-store.js'
import { createMcpStores } from './mcp.js'
import { createProjects } from './projects.js'
import { createSecrets } from './secrets.js'
import { createServers } from './servers.js'

const DEFAULT_SETTINGS = {
  terminalTheme: 'default',
  fontSize: 13,
  windowSize: { width: 1200, height: 780 },
}

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)

export function createStores(directory) {
  const file = (name) => join(directory, name)
  return {
    directory,
    servers: createServers(file('servers.json')),
    projects: createProjects(file('projects.json')),
    actions: createActions(file('actions.json')),
    secrets: createSecrets(file('secrets.json')),
    ...createMcpStores(file('mcp.json'), file('mcp-log.json')),
    settings: createJsonStore({
      file: file('settings.json'),
      defaultValue: DEFAULT_SETTINGS,
      isValid: (value) =>
        isObject(value) &&
        Number.isFinite(value.windowSize?.width) &&
        Number.isFinite(value.windowSize?.height),
    }),
    knownHosts: createJsonStore({
      file: file('known_hosts.json'),
      defaultValue: {},
      isValid: isObject,
    }),
  }
}
