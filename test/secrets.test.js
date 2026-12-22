import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSecrets } from '../src/main/store/secrets.js'
import { fakeSafeStorage } from './support/safe-storage.js'

let directory
let file
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'csc-secrets-'))
  file = join(directory, 'secrets.json')
})
afterEach(async () => {
  vi.restoreAllMocks()
  await rm(directory, { recursive: true, force: true })
})

describe('secrets', () => {
  it('writes nothing readable, and reads it back after a restart', async () => {
    const safeStorage = fakeSafeStorage()
    await createSecrets(file, { safeStorage }).saveSecret('a', 'password', 'hunter2')
    const written = await readFile(file, 'utf8')
    expect(written).not.toContain('hunter2')
    expect(written).not.toContain(Buffer.from('hunter2').toString('base64'))
    expect(await createSecrets(file, { safeStorage }).getSecret('a', 'password')).toBe('hunter2')
  })

  it('deletes every kind for one server only', async () => {
    const secrets = createSecrets(file, { safeStorage: fakeSafeStorage() })
    await secrets.saveSecret('a', 'password', 'one')
    await secrets.saveSecret('a', 'passphrase', 'two')
    await secrets.saveSecret('b', 'password', 'three')
    await secrets.deleteSecrets('a')
    expect(await secrets.getSecret('a', 'password')).toBeNull()
    expect(await secrets.getSecret('a', 'passphrase')).toBeNull()
    expect(await secrets.getSecret('b', 'password')).toBe('three')
  })

  it.each([
    ['basic_text on Linux', { backend: 'basic_text' }],
    ['no encryption', { available: false }],
  ])('keeps secrets in memory only: %s', async (_name, options) => {
    const secrets = createSecrets(file, { safeStorage: fakeSafeStorage(options), platform: 'linux' })
    expect(await secrets.canPersist()).toBe(false)
    await secrets.saveSecret('a', 'password', 'hunter2')
    expect(await secrets.getSecret('a', 'password')).toBe('hunter2')
    await expect(stat(file)).rejects.toMatchObject({ code: 'ENOENT' })
    await secrets.deleteSecrets('a')
    expect(await secrets.getSecret('a', 'password')).toBeNull()
  })

  it('does not trust the backend name when the value was written with the fixed key', async () => {
    const safeStorage = {
      ...fakeSafeStorage(),
      encryptStringAsync: async (text) => Buffer.from(`v10${text}`),
    }
    const secrets = createSecrets(file, { safeStorage, platform: 'linux' })
    expect(await secrets.canPersist()).toBe(false)
    await secrets.saveSecret('a', 'password', 'hunter2')
    await expect(stat(file)).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('ignores the Linux backend name on other systems', async () => {
    const safeStorage = fakeSafeStorage({ backend: 'basic_text' })
    expect(await createSecrets(file, { safeStorage, platform: 'darwin' }).canPersist()).toBe(true)
  })

  it('returns null when the key store can no longer decrypt', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    await createSecrets(file, { safeStorage: fakeSafeStorage() }).saveSecret('a', 'password', 'x')
    const other = createSecrets(file, { safeStorage: fakeSafeStorage() })
    expect(await other.getSecret('a', 'password')).toBeNull()
  })
})
