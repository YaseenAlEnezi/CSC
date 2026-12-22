// Everything a project holds ends up in a command on the server, so each field is
// checked here, and quoted again where it is used.
import { CscError } from '../../../shared/errors.js'

export const TYPES = Object.freeze(['nextjs', 'vite', 'strapi', 'node', 'static', 'docker'])

export const DOMAIN = /^(_|(\*\.)?[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)*)$/
export const PM2_NAME = /^[A-Za-z0-9_][A-Za-z0-9 _.@:-]{0,99}$/
const BRANCH = /^[A-Za-z0-9_][A-Za-z0-9_./-]{0,199}$/
const DATABASE_WORD = /^[A-Za-z0-9_][A-Za-z0-9_.$-]{0,127}$/
const HOST = /^[A-Za-z0-9_][A-Za-z0-9_.:-]{0,252}$/

const invalid = (message) => new CscError('INVALID_INPUT', message)
const text = (value) => (typeof value === 'string' ? value.trim() : '')

function matching(value, pattern, message) {
  const trimmed = text(value)
  if (!pattern.test(trimmed)) throw invalid(message)
  return trimmed
}

/** A full path, or one that starts at the home folder (`~` or `$HOME`). */
export function folderPath(value, message = 'Give the full path of the folder, such as /var/www/app.') {
  const path = text(value).replace(/^\$HOME(?=\/|$)/, '~')
  if (!/^(\/|~(\/|$))/.test(path) || /[\0\r\n]/.test(path) || path.length > 1000) throw invalid(message)
  return path.length > 1 ? path.replace(/\/+$/, '') || '/' : path
}

export function domains(value) {
  const names = text(value).split(/\s+/).filter(Boolean)
  if (!names.length || !names.every((name) => DOMAIN.test(name))) {
    throw invalid('Give a domain such as example.com, or _ for any.')
  }
  return names.join(' ')
}

export function port(value) {
  const number = Number(value)
  if (!Number.isInteger(number) || number < 1 || number > 65535) throw invalid('A port is a number from 1 to 65535.')
  return number
}

/** The fields that are kept. Anything else in `input`, such as a password, is dropped. */
export function projectFields(input = {}) {
  const name = text(input.name)
  if (!name || name.length > 80) throw invalid('Give the project a name of up to 80 characters.')
  if (!TYPES.includes(input.type)) throw invalid('Choose the type of the project.')

  // A project can have several processes, separated by commas, which no name may hold.
  const names = text(input.pm2Name).split(',').map((each) => each.trim()).filter(Boolean)
  // "all" and a number mean something else to `pm2 restart`.
  if (names.some((each) => !PM2_NAME.test(each) || each === 'all' || /^\d+$/.test(each))) {
    throw invalid('That PM2 name cannot be used. Use letters, digits and - _ .')
  }
  const pm2Name = names.join(', ')
  const branch = matching(input.branch || 'main', BRANCH, 'That is not a branch name.')
  if (branch.includes('..')) throw invalid('That is not a branch name.')

  const fields = {
    name,
    folder: folderPath(input.folder),
    type: input.type,
    pm2Name,
    port: input.port === '' || input.port == null ? null : port(input.port),
    branch,
    build: Boolean(input.build),
    prisma: Boolean(input.prisma),
    nginx: Boolean(input.nginx),
    domain: text(input.domain) ? domains(input.domain) : '',
    backup: null,
  }
  if (input.backup) {
    const { type, database, user, host, folder } = input.backup
    if (type !== 'mysql' && type !== 'postgres') throw invalid('Choose MySQL or PostgreSQL.')
    fields.backup = {
      type,
      database: matching(database, DATABASE_WORD, 'Give the name of the database.'),
      user: matching(user || (type === 'mysql' ? 'root' : 'postgres'), DATABASE_WORD, 'That is not a database user.'),
      host: text(host) ? matching(host, HOST, 'That is not a host name.') : '',
      folder: folderPath(folder || '~/csc-backups', 'Give the full path of the backup folder.'),
    }
  }
  return fields
}
