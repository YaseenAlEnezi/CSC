import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'

// The package's ESM build is broken; its CJS build works, like the app loads it.
const _sodium = createRequire(import.meta.url)('libsodium-wrappers')
import { decodeKey, decryptDatabase, decryptValue } from '../src/main/features/termius/decrypt.js'
import { buildImport, collectEntities } from '../src/main/features/termius/parse.js'
import { termiusSummary } from '../src/renderer/features/servers/termiusSummary.js'

let sodium
let key
beforeEach(async () => {
  await _sodium.ready
  sodium = _sodium
  key = Buffer.from(sodium.randombytes_buf(32))
})

/** Encrypts one entity the way Termius does: version, options, nonce, then the box. */
function blob(obj, withKey = key) {
  const nonce = sodium.randombytes_buf(24)
  const box = sodium.crypto_secretbox_easy(
    Buffer.from(JSON.stringify(obj)),
    nonce,
    new Uint8Array(withKey),
  )
  return Buffer.concat([Buffer.from([4, 0]), Buffer.from(nonce), Buffer.from(box)]).toString(
    'base64',
  )
}

const ENTITIES = [
  { id: 'id1', username: 'root', password: 'secret1', label: 'root@karada' },
  { id: 'id2', username: 'deploy', password: '' },
  { id: 'k1', label: 'app key', private_key: '-----BEGIN KEY-----\nabc\n-----END KEY-----', passphrase: 'pp' },
  { host: '1.2.3.4', user_name: 'root', connection_type: 'ssh', port: 22, title: 'karada', ssh_identity_id: 'id1' },
  { host: '5.6.7.8', user_name: 'deploy', connection_type: 'ssh', port: 2222, title: 'app', ssh_identity_id: 'id2', ssh_key_id: 'k1' },
  { host: 'bad host', user_name: 'x', connection_type: 'ssh', port: 22, title: 'broken' },
]

describe('decrypt', () => {
  it('rejects a key that is not 32 bytes', () => {
    expect(() => decodeKey(Buffer.from('short').toString('base64'))).toThrow('32 bytes')
  })

  it('returns null for a value that is not ours or has the wrong key', () => {
    expect(decryptValue(sodium, key, 'not base64 at all !!!')).toBeNull()
    const other = Buffer.from(sodium.randombytes_buf(32))
    expect(decryptValue(sodium, key, blob({ a: 1 }, other))).toBeNull()
  })

  it('reads and decrypts every value in a database directory', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'termius-db-'))
    try {
      // Blobs separated by non-base64 bytes, as they sit in LevelDB among other data.
      const bytes = ENTITIES.map((entity) => blob(entity)).join('\x00junk\x00')
      await writeFile(join(dir, '000005.ldb'), `header\x00${bytes}\x00tail`, 'latin1')
      const { records, candidates } = await decryptDatabase({ sodium, key, dir: undefined, dbDir: dir })
      expect(candidates).toBe(ENTITIES.length)
      expect(records).toHaveLength(ENTITIES.length)
      const built = buildImport(records)
      expect(built.skipped).toBe(1)
      expect(built.items.map((item) => item.server.name).sort()).toEqual(['app', 'karada'])
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})

describe('parse', () => {
  const records = ENTITIES.map((entity) => JSON.stringify(entity))

  it('links a host to its identity and key', () => {
    const { items } = buildImport(records)
    const karada = items.find((item) => item.server.name === 'karada')
    expect(karada.server).toMatchObject({ host: '1.2.3.4', port: 22, username: 'root', auth: 'auto' })
    expect(karada.password).toBe('secret1')
    expect(karada.key).toBeNull()

    const app = items.find((item) => item.server.name === 'app')
    expect(app.server).toMatchObject({ host: '5.6.7.8', port: 2222, username: 'deploy' })
    expect(app.password).toBe('')
    expect(app.key).toMatchObject({ label: 'app key', passphrase: 'pp' })
    expect(app.key.privateKey).toContain('BEGIN KEY')
  })

  it('drops a host CSC cannot use and counts it', () => {
    expect(buildImport(records).skipped).toBe(1)
  })

  it('ignores records that are not entities', () => {
    const entities = collectEntities(['not json', '42', JSON.stringify({ nothing: true })])
    expect(entities.hosts).toHaveLength(0)
  })

  it('does not import the same host twice', () => {
    const twice = [...records, JSON.stringify(ENTITIES[3])]
    expect(buildImport(twice).items.filter((item) => item.server.name === 'karada')).toHaveLength(1)
  })
})

describe('summary', () => {
  it('reads naturally for one server with a password and a key', () => {
    expect(termiusSummary({ added: 1, withPassword: 1, withKey: 1, duplicates: 2, skipped: 0 })).toEqual([
      'Added 1 server.',
      '1 with a saved password.',
      '1 key brought across.',
      '2 already in CSC.',
    ])
  })
})
