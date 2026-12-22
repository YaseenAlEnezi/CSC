// Reads saved connections out of an OpenSSH client config, following Shellix's
// SSHConfigImporter.swift. This is an import: nothing in the file is ever run.
import { readFile, stat } from 'node:fs/promises'
import { homedir, userInfo } from 'node:os'
import { join } from 'node:path'
import { CscError } from '../shared/errors.js'
import { validateServer } from '../shared/servers.js'

const MAX_BYTES = 1024 * 1024

/** `Host` patterns use `*` and `?`. */
const matches = (pattern, name) =>
  new RegExp(
    `^${pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replaceAll('*', '.*').replaceAll('?', '.')}$`,
  ).test(name)

function applies(patterns, alias) {
  const excluded = patterns.some((p) => p.startsWith('!') && matches(p.slice(1), alias))
  return !excluded && patterns.some((p) => !p.startsWith('!') && matches(p, alias))
}

/** Words of a value, where double quotes keep spaces together. */
const words = (value) =>
  [...value.matchAll(/"([^"]*)"|([^\s"]+)/g)].map((match) => match[1] ?? match[2])

/** Splits the text into `Host` blocks. Lines before the first one apply to every host. */
function parseBlocks(text) {
  const blocks = [{ patterns: ['*'], options: new Map() }]
  let current = blocks[0]
  let includes = 0
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    const parts = /^([A-Za-z0-9]+)(?:\s*=\s*|\s+)(.*)$/.exec(line)
    if (!parts) continue
    const key = parts[1].toLowerCase()
    const values = words(parts[2])
    if (values.length === 0) continue
    if (key === 'host') {
      current = { patterns: values, options: new Map() }
      blocks.push(current)
    } else if (key === 'match') {
      current = null // Conditional blocks are not evaluated.
    } else if (key === 'include') {
      includes += 1
    } else if (current && !current.options.has(key)) {
      current.options.set(key, values.join(' '))
    }
  }
  return { blocks, includes }
}

/** Expands `~` and the common tokens. Returns null when the result is not a usable path. */
function expandPath(path, { home, host, username, localUser }) {
  const tokens = { '%': '%', d: home, h: host, r: username, u: localUser }
  let unknown = false
  let result = path.replace(/%(.)/g, (_all, token) => {
    if (token in tokens) return tokens[token]
    unknown = true
    return ''
  })
  if (result === '~' || /^~[\\/]/.test(result)) result = home + result.slice(1)
  return unknown || !/^(\/|[A-Za-z]:[\\/]|\\\\)/.test(result) ? null : result
}

/**
 * As in OpenSSH, the first value found for an option wins, looking through every
 * block that matches the host from the top of the file.
 */
export function parseSshConfig(text, { home = homedir(), localUser = userInfo().username } = {}) {
  const { blocks, includes } = parseBlocks(text)
  const result = { servers: [], skippedWildcard: 0, skippedProxy: 0, skippedInvalid: 0, includes }
  const seen = new Set()

  for (const block of blocks.slice(1)) {
    for (const alias of block.patterns) {
      if (/[*?!]/.test(alias)) {
        // `Host *` only holds defaults, so it is not reported as a skipped server.
        if (alias !== '*' && !alias.startsWith('!')) result.skippedWildcard += 1
        continue
      }
      if (seen.has(alias)) continue
      seen.add(alias)

      const options = new Map()
      for (const candidate of blocks) {
        if (!applies(candidate.patterns, alias)) continue
        for (const [key, value] of candidate.options) {
          if (!options.has(key)) options.set(key, value)
        }
      }

      const proxied = ['proxyjump', 'proxycommand'].some(
        (key) => options.has(key) && options.get(key).toLowerCase() !== 'none',
      )
      if (proxied) {
        result.skippedProxy += 1
        continue
      }

      const host = (options.get('hostname') ?? alias).replaceAll('%h', alias)
      const username = options.get('user') ?? localUser
      const identity = options.get('identityfile')
      const keyPath =
        identity && identity.toLowerCase() !== 'none'
          ? expandPath(identity, { home, host, username, localUser })
          : null

      const { value, errors } = validateServer({
        name: alias,
        host,
        port: options.get('port') ?? '22',
        username,
        auth: keyPath ? 'key' : 'auto',
        keyPath,
      })
      if (Object.keys(errors).length > 0) result.skippedInvalid += 1
      else result.servers.push(value)
    }
  }
  return result
}

/** Reads and parses `~/.ssh/config`. */
export async function readSshConfig(file = join(homedir(), '.ssh', 'config')) {
  let text
  try {
    if ((await stat(file)).size > MAX_BYTES) {
      throw new CscError('INVALID_INPUT', 'The SSH config file is too large.')
    }
    text = await readFile(file, 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') {
      throw new CscError('INVALID_INPUT', 'No SSH config file was found at ~/.ssh/config.')
    }
    if (error.code === 'EACCES' || error.code === 'EPERM') {
      throw new CscError('PERMISSION_DENIED', 'CSC is not allowed to read ~/.ssh/config.')
    }
    throw error
  }
  // Editors on Windows can add a byte order mark.
  return parseSshConfig(text.replace(/^\uFEFF/, ''))
}
