import { createJsonStore } from './json-store.js'

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)

// Imported when first used, so that this module also loads under plain Node in tests.
const electronStorage = async () => (await import('electron')).safeStorage

/**
 * Passwords and passphrases, encrypted with the operating system's key store.
 * `secrets.json` maps a server id to `{ kind: base64 of the encrypted value }`.
 *
 * Where the system cannot protect them (Linux without a keyring) they are kept in
 * memory until the app closes, and `canPersist()` is false.
 *
 * @param {string} file
 * @param {{ safeStorage?: any, platform?: string }} [options]
 */
export function createSecrets(file, { safeStorage, platform = process.platform } = {}) {
  const store = createJsonStore({ file, defaultValue: {}, isValid: isObject })
  /** @type {Map<string, Map<string, string>>} */
  const memory = new Map()
  const storage = async () => safeStorage ?? electronStorage()

  async function canPersist() {
    const safe = await storage()
    if (!(await safe.isAsyncEncryptionAvailable())) return false
    if (platform !== 'linux') return true
    // `basic_text` encrypts with a key that is part of the program, which hides nothing.
    if (safe.getSelectedStorageBackend() === 'basic_text') return false
    // That name describes the old synchronous API. The asynchronous one falls back to
    // the same kind of key when no keyring answers, and marks what it wrote with `v10`.
    const probe = await safe.encryptStringAsync('probe')
    return probe.subarray(0, 3).toString('latin1') !== 'v10'
  }

  function remember(serverId, kind, value) {
    if (!memory.has(serverId)) memory.set(serverId, new Map())
    memory.get(serverId).set(kind, value)
  }

  async function saveSecret(serverId, kind, value) {
    if (!(await canPersist())) return remember(serverId, kind, value)
    const encrypted = (await (await storage()).encryptStringAsync(value)).toString('base64')
    await store.update((all) => ({ ...all, [serverId]: { ...all[serverId], [kind]: encrypted } }))
    memory.get(serverId)?.delete(kind)
  }

  async function getSecret(serverId, kind) {
    const held = memory.get(serverId)?.get(kind)
    if (held !== undefined) return held
    const encrypted = (await store.read())[serverId]?.[kind]
    if (typeof encrypted !== 'string' || !(await canPersist())) return null
    try {
      const safe = await storage()
      const { result, shouldReEncrypt } = await safe.decryptStringAsync(
        Buffer.from(encrypted, 'base64'),
      )
      if (shouldReEncrypt) await saveSecret(serverId, kind, result)
      return result
    } catch {
      // The key store changed or was reset. Asking again is all that can be done.
      console.warn('[secrets] A saved secret could not be decrypted.')
      return null
    }
  }

  async function deleteSecrets(serverId) {
    memory.delete(serverId)
    const all = await store.read()
    if (!(serverId in all)) return
    await store.update((current) => {
      const next = { ...current }
      delete next[serverId]
      return next
    })
  }

  /** Forgets one secret of a server and keeps the others. */
  async function deleteSecret(serverId, kind) {
    memory.get(serverId)?.delete(kind)
    await store.update((all) => {
      if (!all[serverId] || !(kind in all[serverId])) return all
      const rest = { ...all[serverId] }
      delete rest[kind]
      return { ...all, [serverId]: rest }
    })
  }

  return { canPersist, getSecret, saveSecret, deleteSecret, deleteSecrets }
}
