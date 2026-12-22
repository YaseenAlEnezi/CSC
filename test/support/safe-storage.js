import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

/** Stands in for Electron's safeStorage, with real encryption under a throwaway key. */
export function fakeSafeStorage({ available = true, backend = 'gnome_libsecret' } = {}) {
  const key = randomBytes(32)
  return {
    isAsyncEncryptionAvailable: async () => available,
    getSelectedStorageBackend: () => backend,
    async encryptStringAsync(text) {
      const iv = randomBytes(12)
      const cipher = createCipheriv('aes-256-gcm', key, iv)
      const body = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()])
      return Buffer.concat([iv, cipher.getAuthTag(), body])
    },
    async decryptStringAsync(buffer) {
      const decipher = createDecipheriv('aes-256-gcm', key, buffer.subarray(0, 12))
      decipher.setAuthTag(buffer.subarray(12, 28))
      const result = Buffer.concat([decipher.update(buffer.subarray(28)), decipher.final()])
      return { result: result.toString('utf8'), shouldReEncrypt: false }
    },
  }
}
