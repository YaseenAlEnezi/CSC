import { CscError } from '../../../shared/errors.js'
import { quote } from '../../ssh/quote.js'
import { unitName } from '../services/commands.js'

const NGINX = {
  'nginx-access': '/var/log/nginx/access.log',
  'nginx-error': '/var/log/nginx/error.log',
}
const DEFAULT_LINES = 500
const MAX_LINES = 5000

function lineCount(value) {
  if (value === undefined) return DEFAULT_LINES
  if (!Number.isInteger(value) || value < 1 || value > MAX_LINES) {
    throw new CscError('INVALID_INPUT', `Lines must be between 1 and ${MAX_LINES}.`)
  }
  return value
}

function filePath(value) {
  const bad = typeof value !== 'string' || value.length > 4096 || !value.startsWith('/') || /[\0\r\n]/.test(value)
  if (bad) throw new CscError('INVALID_INPUT', 'Type the full path of a file, starting with /.')
  return value
}

// Members of these groups read the journal without sudo.
const journalProbe = [
  'command -v journalctl >/dev/null 2>&1 || { echo missing; exit 0; }',
  `if [ "$(id -u)" = 0 ] || id -nG | tr ' ' '\\n' | grep -qxE 'adm|systemd-journal|wheel'; then echo plain; else echo sudo; fi`,
].join('\n')

// A file is missing only if the nearest folder that exists can be looked into.
// Otherwise this user cannot tell, and root has to.
const fileProbe = (path) =>
  [
    `f=${quote(path)}`,
    'if [ -r "$f" ]; then echo plain; exit 0; fi',
    'if [ -e "$f" ]; then echo sudo; exit 0; fi',
    'd=$(dirname -- "$f")',
    'while [ ! -e "$d" ]; do d=$(dirname -- "$d"); done',
    'if [ -x "$d" ]; then echo missing; else echo sudo; fi',
  ].join('\n')

const tail = (path, lines) =>
  [
    `f=${quote(path)}`,
    `[ -f "$f" ] || { echo 'This is not a file that can be followed.' >&2; exit 1; }`,
    `exec tail -n ${lines} -F -- "$f"`,
  ].join('\n')

const journal = (unit, lines) =>
  `exec journalctl --no-pager -o short-iso -n ${lines} -f${unit ? ` --unit=${quote(unit)}` : ''}`

/**
 * What to run for a log source.
 * `probe` prints `plain`, `sudo` or `missing`; `follow` is the stream itself.
 *
 * @param {{ type: 'journal' | 'service' | 'nginx-access' | 'nginx-error' | 'file',
 *   unit?: string, path?: string }} source
 */
export function logCommands(source, lines) {
  const count = lineCount(lines)
  const type = source?.type
  if (type === 'journal' || type === 'service') {
    const unit = type === 'service' ? unitName(source.unit) : null
    return {
      probe: journalProbe,
      follow: journal(unit, count),
      missing: new CscError('TOOL_MISSING', 'This server has no systemd journal.'),
    }
  }
  if (type === 'file' || Object.hasOwn(NGINX, type)) {
    const path = type === 'file' ? filePath(source.path) : NGINX[type]
    return {
      probe: fileProbe(path),
      follow: tail(path, count),
      missing: new CscError('INVALID_INPUT', `${path} does not exist on the server.`),
    }
  }
  throw new CscError('INVALID_INPUT', 'Unknown log source.')
}
