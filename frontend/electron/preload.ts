import { contextBridge, ipcRenderer } from 'electron'

export interface UpdateAvailablePayload {
  count: number
  summary: string
  branch: string
}

export interface UpdateProgressPayload {
  stage: string
  detail?: string
}

contextBridge.exposeInMainWorld('hqElectron', {
  platform: process.platform,
  openExternal: (url: string) => ipcRenderer.invoke('shell:open', url),
  checkUpdates: () => ipcRenderer.invoke('update:check'),
  applyUpdate: () => ipcRenderer.invoke('update:apply'),
  pushUpdate: () => ipcRenderer.invoke('update:push'),
  onUpdateAvailable: (cb: (payload: UpdateAvailablePayload) => void) => {
    const listener = (_e: unknown, payload: UpdateAvailablePayload) => cb(payload)
    ipcRenderer.on('update:available', listener)
    return () => ipcRenderer.removeListener('update:available', listener)
  },
  onUpdateProgress: (cb: (payload: UpdateProgressPayload) => void) => {
    const listener = (_e: unknown, payload: UpdateProgressPayload) => cb(payload)
    ipcRenderer.on('update:progress', listener)
    return () => ipcRenderer.removeListener('update:progress', listener)
  },
  onBackendError: (cb: (message: string) => void) => {
    const listener = (_e: unknown, message: string) => cb(message)
    ipcRenderer.on('backend:error', listener)
    return () => ipcRenderer.removeListener('backend:error', listener)
  },
  getBackendError: () => ipcRenderer.invoke('backend:last-error'),
})
