import actions from '../features/actions/index.jsx'
import docker from '../features/docker/index.jsx'
import files from '../features/files/index.jsx'
import logs from '../features/logs/index.jsx'
import nginx from '../features/nginx/index.jsx'
import overview from '../features/overview/index.jsx'
import pm2 from '../features/pm2/index.jsx'
import projects from '../features/projects/index.jsx'
import services from '../features/services/index.jsx'
import terminal from '../features/terminal/index.jsx'

/**
 * The tabs of a server, in order. Each screen receives `{ server, params, active }`.
 * A feature with `keepAlive` stays mounted after its first visit and is only hidden,
 * so it must stop background work when `active` is false.
 */
export const TABS = [overview, projects, actions, services, docker, pm2, nginx, files, logs, terminal]
