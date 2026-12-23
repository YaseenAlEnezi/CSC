// Replaces the installed macOS app with a newer one. The download is compared with the
// signed size and checksum before it is unpacked, and the old app is put back if the swap
// fails. Saved servers live in the app's data folder, which this does not touch.

import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { access, mkdir, open, rename, stat } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { CscError } from '../../../shared/errors.js'

const run = promisify(execFile)
// `ditto` keeps the links and the signature inside the app, which other unzip tools can lose.
const ditto = (...args) => run('/usr/bin/ditto', args)
// Electron's own `fs` treats the `app.asar` inside an app as a folder and cannot delete it,
// so a copy of the app has to be removed by the system.
const remove = (path) => run('/bin/rm', ['-rf', path])

/** The `.app` that is running, or a reason why it cannot be replaced. */
export async function appBundle(execPath) {
  const bundle = resolve(execPath, '../../..')
  if (!bundle.endsWith('.app') || bundle.includes('/AppTranslocation/')) {
    throw new CscError('PERMISSION_DENIED', 'Move CSC to the Applications folder, open it again, then update.')
  }
  try {
    await access(dirname(bundle), constants.W_OK)
  } catch {
    throw new CscError('PERMISSION_DENIED', `CSC cannot write to ${dirname(bundle)}. Update it by hand.`)
  }
  return bundle
}

async function download(fetch, file, target, onProgress) {
  const response = await fetch(file.url, { headers: { 'user-agent': 'CSC' } })
  if (!response.ok) throw new CscError('COMMAND_FAILED', `The download failed (${response.status}).`)
  const hash = createHash('sha256')
  const out = await open(target, 'w', 0o600)
  let received = 0
  let shown = -1
  try {
    for await (const chunk of response.body) {
      received += chunk.length
      if (received > file.size) break
      hash.update(chunk)
      await out.writeFile(chunk)
      const percent = Math.floor((received / file.size) * 100)
      if (percent !== shown) onProgress((shown = percent))
    }
  } finally {
    await out.close()
  }
  if (received !== file.size || hash.digest('hex') !== file.sha256) {
    throw new CscError('PERMISSION_DENIED', 'The downloaded file is damaged or not the released one.')
  }
}

/** Downloads `file` and puts the app inside it where `bundle` is. */
export async function installUpdate({ fetch, file, bundle, workDir, onProgress, unpack }) {
  const extract = unpack ?? ((zip, dir) => ditto('-x', '-k', zip, dir))
  const next = `${bundle}.new`
  const old = `${bundle}.old`
  await remove(workDir)
  await mkdir(workDir, { recursive: true, mode: 0o700 })
  try {
    const zip = join(workDir, 'update.zip')
    await download(fetch, file, zip, onProgress)
    await extract(zip, workDir)
    const unpacked = join(workDir, 'CSC.app')
    if (!(await stat(unpacked).catch(() => null))?.isDirectory()) {
      throw new CscError('COMMAND_FAILED', 'The download does not contain CSC.')
    }
    // Both renames below stay inside one folder, so neither can stop halfway.
    await remove(next)
    await remove(old)
    await (unpack ? rename(unpacked, next) : ditto(unpacked, next))
    await rename(bundle, old)
    try {
      await rename(next, bundle)
    } catch (error) {
      await rename(old, bundle)
      throw error
    }
  } finally {
    await remove(next)
    await remove(workDir)
  }
}

/** Removes what the last update left: the app it replaced and the downloaded files. */
export const cleanUp = (execPath, workDir) =>
  Promise.all([remove(`${resolve(execPath, '../../..')}.old`), remove(workDir)]).catch(() => {})
