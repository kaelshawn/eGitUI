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
  received?: number
  message?: string
}

export interface GitGraphCommit extends GitCommit {
  isMerge: boolean
  isOnHead: boolean
  refs: string[]
}

export interface GitCommitGraph {
  headOid: string
  commits: GitGraphCommit[]
}

export interface GitDiffSummaryFile {
  path: string
  status: string
  binary: boolean
  additions: number
  deletions: number
}

export interface CheckoutAnalysis {
  currentBranch: string
  targetBranch: string
  targetIsRemote: boolean
  ahead: number
  behind: number
  needStash: boolean
  canSwitch: boolean
  inMerge: boolean
  hasConflicts: boolean
  files: GitStatusFile[]
  blockingFiles: string[]
}

export interface MergeAnalysis {
  status: 'up-to-date' | 'fast-forward' | 'normal' | 'not-mergeable'
  source: string
  target: string
  baseOid: string
  ahead: number
  behind: number
  files: GitDiffSummaryFile[]
}

export interface GitConflictFile {
  path: string
  base: string
  ours: string
  theirs: string
  baseOid: string
  oursOid: string
  theirsOid: string
  binary: boolean
  truncated: boolean
}

export interface GitConflicts {
  inMerge: boolean
  files: GitConflictFile[]
}

export interface GitStash {
  index: number
  message: string
  oid: string
  time: number
  files?: GitStatusFile[]
}

export type MergeToolId =
  | 'beyond-compare'
  | 'p4merge'
  | 'winmerge'
  | 'kdiff3'
  | 'vscode'
  | 'custom'

export interface MergeToolPreset {
  id: MergeToolId
  label: string
  description: string
  executable: string
  args: string
  outputFile: 'merged' | 'local'
  detectPaths: string[]
  detectNames: string[]
}

export type ProxyMode = 'auto' | 'none' | 'specified'

export interface ProxySettings {
  mode: ProxyMode
  url: string
}

export interface AppSettings {
  mergeTool: MergeToolId
  executable: string
  args: string
  autoLaunch: boolean
  proxy: ProxySettings
}

export interface MergeToolResult {
  content: string
  outputFile: string
  toolPath: string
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
      selectFile: (opts?: {
        title?: string
        defaultPath?: string
      }) => Promise<{ canceled: boolean; path?: string; error?: string }>
      getSettings: () => Promise<{ settings: AppSettings; presets: MergeToolPreset[] }>
      saveSettings: (patch: Partial<AppSettings>) => Promise<{
        ok: boolean
        settings?: AppSettings
        error?: string
      }>
      detectMergeTool: (id: MergeToolId) => Promise<{ found: boolean; path: string }>
      launchMergeTool: (conflict: {
        path: string
        base: string
        ours: string
        theirs: string
        binary?: boolean
      }) => Promise<{ ok: boolean; data?: MergeToolResult; error?: string }>
      git: <T = unknown>(
        method: string,
        args?: Record<string, unknown>
      ) => Promise<{
        ok: boolean
        data?: T
        error?: string
      }>
      windowControls: {
        minimize: () => Promise<void>
        toggleMaximize: () => Promise<boolean>
        close: () => Promise<void>
        isMaximized: () => Promise<boolean>
        onMaximizedChange: (callback: (maximized: boolean) => void) => () => void
      }
      onGitProgress: (
        callback: (payload: {
          operationId?: number
          method: string
          done?: boolean
          progress: { percent: number; total: number; received: number; message: string }
        }) => void
      ) => () => void
    }
  }
}
