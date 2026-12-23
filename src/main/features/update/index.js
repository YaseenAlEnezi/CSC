// "Update and restart". The app asks GitHub for the latest release, and on macOS installs
// it itself. Electron's own updater needs an Apple certificate, which this app has not got,
// so releases are signed with our own key instead. Elsewhere it opens the download page.

import { join } from 'node:path'
import { CscError } from '../../../shared/errors.js'
import { UPDATE_PUBLIC_KEY } from '../../../shared/update-key.js'
import { appBundle, cleanUp, installUpdate } from './install.js'
import { RELEASES_PAGE, isNewer, latestRelease, signedFile } from './release.js'

// Imported when first used, so that this module also loads under plain Node in tests.
const electron = () => import('electron')

export function register({ ipc }) {
  let installing = false
  /** Why this copy cannot install an update itself, or null when it can. */
  async function blocked() {
    if (process.platform !== 'darwin') return 'Updating inside the app works only on macOS for now.'
    if (UPDATE_PUBLIC_KEY === '') {
      return 'This copy was built by hand, so it cannot update itself. Install the released version once.'
    }
    try {
      await appBundle(process.execPath)
      return null
    } catch (error) {
      return error.message
    }
  }

  electron().then(({ app }) => {
    if (app?.isPackaged && process.platform === 'darwin') {
      cleanUp(process.execPath, join(app.getPath('userData'), 'update'))
    }
  })

  ipc.handle('update:check', async () => {
    const { app, net } = await electron()
    const current = app.getVersion()
    // A copy run from the source is updated with git.
    if (!app.isPackaged) return { current, packaged: false, available: null }
    const release = await latestRelease(net.fetch)
    const available = isNewer(release.version, current) ? release.version : null
    return { current, packaged: true, available, notes: release.notes, blocked: await blocked() }
  })

  ipc.handle('update:install', async () => {
    const { app, net } = await electron()
    const reason = app.isPackaged ? await blocked() : 'A copy run from the source is updated with git.'
    if (reason) throw new CscError('INVALID_INPUT', reason)
    if (installing) throw new CscError('INVALID_INPUT', 'An update is already being installed.')
    installing = true
    try {
      const release = await latestRelease(net.fetch)
      if (!isNewer(release.version, app.getVersion())) {
        throw new CscError('INVALID_INPUT', 'There is no newer version.')
      }
      const file = await signedFile(net.fetch, release, `mac-${process.arch}`, UPDATE_PUBLIC_KEY)
      await installUpdate({
        fetch: net.fetch,
        file,
        bundle: await appBundle(process.execPath),
        workDir: join(app.getPath('userData'), 'update'),
        onProgress: (percent) => ipc.emit('update:progress', { percent }),
      })
      app.relaunch()
      // After the answer has reached the window.
      setTimeout(() => app.quit(), 300)
      return { version: release.version }
    } finally {
      installing = false
    }
  })

  ipc.handle('update:open', async () => {
    const { shell } = await electron()
    await shell.openExternal(RELEASES_PAGE)
  })
}
