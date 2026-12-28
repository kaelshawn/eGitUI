import { app } from 'electron'
import { is } from '@electron-toolkit/utils'
import { createRequire } from 'module'
import { existsSync } from 'fs'
import { join, resolve } from 'path'
import { getSettings } from './settings'

type GitAddon = Record<string, (...args: unknown[]) => unknown> & {
  git_status_api: (path: string) => string
  git_create_repo_api: (path: string, bare?: boolean) => string
}

let cachedAddon: GitAddon | null = null

function resolveAddonPath(): string {
  const appPath = app.getAppPath()
  const candidates = [
    join(appPath, is.dev ? 'addons/bin/Release' : 'resources/addons'),
    join(process.resourcesPath || '', 'addons'),
    join(appPath, 'resources/addons')
  ]

  for (const candidate of candidates) {
    const fullPath = resolve(candidate, 'git-helper.node')
    if (existsSync(fullPath)) {
      return fullPath
    }
  }
  throw new Error(
    'Unable to locate git-helper.node native addon. Run "npm run build:addons" first.'
  )
}

export function getGitAddon(): GitAddon {
  if (!cachedAddon) {
    const require = createRequire(__dirname)
    const addonPath = resolveAddonPath()
    cachedAddon = require(addonPath) as GitAddon
  }
  return cachedAddon
}

export const SYNC_METHODS = [
  'openRepository',
  'closeRepository',
  'getRepositoryInfo',
  'getConfig',
  'getStatus',
  'stageFiles',
  'unstageFiles',
  'discardChanges',
  'commit',
  'listBranches',
  'createBranch',
  'renameBranch',
  'cherryPick',
  'resetToCommit',
  'checkoutBranch',
  'deleteBranch',
  'listCommits',
  'getCommitGraph',
  'getRemotes',
  'addRemote',
  'getDiff',
  'analyzeCheckout',
  'analyzeMerge',
  'mergeBranch',
  'getConflicts',
  'resolveConflict',
  'resolveConflictWithContent',
  'continueMerge',
  'abortMerge',
  'stashSave',
  'stashList',
  'stashApply',
  'stashDrop'
] as const

export const ASYNC_METHODS = ['clone', 'fetch', 'pull', 'push'] as const

export type SyncMethod = (typeof SYNC_METHODS)[number]
export type AsyncMethod = (typeof ASYNC_METHODS)[number]

function parseResult<T>(value: unknown): T {
  if (typeof value === 'string') {
    try {
      return JSON.parse(value) as T
    } catch {
      return value as unknown as T
    }
  }
  return value as T
}

export function callSync<T = unknown>(method: SyncMethod, args: Record<string, unknown> = {}): T {
  const addon = getGitAddon()
  const fn = addon[method]
  if (typeof fn !== 'function') {
    throw new Error(`Native addon does not export "${method}"`)
  }
  return parseResult<T>(fn.call(addon, args))
}

export function callAsync<T = unknown>(
  method: AsyncMethod,
  args: Record<string, unknown> = {},
  onProgress?: (progress: {
    percent: number
    total: number
    received: number
    message: string
  }) => void
): Promise<T> {
  const addon = getGitAddon()
  const fn = addon[method]
  if (typeof fn !== 'function') {
    return Promise.reject(new Error(`Native addon does not export "${method}"`))
  }
  const proxy = getSettings().proxy
  const effectiveArgs = {
    ...args,
    proxyMode: proxy.mode,
    proxyUrl: proxy.url
  }
  const result = onProgress
    ? fn.call(addon, effectiveArgs, onProgress)
    : fn.call(addon, effectiveArgs)

  return Promise.resolve(result).then((value) => parseResult<T>(value))
}
