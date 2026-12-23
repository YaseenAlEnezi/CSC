// Finds the projects that are already on a server, from PM2, the listening ports,
// Nginx, Docker Compose and the folders themselves. Everything here only reads.
//
// PM2 lists and Nginx files can hold passwords. They are read in this process, and
// only the fields picked by name below ever leave it.
import { findList } from '../pm2/parse.js'
import { DOMAIN, PM2_NAME } from './validate.js'

const MARK = '@@csc'

/** What is running and configured, and the folders that look like projects. */
export const scan = `echo "${MARK} home"
printf '%s\\n' "$HOME"
[ -f "$HOME/.vps-pilot.json" ] && echo "${MARK} vps-pilot"

echo "${MARK} pm2"
if command -v pm2 >/dev/null 2>&1; then
  csc_pm2="\${PM2_HOME:-$HOME/.pm2}"
  # Any pm2 command starts a daemon when there is none, so look for a live one first.
  if [ -S "$csc_pm2/rpc.sock" ] && kill -0 "$(cat "$csc_pm2/pm2.pid" 2>/dev/null)" 2>/dev/null; then
    pm2 jlist 2>/dev/null
    echo
  fi
fi

echo "${MARK} listen"
command -v ss >/dev/null 2>&1 && LC_ALL=C ss -lntpH 2>/dev/null

echo "${MARK} tree"
ps -e -o pid=,ppid= 2>/dev/null

echo "${MARK} cwd"
command -v ss >/dev/null 2>&1 && LC_ALL=C ss -lntpH 2>/dev/null | grep -o 'pid=[0-9]*' | sort -u | while IFS='=' read -r _ pid; do
  dir=$(readlink "/proc/$pid/cwd" 2>/dev/null) && printf '%s %s\\n' "$pid" "$dir"
done

for f in /etc/nginx/sites-enabled/* /etc/nginx/conf.d/*.conf; do
  [ -f "$f" ] && [ -r "$f" ] || continue
  echo "${MARK} nginx"
  cat -- "$f"
  echo
done

echo "${MARK} files"
set --
for d in /var/www /srv /opt /home "$HOME"; do [ -d "$d" ] && set -- "$@" "$d"; done
if command -v timeout >/dev/null 2>&1; then limit='timeout 20'; else limit=; fi
$limit find "$@" -maxdepth 4 \\( -name node_modules -o \\( -name '.?*' ! -name .git \\) \\) -prune -o \\
  \\( -name package.json -o -name .git -o -name docker-compose.yml -o -name docker-compose.yaml \\
     -o -name compose.yml -o -name compose.yaml \\) -print -prune 2>/dev/null | head -n 500
true`

/** Never uses sudo: a list of projects is not worth a password prompt. */
export const containers = `command -v docker >/dev/null 2>&1 || exit 127
docker ps -a --format '{{.Label "com.docker.compose.project.working_dir"}}\t{{.Ports}}\t{{.State}}'`

/**
 * Takes folders on standard input, one per line, and describes the project each one
 * belongs to. Of the .env files, only the port number is printed.
 */
export const inspect = `has_compose() {
  [ -f "$1/docker-compose.yml" ] || [ -f "$1/docker-compose.yaml" ] || [ -f "$1/compose.yml" ] || [ -f "$1/compose.yaml" ]
}
# A folder inside a project, such as dist/, belongs to the folder above it.
root_of() {
  d=$1
  while :; do
    case $d in /|/root|/home|/var|/var/www|/srv|/opt|/usr|"$HOME"|.) return 1 ;; esac
    [ "$(dirname -- "$d")" = /home ] && return 1
    if [ -f "$d/package.json" ] || [ -e "$d/.git" ] || has_compose "$d"; then printf '%s' "$d"; return 0; fi
    d=$(dirname -- "$d")
  done
}
n=0
while IFS= read -r given; do
  i=$n
  n=$((n + 1))
  [ -d "$given" ] || continue
  if root=$(root_of "$given"); then marked=yes; else root=$given; marked=; fi
  echo "${MARK} dir $i"
  echo "root=$root"
  [ -n "$marked" ] && echo marked
  has_compose "$root" && echo compose
  [ -f "$root/prisma/schema.prisma" ] && echo prisma
  top=$root
  while [ ! -e "$top/.git" ] && [ "$top" != / ] && [ "$top" != . ]; do top=$(dirname -- "$top"); done
  [ -r "$top/.git/HEAD" ] && sed -n 's|^ref: refs/heads/|branch=|p' "$top/.git/HEAD"
  for f in "$root/.env.production" "$root/.env.local" "$root/.env"; do
    [ -r "$f" ] || continue
    port=$(sed -nE "s/^[[:space:]]*(export[[:space:]]+)?PORT[[:space:]]*=[[:space:]]*[\\"']?([0-9]{1,5}).*/\\\\2/p" "$f" | head -n 1)
    if [ -n "$port" ]; then echo "port=$port"; break; fi
  done
  if [ -r "$root/package.json" ]; then
    echo "${MARK} json $i"
    head -c 65536 -- "$root/package.json"
    echo
  fi
done
true`

/** The output of a script, as `[name, argument, text]` for each marked part. */
function parts(output) {
  return output
    .split(new RegExp(`^${MARK} `, 'm'))
    .slice(1)
    .map((part) => {
      const end = part.indexOf('\n')
      const [name, argument] = part.slice(0, end < 0 ? part.length : end).split(' ')
      return [name, argument, end < 0 ? '' : part.slice(end + 1)]
    })
}

const toPort = (value) => {
  const number = Number(value)
  return Number.isInteger(number) && number > 0 && number <= 65535 ? number : null
}

const clean = (path) => (typeof path === 'string' && path.startsWith('/') && !/[\r\n]/.test(path) ? path.replace(/(.)\/+$/, '$1') : null)

function pm2Processes(text) {
  if (!text.trim()) return []
  return findList(text).map((item) => {
    const env = item.pm2_env ?? {}
    const args = Array.isArray(env.args) ? env.args.join(' ') : ''
    return {
      name: String(item.name ?? ''),
      pid: Number(item.pid) || null,
      online: env.status === 'online',
      cwd: clean(env.pm_cwd),
      script: clean(env.pm_exec_path),
      served: clean(env.PM2_SERVE_PATH),
      port:
        toPort(env.PM2_SERVE_PATH ? env.PM2_SERVE_PORT : env.PORT) ??
        toPort(/(?:^|\s)(?:-p|--port)[ =](\d+)(?:\s|$)/.exec(args)?.[1]),
    }
  })
}

/** Reads `ss -lntp`: the ports each process listens on. */
export function listening(text) {
  const byPid = new Map()
  for (const line of text.split('\n')) {
    const local = line.trim().split(/\s+/)[3] ?? ''
    const port = toPort(local.slice(local.lastIndexOf(':') + 1))
    if (!port) continue
    for (const [, pid] of line.matchAll(/pid=(\d+)/g)) {
      const ports = byPid.get(Number(pid)) ?? new Set()
      byPid.set(Number(pid), ports.add(port))
    }
  }
  return byPid
}

/** A process often starts others, and one of those listens, as `npm start` does. */
function treeOf(pid, children) {
  const seen = new Set(pid ? [pid] : [])
  // A Set can be added to while it is walked.
  for (const next of seen) for (const child of children.get(next) ?? []) seen.add(child)
  return [...seen]
}

/** An Nginx file as nested directives: `{ words, block }`. */
function directives(text) {
  const tokens = text.match(/#[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[{};]|[^\s{};"'#]+/g) ?? []
  const stack = [[]]
  let words = []
  for (const token of tokens) {
    if (token.startsWith('#')) continue
    if (token === '{') {
      const block = []
      stack.at(-1).push({ words, block })
      stack.push(block)
      words = []
    } else if (token === '}') {
      if (stack.length > 1) stack.pop()
      words = []
    } else if (token === ';') {
      if (words.length) stack.at(-1).push({ words, block: null })
      words = []
    } else words.push(token.replace(/^(["'])(.*)\1$/s, '$2'))
  }
  return stack[0]
}

const walk = (list, visit) =>
  list.forEach((item) => {
    visit(item)
    if (item.block) walk(item.block, visit)
  })

const LOCAL = /^https?:\/\/(?:127\.0\.0\.1|localhost|0\.0\.0\.0|\[::1?\])(?::(\d+))?(?:\/|$)/

/** Per server block: its domains, the local ports it passes to, and the folders it serves. */
export function sites(files) {
  const trees = files.map(directives)
  const upstreams = new Map()
  trees.forEach((tree) =>
    walk(tree, ({ words, block }) => {
      if (words[0] !== 'upstream' || !block) return
      const ports = block
        .filter((item) => item.words[0] === 'server')
        .map((item) => toPort(/:(\d+)$/.exec(item.words[1] ?? '')?.[1]))
      upstreams.set(words[1], ports.filter(Boolean))
    }),
  )
  const found = []
  trees.forEach((tree) =>
    walk(tree, ({ words, block }) => {
      if (words[0] !== 'server' || !block) return
      const site = { domains: [], ports: new Set(), roots: new Set() }
      walk(block, ({ words: [name, ...values] }) => {
        if (name === 'server_name') site.domains.push(...values.filter((value) => value !== '_' && DOMAIN.test(value)))
        if (name === 'root' && clean(values[0]) && !values[0].includes('$')) site.roots.add(clean(values[0]))
        if (name === 'proxy_pass') {
          const local = LOCAL.exec(values[0] ?? '')
          if (local) site.ports.add(toPort(local[1] ?? 80))
          const named = /^https?:\/\/([^/:$]+)/.exec(values[0] ?? '')?.[1]
          upstreams.get(named)?.forEach((port) => site.ports.add(port))
        }
      })
      found.push({ domains: site.domains, ports: [...site.ports].filter(Boolean), roots: [...site.roots] })
    }),
  )
  return found
}

/** Folders that hold projects, or a whole user, and are not one themselves. */
const generic = (path, home) =>
  !path || path === home || /^\/(|root|home(\/[^/]+)?|var|var\/www|var\/www\/html|srv|opt|usr|usr\/share\/nginx\/html)$/.test(path)

const inside = (child, parent) => child.startsWith(`${parent}/`)

/** The first reading. `folders` are what `inspect` should be asked about. */
export function parseScan(output) {
  const text = {}
  const configs = []
  for (const [name, , body] of parts(output)) {
    if (name === 'nginx') configs.push(body)
    else text[name] = body
  }
  const home = (text.home ?? '').split('\n')[0]
  const byPid = listening(text.listen ?? '')
  const children = new Map()
  for (const line of (text.tree ?? '').split('\n')) {
    const [pid, parent] = line.trim().split(/\s+/).map(Number)
    if (pid) children.set(parent, [...(children.get(parent) ?? []), pid])
  }
  const processes = pm2Processes(text.pm2 ?? '').map((item) => {
    // Started from the home folder, a process belongs where its script is.
    const script = item.script && !/^\/usr\/|\/node_modules\/|\/\./.test(item.script) ? item.script : null
    const folder =
      item.served ??
      (generic(item.cwd, home) && script ? script.slice(0, script.lastIndexOf('/')) || '/' : item.cwd)
    const pids = item.online ? treeOf(item.pid, children) : []
    const listens = [...new Set(pids.flatMap((pid) => [...(byPid.get(pid) ?? [])]))].sort((a, b) => a - b)
    return { ...item, folder, pids, listens }
  })
  const running = (text.cwd ?? '').split('\n').flatMap((line) => {
    const [, pid, folder] = /^(\d+) (\/.*)$/.exec(line) ?? []
    return folder && !generic(folder, home) ? [{ pid: Number(pid), folder, listens: [...(byPid.get(Number(pid)) ?? [])] }] : []
  })
  const web = sites(configs)
  const files = (text.files ?? '')
    .split('\n')
    .map((line) => clean(line.slice(0, line.lastIndexOf('/'))))
    .filter((folder) => folder && !generic(folder, home))
  return { home, vpsPilot: 'vps-pilot' in text, processes, running, sites: web, files }
}

export function parseContainers(output) {
  return output.split('\n').flatMap((line) => {
    const [folder, ports = '', state] = line.split('\t')
    if (state === undefined) return []
    const published = [...ports.matchAll(/:(\d+)->\d+\/tcp/g)].map((match) => toPort(match[1])).filter(Boolean)
    return [{ folder: clean(folder), ports: [...new Set(published)], online: state === 'running' }]
  })
}

export function foldersOf(found, docker) {
  return [
    ...new Set([
      ...found.processes.map((item) => item.folder),
      ...found.running.map((item) => item.folder),
      ...found.sites.flatMap((site) => site.roots),
      ...docker.map((item) => item.folder),
      ...found.files,
    ]),
  ].filter(Boolean)
}

/** The second reading, by the position of each folder that was asked about. */
export function parseInspect(output, folders) {
  const described = new Map()
  for (const [name, index, body] of parts(output)) {
    const folder = folders[Number(index)]
    if (name === 'dir') {
      const lines = body.split('\n')
      const value = (key) => lines.find((line) => line.startsWith(`${key}=`))?.slice(key.length + 1)
      described.set(folder, {
        root: clean(value('root')),
        marked: lines.includes('marked'),
        compose: lines.includes('compose'),
        prisma: lines.includes('prisma'),
        branch: value('branch') ?? '',
        envPort: toPort(value('port')),
        manifest: null,
      })
    } else if (name === 'json' && described.has(folder)) {
      try {
        described.get(folder).manifest = JSON.parse(body)
      } catch {
        // Not a package.json that can be read. The folder is still a project.
      }
    }
  }
  return described
}

const GENERIC_NAMES = /^(backend|frontend|server|client|api|web|app|dist|build|public|html|src)$/i
const SHARED_NAMES = /^(srv|var|www|opt|root|home|html)$/

function nameOf(folder) {
  const [name, parent] = folder.split('/').reverse()
  return (GENERIC_NAMES.test(name) && parent && !SHARED_NAMES.test(parent) ? `${parent}-${name}` : name).slice(0, 80)
}

function typeOf({ manifest, compose }, hasContainers, hasProcess) {
  if (!hasProcess && (hasContainers || (compose && !manifest))) return 'docker'
  if (!manifest) return hasProcess ? 'node' : 'static'
  const uses = { ...manifest.dependencies, ...manifest.devDependencies }
  if (uses['@strapi/strapi']) return 'strapi'
  if (uses.next) return 'nextjs'
  if (uses.vite) return 'vite'
  return 'node'
}

/** Puts both readings together: one entry per project folder. */
export function assemble(found, docker, described) {
  const projects = new Map()
  const at = (folder, source) => {
    const info = described.get(folder)
    // A web root with nothing that marks a project is one only if it is not a shared folder.
    if (!info?.root || (!info.marked && generic(info.root, found.home))) return null
    let project = projects.get(info.root)
    if (!project) {
      project = { info, sources: new Set(), pm2: [], listens: [], published: [], envPorts: [], domains: [], running: false }
      projects.set(info.root, project)
    }
    project.sources.add(source)
    return project
  }

  for (const item of found.processes) {
    // In a monorepo PM2 often starts in the top folder, while the process that
    // listens works in the app's own folder. That folder is the project.
    const own = found.running.filter(
      (each) => item.pids.includes(each.pid) && inside(each.folder, item.folder ?? '') && described.get(each.folder)?.marked,
    )
    for (const { folder, listens } of own.length ? own : [{ folder: item.folder, listens: item.listens }]) {
      const project = at(folder, 'PM2')
      if (!project) continue
      if (PM2_NAME.test(item.name) && !/^(all|\d+)$/.test(item.name) && !project.pm2.includes(item.name)) {
        project.pm2.push(item.name)
      }
      project.listens.push(...listens)
      if (item.port && !own.length) project.envPorts.push(item.port)
      project.running ||= item.online
    }
  }
  for (const item of docker) {
    const project = item.folder && at(item.folder, 'Docker')
    if (!project) continue
    project.published.push(...item.ports)
    project.running ||= item.online
  }
  for (const item of found.running) {
    // A container's own processes and tools started by hand also listen. Only marked folders count.
    if (!described.get(item.folder)?.marked) continue
    const project = at(item.folder, 'Running')
    project.listens.push(...item.listens)
    project.running = true
  }
  for (const site of found.sites) {
    for (const root of site.roots) {
      const project = at(root, 'Nginx')
      if (project) project.domains.push(...site.domains)
    }
  }

  // Folders found only on disk: leave out those inside, or around, a project already found.
  const busy = [...projects.keys()]
  const onDisk = found.files
    .map((folder) => described.get(folder)?.root)
    .filter((root) => root && !generic(root, found.home) && !busy.includes(root))
    .sort((a, b) => a.length - b.length)
  const kept = []
  for (const root of new Set(onDisk)) {
    if (busy.some((other) => inside(root, other) || inside(other, root))) continue
    if (kept.some((other) => inside(root, other))) continue
    kept.push(root)
  }
  for (const root of kept) at(root, 'Files')

  return [...projects.entries()]
    .map(([folder, project]) => {
      const { info } = project
      const candidates = [...project.listens, ...project.published]
      const passed = found.sites.flatMap((site) => site.ports)
      const port =
        candidates.find((each) => passed.includes(each)) ?? candidates[0] ?? project.envPorts[0] ?? info.envPort ?? null
      const domains = [...project.domains]
      for (const site of found.sites) if (port && site.ports.includes(port)) domains.push(...site.domains)
      if (port && found.sites.some((site) => site.ports.includes(port))) project.sources.add('Nginx')
      const type = typeOf(info, project.sources.has('Docker'), project.pm2.length > 0)
      const node = type !== 'docker' && type !== 'static'
      return {
        folder,
        name: nameOf(folder),
        type,
        pm2Name: project.pm2.join(', '),
        port,
        domain: [...new Set(domains)].join(' '),
        branch: /^[A-Za-z0-9_][A-Za-z0-9_./-]*$/.test(info.branch) && !info.branch.includes('..') ? info.branch : 'main',
        build: node && Boolean(info.manifest?.scripts?.build),
        prisma: node && info.prisma,
        running: project.running,
        sources: [...project.sources],
      }
    })
    .sort((a, b) => b.running - a.running || a.name.localeCompare(b.name))
}

/** PM2 processes that are in none of the projects, so that they are not left out silently. */
export function unplaced(found, projects) {
  const placed = new Set(projects.flatMap((project) => project.pm2Name.split(', ')))
  return [...new Set(found.processes.map((item) => item.name))].filter((name) => !placed.has(name))
}

export async function discover(ssh, serverId) {
  const notes = []
  const first = await ssh.exec(serverId, scan, { timeoutMs: 60_000 })
  let found
  try {
    found = parseScan(first.stdout)
  } catch (error) {
    // Only PM2's list can fail to parse, and its message holds none of the output.
    notes.push(error.message)
    found = parseScan(first.stdout.replace(new RegExp(`^${MARK} pm2\\n[^]*?(?=^${MARK} )`, 'm'), ''))
  }

  let docker = []
  const listed = await ssh.exec(serverId, containers, { timeoutMs: 30_000 })
  if (listed.code === 0) docker = parseContainers(listed.stdout)
  else if (listed.code !== 127) notes.push('Docker could not be read, so its containers are not listed.')

  const folders = foldersOf(found, docker)
  let described = new Map()
  if (folders.length) {
    const second = await ssh.exec(serverId, inspect, { input: `${folders.join('\n')}\n`, timeoutMs: 60_000 })
    described = parseInspect(second.stdout, folders)
  }
  const projects = assemble(found, docker, described)
  return { home: found.home, vpsPilot: found.vpsPilot, projects, unplaced: unplaced(found, projects), notes }
}
