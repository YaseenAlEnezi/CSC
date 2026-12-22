import { posix } from 'node:path'
import { CscError } from '../../../shared/errors.js'

const invalid = (message) => new CscError('INVALID_INPUT', message)

/** An absolute remote path without `.`, `..` or doubled slashes. */
export function remotePath(value) {
  if (typeof value !== 'string' || !value.startsWith('/') || value.includes('\0')) {
    throw invalid('Use a full path that starts with /.')
  }
  const path = posix.normalize(value).replace(/^\/+/, '/')
  return path.length > 1 ? path.replace(/\/$/, '') : path
}

/** A single file or folder name. */
export function fileName(value) {
  if (typeof value !== 'string' || !value || value === '.' || value === '..' || /[/\0]/.test(value)) {
    throw invalid('A name cannot be empty, “.”, “..” or contain “/”.')
  }
  if (Buffer.byteLength(value) > 255) throw invalid('That name is too long.')
  return value
}

/** Permission bits from text such as "644" or "1755". */
export function modeBits(value) {
  if (typeof value !== 'string' || !/^[0-7]{3,4}$/.test(value)) {
    throw invalid('Permissions are three or four digits from 0 to 7, such as 644.')
  }
  return parseInt(value, 8)
}
