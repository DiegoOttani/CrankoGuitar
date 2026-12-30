import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, dialog, ipcMain, net, protocol, shell } from 'electron'
import type { AppConfig, EncoreChart, EncoreFilters, ScoreRecord } from '../shared/types'
import { suggestArtist } from './artistSuggest'
import { readEmbeddedArt } from './coverArt'
import { encoreDownload, encoreSearch } from './encore'
import {
  AUDIO_EXT,
  assertInLibrary,
  deleteSong,
  getLibraryRoot,
  importPaths,
  scanLibrary,
  setLibraryRoot,
  writeAutoChart
} from './library'
import { getConfig, getRecords, setConfig, setRecord } from './store'
import { registerUpdater } from './updater'

protocol.registerSchemesAsPrivileged([
  { scheme: 'cranko-file', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }
])

let win: BrowserWindow | null = null

function createWindow(): void {
  win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 600,
    show: false,
    backgroundColor: '#07060d',
    autoHideMenuBar: true,
    title: 'CrankoGuitar',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true,
      backgroundThrottling: false
    }
  })
  win.setMenu(null)
  win.once('ready-to-show', () => win?.show())
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url)
    return { action: 'deny' }
  })
  const devUrl = process.env.ELECTRON_RENDERER_URL
  if (devUrl) win.loadURL(devUrl)
  else win.loadFile(join(__dirname, '../renderer/index.html'))
}

function registerIpc(): void {
  ipcMain.handle('library:scan', () => scanLibrary())
  ipcMain.handle('library:dir', () => getLibraryRoot())
  ipcMain.handle('library:open', () => shell.openPath(getLibraryRoot()))
  ipcMain.handle('library:delete', async (_e, id: string) => {
    try {
      await deleteSong(id)
      return { ok: true }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) }
    }
  })
  ipcMain.handle('file:read', async (_e, p: string) => fs.readFile(assertInLibrary(p)))
  ipcMain.handle('autochart:write', (_e, id: string, json: string) => writeAutoChart(id, json))
  ipcMain.handle('config:get', () => getConfig())
  ipcMain.handle('config:set', (_e, cfg: AppConfig) => setConfig(cfg))
  ipcMain.handle('records:get', () => getRecords())
  ipcMain.handle('records:set', (_e, key: string, rec: ScoreRecord) => setRecord(key, rec))
  ipcMain.handle('import:paths', (_e, paths: string[]) => importPaths(paths))
  ipcMain.handle('import:dialog', async (_e, kind: 'files' | 'folder') => {
    const res = await dialog.showOpenDialog(win!, {
      title: kind === 'folder' ? 'Importar pasta de música (Clone Hero)' : 'Importar músicas',
      properties: kind === 'folder' ? ['openDirectory', 'multiSelections'] : ['openFile', 'multiSelections'],
      filters:
        kind === 'folder'
          ? []
          : [
              { name: 'Músicas e charts', extensions: [...AUDIO_EXT.map((e) => e.slice(1)), 'sng'] },
              { name: 'Todos', extensions: ['*'] }
            ]
    })
    if (res.canceled) return { imported: 0, errors: [] }
    return importPaths(res.filePaths)
  })
  ipcMain.handle('encore:search', (_e, q: string, page: number, filters?: EncoreFilters, perPage?: number) =>
    encoreSearch(q, page, filters, perPage)
  )
  ipcMain.handle('encore:suggest', (_e, typed: string, known?: string[]) => suggestArtist(typed, known))
  ipcMain.handle('art:embedded', async (_e, p: string) => {
    try {
      return readEmbeddedArt(await fs.readFile(assertInLibrary(p)))
    } catch {
      return null
    }
  })
  ipcMain.handle('encore:download', async (e, chart: EncoreChart) => {
    try {
      const songId = await encoreDownload(chart, (p) => e.sender.send('encore:progress', p))
      return { ok: true, songId }
    } catch (err) {
      const error = (err as Error).message
      e.sender.send('encore:progress', { md5: chart.md5, received: 0, total: 0, done: true, error })
      return { ok: false, error }
    }
  })
  ipcMain.handle('window:fullscreen', () => win?.setFullScreen(!win.isFullScreen()))
  ipcMain.on('app:quit', () => app.quit())
}

app.whenReady().then(async () => {
  setLibraryRoot(join(app.getPath('documents'), 'CrankoGuitar', 'Songs'))
  await fs.mkdir(getLibraryRoot(), { recursive: true })

  // Serve imagens da biblioteca (capas) para o renderer.
  protocol.handle('cranko-file', (req) => {
    try {
      const url = new URL(req.url)
      const p = assertInLibrary(decodeURIComponent(url.pathname.slice(1)))
      return net.fetch(pathToFileURL(p).toString())
    } catch {
      return new Response('forbidden', { status: 403 })
    }
  })

  registerIpc()
  registerUpdater(() => (win && !win.isDestroyed() ? win.webContents : undefined))
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => app.quit())
