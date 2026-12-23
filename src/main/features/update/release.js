// Finds the latest release on GitHub and reads its signed list of files. Nothing from a
// release is trusted until the signature has been checked against the key in the app.

import { verify } from 'node:crypto'
import { CscError } from '../../../shared/errors.js'

const REPOSITORY = 'YaseenAlEnezi/CSC'
export const RELEASES_PAGE = `https://github.com/${REPOSITORY}/releases/latest`
const LATEST = `https://api.github.com/repos/${REPOSITORY}/releases/latest`
const DOWNLOADS = `https://github.com/${REPOSITORY}/releases/download/`
const VERSION = /^\d+\.\d+\.\d+$/

export function isNewer(candidate, current) {
  const a = candidate.split('.').map(Number)
  const b = current.split('.').map(Number)
  for (let index = 0; index < 3; index += 1) {
    if (a[index] !== b[index]) return a[index] > b[index]
  }
  return false
}

async function get(fetch, url) {
  let response
  try {
    response = await fetch(url, {
      headers: { accept: 'application/vnd.github+json', 'user-agent': 'CSC' },
      signal: AbortSignal.timeout(20_000),
    })
  } catch {
    throw new CscError('COMMAND_FAILED', 'Could not reach GitHub. Check your connection.')
  }
  if (!response.ok) throw new CscError('COMMAND_FAILED', `GitHub answered ${response.status}. Try again later.`)
  return response.json()
}

/** The latest published release: `{ version, notes, assets: [{ name, url }] }`. */
export async function latestRelease(fetch) {
  const release = await get(fetch, LATEST)
  const version = String(release.tag_name ?? '').replace(/^v/, '')
  if (!VERSION.test(version)) throw new CscError('COMMAND_FAILED', 'The latest release has no version number.')
  const assets = (release.assets ?? [])
    .map((asset) => ({ name: asset.name, url: String(asset.browser_download_url) }))
    .filter((asset) => asset.url.startsWith(DOWNLOADS))
  // The notes end with how to install by hand, which the app does not need to show.
  const notes = String(release.body ?? '').split('## Install')[0].replace('## Changes', '').trim()
  return { version, assets, notes }
}

/**
 * The entry for one file in the release's `update.json`, after checking that the list was
 * signed with our key and belongs to this version.
 *
 * @returns {Promise<{ url: string, size: number, sha256: string }>}
 */
export async function signedFile(fetch, release, platform, publicKey) {
  const refuse = (reason) => new CscError('PERMISSION_DENIED', `The update was refused: ${reason}.`)
  const list = release.assets.find((asset) => asset.name === 'update.json')
  if (!list) throw refuse('the release has no signed list of files')
  const { payload, signature } = await get(fetch, list.url)
  let signed = false
  try {
    signed = verify(null, Buffer.from(payload), publicKey, Buffer.from(signature, 'base64'))
  } catch {
    // A malformed key, payload or signature is the same as a wrong one.
  }
  if (!signed) throw refuse('its signature does not match')
  const manifest = JSON.parse(payload)
  if (manifest.version !== release.version) throw refuse('its list is for another version')
  const file = manifest.files?.[platform]
  const asset = file && release.assets.find((item) => item.name === file.name)
  if (!asset) throw refuse('it has no file for this computer')
  return { url: asset.url, size: file.size, sha256: file.sha256 }
}
