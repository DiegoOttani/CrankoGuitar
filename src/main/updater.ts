// Atualização por dentro do app, a partir dos releases do GitHub.
import { app, ipcMain, shell, type WebContents } from 'electron'
import { autoUpdater } from 'electron-updater'
import type { UpdateState } from '../shared/types'

const RELEASES_URL = 'https://github.com/DiegoOttani/CrankoGuitar/releases/latest'

export function registerUpdater(target: () => WebContents | undefined): void {
  let state: UpdateState = {
    status: 'idle',
    current: app.getVersion(),
    // o .exe portátil não tem instalação para atualizar: só avisa e abre a página de download
    portable: !!process.env.PORTABLE_EXECUTABLE_FILE
  }
  const set = (patch: Partial<UpdateState>) => {
    state = { ...state, error: undefined, ...patch }
    target()?.send('update:state', state)
  }

  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.allowPrerelease = false
  autoUpdater.on('update-available', (i) => set({ status: 'available', version: i.version }))
  autoUpdater.on('update-not-available', () => set({ status: 'none', version: undefined }))
  autoUpdater.on('download-progress', (p) => set({ status: 'downloading', percent: Math.round(p.percent) }))
  autoUpdater.on('update-downloaded', (i) => set({ status: 'ready', version: i.version }))
  autoUpdater.on('error', (e) => {
    console.error('Atualização:', e)
    set({ status: 'error', error: state.version ? 'Falha ao baixar a atualização' : 'Não foi possível procurar atualizações' })
  })

  ipcMain.handle('update:get', () => state)
  ipcMain.handle('update:check', async () => {
    if (!app.isPackaged) return set({ status: 'none' })
    if (['checking', 'downloading', 'ready'].includes(state.status)) return
    set({ status: 'checking', version: undefined })
    await autoUpdater.checkForUpdates().catch(() => undefined) // o evento 'error' já avisa
  })
  ipcMain.handle('update:download', async () => {
    if (state.portable) return void shell.openExternal(RELEASES_URL)
    if (!state.version || state.status === 'downloading' || state.status === 'ready') return
    set({ status: 'downloading', percent: 0 })
    await autoUpdater.downloadUpdate().catch(() => undefined)
  })
  ipcMain.handle('update:install', () => {
    // instala em silêncio, na mesma pasta, e abre o app de novo
    if (state.status === 'ready') autoUpdater.quitAndInstall(true, true)
  })
}
