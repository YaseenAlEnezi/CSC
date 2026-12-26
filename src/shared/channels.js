// Every channel the renderer may use. Each feature lists its own in ./channels/.
import * as servers from './channels/servers.js'
import * as connection from './channels/connection.js'
import * as terminal from './channels/terminal.js'
import * as overview from './channels/overview.js'
import * as home from './channels/home.js'
import * as projects from './channels/projects.js'
import * as actions from './channels/actions.js'
import * as services from './channels/services.js'
import * as docker from './channels/docker.js'
import * as pm2 from './channels/pm2.js'
import * as nginx from './channels/nginx.js'
import * as files from './channels/files.js'
import * as logs from './channels/logs.js'
import * as update from './channels/update.js'
import * as mcp from './channels/mcp.js'

const all = [servers, connection, terminal, overview, home, projects, actions, services, docker, pm2, nginx, files, logs, update, mcp]

export const INVOKE_CHANNELS = Object.freeze(all.flatMap((feature) => feature.invoke))
export const EVENT_CHANNELS = Object.freeze(all.flatMap((feature) => feature.events))
