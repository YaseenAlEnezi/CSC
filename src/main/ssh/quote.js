import { CscError } from '../../shared/errors.js'

/** Single-quotes a value for POSIX sh. */
export function quote(value) {
  const text = String(value)
  if (text.includes('\0')) throw new CscError('INVALID_INPUT', 'Values cannot contain a NUL byte.')
  return `'${text.replaceAll("'", `'\\''`)}'`
}
