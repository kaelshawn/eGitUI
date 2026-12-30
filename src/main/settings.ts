import { app } from 'electron'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'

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

export const MERGE_TOOL_PRESETS: MergeToolPreset[] = [
  {
    id: 'beyond-compare',
    label: 'Beyond Compare',
    description: '四向合并，支持自动保存 %merged',
    executable: 'C:\\Program Files\\Beyond Compare 4\\BComp.exe',
    args: '"%local" "%remote" "/base=%base" "/out=%merged"',
    outputFile: 'merged',
    detectPaths: [
      'C:\\Program Files\\Beyond Compare 4\\BComp.exe',
      'C:\\Program Files (x86)\\Beyond Compare 4\\BComp.exe',
      'C:\\Program Files\\Beyond Compare 3\\BComp.exe'
    ],
    detectNames: ['BComp.exe']
  },
  {
    id: 'p4merge',
    label: 'P4Merge',
    description: 'Perforce 可视化三向合并工具',
    executable: 'C:\\Program Files\\Perforce\\p4merge.exe',
    args: '"%base" "%local" "%remote" "%merged"',
    outputFile: 'merged',
    detectPaths: [
      'C:\\Program Files\\Perforce\\p4merge.exe',
      'C:\\Program Files (x86)\\Perforce\\p4merge.exe'
    ],
    detectNames: ['p4merge.exe']
  },
  {
    id: 'winmerge',
    label: 'WinMerge',
    description: '双栏对比，结果保存到 %merged',
    executable: 'C:\\Program Files\\WinMerge\\WinMergeU.exe',
    args: '/e /u /wl /dl Ours /dr Theirs "%local" "%remote" /o "%merged"',
    outputFile: 'merged',
    detectPaths: [
      'C:\\Program Files\\WinMerge\\WinMergeU.exe',
      'C:\\Program Files (x86)\\WinMerge\\WinMergeU.exe'
    ],
    detectNames: ['WinMergeU.exe']
  },
  {
    id: 'kdiff3',
    label: 'KDiff3',
    description: '经典三向合并工具',
    executable: 'C:\\Program Files\\KDiff3\\kdiff3.exe',
    args: '"%base" "%local" "%remote" -o "%merged"',
    outputFile: 'merged',
    detectPaths: [
      'C:\\Program Files\\KDiff3\\kdiff3.exe',
      'C:\\Program Files (x86)\\KDiff3\\kdiff3.exe'
    ],
    detectNames: ['kdiff3.exe']
  },
  {
    id: 'vscode',
    label: 'VS Code',
    description: '使用 --wait --diff 打开双栏对比，保存当前文件即完成',
    executable: 'code',
    args: '--wait --diff "%local" "%remote"',
    outputFile: 'local',
    detectPaths: [],
    detectNames: ['code.cmd', 'code.exe']
  },
  {
    id: 'custom',
    label: '自定义工具',
    description: '自行指定可执行文件和参数模板',
    executable: '',
    args: '"%local" "%remote" "%base" "%merged"',
    outputFile: 'merged',
    detectPaths: [],
    detectNames: []
  }
]

export function getPreset(id: MergeToolId): MergeToolPreset {
  return MERGE_TOOL_PRESETS.find((preset) => preset.id === id) ?? MERGE_TOOL_PRESETS[0]
}

function settingsPath(): string {
  return join(app.getPath('userData'), 'settings.json')
}

export function defaultSettings(): AppSettings {
  const preset = getPreset('beyond-compare')
  return {
    mergeTool: 'beyond-compare',
    executable: preset.executable,
    args: preset.args,
    autoLaunch: false,
    proxy: { mode: 'auto', url: '' }
  }
}

export function getSettings(): AppSettings {
  const defaults = defaultSettings()
  try {
    const file = settingsPath()
    if (!existsSync(file)) return defaults
    const parsed = JSON.parse(readFileSync(file, 'utf-8')) as Partial<AppSettings>
    const id = MERGE_TOOL_PRESETS.some((preset) => preset.id === parsed.mergeTool)
      ? (parsed.mergeTool as MergeToolId)
      : defaults.mergeTool
    const rawProxy = parsed.proxy as Partial<ProxySettings> | undefined
    const mode: ProxyMode =
      rawProxy?.mode === 'none' || rawProxy?.mode === 'specified' || rawProxy?.mode === 'auto'
        ? rawProxy.mode
        : defaults.proxy.mode
    return {
      mergeTool: id,
      executable: typeof parsed.executable === 'string' ? parsed.executable : defaults.executable,
      args: typeof parsed.args === 'string' ? parsed.args : defaults.args,
      autoLaunch: typeof parsed.autoLaunch === 'boolean' ? parsed.autoLaunch : defaults.autoLaunch,
      proxy: {
        mode,
        url: typeof rawProxy?.url === 'string' ? rawProxy.url : defaults.proxy.url
      }
    }
  } catch {
    return defaults
  }
}

export function saveSettings(input: Partial<AppSettings>): AppSettings {
  const current = getSettings()
  const id =
    input.mergeTool && MERGE_TOOL_PRESETS.some((preset) => preset.id === input.mergeTool)
      ? input.mergeTool
      : current.mergeTool
  const rawProxy = input.proxy
  const proxy: ProxySettings = {
    mode:
      rawProxy?.mode === 'none' || rawProxy?.mode === 'specified' || rawProxy?.mode === 'auto'
        ? rawProxy.mode
        : current.proxy.mode,
    url: typeof rawProxy?.url === 'string' ? rawProxy.url.trim() : current.proxy.url
  }
  const next: AppSettings = {
    mergeTool: id,
    executable: typeof input.executable === 'string' ? input.executable : current.executable,
    args: typeof input.args === 'string' ? input.args : current.args,
    autoLaunch: typeof input.autoLaunch === 'boolean' ? input.autoLaunch : current.autoLaunch,
    proxy
  }
  const file = settingsPath()
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify(next, null, 2), 'utf-8')
  return next
}

function findInPath(names: string[]): string {
  const pathEnv = process.env.PATH || ''
  const separator = process.platform === 'win32' ? ';' : ':'
  for (const dir of pathEnv.split(separator)) {
    if (!dir) continue
    for (const name of names) {
      const candidate = join(dir, name)
      if (existsSync(candidate)) return candidate
    }
  }
  return ''
}

export function detectMergeTool(id: MergeToolId): { found: boolean; path: string } {
  const preset = getPreset(id)
  for (const candidate of preset.detectPaths) {
    if (existsSync(candidate)) return { found: true, path: candidate }
  }
  const inPath = findInPath(preset.detectNames)
  if (inPath) return { found: true, path: inPath }
  return { found: false, path: '' }
}
