// A second pass over text that leaves CSC, for secrets it was never told about.
// The saved passwords are replaced before this, by `ssh.redact`.

const HIDDEN = '[hidden]'
const NAMES = 'PASSWORD|PASSWD|PASSPHRASE|SECRET|TOKEN|API[_-]?KEY|PRIVATE[_-]?KEY|ACCESS[_-]?KEY|MYSQL_PWD|PGPASSWORD'

const RULES = [
  // A private key, also one whose end was cut off.
  [/-----BEGIN [A-Z0-9 ]*PRIVATE KEY( BLOCK)?-----[^]*?(-----END [A-Z0-9 ]*PRIVATE KEY( BLOCK)?-----|$)/g, HIDDEN],
  // postgres://user:password@host
  [/\b([a-z][a-z0-9+.-]*:\/\/[^\s/:@'"]*):[^\s/@'"]+@/gi, `$1:${HIDDEN}@`],
  // NAME=value, NAME: value and "name": "value", for names that say they are secret.
  [
    new RegExp(
      `((?:${NAMES})[A-Za-z0-9_]*["']?\\s*[=:]\\s*)("(?:\\\\.|[^"\\\\\\n])*"|'[^'\\n]*'|[^\\s"',;&]+)`,
      'gi',
    ),
    (_match, name, value) => `${name}${/^["']/.test(value) ? `${value[0]}${HIDDEN}${value[0]}` : HIDDEN}`,
  ],
  [/\b(Authorization:\s*(?:Bearer|Basic|Token)\s+)[^\s'"]+/gi, `$1${HIDDEN}`],
  // --password value and --password=value
  [/(--(?:password|passwd|token|secret|api-key)(?:=|\s+))[^\s'"-][^\s'"]*/gi, `$1${HIDDEN}`],
]

export const scrub = (text) => RULES.reduce((result, [pattern, by]) => result.replace(pattern, by), String(text))
