// Finds Termius's local database on this computer and reads its key from the operating
// system's key store. Everything here is read only: nothing in Termius is changed.

import { execFile } from 'node:child_process'
import { access } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)

const LEVELDB = ['IndexedDB', 'file__0.indexeddb.leveldb']

/** Where Termius keeps its IndexedDB, newest-looking location first. */
function candidateDirs(home, platform) {
  const support = (...parts) => join(home, ...parts)
  if (platform === 'darwin') {
    return [
      support('Library', 'Application Support', 'Termius', ...LEVELDB),
      support(
        'Library',
        'Containers',
        'com.termius.mac',
        'Data',
        'Library',
        'Application Support',
        'Termius',
        ...LEVELDB,
      ),
    ]
  }
  if (platform === 'win32') {
    const base = process.env.APPDATA ?? support('AppData', 'Roaming')
    return [join(base, 'Termius', ...LEVELDB)]
  }
  const base = process.env.XDG_CONFIG_HOME ?? support('.config')
  return [join(base, 'Termius', ...LEVELDB)]
}

const exists = async (path) => {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

/** The first Termius database directory that exists, or null. */
export async function findDatabase({ home = homedir(), platform = process.platform } = {}) {
  for (const dir of candidateDirs(home, platform)) {
    if (await exists(dir)) return dir
  }
  return null
}

const KEY_SERVICES = ['Termius', 'Termius (MAS)', 'com.termius.mac', 'com.termius-dmg.mac']

/**
 * Reads the Termius local key from the macOS Keychain. The key store may show the person
 * a prompt the first time, which they allow. Returns the base64 key, or null when it
 * cannot be read (another system, no entry, or the person declined).
 */
export async function readLocalKey({ platform = process.platform } = {}) {
  if (platform !== 'darwin') return null
  for (const service of KEY_SERVICES) {
    try {
      const { stdout } = await run('/usr/bin/security', [
        'find-generic-password',
        '-s',
        service,
        '-a',
        'localKey',
        '-w',
      ])
      const key = stdout.trim()
      if (key) return key
    } catch {
      // No such entry under this service name, or the person declined. Try the next.
    }
  }
  return null
}
