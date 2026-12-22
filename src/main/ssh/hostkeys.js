import { createHash } from 'node:crypto'
import ssh2 from 'ssh2'
import { CscError } from '../../shared/errors.js'

const ALGORITHMS = [
  'ssh-ed25519',
  'ecdsa-sha2-nistp256',
  'ecdsa-sha2-nistp384',
  'ecdsa-sha2-nistp521',
  'rsa-sha2-512',
  'rsa-sha2-256',
  'ssh-rsa',
]

export const hostId = (server) => `${server.host}:${server.port}`

/** The same form as `ssh-keygen -lf` prints. */
export const fingerprint = (key) =>
  `SHA256:${createHash('sha256').update(key).digest('base64').replace(/=+$/, '')}`

/** Asks for the saved key's type first, so that a server with several keys does not look changed. */
export function preferredAlgorithms(saved) {
  if (!saved) return ALGORITHMS
  const matches = (name) =>
    saved.type === 'ssh-rsa' ? name === 'ssh-rsa' || name.startsWith('rsa-') : name === saved.type
  return [...ALGORITHMS.filter(matches), ...ALGORITHMS.filter((name) => !matches(name))]
}

/**
 * Resolves true for a trusted key, false when the person declines it, and throws
 * HOST_KEY_CHANGED when it differs from the saved one.
 */
export async function verifyHostKey({ server, key, saved, knownHosts, ask }) {
  const publicKey = key.toString('base64')
  if (saved) {
    if (saved.publicKey === publicKey) return true
    throw new CscError(
      'HOST_KEY_CHANGED',
      `The host key of ${hostId(server)} has changed. Saved: ${saved.fingerprint}. ` +
        `Received: ${fingerprint(key)}. The connection was blocked. If you expected this, ` +
        'remove the saved key in the server settings.',
    )
  }
  const parsed = ssh2.utils.parseKey(key)
  const entry = {
    type: parsed instanceof Error ? 'unknown' : parsed.type,
    publicKey,
    fingerprint: fingerprint(key),
  }
  await ask({ kind: 'hostkey', keyType: entry.type, fingerprint: entry.fingerprint })
  await knownHosts.update((hosts) => ({ ...hosts, [hostId(server)]: entry }))
  return true
}
