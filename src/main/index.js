import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { app, BrowserWindow, ipcMain, Menu, nativeTheme, Notification, session } from 'electron'
import { registerFeatures } from './features/index.js'
import { createIpc } from './ipc.js'
import { createSsh } from './ssh/index.js'
import { createStores } from './store/index.js'

const here = dirname(fileURLToPath(import.meta.url))
const devUrl = app.isPackaged ? undefined : process.env.ELECTRON_RENDERER_URL
const pageFile = join(here, '../renderer/index.html')
const pageUrl = devUrl ?? pathToFileURL(pageFile).href

// Tests point the app at a temporary data folder.
if (process.env.CSC_USER_DATA) app.setPath('userData', process.env.CSC_USER_DATA)

/** @type {BrowserWindow | null} */
let window = null

const stripped = (url) => url.split(/[?#]/)[0].replace(/\/$/, '')

function isTrustedSender(event) {
  const frame = event.senderFrame
  return Boolean(
    window &&
    event.sender === window.webContents &&
    frame &&
    frame.parent === null &&
    stripped(frame.url) === stripped(pageUrl),
  )
}

function send(channel, payload) {
  if (window && !window.isDestroyed()) window.webContents.send(channel, payload)
}

/** What AI access needs from the window: to open it, and to call for the person. */
const userInterface = (stores) => ({
  async ensureWindow() {
    if (window) return
    await createWindow(stores)
    // The page listens for questions once React has drawn it.
    await new Promise((resolve) => setTimeout(resolve, 500))
  },
  attention(title, body) {
    if (window?.isFocused()) return
    if (Notification.isSupported()) {
      const notification = new Notification({ title, body })
      notification.on('click', () => {
        window?.show()
        window?.focus()
      })
      notification.show()
    }
    app.dock?.bounce('critical')
    window?.flashFrame(true)
    window?.once('focus', () => window?.flashFrame(false))
  },
})

/** How an AI app starts the bridge, which is CSC's own program run as Node. */
const bridgeHost = () => ({
  directory: app.getPath('userData'),
  command: process.execPath,
  script: join(app.getAppPath(), 'out/main/bridge.js'),
  appData: app.getPath('appData'),
  home: app.getPath('home'),
  platform: process.platform,
  appImage: app.isPackaged && Boolean(process.env.APPIMAGE),
  version: app.getVersion(),
})

async function createWindow(stores) {
  const { windowSize } = await stores.settings.read()
  window = new BrowserWindow({
    width: windowSize.width,
    height: windowSize.height,
    minWidth: 900,
    minHeight: 600,
    show: false,
    title: 'CSC',
    ...(process.platform === 'darwin'
      ? // The page draws up to the top edge, and the sidebar lets the desktop show through.
        {
          titleBarStyle: 'hiddenInset',
          trafficLightPosition: { x: 18, y: 19 },
          vibrancy: 'under-window',
          visualEffectState: 'active',
          backgroundColor: '#00000000',
        }
      : { backgroundColor: '#0D0C15' }),
    webPreferences: {
      preload: join(here, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      // The spell checker downloads dictionaries, and nothing here needs it.
      spellcheck: false,
    },
  })
  window.once('ready-to-show', () => window.show())
  window.on('close', () => {
    const { width, height } = window.getNormalBounds()
    stores.settings
      .update((settings) => ({ ...settings, windowSize: { width, height } }))
      .catch((error) => console.error('[settings]', error))
  })
  window.on('closed', () => {
    window = null
  })
  if (devUrl) await window.loadURL(devUrl)
  else await window.loadFile(pageFile)
}

app.on('web-contents-created', (_event, contents) => {
  contents.on('will-navigate', (event) => event.preventDefault())
  contents.on('will-attach-webview', (event) => event.preventDefault())
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
})

app.whenReady().then(async () => {
  // CSC has one dark look, also on a computer set to light.
  nativeTheme.themeSource = 'dark'

  // Copy buttons need clipboard writes. Nothing else is granted.
  const allowed = (permission) => permission === 'clipboard-sanitized-write'
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(allowed(permission))
  })
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => allowed(permission))

  // macOS needs a menu for copy, paste and quit to work. Elsewhere the menu is hidden.
  if (process.platform === 'darwin') {
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]),
    )
  } else {
    Menu.setApplicationMenu(null)
  }

  const stores = createStores(app.getPath('userData'))
  const ipc = createIpc({ ipcMain, isTrustedSender, send })
  const ssh = createSsh({ stores, emit: ipc.emit })
  const { mcp } = registerFeatures({ ipc, stores, ssh, ui: userInterface(stores), host: bridgeHost() })
  app.on('will-quit', () => mcp.close())

  await createWindow(stores)
  await mcp.start()
  app.on('activate', () => {
    if (!window) createWindow(stores)
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
