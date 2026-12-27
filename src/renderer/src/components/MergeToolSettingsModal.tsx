import type { JSX } from 'react'
import { useState } from 'react'
import { Button, Modal } from 'rsuite'
import { useAppStore } from '../stores/appStore'
import type { MergeToolId } from '../../../preload/index.d'
import { IconCheck, IconClose } from './Icons'

interface MergeToolSettingsModalProps {
  open: boolean
  onClose: () => void
}

function SettingsDialog({ onClose }: { onClose: () => void }): JSX.Element {
  const settings = useAppStore((s) => s.settings)
  const presets = useAppStore((s) => s.presets)
  const saveSettings = useAppStore((s) => s.saveSettings)

  const [toolId, setToolId] = useState<MergeToolId>(settings?.mergeTool || 'beyond-compare')
  const [executable, setExecutable] = useState(settings?.executable || '')
  const [args, setArgs] = useState(settings?.args || '')
  const [autoLaunch, setAutoLaunch] = useState(settings?.autoLaunch || false)
  const [detected, setDetected] = useState<{ found: boolean; path: string } | null>(null)
  const [saving, setSaving] = useState(false)

  const selectPreset = (id: MergeToolId): void => {
    const preset = presets.find((item) => item.id === id)
    setToolId(id)
    setExecutable(preset?.executable || '')
    setArgs(preset?.args || '')
    setDetected(null)
    void window.api.detectMergeTool(id).then(setDetected).catch(() => undefined)
  }

  const browseExecutable = async (): Promise<void> => {
    const result = await window.api.selectFile({
      title: '选择合并工具可执行文件',
      defaultPath: executable || undefined
    })
    if (!result.canceled && result.path) {
      setExecutable(result.path)
      setDetected({ found: true, path: result.path })
    }
  }

  const detect = async (): Promise<void> => {
    const result = await window.api.detectMergeTool(toolId)
    setDetected(result)
    if (result.found && !executable) setExecutable(result.path)
  }

  const submit = async (): Promise<void> => {
    setSaving(true)
    const ok = await saveSettings({ mergeTool: toolId, executable, args, autoLaunch })
    setSaving(false)
    if (ok) onClose()
  }

  return (
    <Modal open onClose={onClose} size="md">
      <Modal.Header>
        <Modal.Title>冲突解决工具设置</Modal.Title>
      </Modal.Header>
      <Modal.Body>
        <div className="space-y-5">
          <div>
            <div className="text-xs font-semibold text-slate-300 mb-2">选择外部合并工具</div>
            <div className="grid grid-cols-2 gap-2">
              {presets.map((preset) => (
                <button
                  key={preset.id}
                  className={`text-left rounded-lg border px-3 py-2.5 transition-colors ${
                    toolId === preset.id
                      ? 'border-blue-500/60 bg-blue-500/10'
                      : 'border-slate-800 bg-[#11161d] hover:border-slate-700'
                  }`}
                  onClick={() => selectPreset(preset.id)}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-100">{preset.label}</span>
                    {toolId === preset.id && <IconCheck size={13} className="text-blue-400" />}
                  </div>
                  <div className="text-[10px] text-slate-500 mt-1 leading-relaxed">
                    {preset.description}
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                可执行文件
              </label>
              <div className="flex gap-2">
                <input
                  className="flex-1 bg-[#0d1117] border border-slate-700 rounded-md px-2.5 py-1.5 text-xs mono text-slate-200 focus:outline-none focus:border-blue-500"
                  value={executable}
                  onChange={(e) => setExecutable(e.target.value)}
                  placeholder="例如 C:\\Program Files\\Beyond Compare 4\\BComp.exe"
                />
                <Button size="xs" onClick={() => void browseExecutable()}>
                  浏览
                </Button>
                <Button size="xs" appearance="ghost" onClick={() => void detect()}>
                  自动检测
                </Button>
              </div>
              {detected && (
                <div
                  className={`mt-1.5 text-[11px] flex items-center gap-1 ${
                    detected.found ? 'text-emerald-400' : 'text-amber-400'
                  }`}
                >
                  {detected.found ? (
                    <>
                      <IconCheck size={11} /> 已检测到：{detected.path}
                    </>
                  ) : (
                    <>
                      <IconClose size={11} /> 未自动检测到安装路径，可手动浏览选择
                    </>
                  )}
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                启动参数模板
              </label>
              <input
                className="w-full bg-[#0d1117] border border-slate-700 rounded-md px-2.5 py-1.5 text-xs mono text-slate-200 focus:outline-none focus:border-blue-500"
                value={args}
                onChange={(e) => setArgs(e.target.value)}
                placeholder='"%local" "%remote" "%base" "%merged"'
              />
              <div className="mt-1.5 text-[10px] text-slate-500 leading-relaxed">
                可用占位符：<code className="text-blue-300">%local</code>（当前分支）、
                <code className="text-blue-300">%remote</code>（传入分支）、
                <code className="text-blue-300">%base</code>（共同祖先）、
                <code className="text-blue-300">%merged</code>（合并结果输出文件）
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={autoLaunch}
                onChange={(e) => setAutoLaunch(e.target.checked)}
                className="accent-blue-500"
              />
              出现冲突时自动启动外部合并工具
            </label>
          </div>
        </div>
      </Modal.Body>
      <Modal.Footer>
        <Button appearance="primary" loading={saving} onClick={() => void submit()}>
          保存设置
        </Button>
        <Button appearance="subtle" onClick={onClose}>
          取消
        </Button>
      </Modal.Footer>
    </Modal>
  )
}

export default function MergeToolSettingsModal({
  open,
  onClose
}: MergeToolSettingsModalProps): JSX.Element {
  if (!open) return <></>
  return <SettingsDialog onClose={onClose} />
}
