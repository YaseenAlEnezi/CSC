// "Import from Termius": reads the servers Termius keeps on this computer and saves them
// into CSC, with their passwords and keys. Termius has no export, so CSC reads Termius's
// own local database (read only) and decrypts it with the key from the system key store.

import { chmod, mkdir, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { CscError } from '../../../shared/errors.js'
import { decodeKey, decryptDatabase } from './decrypt.js'
import { findDatabase, readLocalKey } from './locate.js'
import { buildImport } from './parse.js'

// The package's ESM build is broken, so it is loaded through require. The name is not
// `require`, which the bundler already declares in the built main process. It is loaded
// only when an import runs, so the WASM is not paid for at startup.
const requireCjs = createRequire(import.meta.url)
const loadSodium = async () => {
  const sodium = requireCjs('libsodium-wrappers')
  await sodium.ready
  return sodium
}

const sameEndpoint = (a) => `${a.host}|${a.port}|${a.username}`
const safeName = (label) =>
  (String(label).replace(/[^A-Za-z0-9_.@-]+/g, '-').replace(/^-+|-+$/g, '') || 'termius-key').slice(
    0,
    80,
  )

async function writeKeyFile(dir, label, privateKey, used) {
  await mkdir(dir, { recursive: true, mode: 0o700 })
  let name = safeName(label)
  while (used.has(name)) name = `${safeName(label)}-${used.size + 1}`
  used.add(name)
  const file = join(dir, name)
  await writeFile(file, privateKey.endsWith('\n') ? privateKey : `${privateKey}\n`, { mode: 0o600 })
  await chmod(file, 0o600)
  return file
}

/**
 * Saves the parsed servers. Hosts already in CSC (same host, port and user) are skipped.
 * Each new server gets its key written to a file and its password and passphrase kept in
 * CSC's encrypted secrets.
 */
async function persist({ items, stores }) {
  const existing = new Set((await stores.servers.list()).map(sameEndpoint))
  const keyDir = join(stores.directory, 'termius-keys')
  const usedNames = new Set()
  let added = 0
  let duplicates = 0
  let withPassword = 0
  let withKey = 0

  for (const item of items) {
    if (existing.has(sameEndpoint(item.server))) {
      duplicates += 1
      continue
    }
    existing.add(sameEndpoint(item.server))

    let server = { ...item.server }
    if (item.key) {
      const keyPath = await writeKeyFile(keyDir, item.key.label, item.key.privateKey, usedNames)
      server = { ...server, keyPath }
      withKey += 1
    }

    const saved = await stores.servers.save(server)

    try {
      if (item.password) {
        await stores.secrets.saveSecret(saved.id, 'password', item.password)
        withPassword += 1
      }
      if (item.key?.passphrase) {
        await stores.secrets.saveSecret(saved.id, 'passphrase', item.key.passphrase)
      }
    } catch (error) {
      console.error('[termius] secret:', error)
    }
    added += 1
  }

  return { added, duplicates, withPassword, withKey }
}

export function register({ ipc, stores }) {
  // Whether a Termius database is present, so the button can be offered.
  ipc.handle('termius:detect', async () => ({ found: Boolean(await findDatabase()) }))

  /**
   * Runs the import. An optional `key` is the base64 local key the person pasted from
   * Keychain Access, used when CSC cannot read it from the key store on its own.
   * Returns `{ needsKey: true }` when the key is needed, otherwise the summary.
   */
  ipc.handle('termius:import', async (payload) => {
    const dbDir = await findDatabase()
    if (!dbDir) {
      throw new CscError(
        'INVALID_INPUT',
        'No Termius data was found on this computer. Open Termius once, then try again.',
      )
    }

    const manual = typeof payload?.key === 'string' ? payload.key.trim() : ''
    const localKey = manual || (await readLocalKey())
    if (!localKey) return { needsKey: true }

    let key
    try {
      key = decodeKey(localKey)
    } catch (error) {
      if (manual) throw new CscError('INVALID_INPUT', error.message)
      return { needsKey: true }
    }

    const sodium = await loadSodium()
    const { records, candidates } = await decryptDatabase({ sodium, key, dbDir })
    if (records.length === 0) {
      // The key did not fit the data. Let the person paste the right one.
      return { needsKey: true, keyRejected: true, candidates }
    }

    const { items, skipped } = buildImport(records)
    const summary = await persist({ items, stores })
    return { ...summary, skipped, found: items.length + skipped }
  })
}
