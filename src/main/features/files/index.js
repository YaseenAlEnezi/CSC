import * as electron from 'electron'
import { CscError } from '../../../shared/errors.js'
import { createBrowser } from './browse.js'
import { createEditor } from './edit.js'
import { createTransfers } from './transfer.js'

async function pickFiles() {
  const { canceled, filePaths } = await electron.dialog.showOpenDialog(
    electron.BrowserWindow.getFocusedWindow(),
    { title: 'Upload files', properties: ['openFile', 'multiSelections', 'showHiddenFiles'] },
  )
  return canceled ? [] : filePaths
}

async function pickTarget(name) {
  const { canceled, filePath } = await electron.dialog.showSaveDialog(
    electron.BrowserWindow.getFocusedWindow(),
    { title: 'Download', defaultPath: name, properties: ['showOverwriteConfirmation'] },
  )
  return canceled ? null : filePath
}

// IPC operations of the "files" feature. Everything goes over SFTP, except deleting a
// folder and the last step of saving a file.
export function register({ ipc, ssh }) {
  const browser = createBrowser(ssh)
  const editor = createEditor(ssh)
  const transfers = createTransfers({ ssh, emit: ipc.emit, pickFiles, pickTarget })

  const handle = (channel, operation) =>
    ipc.handle(channel, (payload) => {
      if (typeof payload?.serverId !== 'string' || !payload.serverId) {
        throw new CscError('INVALID_INPUT', 'No server was chosen.')
      }
      return operation(payload)
    })

  handle('files:list', browser.list)
  handle('files:mkdir', browser.mkdir)
  handle('files:rename', browser.rename)
  handle('files:delete', browser.remove)
  handle('files:chmod', browser.chmod)
  handle('files:read', editor.read)
  handle('files:write', editor.write)
  handle('files:pick-upload', transfers.pickUpload)
  handle('files:upload', transfers.upload)
  handle('files:download', transfers.download)
  ipc.handle('files:cancel', (payload) => transfers.cancel(payload ?? {}))
}
