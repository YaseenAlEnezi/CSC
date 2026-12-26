import * as terminal from './terminal/index.js'
import * as overview from './overview/index.js'
import * as home from './home/index.js'
import * as projects from './projects/index.js'
import * as actions from './actions/index.js'
import * as services from './services/index.js'
import * as docker from './docker/index.js'
import * as pm2 from './pm2/index.js'
import * as nginx from './nginx/index.js'
import * as files from './files/index.js'
import * as logs from './logs/index.js'
import * as termius from './termius/index.js'
import * as update from './update/index.js'
import * as mcp from './mcp/index.js'
import * as ssh from '../ssh/ipc.js'
import * as servers from '../store/servers.ipc.js'

const features = [servers, ssh, terminal, overview, home, projects, actions, services, docker, pm2, nginx, files, logs, termius, update]

/** @param {{ ipc: any, stores: any, ssh: any, ui?: any, host?: any }} context */
export function registerFeatures(context) {
  for (const feature of features) feature.register(context)
  return { mcp: mcp.register(context) }
}
