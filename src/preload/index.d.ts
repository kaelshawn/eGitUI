import { ElectronAPI } from '@electron-toolkit/preload'

export interface GitRemote {
  name: string
  url: string
  pushUrl: string
}

export interface GitBranch {
  name: string
  isRemote: boolean
  isHead: boolean
  target: string
  upstream: string
}

export interface GitSignature {
  name: string
  email: string
  time: number
}

export interface GitCommit {
  oid: string
  message: string
  summary: string
  author: GitSignature
  committer: GitSignature
  time: number
  parents: string[]
}

export interface GitStatusFile {
  path: string
  status: string
  staged: boolean
  unstaged: boolean
  untracked: boolean
  flags: number
}

export interface GitStatus {
  headBranch: string
  ahead: number
  behind: number
  files: GitStatusFile[]
  staged: number
  unstaged: number
  untracked: number
}

export interface GitDiffLine {
  type: string
  content: string
  oldLine: number
  newLine: number
}

export interface GitDiffHunk {
  header: string
  oldStart: number
  newStart: number
  lines: GitDiffLine[]
}

export interface GitDiffFile {
  path: string
  oldPath: string
  status: string
  binary: boolean
  additions: number
  deletions: number
  hunks: GitDiffHunk[]
}

export interface GitDiff {
  mode: string
  files: GitDiffFile[]
}

export interface GitRepositoryInfo {
  repoId: number
  path: string
  headBranch: string
  isBare: boolean
  remotes: GitRemote[]
}

export interface GitConfig {
  userName: string
  userEmail: string
}

export interface GitProgress {
  percent: number
  total: number
}

declare global {
  interface Window {
    electron: ElectronAPI
    api: {
      selectDirectory: (opts?: {
        title?: string
        defaultPath?: string
      }) => Promise<{ canceled: boolean; path?: string; hasGit?: boolean; error?: string }>
      checkDirectory: (opts: {
        path: string
      }) => Promise<{ exists: boolean; path?: string; hasGit?: boolean; error?: string }>
      initRepository: (opts: {
        path: string
        bare?: boolean
        createReadme?: boolean
        initialCommitMessage?: string
      }) => Promise<{ success: boolean; path?: string; hasGit?: boolean; error?: string }>
      git: <T = unknown>(
        method: string,
        args?: Record<string, unknown>
      ) => Promise<{
        ok: boolean
        data?: T
        error?: string
      }>
      onGitProgress: (
        callback: (payload: { method: string; progress: GitProgress }) => void
      ) => () => void
    }
  }
}
