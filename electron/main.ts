import { app, BrowserWindow, Menu, dialog, ipcMain, net, protocol, safeStorage, session } from 'electron'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { IPC } from '@shared/ipc'
import { ProfileManager } from './services/profiles'
import { DeckService } from './services/decks'
import { ModelManager, type Candidate } from './services/models'
import { AiReader } from './services/ai/aiReader'
import { UtilityTransport } from './services/ai/host'
import { createHandlers, dispatch, loadCredits } from './ipc/handlers'
import { AiConnection, RoutedTransport } from './services/ai/connection'
import { OllamaTransport } from './services/ai/ollama'
import { OpenAiTransport } from './services/ai/openaiCompat'
import { createElectronCipher } from './services/ai/secretStore'
import { ImageFetcher } from './services/imageFetcher'

// No network at runtime except user-started model downloads (made from main via ModelManager).
protocol.registerSchemesAsPrivileged([{ scheme: 'tarot-asset', privileges: { standard: true, secure: true, supportFetchAPI: true } }])

const isDev = !app.isPackaged
const isMac = process.platform === 'darwin'
const isWin = process.platform === 'win32'
const assetsDir = isDev ? join(app.getAppPath(), 'assets') : join(process.resourcesPath, 'assets')
const docsDir = isDev ? join(app.getAppPath(), 'docs') : join(process.resourcesPath, 'docs')
const devIconPath = join(app.getAppPath(), 'build', 'icon.png')
const winIconPath = isDev ? join(app.getAppPath(), 'build', 'icon.ico') : join(process.resourcesPath, 'icon.ico')
let win: BrowserWindow | null = null
let pm: ProfileManager | null = null
let activeTransport: RoutedTransport | null = null

function send(event: string, payload: unknown) { if (win && !win.isDestroyed()) win.webContents.send(event, payload) }

function loadCandidates(): Candidate[] {
  try { return JSON.parse(readFileSync(join(assetsDir, 'models.catalog.json'), 'utf8')) as Candidate[] } catch { return [] }
}

async function htmlToPdf(html: string): Promise<Buffer> {
  const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false } })
  try {
    await w.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html))
    return await w.webContents.printToPDF({ pageSize: 'A4', printBackground: true })
  } finally { w.destroy() }
}

function createWindow() {
  const iconPath = isWin && existsSync(winIconPath)
    ? winIconPath
    : isDev && existsSync(devIconPath)
      ? devIconPath
      : undefined
  win = new BrowserWindow({
    width: 1180, height: 800, minWidth: 900, minHeight: 640, backgroundColor: '#140d24', show: false,
    ...(isMac ? { titleBarStyle: 'hiddenInset' as const } : { autoHideMenuBar: true }),
    ...(iconPath ? { icon: iconPath } : {}),
    webPreferences: { preload: join(__dirname, '../preload/index.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true, spellcheck: false }
  })
  win.once('ready-to-show', () => win?.show())
  // Deny new windows and any navigation away from the app.
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e, url) => { if (!(isDev && url.startsWith(process.env['ELECTRON_RENDERER_URL'] ?? 'about:blank'))) e.preventDefault() })
  win.webContents.session.setPermissionRequestHandler((_wc, _perm, cb) => cb(false))
  if (isDev && process.env['ELECTRON_RENDERER_URL']) void win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  else void win.loadFile(join(__dirname, '../renderer/index.html'))
}

function buildMenu() {
  const nav = (page: string) => () => send('nav', page)
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(isMac ? [{ role: 'appMenu' as const }] : []),
    { role: 'fileMenu' },
    { role: 'editMenu' },
    { label: 'Go', submenu: [
      { label: 'Home', accelerator: 'CmdOrCtrl+1', click: nav('home') }, { label: 'New Reading', accelerator: 'CmdOrCtrl+N', click: nav('new') },
      { label: 'Readings', accelerator: 'CmdOrCtrl+2', click: nav('readings') }, { label: 'Journal', accelerator: 'CmdOrCtrl+3', click: nav('journal') },
      { label: 'Card Library', accelerator: 'CmdOrCtrl+4', click: nav('library') }, { label: 'Spreads', accelerator: 'CmdOrCtrl+5', click: nav('spreads') },
      { label: 'Settings', accelerator: 'CmdOrCtrl+,', click: nav('settings') }
    ] },
    { role: 'viewMenu' }, { role: 'windowMenu' }
  ]))
}

const gotSingleInstanceLock = app.requestSingleInstanceLock()
if (!gotSingleInstanceLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!win) return
    if (win.isMinimized()) win.restore()
    win.focus()
  })

  app.whenReady().then(() => {
    if (isWin) app.setAppUserModelId('com.example.tarotdesktop')
    if (isDev && isMac && existsSync(devIconPath)) {
      try { app.dock?.setIcon(devIconPath) } catch { /* ignore */ }
    }
    const userData = app.getPath('userData') // macOS: ~/Library/Application Support/Tarot Desktop; Windows: %APPDATA%/Tarot Desktop
    pm = new ProfileManager(userData)
    const decks = new DeckService(assetsDir, join(userData, 'decks'), pm.content.cards.map((c) => ({ id: c.id, name: c.name })), () => pm?.current?.getSettings().adult_enabled === 'true')
    const models = new ModelManager(join(userData, 'models'), loadCandidates()) // models live outside the app and profile folders
    const aiConn = new AiConnection(
      join(userData, 'ai-connection.json'),
      () => ({ ref: models.selectedPath(), label: models.selected() ?? '' }),
      fetch,
      undefined,
      createElectronCipher(safeStorage)
    )
    const transport = new RoutedTransport(
      new UtilityTransport(join(__dirname, 'inference.js')),
      () => new OllamaTransport(aiConn.client(), () => models.getSettings().contextLength),
      () => new OpenAiTransport(aiConn.openaiClient()),
      (ref) => aiConn.cloudTransport(ref)
    )
    activeTransport = transport
    const ai = new AiReader(transport, () => models.getSettings())
    const fetcher = new ImageFetcher(decks)

    protocol.handle('tarot-asset', (req) => {
      let u: URL
      try { u = new URL(req.url) } catch { return new Response('Bad request', { status: 400 }) }
      const [deckId, cardId] = u.pathname.split('/').filter(Boolean)
      const hit = u.hostname === 'deck' && deckId && cardId ? decks.resolve(deckId, cardId) : null
      return hit ? net.fetch(pathToFileURL(hit.path).toString()) : new Response('Not found', { status: 404 })
    })

    if (!isDev) session.defaultSession.webRequest.onHeadersReceived((details, cb) => cb({ responseHeaders: { ...details.responseHeaders, 'Content-Security-Policy': ["default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' tarot-asset: data:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'"] } }))

    const handlers = createHandlers({
      pm, decks, models, ai, aiConn, fetcher, appVersion: app.getVersion(), emit: send,
      credits: () => loadCredits((p) => readFileSync(p, 'utf8'), docsDir),
      ui: {
        saveFile: async (name, filters) => { const r = await dialog.showSaveDialog(win!, { defaultPath: name, filters }); return r.canceled || !r.filePath ? null : r.filePath },
        openFile: async (filters) => { const r = await dialog.showOpenDialog(win!, { properties: ['openFile'], filters }); return r.canceled || !r.filePaths[0] ? null : r.filePaths[0] },
        openImage: async () => { const r = await dialog.showOpenDialog(win!, { properties: ['openFile'], filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'svg'] }] }); return r.canceled || !r.filePaths[0] ? null : r.filePaths[0] },
        htmlToPdf
      }
    })
    for (const channel of Object.keys(IPC)) ipcMain.handle(channel, (e, raw) => {
      // Only our own window may call in.
      if (!win || e.sender !== win.webContents) return { ok: false, error: 'Forbidden' }
      return dispatch(handlers, channel, raw)
    })

    buildMenu(); createWindow()
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow() })
  })
}

app.on('window-all-closed', () => { if (!isMac) app.quit() })
app.on('before-quit', () => {
  try { activeTransport?.dispose() } catch { /* ignore */ }
  try { pm?.close() } catch { /* ignore */ }
})
