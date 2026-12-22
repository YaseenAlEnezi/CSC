import { CscError } from '../../shared/errors.js'
import { quote } from './quote.js'

/**
 * Placeholder for T3. Features are written against this shape:
 * exec(serverId, script, { sudo, timeoutMs, input }) -> { code, stdout, stderr }
 * stream(serverId, script, { sudo, onData, onEnd }) -> { stop() }
 * sftp(serverId) -> shared SFTP session
 * quote(value) -> single-quoted for POSIX sh
 */
export function createSsh() {
  const offline = () => {
    throw new CscError('NOT_CONNECTED', 'Connect to the server first.')
  }
  return { exec: async () => offline(), stream: offline, sftp: async () => offline(), quote }
}
