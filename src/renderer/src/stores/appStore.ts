import { create } from 'zustand'
import { git } from '../lib/git'
import type {
  GitBranch,
  GitCommit,
  GitConfig,
  GitDiff,
  GitRepositoryInfo,
  GitStatus
} from '../../../preload/index.d'

const RECENT_KEY = 'egitui.recentRepositories'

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

export type MainTab = 'changes' | 'diff' | 'history'
export type DiffMode = 'unstaged' | 'staged' | 'commit'

export interface ToastMessage {
  id: number
  type: 'success' | 'error' | 'info'
  message: string
}

interface AppState {
  view: 'home' | 'repo'
  recent: string[]
  repo: GitRepositoryInfo | null
  config: GitConfig
  status: GitStatus
  branches: GitBranch[]
  commits: GitCommit[]
  selectedBranch: string
  activeTab: MainTab
  diffMode: DiffMode
  diffCommitOid: string | null
  diff: GitDiff
  commitMessage: string
  busy: string | null
  progress: { method: string; percent: number; total: number } | null
  toast: ToastMessage | null
  progressBound: boolean

  bindProgress: () => void
  notify: (type: ToastMessage['type'], message: string) => void
  clearToast: () => void
  addRecent: (path: string) => void
  removeRecent: (path: string) => void
  goHome: () => void
  openRepository: (path: string) => Promise<boolean>
  refresh: () => Promise<void>
  loadDiff: (mode: DiffMode, oid?: string | null) => Promise<void>
  setActiveTab: (tab: MainTab) => void
  setCommitMessage: (message: string) => void

  stage: (paths?: string[]) => Promise<void>
  unstage: (paths?: string[]) => Promise<void>
  discard: (paths?: string[]) => Promise<void>
  commit: () => Promise<boolean>
  checkoutBranch: (name: string) => Promise<void>
  createBranch: (name: string, checkout: boolean) => Promise<boolean>
  deleteBranch: (name: string) => Promise<boolean>
  addRemote: (name: string, url: string) => Promise<boolean>
  clone: (opts: {
    url: string
    localPath: string
    branch?: string
    username?: string
    password?: string
  }) => Promise<boolean>
  fetch: () => Promise<void>
  pull: () => Promise<void>
  push: () => Promise<void>
}

let toastSeq = 0

export const useAppStore = create<AppState>((set, get) => {
  const run = async <T>(
    busyLabel: string,
    method: string,
    args: Record<string, unknown> = {}
  ): Promise<T | null> => {
    set({ busy: busyLabel, progress: null })
    try {
      const data = await git<T>(method, args)
      return data
    } catch (error) {
      get().notify('error', error instanceof Error ? error.message : String(error))
      return null
    } finally {
      set({ busy: null, progress: null })
    }
  }

  return {
    view: 'home',
    recent: loadRecent(),
    repo: null,
    config: { userName: '', userEmail: '' },
    status: emptyStatus,
    branches: [],
    commits: [],
    selectedBranch: '',
    activeTab: 'changes',
    diffMode: 'unstaged',
    diffCommitOid: null,
    diff: emptyDiff,
    commitMessage: '',
    busy: null,
    progress: null,
    toast: null,
    progressBound: false,

    bindProgress: () => {
      if (get().progressBound) return
      set({ progressBound: true })
      window.api.onGitProgress(({ method, progress }) => {
        set({ progress: { method, percent: progress.percent, total: progress.total } })
      })
    },

    notify: (type, message) => {
      set({ toast: { id: ++toastSeq, type, message } })
    },

    clearToast: () => set({ toast: null }),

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
        diff: emptyDiff,
        commitMessage: '',
        activeTab: 'changes',
        diffMode: 'unstaged',
        diffCommitOid: null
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
      const [status, branches, commits, config, diff, info] = await Promise.all([
        git<GitStatus>('getStatus', { repoId }),
        git<GitBranch[]>('listBranches', { repoId }),
        git<GitCommit[]>('listCommits', { repoId, branchName: '', limit: 100, skip: 0 }).catch(
          () => [] as GitCommit[]
        ),
        git<GitConfig>('getConfig', { repoId }),
        git<GitDiff>('getDiff', { repoId, mode, oid: oid || '' }).catch(() => emptyDiff),
        git<GitRepositoryInfo>('getRepositoryInfo', { repoId })
      ])
      set({
        status,
        branches,
        commits,
        config,
        diff,
        repo: info,
        selectedBranch: status.headBranch || info.headBranch || ''
      })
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
          paths.length ? `Staged ${paths.length} file(s)` : 'Staged all changes'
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
          paths.length ? `Unstaged ${paths.length} file(s)` : 'Unstaged all changes'
        )
      }
    },

    discard: async (paths = []) => {
      const repo = get().repo
      if (!repo) return
      const result = await run('discard', 'discardChanges', { repoId: repo.repoId, paths })
      if (result) {
        await get().refresh()
        get().notify('success', 'Discarded working tree changes')
      }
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
      get().notify('success', 'Commit created')
      return true
    },

    checkoutBranch: async (name) => {
      const repo = get().repo
      if (!repo || name === get().selectedBranch) return
      const result = await run('checkout', 'checkoutBranch', { repoId: repo.repoId, name })
      if (result) {
        await get().refresh()
        get().notify('success', `Switched to ${name}`)
      }
    },

    createBranch: async (name, checkout) => {
      const repo = get().repo
      if (!repo) return false
      const result = await run('create branch', 'createBranch', {
        repoId: repo.repoId,
        name,
        checkout
      })
      if (!result) return false
      await get().refresh()
      get().notify('success', `Created branch ${name}`)
      return true
    },

    deleteBranch: async (name) => {
      const repo = get().repo
      if (!repo) return false
      const result = await run('delete branch', 'deleteBranch', { repoId: repo.repoId, name })
      if (!result) return false
      await get().refresh()
      get().notify('success', `Deleted branch ${name}`)
      return true
    },

    addRemote: async (name, url) => {
      const repo = get().repo
      if (!repo) return false
      const result = await run('add remote', 'addRemote', { repoId: repo.repoId, name, url })
      if (!result) return false
      await get().refresh()
      get().notify('success', `Added remote ${name}`)
      return true
    },

    clone: async ({ url, localPath, branch, username, password }) => {
      const result = await run<GitRepositoryInfo>('cloning', 'clone', {
        url,
        localPath,
        branch: branch || '',
        username: username || '',
        password: password || ''
      })
      if (!result) return false
      get().notify('success', 'Repository cloned')
      return get().openRepository(result.path)
    },

    fetch: async () => {
      const repo = get().repo
      if (!repo) return
      const result = await run('fetching', 'fetch', { repoId: repo.repoId })
      if (result) {
        await get().refresh()
        get().notify('success', 'Fetched from remote')
      }
    },

    pull: async () => {
      const repo = get().repo
      if (!repo) return
      const result = await run<{ status: string }>('pulling', 'pull', { repoId: repo.repoId })
      if (result) {
        await get().refresh()
        get().notify('success', `Pull complete (${result.status})`)
      }
    },

    push: async () => {
      const repo = get().repo
      if (!repo) return
      const result = await run('pushing', 'push', { repoId: repo.repoId })
      if (result) {
        await get().refresh()
        get().notify('success', 'Pushed to remote')
      }
    }
  }
})
