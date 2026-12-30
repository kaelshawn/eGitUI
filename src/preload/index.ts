import { contextBridge, ipcRenderer } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'

const api = {
  selectDirectory: (opts?: { title?: string; defaultPath?: string }) =>
    ipcRenderer.invoke('select-directory', opts),
  checkDirectory: (opts: { path: string }) => ipcRenderer.invoke('check-directory', opts),
  initRepository: (opts: {
    path: string
    bare?: boolean
    createReadme?: boolean
    initialCommitMessage?: string
  }) => ipcRenderer.invoke('init-repo', opts),
  selectFile: (opts?: { title?: string; defaultPath?: string }) =>
    ipcRenderer.invoke('select-file', opts),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (patch: Record<string, unknown>) => ipcRenderer.invoke('settings:save', patch),
  detectMergeTool: (id: string) => ipcRenderer.invoke('merge-tool:detect', { id }),
  launchMergeTool: (conflict: Record<string, unknown>) =>
    ipcRenderer.invoke('merge-tool:launch', { conflict }),
  git: (method: string, args?: Record<string, unknown>) =>
    ipcRenderer.invoke('git:invoke', { method, args }),
  onGitProgress: (
    callback: (payload: {
      operationId?: number
      method: string
      done?: boolean
      progress: { percent: number; total: number; received: number; message: string }
    }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      payload: {
        operationId?: number
        method: string
        done?: boolean
        progress: { percent: number; total: number; received: number; message: string }
      }
    ): void => callback(payload)
    ipcRenderer.on('git:progress', listener)
    return () => ipcRenderer.removeListener('git:progress', listener)
  }
}

if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('electron', electronAPI)
    contextBridge.exposeInMainWorld('api', api)
  } catch (error) {
    console.error(error)
  }
} else {
  // @ts-ignore (define in dts)
  window.electron = electronAPI
  // @ts-ignore (define in dts)
  window.api = api
}
