import { create } from 'zustand'
import { git } from '../lib/git'
import { translate, useLocaleStore } from '../i18n'
import type { Locale, MessageKey } from '../i18n'
import type {
  AppSettings,
  CheckoutAnalysis,
  GitBranch,
  GitCommit,
  GitCommitGraph,
  GitConfig,
  GitConflicts,
  GitDiff,
  GitProgress,
  GitRepositoryInfo,
  GitStash,
  GitStatus,
  MergeAnalysis,
  MergeToolPreset,
  MergeToolResult
} from '../../../preload/index.d'

const RECENT_KEY = 'egitui.recentRepositories'

const LOCALE_TAG: Record<Locale, string> = { zh: 'zh-CN', en: 'en-US', es: 'es-ES' }

const t = (key: MessageKey, vars?: Record<string, string | number>): string =>
  translate(useLocaleStore.getState().locale, key, vars)

const emptyStatus: GitStatus = {
  headBranch: '',
  ahead: 0,
  behind: 0,
  files: [],
  staged: 0,
  unstaged: 0,
  untracked: 0
}

const emptyDiff: GitDiff = { mode: 'unstaged', files: [] }

function loadRecent(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

function saveRecent(list: string[]): void {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(list))
  } catch {
    // ignore storage errors
  }
}

export type MainTab = 'changes' | 'diff' | 'history' | 'branches'
export type DiffMode = 'unstaged' | 'staged' | 'commit'

export interface ToastMessage {
  id: number
  type: 'success' | 'error' | 'info'
  message: string
}

export interface CloneLogEntry {
  id: number
  time: string
  message: string
  level: 'info' | 'progress' | 'error'
}

interface AppState {
  view: 'home' | 'repo'
  recent: string[]
  repo: GitRepositoryInfo | null
  config: GitConfig
  status: GitStatus
  branches: GitBranch[]
  commits: GitCommit[]
  graph: GitCommitGraph
  selectedBranch: string
  activeTab: MainTab
  diffMode: DiffMode
  diffCommitOid: string | null
  diff: GitDiff
  commitMessage: string
  busy: string | null
  progress: ({ method: string } & GitProgress) | null
  activeOperationId: number | null
  cloneLogs: CloneLogEntry[]
  toast: ToastMessage | null
  progressBound: boolean
  settings: AppSettings | null
  presets: MergeToolPreset[]
  settingsOpen: boolean
  settingsTab: 'merge' | 'proxy'
  stashes: GitStash[]
  conflicts: GitConflicts
  highlightedBranch: string | null
  activeRemote: string | null
  remoteCredentials: { username: string; password: string } | null
  authRequired: boolean
  authErrorKind: 'forbidden' | 'unauthorized' | null
  lastError: string | null

  bindProgress: () => void
  setRemoteCredentials: (credentials: { username: string; password: string } | null) => void
  dismissAuthRequired: () => void
  clearLastError: () => void
  openSettings: (tab?: 'merge' | 'proxy') => void
  closeSettings: () => void
  setHighlightedBranch: (name: string | null) => void
  setActiveRemote: (name: string | null) => void
  loadSettings: () => Promise<void>
  saveSettings: (patch: Partial<AppSettings>) => Promise<boolean>
  loadStashes: () => Promise<void>
  loadConflicts: () => Promise<void>
  notify: (type: ToastMessage['type'], message: string) => void
  clearToast: () => void
  addRecent: (path: string) => void
  removeRecent: (path: string) => void
  goHome: () => void
  openRepository: (path: string) => Promise<boolean>
  refresh: () => Promise<void>
  loadGraph: () => Promise<void>
  loadDiff: (mode: DiffMode, oid?: string | null) => Promise<void>
  setActiveTab: (tab: MainTab) => void
  setCommitMessage: (message: string) => void

  stage: (paths?: string[]) => Promise<void>
  unstage: (paths?: string[]) => Promise<void>
  discard: (paths?: string[], includeUntracked?: boolean) => Promise<boolean>
  commit: () => Promise<boolean>
  checkoutBranch: (name: string, force?: boolean) => Promise<boolean>
  createBranch: (name: string, checkout: boolean, targetOid?: string) => Promise<boolean>
  renameBranch: (oldName: string, newName: string) => Promise<boolean>
  cherryPick: (oid: string) => Promise<boolean>
  resetToCommit: (oid: string, mode: 'soft' | 'mixed' | 'hard') => Promise<boolean>
  pushBranch: (branch: string, remote?: string) => Promise<boolean>
  deleteBranch: (name: string) => Promise<boolean>
  addRemote: (name: string, url: string) => Promise<boolean>
  clone: (opts: {
    url: string
    localPath: string
    branch?: string
    username?: string
    password?: string
    recursiveSubmodules?: boolean
    chunked?: boolean
  }) => Promise<boolean>
  clearCloneLogs: () => void
  fetch: (opts?: { remote?: string; prune?: boolean }) => Promise<void>
  pull: (remote?: string) => Promise<void>
  push: (remote?: string) => Promise<void>

  analyzeCheckout: (target: string) => Promise<CheckoutAnalysis | null>
  analyzeMerge: (source: string) => Promise<MergeAnalysis | null>
  mergeBranch: (source: string, message?: string) => Promise<{ status: string } | null>
  resolveConflict: (path: string, choice: 'ours' | 'theirs') => Promise<boolean>
  resolveConflictWithContent: (path: string, content: string) => Promise<boolean>
  continueMerge: (message?: string) => Promise<boolean>
  abortMerge: () => Promise<boolean>
  launchMergeTool: (conflict: {
    path: string
    base: string
    ours: string
    theirs: string
    binary?: boolean
  }) => Promise<MergeToolResult | null>
  stashSave: (message?: string) => Promise<boolean>
  stashApply: (index: number, pop: boolean) => Promise<boolean>
  stashDrop: (index: number) => Promise<boolean>
}

let toastSeq = 0
let cloneLogSeq = 0

export const useAppStore = create<AppState>((set, get) => {
  const appendCloneLog = (
    message: string,
    level: CloneLogEntry['level'] = 'info'
  ): void => {
    if (!message) return
    const logs = get().cloneLogs
    const last = logs[logs.length - 1]
    if (last && last.message === message && last.level === level) return
    const entry: CloneLogEntry = {
      id: ++cloneLogSeq,
      time: new Date().toLocaleTimeString(LOCALE_TAG[useLocaleStore.getState().locale], {
        hour12: false
      }),
      message,
      level
    }
    set({ cloneLogs: [...logs.slice(-499), entry] })
  }

  const run = async <T>(
    busyLabel: string,
    method: string,
    args: Record<string, unknown> = {}
  ): Promise<T | null> => {
    set({ busy: busyLabel, progress: null, activeOperationId: null })
    try {
      const data = await git<T>(method, args)
      set({ lastError: null })
      return data
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      const detail = message
        .replace(/:\s*EGITUI_AUTH_FAILED:?\s*/g, ': ')
        .replace(/EGITUI_AUTH_FAILED\s*/g, '')
        .replace(/EGITUI_HTTP_40[13]\s*/g, '')
        .replace(/:\s*:/g, ':')
        .trim()
      const hint =
        detail.includes("without 'workflow' scope") || detail.includes('workflow')
          ? `\n${t('notify.pushWorkflowScope')}`
          : ''
      set({ lastError: (detail || message) + hint })
      if (message.includes('EGITUI_AUTH_FAILED')) {
        const forbidden = message.includes('EGITUI_HTTP_403')
        set({ authRequired: true, authErrorKind: forbidden ? 'forbidden' : 'unauthorized' })
        get().notify('error', t(forbidden ? 'notify.authForbidden' : 'notify.authRequired'))
      } else {
        get().notify(
          'error',
          message.startsWith('EGITUI_NETWORK_TIMEOUT') ? t('notify.networkTimeout') : message
        )
      }
      return null
    } finally {
      set({ busy: null, progress: null, activeOperationId: null })
    }
  }

  const authArgs = (): Record<string, string> => {
    const credentials = get().remoteCredentials
    return credentials ? { username: credentials.username, password: credentials.password } : {}
  }

  const resolveRemote = (remote?: string): string => {
    const names = (get().repo?.remotes || []).map((item) => item.name)
    if (remote && names.includes(remote)) return remote
    const active = get().activeRemote
    if (active && names.includes(active)) return active
    if (names.includes('origin')) return 'origin'
    return names[0] || ''
  }

  return {
    view: 'home',
    recent: loadRecent(),
    repo: null,
    config: { userName: '', userEmail: '' },
    status: emptyStatus,
    branches: [],
    commits: [],
    graph: { headOid: '', commits: [] },
    selectedBranch: '',
    activeTab: 'changes',
    diffMode: 'unstaged',
    diffCommitOid: null,
    diff: emptyDiff,
    commitMessage: '',
    busy: null,
    progress: null,
    activeOperationId: null,
    cloneLogs: [],
    toast: null,
    progressBound: false,
    settings: null,
    presets: [],
    settingsOpen: false,
    settingsTab: 'proxy',
    stashes: [],
    conflicts: { inMerge: false, files: [] },
    highlightedBranch: null,
    activeRemote: null,
    remoteCredentials: null,
    authRequired: false,
    authErrorKind: null,
    lastError: null,

    setRemoteCredentials: (credentials) =>
      set({
        remoteCredentials: credentials,
        authRequired: false,
        authErrorKind: null,
        lastError: null
      }),
    dismissAuthRequired: () => set({ authRequired: false, authErrorKind: null }),
    clearLastError: () => set({ lastError: null }),

    bindProgress: () => {
      if (get().progressBound) return
      set({ progressBound: true })
      window.api.onGitProgress(({ operationId, method, done, progress }) => {
        if (done) {
          if (operationId === undefined || get().activeOperationId === operationId) {
            set({ progress: null, activeOperationId: null })
          }
          return
        }
        // Ignore events from a timed-out or already-settled operation.
        if (!get().busy) return
        if (
          operationId !== undefined &&
          get().activeOperationId !== null &&
          get().activeOperationId !== operationId
        ) {
          return
        }
        set({
          activeOperationId: operationId ?? get().activeOperationId,
          progress: {
            method,
            percent: progress.percent,
            total: progress.total,
            received: progress.received,
            message: progress.message
          }
        })
        if (method === 'clone') {
          appendCloneLog(progress.message || '', 'progress')
        }
      })
    },

    clearCloneLogs: () => set({ cloneLogs: [] }),

    openSettings: (tab = 'proxy') => set({ settingsOpen: true, settingsTab: tab }),
    closeSettings: () => set({ settingsOpen: false }),
    setHighlightedBranch: (name) => set({ highlightedBranch: name }),
    setActiveRemote: (name) => set({ activeRemote: name }),

    notify: (type, message) => {
      set({ toast: { id: ++toastSeq, type, message } })
    },

    clearToast: () => set({ toast: null }),

    loadSettings: async () => {
      try {
        const result = await window.api.getSettings()
        set({ settings: result.settings, presets: result.presets })
      } catch (error) {
        get().notify('error', error instanceof Error ? error.message : String(error))
      }
    },

    saveSettings: async (patch) => {
      try {
        const result = await window.api.saveSettings(patch)
        if (!result.ok || !result.settings) {
          get().notify('error', result.error || t('notify.settingsSaveFailed'))
          return false
        }
        set({ settings: result.settings })
        get().notify('success', t('notify.settingsSaved'))
        return true
      } catch (error) {
        get().notify('error', error instanceof Error ? error.message : String(error))
        return false
      }
    },

    loadStashes: async () => {
      const repo = get().repo
      if (!repo) return
      const data = await git<GitStash[]>('stashList', { repoId: repo.repoId }).catch(
        () => [] as GitStash[]
      )
      set({ stashes: data })
    },

    loadConflicts: async () => {
      const repo = get().repo
      if (!repo) return
      const data = await git<GitConflicts>('getConflicts', { repoId: repo.repoId }).catch(
        () => ({ inMerge: false, files: [] }) as GitConflicts
      )
      set({ conflicts: data })
    },

    addRecent: (path) => {
      const recent = [path, ...get().recent.filter((item) => item !== path)].slice(0, 8)
      saveRecent(recent)
      set({ recent })
    },

    removeRecent: (path) => {
      const recent = get().recent.filter((item) => item !== path)
      saveRecent(recent)
      set({ recent })
    },

    goHome: () => {
      const oldRepo = get().repo
      if (oldRepo) {
        void git('closeRepository', { repoId: oldRepo.repoId }).catch(() => undefined)
      }
      set({
        view: 'home',
        repo: null,
        status: emptyStatus,
        branches: [],
        commits: [],
        graph: { headOid: '', commits: [] },
        highlightedBranch: null,
        activeRemote: null,
        diff: emptyDiff,
        commitMessage: '',
        activeTab: 'changes',
        diffMode: 'unstaged',
        diffCommitOid: null,
        stashes: [],
        conflicts: { inMerge: false, files: [] }
      })
    },

    openRepository: async (path) => {
      const info = await run<GitRepositoryInfo>('opening', 'openRepository', { path })
      if (!info) return false
      const oldRepo = get().repo
      if (oldRepo && oldRepo.repoId !== info.repoId) {
        void git('closeRepository', { repoId: oldRepo.repoId }).catch(() => undefined)
      }
      set({
        view: 'repo',
        repo: info,
        selectedBranch: info.headBranch || '',
        activeTab: 'changes',
        diffMode: 'unstaged',
        diffCommitOid: null,
        commitMessage: ''
      })
      get().addRecent(path)
      await get().refresh()
      return true
    },

    refresh: async () => {
      const repo = get().repo
      if (!repo) return
      const repoId = repo.repoId
      const mode = get().diffMode
      const oid = get().diffCommitOid
      const [status, branches, commits, config, diff, info, graph] = await Promise.all([
        git<GitStatus>('getStatus', { repoId }),
        git<GitBranch[]>('listBranches', { repoId }),
        git<GitCommit[]>('listCommits', { repoId, branchName: '', limit: 100, skip: 0 }).catch(
          () => [] as GitCommit[]
        ),
        git<GitConfig>('getConfig', { repoId }),
        git<GitDiff>('getDiff', { repoId, mode, oid: oid || '' }).catch(() => emptyDiff),
        git<GitRepositoryInfo>('getRepositoryInfo', { repoId }),
        git<GitCommitGraph>('getCommitGraph', { repoId, limit: 200 }).catch(
          () => ({ headOid: '', commits: [] }) as GitCommitGraph
        )
      ])
      set({
        status,
        branches,
        commits,
        config,
        diff,
        repo: info,
        graph,
        selectedBranch: status.headBranch || info.headBranch || ''
      })
      const [stashes, conflicts] = await Promise.all([
        git<GitStash[]>('stashList', { repoId }).catch(() => [] as GitStash[]),
        git<GitConflicts>('getConflicts', { repoId }).catch(
          () => ({ inMerge: false, files: [] }) as GitConflicts
        )
      ])
      set({ stashes, conflicts })
    },

    loadGraph: async () => {
      const repo = get().repo
      if (!repo) return
      const data = await run<GitCommitGraph>('graph', 'getCommitGraph', {
        repoId: repo.repoId,
        limit: 200
      })
      if (data) set({ graph: data })
    },

    loadDiff: async (mode, oid = null) => {
      const repo = get().repo
      if (!repo) return
      set({ activeTab: 'diff', diffMode: mode, diffCommitOid: mode === 'commit' ? oid : null })
      const data = await run<GitDiff>('diff', 'getDiff', {
        repoId: repo.repoId,
        mode,
        oid: mode === 'commit' ? oid || '' : ''
      })
      if (data) set({ diff: data })
    },

    setActiveTab: (tab) => set({ activeTab: tab }),
    setCommitMessage: (message) => set({ commitMessage: message }),

    stage: async (paths = []) => {
      const repo = get().repo
      if (!repo) return
      const result = await run('stage', 'stageFiles', { repoId: repo.repoId, paths })
      if (result) {
        await get().refresh()
        get().notify(
          'success',
          paths.length ? t('notify.stagedFiles', { count: paths.length }) : t('notify.stagedAll')
        )
      }
    },

    unstage: async (paths = []) => {
      const repo = get().repo
      if (!repo) return
      const result = await run('unstage', 'unstageFiles', { repoId: repo.repoId, paths })
      if (result) {
        await get().refresh()
        get().notify(
          'success',
          paths.length ? t('notify.unstagedFiles', { count: paths.length }) : t('notify.unstagedAll')
        )
      }
    },

    discard: async (paths = [], includeUntracked = false) => {
      const repo = get().repo
      if (!repo) return false
      const result = await run('discard', 'discardChanges', {
        repoId: repo.repoId,
        paths,
        includeUntracked
      })
      if (result) {
        await get().refresh()
        get().notify('success', t('notify.discarded'))
        return true
      }
      return false
    },

    commit: async () => {
      const repo = get().repo
      const message = get().commitMessage.trim()
      if (!repo || !message) return false
      const { userName, userEmail } = get().config
      const result = await run('committing', 'commit', {
        repoId: repo.repoId,
        message,
        authorName: userName,
        authorEmail: userEmail
      })
      if (!result) return false
      set({ commitMessage: '' })
      await get().refresh()
      get().notify('success', t('notify.commitCreated'))
      return true
    },

    checkoutBranch: async (name, force = false) => {
      const repo = get().repo
      if (!repo) return false
      if (name === get().status.headBranch) return true
      const result = await run('checkout', 'checkoutBranch', {
        repoId: repo.repoId,
        name,
        force
      })
      if (result) {
        await get().refresh()
        get().notify('success', t('repo.notifyCheckout', { branch: name }))
        return true
      }
      return false
    },

    createBranch: async (name, checkout, targetOid) => {
      const repo = get().repo
      if (!repo) return false
      const result = await run('create branch', 'createBranch', {
        repoId: repo.repoId,
        name,
        checkout,
        targetOid: targetOid || ''
      })
      if (!result) return false
      await get().refresh()
      get().notify('success', t('repo.notifyCreated', { name }))
      return true
    },

    renameBranch: async (oldName, newName) => {
      const repo = get().repo
      if (!repo) return false
      const trimmed = newName.trim()
      if (!trimmed || trimmed === oldName) return false
      const result = await run('renaming branch', 'renameBranch', {
        repoId: repo.repoId,
        oldName,
        newName: trimmed
      })
      if (!result) return false
      if (get().highlightedBranch === oldName) set({ highlightedBranch: trimmed })
      await get().refresh()
      get().notify('success', t('repo.notifyRenamed', { old: oldName, name: trimmed }))
      return true
    },

    cherryPick: async (oid) => {
      const repo = get().repo
      if (!repo) return false
      const result = await run<{ status: string }>('cherry-picking', 'cherryPick', {
        repoId: repo.repoId,
        oid
      })
      if (!result) return false
      await get().refresh()
      if (result.status === 'conflicts') {
        await get().loadConflicts()
        get().notify('info', t('repo.notifyCherryConflicts'))
        set({ activeTab: 'branches' })
        return true
      }
      get().notify('success', t('repo.notifyCherryDone'))
      return true
    },

    resetToCommit: async (oid, mode) => {
      const repo = get().repo
      if (!repo) return false
      const result = await run('resetting', 'resetToCommit', {
        repoId: repo.repoId,
        oid,
        mode
      })
      if (!result) return false
      await get().refresh()
      get().notify('success', t('repo.notifyResetDone', { oid: oid.slice(0, 8), mode }))
      return true
    },

    pushBranch: async (branch, remote) => {
      const repo = get().repo
      if (!repo) return false
      const result = await run('pushing branch', 'push', {
        repoId: repo.repoId,
        branch,
        remote: resolveRemote(remote),
        ...authArgs()
      })
      if (!result) return false
      set({ authRequired: false, authErrorKind: null })
      await get().refresh()
      get().notify('success', t('repo.notifyPushed', { name: branch }))
      return true
    },

    deleteBranch: async (name) => {
      const repo = get().repo
      if (!repo) return false
      const result = await run('delete branch', 'deleteBranch', { repoId: repo.repoId, name })
      if (!result) return false
      await get().refresh()
      get().notify('success', t('repo.notifyDeleted', { name }))
      return true
    },

    addRemote: async (name, url) => {
      const repo = get().repo
      if (!repo) return false
      const result = await run('add remote', 'addRemote', { repoId: repo.repoId, name, url })
      if (!result) return false
      await get().refresh()
      get().notify('success', t('notify.remoteAdded', { name }))
      return true
    },

    clone: async ({ url, localPath, branch, username, password, recursiveSubmodules, chunked }) => {
      set({ cloneLogs: [] })
      const options = [
        recursiveSubmodules ? t('clone.submodules') : '',
        chunked ? t('clone.chunked') : ''
      ]
        .filter(Boolean)
        .join(', ')
      appendCloneLog(
        t('notify.cloneStarted', {
          url,
          path: localPath,
          options: options ? ` (${options})` : ''
        }),
        'info'
      )
      const result = await run<GitRepositoryInfo>('cloning', 'clone', {
        url,
        localPath,
        branch: branch || '',
        username: username || '',
        password: password || '',
        recursiveSubmodules: Boolean(recursiveSubmodules),
        chunked: Boolean(chunked)
      })
      if (!result) {
        appendCloneLog(get().toast?.message || t('notify.cloneFailed'), 'error')
        appendCloneLog(t('notify.cloneResumeHint'), 'info')
        return false
      }
      appendCloneLog(t('notify.cloneSucceeded'), 'info')
      get().notify('success', t('repo.notifyRepoCloned'))
      return get().openRepository(result.path)
    },

    fetch: async (opts = {}) => {
      const repo = get().repo
      if (!repo) return
      const remote = resolveRemote(opts.remote)
      const result = await run('fetching', 'fetch', {
        repoId: repo.repoId,
        remote,
        prune: Boolean(opts.prune),
        ...authArgs()
      })
      if (result) {
        set({ authRequired: false, authErrorKind: null })
        await get().refresh()
        get().notify(
          'success',
          opts.prune
            ? t('repo.notifyFetchedPrune', { remote })
            : t('repo.notifyFetched', { remote })
        )
      }
    },

    pull: async (remote) => {
      const repo = get().repo
      if (!repo) return
      const result = await run<{ status: string }>('pulling', 'pull', {
        repoId: repo.repoId,
        remote: resolveRemote(remote),
        ...authArgs()
      })
      if (result) {
        set({ authRequired: false, authErrorKind: null })
        await get().refresh()
        get().notify('success', t('repo.notifyPulled', { status: result.status }))
      }
    },

    push: async (remote) => {
      const repo = get().repo
      if (!repo) return
      const result = await run('pushing', 'push', {
        repoId: repo.repoId,
        remote: resolveRemote(remote),
        ...authArgs()
      })
      if (result) {
        set({ authRequired: false, authErrorKind: null })
        await get().refresh()
        get().notify('success', t('repo.notifyPushedAll'))
      }
    },

    analyzeCheckout: async (target) => {
      const repo = get().repo
      if (!repo || !target) return null
      return run<CheckoutAnalysis>('analyzing checkout', 'analyzeCheckout', {
        repoId: repo.repoId,
        target
      })
    },

    analyzeMerge: async (source) => {
      const repo = get().repo
      if (!repo || !source) return null
      return run<MergeAnalysis>('analyzing merge', 'analyzeMerge', {
        repoId: repo.repoId,
        source
      })
    },

    mergeBranch: async (source, message = '') => {
      const repo = get().repo
      if (!repo || !source) return null
      const result = await run<{ status: string }>('merging', 'mergeBranch', {
        repoId: repo.repoId,
        source,
        message
      })
      if (result) {
        await get().refresh()
        const label =
          result.status === 'conflicts'
            ? t('notify.mergeConflicts')
            : result.status === 'up-to-date'
              ? t('notify.mergeUpToDate')
              : t('notify.mergeDone', { status: result.status })
        get().notify(result.status === 'conflicts' ? 'info' : 'success', label)
      }
      return result
    },

    resolveConflict: async (path, choice) => {
      const repo = get().repo
      if (!repo) return false
      const result = await run('resolving conflict', 'resolveConflict', {
        repoId: repo.repoId,
        path,
        choice
      })
      if (result) {
        await get().loadConflicts()
        get().notify(
          'success',
          t('notify.conflictResolved', {
            side: t(choice === 'ours' ? 'notify.conflictOurs' : 'notify.conflictTheirs'),
            path
          })
        )
      }
      return Boolean(result)
    },

    resolveConflictWithContent: async (path, content) => {
      const repo = get().repo
      if (!repo) return false
      const result = await run('resolving conflict', 'resolveConflictWithContent', {
        repoId: repo.repoId,
        path,
        content
      })
      if (result) {
        await get().loadConflicts()
        get().notify('success', t('notify.conflictContentSaved', { path }))
      }
      return Boolean(result)
    },

    continueMerge: async (message = '') => {
      const repo = get().repo
      if (!repo) return false
      const result = await run('completing merge', 'continueMerge', {
        repoId: repo.repoId,
        message
      })
      if (result) {
        await get().refresh()
        get().notify('success', t('notify.mergeCompleted'))
        return true
      }
      return false
    },

    abortMerge: async () => {
      const repo = get().repo
      if (!repo) return false
      const result = await run('aborting merge', 'abortMerge', { repoId: repo.repoId })
      if (result) {
        await get().refresh()
        get().notify('info', t('notify.mergeAborted'))
        return true
      }
      return false
    },

    launchMergeTool: async (conflict) => {
      try {
        const result = await window.api.launchMergeTool(conflict)
        if (!result.ok || !result.data) {
          get().notify('error', result.error || t('notify.mergeToolFailed'))
          return null
        }
        return result.data
      } catch (error) {
        get().notify('error', error instanceof Error ? error.message : String(error))
        return null
      }
    },

    stashSave: async (message = '') => {
      const repo = get().repo
      if (!repo) return false
      const result = await run('stashing', 'stashSave', {
        repoId: repo.repoId,
        message
      })
      if (result) {
        await get().refresh()
        get().notify('success', t('notify.stashSaved'))
        return true
      }
      return false
    },

    stashApply: async (index, pop) => {
      const repo = get().repo
      if (!repo) return false
      const result = await run<{ status?: string }>(pop ? 'popping stash' : 'applying stash', 'stashApply', {
        repoId: repo.repoId,
        index,
        pop
      })
      if (result) {
        await get().refresh()
        if (result.status === 'conflicts') {
          get().notify('info', t('notify.stashApplyConflicts'))
        } else {
          get().notify('success', pop ? t('notify.stashPopped') : t('repo.notifyStashApplied'))
        }
        return true
      }
      return false
    },

    stashDrop: async (index) => {
      const repo = get().repo
      if (!repo) return false
      const result = await run('dropping stash', 'stashDrop', { repoId: repo.repoId, index })
      if (result) {
        await get().loadStashes()
        get().notify('info', t('notify.stashDropped', { index }))
        return true
      }
      return false
    }
  }
})
