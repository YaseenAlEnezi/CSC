// The scripts of a deploy. Passwords never appear in them: a script is visible in
// the server's process list, so credentials go through a private file instead.
import { quote } from '../../ssh/quote.js'

export const shellPath = (path) =>
  path === '~' ? '"$HOME"' : path.startsWith('~/') ? `"$HOME"/${quote(path.slice(2))}` : quote(path)

// Git's messages are read to tell local changes from other failures.
const inProject = (project, body) =>
  `exec 2>&1\ncd -- ${shellPath(project.folder)} || exit 1\nexport GIT_TERMINAL_PROMPT=0\n${body}`

const LOCKFILES = '(^|/)(package-lock\\.json|pnpm-lock\\.yaml|yarn\\.lock|bun\\.lockb?)$'

/** Looks for what would stop a deploy, before anything is changed. */
export const check = (project) => {
  const node = project.type !== 'static' && project.type !== 'docker'
  const names = project.pm2Name ? project.pm2Name.split(', ') : []
  return inProject(
    project,
    [
      `fail() { echo "csc: $*"; exit 1; }
command -v git >/dev/null 2>&1 || fail 'Git is not installed on the server.'
git rev-parse --git-dir >/dev/null || fail 'Git cannot use this folder as a repository.'
free=$(df -Pk . | awk 'NR==2 {print $4}')
[ "\${free:-999999999}" -ge 204800 ] || fail 'Less than 200 MB of disk space is left on the server.'`,
      node && "command -v node >/dev/null 2>&1 || fail 'Node.js is not installed for this user.'",
      project.type === 'docker' && "command -v docker >/dev/null 2>&1 || fail 'Docker is not installed.'",
      names.length && "command -v pm2 >/dev/null 2>&1 || fail 'PM2 is not installed for this user.'",
      ...names.map(
        (name) =>
          `pm2 describe ${quote(name)} >/dev/null 2>&1 || fail ${quote(`PM2 has no process called ${name}. Start it once on the server, or run pm2 resurrect.`)}`,
      ),
      "echo 'The server is ready.'",
    ]
      .filter(Boolean)
      .join('\n'),
  )
}

export const commit = (project) => inProject(project, 'git rev-parse --short HEAD')

export const pull = (project) =>
  inProject(
    project,
    `csc_branch=$(git symbolic-ref --short HEAD) || { echo 'The folder is not on a branch.'; exit 1; }
if [ "$csc_branch" != ${quote(project.branch)} ]; then
  echo "The folder is on branch $csc_branch, not on ${project.branch}."
  exit 1
fi
# An earlier install can rewrite a lockfile, which then blocks the pull. It is kept in git stash.
changed=$(git status --porcelain --untracked-files=no | cut -c4-)
if [ -n "$changed" ] && ! printf '%s\\n' "$changed" | grep -qvE ${quote(LOCKFILES)}; then
  echo 'Setting aside the lockfile that changed on the server (see git stash list).'
  git stash push -m 'CSC: lockfile changed on the server' || exit 1
fi
LC_ALL=C git pull --ff-only origin ${quote(project.branch)}`,
  )

export const stash = (project) => inProject(project, "git stash push -m 'CSC: before deploy'")

/** Only changes to tracked files can be stashed safely. */
export const LOCAL_CHANGES = /Your local changes to the following files would be overwritten/

/**
 * Prints the package manager, then the folder to install in. In a monorepo both
 * belong to the top of the workspace, not to the app's own folder.
 */
export const manager = (project) =>
  inProject(
    project,
    `here=$(pwd -P)
top=$(git rev-parse --show-toplevel 2>/dev/null) || top=$here
workspace() { [ -f "$1/pnpm-workspace.yaml" ] || grep -qs '"workspaces"' "$1/package.json"; }
locked() {
  for f in pnpm-lock.yaml yarn.lock bun.lock bun.lockb package-lock.json; do [ -f "$1/$f" ] && return 0; done
  grep -qs '"packageManager"' "$1/package.json"
}
# The nearest folder that passes the test, without leaving the repository.
nearest() {
  d=$here
  while :; do
    if "$1" "$d"; then printf %s "$d"; return 0; fi
    { [ "$d" = "$top" ] || [ "$d" = / ]; } && return 1
    d=$(dirname -- "$d")
  done
}
root=$(nearest workspace) || root=$(nearest locked) || root=$here
tool=$(sed -nE 's/.*"packageManager"[[:space:]]*:[[:space:]]*"(npm|pnpm|yarn|bun)[@"].*/\\1/p' "$root/package.json" 2>/dev/null | head -n 1)
if [ -z "$tool" ]; then
  if [ -f "$root/pnpm-lock.yaml" ] || [ -f "$root/pnpm-workspace.yaml" ]; then tool=pnpm
  elif [ -f "$root/yarn.lock" ]; then tool=yarn
  elif [ -f "$root/bun.lock" ] || [ -f "$root/bun.lockb" ]; then tool=bun
  # npm does not know "workspace:" dependencies.
  elif grep -qs '"workspace:' "$here/package.json" "$root/package.json"; then tool=pnpm
  else tool=npm
  fi
fi
printf '%s\\n%s\\n' "$tool" "$root"`,
  )

// A server often has no pnpm or yarn of its own. Node's corepack fetches them
// without installing anything for the whole system.
export const fetched = (tool) => `export COREPACK_ENABLE_DOWNLOAD_PROMPT=0
if ! command -v ${tool} >/dev/null 2>&1; then
  if command -v corepack >/dev/null 2>&1; then ${tool}() { corepack ${tool} "$@"; }
  else ${tool}() { npx --yes ${tool} "$@"; }
  fi
fi
`

// Uses the Node version the project asks for, when nvm has it.
const NODE_VERSION = `for f in .nvmrc .node-version "$(git rev-parse --show-toplevel 2>/dev/null)/.nvmrc"; do
  [ -f "$f" ] || continue
  want=$(sed -n '1s/^[[:space:]]*v\\{0,1\\}\\([0-9][0-9.]*\\).*/\\1/p' "$f")
  [ -n "$want" ] || break
  bin=$(ls -d "$HOME/.nvm/versions/node/v$want/bin" "$HOME/.nvm/versions/node/v$want".*/bin 2>/dev/null | sort -V | tail -n 1)
  if [ -n "$bin" ]; then PATH="$bin:$PATH"; export PATH
  else echo "Note: the project asks for Node $want, which nvm does not have. Using $(node -v)."
  fi
  break
done
`

const withTool = (project, tool, body) =>
  inProject(project, `${NODE_VERSION}${tool === 'pnpm' || tool === 'yarn' ? fetched(tool) : ''}${body}`)

const PRISMA = { npm: 'npx --no-install prisma', pnpm: 'pnpm exec prisma', yarn: 'yarn prisma', bun: 'bun x prisma' }

// pnpm asks before it replaces a node_modules that npm made, and there is nobody to ask.
const NO_QUESTIONS = 'export npm_config_confirm_modules_purge=false pnpm_config_confirm_modules_purge=false\n'

export const install = (project, { tool, root }, flags = '') =>
  withTool(
    project,
    tool,
    `cd -- ${quote(root)} || exit 1\necho ${quote(`Installing with ${tool} in ${root}`)}\n${NO_QUESTIONS}${tool} install${flags}`,
  )
export const prisma = (project, { tool }) =>
  withTool(project, tool, `${PRISMA[tool]} generate || exit 1\n${PRISMA[tool]} migrate deploy`)
// A failed build can leave half of the output that the running app reads. The old one comes back.
const KEEP_OUTPUT = `outputs='.next dist'
for o in $outputs; do
  if [ -d "$o" ]; then rm -rf -- "$o.csc-previous"; cp -a -- "$o" "$o.csc-previous" || rm -rf -- "$o.csc-previous"; fi
done
put_back() {
  code=$?
  for o in $outputs; do
    [ -d "$o.csc-previous" ] || continue
    if [ "$code" = 0 ]; then rm -rf -- "$o.csc-previous"
    else rm -rf -- "$o"; mv -- "$o.csc-previous" "$o"; echo "The previous $o folder was put back."
    fi
  done
}
trap put_back EXIT
trap 'exit 1' HUP INT TERM
`

/** An app in a pnpm workspace is built after the packages of the workspace that it uses. */
export const build = (project, { tool, root }, { moreMemory = false } = {}) =>
  withTool(
    project,
    tool,
    `${KEEP_OUTPUT}${moreMemory ? 'export NODE_OPTIONS="$NODE_OPTIONS --max-old-space-size=4096"\n' : ''}${
      tool === 'pnpm'
        ? `if [ -f ${quote(`${root}/pnpm-workspace.yaml`)} ] && [ "$(pwd -P)" != ${quote(root)} ]; then
  pnpm --filter '{.}...' run build
else
  pnpm run build
fi`
        : `${tool} run build`
    }`,
  )
export const compose = (project) => inProject(project, 'docker compose up -d --build')
export const restart = (project) =>
  inProject(
    project,
    project.pm2Name
      .split(', ')
      .map((name) => `pm2 restart ${quote(name)} --update-env`)
      .join(' && '),
  )

export const reloadNginx =
  'exec 2>&1\nnginx -t || exit 1\nsystemctl reload nginx || nginx -s reload'

/** Saves standard input into a new file that only this user can read. */
export const writePrivate = 'umask 077\nf=$(mktemp) || exit 1\ncat > "$f" || { rm -f -- "$f"; exit 1; }\nprintf %s "$f"'

export const remove = (path) => `rm -f -- ${quote(path)}`

/** The content of a MySQL option file or a PostgreSQL password file. */
export function credentials({ type, user }, password) {
  if (/[\r\n]/.test(password)) throw new Error('A database password cannot contain a line break.')
  if (type === 'mysql') {
    const escaped = password.replaceAll('\\', '\\\\').replaceAll('"', '\\"')
    return `[client]\nuser="${user}"\npassword="${escaped}"\n`
  }
  const field = (value) => value.replaceAll('\\', '\\\\').replaceAll(':', '\\:')
  return `*:*:*:${field(user)}:${field(password)}\n`
}

/** Dumps into a `.part` file, renamed only when the whole dump worked. */
export function dump({ backup }, file) {
  const { type, database, user, folder } = backup
  // Without a host PostgreSQL uses its socket, which usually ignores passwords.
  const host = backup.host || (type === 'postgres' && file ? 'localhost' : '')
  const at = host ? ` -h ${quote(host)}` : ''
  let command
  if (type === 'mysql') {
    // `--defaults-extra-file` only works as the first option.
    const options = file ? ` --defaults-extra-file=${quote(file)}` : ''
    command = `mysqldump${options} -u ${quote(user)}${at} --single-transaction -- ${quote(database)}`
  } else {
    const env = file ? `PGPASSFILE=${quote(file)} ` : ''
    command = `${env}pg_dump -w -U ${quote(user)}${at} -- ${quote(database)}`
  }
  return `umask 077
${file ? `trap ${quote(`rm -f -- ${quote(file)}`)} EXIT\ntrap 'exit 1' HUP INT TERM\n` : ''}dir=${shellPath(folder)}
mkdir -p -- "$dir" || exit 1
out="$dir/"${quote(`backup_${database}_`)}"$(date +%Y%m%d_%H%M%S).sql"
if ${command} > "$out.part"; then
  mv -- "$out.part" "$out" && echo "Backup saved to $out"
else
  rm -f -- "$out.part"
  exit 1
fi`
}
