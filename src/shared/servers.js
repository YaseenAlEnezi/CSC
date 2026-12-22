// Validation of a server entry, used by the form (to mark fields) and by the main
// process (which has the last word). The rules follow Shellix's ServerStore.swift.

const CONTROL = /\p{Cc}/u
const HOSTNAME = /^[A-Za-z0-9._-]+$/
const USERNAME = /^[A-Za-z0-9._@-]+$/
const ABSOLUTE_PATH = /^(\/|[A-Za-z]:[\\/]|\\\\)/

export const AUTH_METHODS = Object.freeze(['auto', 'key', 'password'])

/** Changing any of these makes a saved password or passphrase belong to something else. */
export const ENDPOINT_FIELDS = Object.freeze(['host', 'port', 'username', 'keyPath'])

const text = (value) => (typeof value === 'string' ? value.trim() : '')

function isValidHost(host) {
  if (host.includes(':')) {
    const [address, zone, ...rest] = host.split('%')
    if (rest.length > 0 || (zone !== undefined && !HOSTNAME.test(zone))) return false
    // The URL parser checks IPv6 syntax, and exists in both processes.
    if (!/^[0-9A-Fa-f:.]+$/.test(address)) return false
    try {
      new URL(`http://[${address}]`)
      return true
    } catch {
      return false
    }
  }
  return !host.startsWith('-') && /[A-Za-z0-9]/.test(host) && HOSTNAME.test(host)
}

/**
 * @param {any} input a server as typed: strings may be padded and the port may be text
 * @returns {{ value: { name: string, host: string, port: number, username: string,
 *   auth: 'auto'|'key'|'password', keyPath?: string, group?: string }, errors: Record<string, string> }}
 */
export function validateServer(input) {
  const errors = {}

  const name = text(input?.name)
  if (!name || name.length > 100 || CONTROL.test(name)) {
    errors.name = 'Enter a server name of up to 100 characters.'
  }

  let host = text(input?.host)
  if (host.startsWith('[') && host.endsWith(']') && host.includes(':')) host = host.slice(1, -1)
  if (!isValidHost(host)) errors.host = 'Enter a hostname, IPv4 address or IPv6 address.'

  const portText = String(input?.port ?? '').trim()
  const port = Number(portText)
  if (!/^\d+$/.test(portText) || port < 1 || port > 65535) {
    errors.port = 'Enter a port from 1 to 65535.'
  }

  const username = text(input?.username)
  if (!USERNAME.test(username)) {
    errors.username = 'Use letters, digits, dots, hyphens, underscores or @.'
  }

  const auth = input?.auth ?? 'auto'
  if (!AUTH_METHODS.includes(auth)) errors.auth = 'Choose how to sign in.'

  // A password login never reads a key file, so a leftover path is dropped.
  const keyPath = auth === 'password' ? '' : text(input?.keyPath)
  if (keyPath && (!ABSOLUTE_PATH.test(keyPath) || CONTROL.test(keyPath))) {
    errors.keyPath = 'Enter the full path to a key file on this computer.'
  } else if (auth === 'key' && !keyPath) {
    errors.keyPath = 'Choose a key file.'
  }

  const group = text(input?.group)
  if (group.length > 60 || CONTROL.test(group)) {
    errors.group = 'Use a group name of up to 60 characters.'
  }

  const value = { name, host, port, username, auth }
  if (keyPath) value.keyPath = keyPath
  if (group) value.group = group
  return { value, errors }
}
