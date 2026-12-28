import { app, BrowserWindow, ipcMain, dialog } from 'electron'
import { basename, join } from 'path'
import { existsSync, statSync, writeFileSync } from 'fs'
import { electronApp, optimizer } from '@electron-toolkit/utils'
import Logger from 'electron-log'
import { createWindow } from './utils/create-window'
import {
  MERGE_TOOL_PRESETS,
  detectMergeTool,
  getSettings,
  saveSettings,
  type AppSettings,
  type MergeToolId
} from './settings'
import { launchMergeTool, type ConflictPayload } from './merge-tool'
import {
  ASYNC_METHODS,
  SYNC_METHODS,
  callAsync,
  callSync,
  getGitAddon,
  type AsyncMethod,
  type SyncMethod
} from './git-bridge'

const logger = Logger.scope('main')

const syncAllowlist = new Set<string>(SYNC_METHODS)
const asyncAllowlist = new Set<string>(ASYNC_METHODS)
const isAsyncMethod = (method: string): method is AsyncMethod => asyncAllowlist.has(method)
const isSyncMethod = (method: string): method is SyncMethod => syncAllowlist.has(method)

function isGitRepository(path: string): boolean {
  try {
    const gitDir = join(path, '.git')
    if (existsSync(gitDir) && statSync(gitDir).isDirectory()) {
      return true
    }
    return existsSync(join(path, 'HEAD')) && existsSync(join(path, 'objects'))
  } catch {
    return false
  }
}

function toMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

app.whenReady().then(() => {
  electronApp.setAppUserModelId('com.electron-gitextensions')

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  // Verify the native libgit2 addon loads at startup.
  try {
    getGitAddon()
    logger.info('Native git-helper.node addon loaded successfully')
  } catch (error) {
    logger.error('Failed to load native addon', error)
  }

  ipcMain.handle(
    'select-directory',
    async (_event, args?: { title?: string; defaultPath?: string }) => {
      try {
        const result = await dialog.showOpenDialog({
          title: args?.title || 'Select directory',
          defaultPath: args?.defaultPath,
          properties: ['openDirectory', 'createDirectory']
        })
        if (result.canceled || result.filePaths.length === 0) {
          return { canceled: true }
        }
        const selected = result.filePaths[0]
        return { canceled: false, path: selected, hasGit: isGitRepository(selected) }
      } catch (error) {
        logger.error('select-directory error', error)
        return { canceled: true, error: toMessage(error) }
      }
    }
  )

  ipcMain.handle('check-directory', async (_event, args: { path: string }) => {
    try {
      if (!args?.path) return { exists: false }
      const exists = existsSync(args.path) && statSync(args.path).isDirectory()
      return { exists, path: args.path, hasGit: exists ? isGitRepository(args.path) : false }
    } catch (error) {
      return { exists: false, error: toMessage(error) }
    }
  })

  ipcMain.handle(
    'init-repo',
    async (
      _event,
      args: {
        path: string
        bare?: boolean
        createReadme?: boolean
        initialCommitMessage?: string
      }
    ) => {
      try {
        if (!args?.path) return { success: false, error: 'Path is required.' }
        if (!existsSync(args.path) || !statSync(args.path).isDirectory()) {
          return { success: false, error: 'Directory does not exist.' }
        }
        const bare = Boolean(args.bare)
        const status = getGitAddon().git_create_repo_api(args.path, bare)
        if (!String(status).startsWith('Repo Created')) {
          return { success: false, error: String(status) }
        }

        if (!bare && args.createReadme) {
          writeFileSync(join(args.path, 'README.md'), `# ${basename(args.path)}\n`, 'utf-8')
          const opened = callSync<{ repoId: number }>('openRepository', { path: args.path })
          callSync('stageFiles', { repoId: opened.repoId, paths: [] })
          callSync('commit', {
            repoId: opened.repoId,
            message: args.initialCommitMessage || 'Initial commit',
            authorName: '',
            authorEmail: ''
          })
          callSync('closeRepository', { repoId: opened.repoId })
        }

        return { success: true, hasGit: isGitRepository(args.path), path: args.path }
      } catch (error) {
        logger.error('init-repo error', error)
        return { success: false, error: toMessage(error) }
      }
    }
  )

  // Single gateway for all native libgit2 operations.
  ipcMain.handle(
    'git:invoke',
    async (event, payload: { method: string; args?: Record<string, unknown> }) => {
      const { method, args = {} } = payload || {}
      try {
        if (isAsyncMethod(method)) {
          const startedAt = Date.now()
          let lastEventAt = startedAt
          let lastProgress = { percent: 0, total: 0, received: 0, message: '' }
          const sendProgress = (progress: typeof lastProgress): void => {
            if (!event.sender.isDestroyed()) {
              event.sender.send('git:progress', { method, progress })
            }
          }
          const heartbeat = setInterval(() => {
            const elapsed = Math.floor((Date.now() - startedAt) / 1000)
            if (Date.now() - lastEventAt >= 5000) {
              sendProgress({
                ...lastProgress,
                message: `Still working... elapsed ${elapsed}s (${
                  lastProgress.received
                }/${lastProgress.total || '?'} objects)`
              })
            }
          }, 5000)
          try {
            const data = await callAsync(method, args, (progress) => {
              lastEventAt = Date.now()
              lastProgress = progress
              sendProgress(progress)
            })
            return { ok: true, data }
          } finally {
            clearInterval(heartbeat)
          }
        }
        if (isSyncMethod(method)) {
          const data = callSync(method, args)
          return { ok: true, data }
        }
        throw new Error(`Unknown git operation: ${method}`)
      } catch (error) {
        logger.warn(`git:invoke ${method} failed:`, toMessage(error))
        return { ok: false, error: toMessage(error) }
      }
    }
  )

  ipcMain.handle('select-file', async (_event, args?: { title?: string; defaultPath?: string }) => {
    try {
      const result = await dialog.showOpenDialog({
        title: args?.title || 'Select executable',
        defaultPath: args?.defaultPath,
        properties: ['openFile']
      })
      if (result.canceled || result.filePaths.length === 0) return { canceled: true }
      return { canceled: false, path: result.filePaths[0] }
    } catch (error) {
      return { canceled: true, error: toMessage(error) }
    }
  })

  ipcMain.handle('settings:get', () => {
    return { settings: getSettings(), presets: MERGE_TOOL_PRESETS }
  })

  ipcMain.handle('settings:save', (_event, patch: Partial<AppSettings>) => {
    try {
      return { ok: true, settings: saveSettings(patch || {}) }
    } catch (error) {
      return { ok: false, error: toMessage(error) }
    }
  })

  ipcMain.handle('merge-tool:detect', (_event, args: { id: MergeToolId }) => {
    return detectMergeTool(args?.id)
  })

  ipcMain.handle('merge-tool:launch', async (_event, args: { conflict: ConflictPayload }) => {
    try {
      const result = await launchMergeTool(getSettings(), args.conflict)
      return { ok: true, data: result }
    } catch (error) {
      logger.warn('merge-tool:launch failed:', toMessage(error))
      return { ok: false, error: toMessage(error) }
    }
  })

  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
