import { randomBytes } from 'node:crypto'
import { posix } from 'node:path'
import { CscError } from '../../../shared/errors.js'

const NO_SUCH_FILE = 2
const PERMISSION_DENIED = 3

export function sftpError(error, path) {
  if (error instanceof CscError) return error
  if (error.code === PERMISSION_DENIED) {
    return new CscError('PERMISSION_DENIED', `The server denied access to ${path}.`)
  }
  if (error.code === NO_SUCH_FILE) return new CscError('COMMAND_FAILED', `${path} does not exist.`)
  return new CscError('COMMAND_FAILED', `The server could not do that with ${path} (${error.message}).`)
}

/** Calls an SFTP method as a promise. `path` is only used in the error message. */
export function op(session, method, path, ...args) {
  return new Promise((resolve, reject) => {
    const done = (error, result) => (error ? reject(sftpError(error, path)) : resolve(result))
    try {
      session[method](...args, done)
    } catch (error) {
      reject(sftpError(error, path))
    }
  })
}

/** The attributes of a path without following a link, or null when nothing is there. */
export function lstat(session, path) {
  return new Promise((resolve, reject) => {
    session.lstat(path, (error, attrs) => {
      if (!error) resolve(attrs)
      else if (error.code === NO_SUCH_FILE) resolve(null)
      else reject(sftpError(error, path))
    })
  })
}

export const partName = (directory) =>
  posix.join(directory, `.csc-part-${randomBytes(8).toString('hex')}`)

/**
 * Moves a finished temporary file over `target` in one step. Without OpenSSH's
 * extension, SFTP cannot replace a file, so the old one is removed first.
 */
export async function replace(session, from, target) {
  try {
    await new Promise((resolve, reject) => {
      session.ext_openssh_rename(from, target, (error) => (error ? reject(error) : resolve()))
    })
  } catch (error) {
    if (!/does not support/.test(error.message)) throw sftpError(error, target)
    if (await lstat(session, target)) await op(session, 'unlink', target, target)
    await op(session, 'rename', target, from, target)
  }
}
