import { posix } from 'node:path'
import { CscError } from '../../../shared/errors.js'
import { sortEntries, toEntry, typeOf } from './parse.js'
import { fileName, modeBits, remotePath } from './paths.js'
import { lstat, op } from './sftp.js'

const LINKS_AT_ONCE = 16

/** Top-level folders such as /etc, and the home folder and its parents, stay. */
export function protectedFolder(target, home) {
  return posix.dirname(target) === '/' || target === home || home.startsWith(`${target}/`)
}

/** @param {any} ssh */
export function createBrowser(ssh) {
  /** `path` empty means the home folder. */
  async function list({ serverId, path }) {
    const session = await ssh.sftp(serverId)
    const wanted = path ? remotePath(path) : '.'
    const real = await op(session, 'realpath', wanted, wanted)
    const items = await op(session, 'readdir', real, real)
    const entries = items.map(toEntry)
    const links = entries.filter((entry) => entry.type === 'link')
    for (let at = 0; at < links.length; at += LINKS_AT_ONCE) {
      await Promise.all(
        links.slice(at, at + LINKS_AT_ONCE).map(async (entry) => {
          const target = posix.join(real, entry.name)
          // A broken or unreadable link stays a plain link.
          const attrs = await op(session, 'stat', target, target).catch(() => null)
          entry.folder = attrs !== null && typeOf(attrs.mode) === 'folder'
        }),
      )
    }
    return { path: real, entries: sortEntries(entries) }
  }

  async function mkdir({ serverId, directory, name }) {
    const session = await ssh.sftp(serverId)
    const path = posix.join(remotePath(directory), fileName(name))
    if (await lstat(session, path)) throw new CscError('INVALID_INPUT', `${name} already exists.`)
    await op(session, 'mkdir', path, path)
  }

  async function rename({ serverId, path, name }) {
    const session = await ssh.sftp(serverId)
    const from = remotePath(path)
    const to = posix.join(posix.dirname(from), fileName(name))
    if (from === to) return
    if (await lstat(session, to)) throw new CscError('INVALID_INPUT', `${name} already exists.`)
    await op(session, 'rename', from, from, to)
  }

  async function remove({ serverId, path }) {
    const session = await ssh.sftp(serverId)
    const target = remotePath(path)
    const home = await op(session, 'realpath', '.', '.')
    if (protectedFolder(target, home)) {
      throw new CscError('INVALID_INPUT', `CSC does not delete ${target}. Use the terminal if you mean it.`)
    }
    const attrs = await lstat(session, target)
    if (!attrs) throw new CscError('COMMAND_FAILED', `${target} does not exist.`)
    if (typeOf(attrs.mode) !== 'folder') return op(session, 'unlink', target, target)
    const result = await ssh.exec(serverId, `rm -rf -- ${ssh.quote(target)}`, { timeoutMs: 300_000 })
    if (result.code !== 0) {
      const denied = /permission denied|not permitted/i.test(result.stderr)
      throw new CscError(
        denied ? 'PERMISSION_DENIED' : 'COMMAND_FAILED',
        `Not everything in ${target} could be deleted: ${result.stderr.trim().slice(0, 300)}`,
      )
    }
  }

  async function chmod({ serverId, path, mode }) {
    const session = await ssh.sftp(serverId)
    const target = remotePath(path)
    await op(session, 'chmod', target, target, modeBits(mode))
  }

  return { list, mkdir, rename, remove, chmod }
}
