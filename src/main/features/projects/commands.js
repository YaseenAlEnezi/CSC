// The scripts of a deploy. Passwords never appear in them: a script is visible in
// the server's process list, so credentials go through a private file instead.
import { quote } from '../../ssh/quote.js'

export const shellPath = (path) =>
  path === '~' ? '"$HOME"' : path.startsWith('~/') ? `"$HOME"/${quote(path.slice(2))}` : quote(path)

// Git's messages are read to tell local changes from other failures.
const inProject = (project, body) =>
  `exec 2>&1\ncd -- ${shellPath(project.folder)} || exit 1\nexport GIT_TERMINAL_PROMPT=0\n${body}`

export const commit = (project) => inProject(project, 'git rev-parse --short HEAD')

export const pull = (project) =>
  inProject(
    project,
    `csc_branch=$(git symbolic-ref --short HEAD) || { echo 'The folder is not on a branch.'; exit 1; }
if [ "$csc_branch" != ${quote(project.branch)} ]; then
  echo "The folder is on branch $csc_branch, not on ${project.branch}."
  exit 1
fi
LC_ALL=C git pull --ff-only origin ${quote(project.branch)}`,
  )

export const stash = (project) => inProject(project, "git stash push -m 'CSC: before deploy'")

/** Only changes to tracked files can be stashed safely. */
export const LOCAL_CHANGES = /Your local changes to the following files would be overwritten/

export const manager = (project) =>
  inProject(
    project,
    'if [ -f pnpm-lock.yaml ]; then echo pnpm; elif [ -f yarn.lock ]; then echo yarn; else echo npm; fi',
  )

const PRISMA = { npm: 'npx --no-install prisma', pnpm: 'pnpm exec prisma', yarn: 'yarn prisma' }

export const install = (project, tool) => inProject(project, `${tool} install`)
export const prisma = (project, tool) =>
  inProject(project, `${PRISMA[tool]} generate || exit 1\n${PRISMA[tool]} migrate deploy`)
export const build = (project, tool) => inProject(project, `${tool} run build`)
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
