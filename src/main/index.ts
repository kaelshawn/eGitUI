import { app, BrowserWindow, ipcMain, dialog } from 'electron'
import { basename, join } from 'path'
import { existsSync, statSync, writeFileSync } from 'fs'
import { electronApp, optimizer } from '@electron-toolkit/utils'
import Logger from 'electron-log'
import { createWindow, getMainWindow } from './utils/create-window'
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

// Async libgit2 network calls have no built-in cancellation. Guard them with a
// stall timeout (reset on every progress event) and a hard upper bound so the
// renderer never stays stuck on "in progress" after a network failure.
const NETWORK_STALL_TIMEOUT_MS = Number(process.env['EGITUI_NETWORK_STALL_MS'] || 60_000)
const NETWORK_MAX_DURATION_MS = Number(process.env['EGITUI_NETWORK_MAX_MS'] || 30 * 60_000)
const CLONE_STALL_TIMEOUT_MS = Number(process.env['EGITUI_CLONE_STALL_MS'] || 180_000)
const CLONE_MAX_DURATION_MS = Number(process.env['EGITUI_CLONE_MAX_MS'] || 6 * 60 * 60_000)
const TIMEOUT_TAG = 'EGITUI_NETWORK_TIMEOUT'

let progressSeq = 0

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
  electronApp.setAppUserModelId('com.electron-gitui')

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
          const operationId = ++progressSeq
          const isClone = method === 'clone'
          const stallMs = isClone ? CLONE_STALL_TIMEOUT_MS : NETWORK_STALL_TIMEOUT_MS
          const maxMs = isClone ? CLONE_MAX_DURATION_MS : NETWORK_MAX_DURATION_MS
          const startedAt = Date.now()
          let lastEventAt = startedAt
          let lastProgress = { percent: 0, total: 0, received: 0, message: '' }
          let finished = false
          let stallTimer: ReturnType<typeof setTimeout> | undefined
          let rejectGuard: ((error: Error) => void) | undefined
          const guard = new Promise<never>((_, reject) => {
            rejectGuard = reject
          })
          const timeoutError = (reason: string): Error =>
            new Error(
              `${TIMEOUT_TAG}: ${reason}. Check your network or proxy in Git Settings, then try again.`
            )

          const sendProgress = (progress: typeof lastProgress, done = false): void => {
            if (finished && !done) return
            if (!event.sender.isDestroyed()) {
              event.sender.send('git:progress', { operationId, method, progress, done })
            }
          }
          const armStallTimer = (): void => {
            if (stallTimer) clearTimeout(stallTimer)
            stallTimer = setTimeout(() => {
              const elapsed = Math.round((Date.now() - startedAt) / 1000)
              rejectGuard?.(
                timeoutError(`No progress for ${Math.round(stallMs / 1000)}s (elapsed ${elapsed}s)`)
              )
            }, stallMs)
          }
          armStallTimer()
          const maxTimer = setTimeout(() => {
            const elapsed = Math.round((Date.now() - startedAt) / 1000)
            rejectGuard?.(
              timeoutError(
                `Operation exceeded ${Math.round(maxMs / 60_000)} minutes (elapsed ${elapsed}s)`
              )
            )
          }, maxMs)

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
          sendProgress({ percent: 0, total: 0, received: 0, message: 'Connecting...' })
          try {
            const data = await Promise.race([
              callAsync(method, args, (progress) => {
                lastEventAt = Date.now()
                lastProgress = progress
                armStallTimer()
                sendProgress(progress)
              }),
              guard
            ])
            return { ok: true, data }
          } finally {
            finished = true
            clearInterval(heartbeat)
            if (stallTimer) clearTimeout(stallTimer)
            if (maxTimer) clearTimeout(maxTimer)
            sendProgress(lastProgress, true)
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

  ipcMain.handle('window:minimize', () => {
    getMainWindow()?.minimize()
  })
  ipcMain.handle('window:toggle-maximize', () => {
    const win = getMainWindow()
    if (!win) return false
    if (win.isMaximized()) win.unmaximize()
    else win.maximize()
    return win.isMaximized()
  })
  ipcMain.handle('window:close', () => {
    getMainWindow()?.close()
  })
  ipcMain.handle('window:is-maximized', () => {
    return Boolean(getMainWindow()?.isMaximized())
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
