import { createHash } from 'node:crypto'
import { posix } from 'node:path'
import { CscError } from '../../../shared/errors.js'
import { decodeText, encodeText, typeOf } from './parse.js'
import { remotePath } from './paths.js'
import { op, partName } from './sftp.js'

export const MAX_EDIT = 2 * 1024 * 1024
const CHUNK = 32 * 1024

const tooLarge = () => new CscError('INVALID_INPUT', 'Only files up to 2 MB can be edited here.')
const hashOf = (buffer) => createHash('sha256').update(buffer).digest('hex')

/** Reads at most one byte more than the limit: files in /proc report a size of 0. */
async function readLimited(session, path) {
  const handle = await op(session, 'open', path, path, 'r')
  try {
    const buffer = Buffer.alloc(MAX_EDIT + 1)
    let length = 0
    while (length < buffer.length) {
      const read = await new Promise((resolve, reject) => {
        session.read(handle, buffer, length, Math.min(CHUNK, buffer.length - length), length, (error, bytes) => {
          // 1 is the SFTP end-of-file status.
          if (error && error.code !== 1) reject(new CscError('COMMAND_FAILED', `Could not read ${path}.`))
          else resolve(error ? 0 : bytes)
        })
      })
      if (read === 0) break
      length += read
    }
    if (length > MAX_EDIT) throw tooLarge()
    return buffer.subarray(0, length)
  } finally {
    await op(session, 'close', path, handle).catch(() => {})
  }
}

/** Writes all of `data` into `path`, opened with `flags`. */
async function writeAll(session, path, flags, data) {
  const handle = await op(session, 'open', path, path, flags, { mode: 0o600 })
  try {
    for (let at = 0; at < data.length; at += CHUNK) {
      await op(session, 'write', path, handle, data, at, Math.min(CHUNK, data.length - at), at)
    }
  } finally {
    await op(session, 'close', path, handle)
  }
}

/** Follows links, so that saving changes the file and not the link to it. */
async function resolveFile(session, value) {
  const given = remotePath(value)
  const path = await op(session, 'realpath', given, given)
  const attrs = await op(session, 'stat', path, path)
  if (typeOf(attrs.mode) !== 'file') throw new CscError('INVALID_INPUT', `${path} is not a regular file.`)
  if (attrs.size > MAX_EDIT) throw tooLarge()
  return path
}

/*
 * Puts the uploaded content in place. A rename is atomic, but it gives the file a
 * new owner and breaks hard links, so it is used only when neither would change.
 * Otherwise the content is written into the existing file, which keeps them.
 */
const commit = (quote, temp, target) => `
t=${quote(target)}
n=${quote(temp)}
[ -w "$t" ] || { echo 'Permission denied' >&2; exit 1; }
if [ "$(stat -c %u:%g:1 -- "$t")" = "$(stat -c %u:%g -- "$n"):$(stat -c %h -- "$t")" ] && [ -w "$(dirname -- "$t")" ]; then
  chmod "$(stat -c %a -- "$t")" "$n" && mv -f -- "$n" "$t"
else
  cat -- "$n" > "$t"
fi`

/** @param {any} ssh */
export function createEditor(ssh) {
  async function read({ serverId, path }) {
    const session = await ssh.sftp(serverId)
    const real = await resolveFile(session, path)
    const buffer = await readLimited(session, real)
    const text = decodeText(buffer)
    if (!text) throw new CscError('INVALID_INPUT', 'This is a binary file. Download it instead.')
    return { path: real, hash: hashOf(buffer), ...text }
  }

  /**
   * Resolves with `{ changed: true }`, without writing, when the file on the server
   * is not the one that was opened and `force` is not set.
   */
  async function write({ serverId, path, content, eol, hash, force = false, sudo = false }) {
    if (typeof content !== 'string') throw new CscError('INVALID_INPUT', 'Nothing to save.')
    const data = encodeText(content, eol)
    if (data.length > MAX_EDIT) throw tooLarge()
    const session = await ssh.sftp(serverId)
    const real = await resolveFile(session, path)

    if (!force && hashOf(await readLimited(session, real)) !== hash) return { changed: true }

    let temp = null
    try {
      if (!sudo) {
        const beside = partName(posix.dirname(real))
        // A folder that cannot take new files may still hold a writable file.
        try {
          await writeAll(session, beside, 'wx', data)
          temp = beside
        } catch (error) {
          if (error.code !== 'PERMISSION_DENIED') throw error
        }
      }
      if (!temp) {
        // mktemp makes the file with mode 0600, and writing into it keeps that.
        const made = await ssh.exec(serverId, 'mktemp')
        if (made.code !== 0) throw new CscError('COMMAND_FAILED', 'Could not make a temporary file.')
        temp = made.stdout.replace(/\n$/, '')
        await writeAll(session, temp, 'w', data)
      }

      const script = sudo
        ? `cat -- ${ssh.quote(temp)} > ${ssh.quote(real)}`
        : commit(ssh.quote, temp, real)
      const result = await ssh.exec(serverId, script, { sudo })
      if (result.code !== 0) {
        const denied = /permission denied|not permitted/i.test(result.stderr)
        throw new CscError(
          denied ? 'PERMISSION_DENIED' : 'COMMAND_FAILED',
          denied
            ? `The server denied access to ${real}.`
            : `Could not save ${real}: ${result.stderr.trim().slice(0, 300)}`,
        )
      }
    } finally {
      // After a rename there is nothing left to remove.
      if (temp) await op(session, 'unlink', temp, temp).catch(() => {})
    }
    return { changed: false, hash: hashOf(data) }
  }

  return { read, write }
}
