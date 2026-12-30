import { contextBridge, ipcRenderer, webFrame, webUtils } from 'electron'
import type { CrankoApi, DownloadProgress, UpdateState } from '../shared/types'

const api: CrankoApi = {
  scanLibrary: () => ipcRenderer.invoke('library:scan'),
  readFile: (p) => ipcRenderer.invoke('file:read', p),
  writeAutoChart: (id, json) => ipcRenderer.invoke('autochart:write', id, json),
  getConfig: () => ipcRenderer.invoke('config:get'),
  setConfig: (cfg) => ipcRenderer.invoke('config:set', cfg),
  getRecords: () => ipcRenderer.invoke('records:get'),
  setRecord: (key, rec) => ipcRenderer.invoke('records:set', key, rec),
  importDialog: (kind) => ipcRenderer.invoke('import:dialog', kind),
  importPaths: (paths) => ipcRenderer.invoke('import:paths', paths),
  deleteSong: (id) => ipcRenderer.invoke('library:delete', id),
  pathForFile: (file) => webUtils.getPathForFile(file),
  openLibraryFolder: () => ipcRenderer.invoke('library:open'),
  libraryDir: () => ipcRenderer.invoke('library:dir'),
  encoreSearch: (q, page, filters, perPage) => ipcRenderer.invoke('encore:search', q, page, filters, perPage),
  suggestArtist: (typed, known) => ipcRenderer.invoke('encore:suggest', typed, known),
  encoreDownload: (chart) => ipcRenderer.invoke('encore:download', chart),
  onDownloadProgress: (cb) => {
    const fn = (_e: unknown, p: DownloadProgress): void => cb(p)
    ipcRenderer.on('encore:progress', fn)
    return () => {
      ipcRenderer.removeListener('encore:progress', fn)
    }
  },
  fileUrl: (p) => 'cranko-file://local/' + encodeURIComponent(p),
  embeddedArt: (p) => ipcRenderer.invoke('art:embedded', p),
  toggleFullscreen: () => ipcRenderer.invoke('window:fullscreen'),
  setZoom: (f) => webFrame.setZoomFactor(Math.max(0.5, Math.min(2, f))),
  quit: () => ipcRenderer.send('app:quit'),
  getUpdateState: () => ipcRenderer.invoke('update:get'),
  checkUpdate: () => ipcRenderer.invoke('update:check'),
  downloadUpdate: () => ipcRenderer.invoke('update:download'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  onUpdateState: (cb) => {
    const fn = (_e: unknown, s: UpdateState): void => cb(s)
    ipcRenderer.on('update:state', fn)
    return () => {
      ipcRenderer.removeListener('update:state', fn)
    }
  }
}

contextBridge.exposeInMainWorld('cranko', api)
