import { app } from 'electron'
import { spawn } from 'child_process'
import { createHash } from 'crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { basename, dirname, join } from 'path'
import { AppSettings, getPreset } from './settings'

export interface ConflictPayload {
  path: string
  base: string
  ours: string
  theirs: string
  binary?: boolean
}

export interface MergeToolResult {
  content: string
  outputFile: string
  toolPath: string
}

function splitArgs(template: string): string[] {
  const parts: string[] = []
  let current = ''
  let inQuotes = false
  for (let i = 0; i < template.length; i++) {
    const char = template[i]
    if (char === '\\' && template[i + 1] === '"') {
      current += '"'
      i++
    } else if (char === '"') {
      inQuotes = !inQuotes
    } else if (!inQuotes && /\s/.test(char)) {
      if (current) {
        parts.push(current)
        current = ''
      }
    } else {
      current += char
    }
  }
  if (current) parts.push(current)
  return parts
}

function normalizeExecutable(executable: string): string {
  if (!executable) return ''
  if (/\.cmd$/i.test(executable) && basename(executable).toLowerCase() === 'code.cmd') {
    const sibling = join(dirname(dirname(executable)), 'Code.exe')
    if (existsSync(sibling)) return sibling
  }
  return executable
}

export async function launchMergeTool(
  settings: AppSettings,
  conflict: ConflictPayload
): Promise<MergeToolResult> {
  const preset = getPreset(settings.mergeTool)
  const executable = normalizeExecutable(settings.executable.trim() || preset.executable)
  if (!executable) {
    throw new Error('未配置合并工具可执行文件，请先在设置中选择或指定工具路径')
  }
  if (!existsSync(executable)) {
    throw new Error(`找不到合并工具可执行文件：${executable}`)
  }

  const key = createHash('sha1').update(conflict.path || 'conflict').digest('hex').slice(0, 12)
  const dir = join(app.getPath('temp'), `egitui-merge-${key}`)
  mkdirSync(dir, { recursive: true })

  const paths = {
    base: join(dir, 'base'),
    local: join(dir, 'local'),
    remote: join(dir, 'remote'),
    merged: join(dir, 'merged')
  }
  writeFileSync(paths.base, conflict.base || '', 'utf-8')
  writeFileSync(paths.local, conflict.ours || '', 'utf-8')
  writeFileSync(paths.remote, conflict.theirs || '', 'utf-8')
  writeFileSync(paths.merged, conflict.ours || '', 'utf-8')

  const args = splitArgs(settings.args || preset.args).map((part) =>
    part
      .replace(/%base/g, paths.base)
      .replace(/%local/g, paths.local)
      .replace(/%remote/g, paths.remote)
      .replace(/%merged/g, paths.merged)
  )

  try {
    await new Promise<void>((resolve, reject) => {
      const child = spawn(executable, args, { windowsHide: true, shell: false })
      child.on('error', (error) => reject(error))
      child.on('close', () => resolve())
    })
    const outputPath = paths[preset.outputFile]
    const content = existsSync(outputPath) ? readFileSync(outputPath, 'utf-8') : conflict.ours || ''
    return { content, outputFile: preset.outputFile, toolPath: executable }
  } finally {
    try {
      rmSync(dir, { recursive: true, force: true })
    } catch {
      // Ignore temp cleanup failures.
    }
  }
}
