// Reads Termius's own local database and decrypts it. Termius has no export, so the
// only way to move servers across is to read what it already keeps on this computer.
//
// Termius stores its data in Chromium's IndexedDB (a LevelDB directory). Each entity
// is encrypted on its own with libsodium's secretbox (XSalsa20-Poly1305) under a single
// local key kept in the operating system's key store. The encrypted values sit inside
// the LevelDB files as base64 text, so they can be lifted out of the raw bytes without a
// LevelDB reader, and without Termius being closed (the files are read, never written).
//
// The byte layout of one encrypted value is: version (1, always 4), options (1), nonce
// (24), then the ciphertext and its tag. This matches Termius's reader and the
// community tools built from it.

import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

const VERSION = 4
const NONCE_BYTES = 24
const HEADER_BYTES = 2

// Base64 of a value that begins with byte 4 starts with "BA"; the shortest useful value
// is well over 30 characters. This finds the candidates in the raw LevelDB bytes.
const CANDIDATE = /BA[A-Za-z0-9+/=]{30,}/g

/** Decodes the local key, which the key store holds as base64 of 32 bytes. */
export function decodeKey(text) {
  const key = Buffer.from(String(text).trim(), 'base64')
  if (key.length !== 32) {
    throw new Error(`The Termius key is not 32 bytes (got ${key.length}).`)
  }
  return key
}

/** Decrypts one base64 value, or returns null when it is not ours or the key is wrong. */
export function decryptValue(sodium, key, value) {
  let data
  try {
    data = Buffer.from(value, 'base64')
  } catch {
    return null
  }
  if (data.length <= HEADER_BYTES + NONCE_BYTES || data[0] !== VERSION) return null
  const nonce = data.subarray(HEADER_BYTES, HEADER_BYTES + NONCE_BYTES)
  const cipher = data.subarray(HEADER_BYTES + NONCE_BYTES)
  try {
    const plain = sodium.crypto_secretbox_open_easy(
      new Uint8Array(cipher),
      new Uint8Array(nonce),
      new Uint8Array(key),
    )
    return Buffer.from(plain).toString('utf8')
  } catch {
    return null
  }
}

/** The base64 candidates in a LevelDB directory, each one seen only once. */
export async function readCandidates(dbDir) {
  const names = (await readdir(dbDir)).filter(
    (name) => name.endsWith('.log') || name.endsWith('.ldb'),
  )
  const found = new Set()
  for (const name of names) {
    // `latin1` keeps every byte, where `utf8` would corrupt the binary around the values.
    const text = (await readFile(join(dbDir, name))).toString('latin1')
    for (const match of text.match(CANDIDATE) ?? []) found.add(match)
  }
  return [...found]
}

/**
 * Reads a Termius LevelDB directory and returns every value it could decrypt.
 * `sodium` is a ready `libsodium-wrappers` module.
 *
 * @returns {Promise<{ records: string[], candidates: number }>}
 */
export async function decryptDatabase({ sodium, key, dbDir }) {
  const candidates = await readCandidates(dbDir)
  const records = []
  for (const candidate of candidates) {
    const plain = decryptValue(sodium, key, candidate)
    if (plain !== null) records.push(plain)
  }
  return { records, candidates: candidates.length }
}
