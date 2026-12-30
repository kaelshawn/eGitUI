import type { JSX } from 'react'
import { useState } from 'react'
import { Button, Modal } from 'rsuite'
import { useAppStore } from '../stores/appStore'
import type { MergeToolId, ProxyMode } from '../../../preload/index.d'
import { useT } from '../i18n'
import { IconCheck, IconClose, IconSettings } from './Icons'

const PROXY_PRESETS = [
  { label: 'Clash / Clash Verge', url: 'http://127.0.0.1:7890' },
  { label: 'V2RayN HTTP', url: 'http://127.0.0.1:10809' },
  { label: 'SOCKS5', url: 'socks5://127.0.0.1:1080' }
]

function SettingsDialog({
  initialTab,
  onClose
}: {
  initialTab: 'merge' | 'proxy'
  onClose: () => void
}): JSX.Element {
  const settings = useAppStore((s) => s.settings)
  const presets = useAppStore((s) => s.presets)
  const saveSettings = useAppStore((s) => s.saveSettings)
  const t = useT()

  const [tab, setTab] = useState<'merge' | 'proxy'>(initialTab)
  const [toolId, setToolId] = useState<MergeToolId>(settings?.mergeTool || 'beyond-compare')
  const [executable, setExecutable] = useState(settings?.executable || '')
  const [args, setArgs] = useState(settings?.args || '')
  const [autoLaunch, setAutoLaunch] = useState(settings?.autoLaunch || false)
  const [detected, setDetected] = useState<{ found: boolean; path: string } | null>(null)
  const [proxyMode, setProxyMode] = useState<ProxyMode>(settings?.proxy?.mode || 'auto')
  const [proxyUrl, setProxyUrl] = useState(settings?.proxy?.url || '')
  const [saving, setSaving] = useState(false)

  const proxyInvalid =
    proxyMode === 'specified' &&
    !/^(https?|socks5):\/\/[^/\s]+$/i.test(proxyUrl.trim())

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
      title: t('settings.selectExecutable'),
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
    if (proxyInvalid) return
    setSaving(true)
    const ok = await saveSettings({
      mergeTool: toolId,
      executable,
      args,
      autoLaunch,
      proxy: { mode: proxyMode, url: proxyUrl.trim() }
    })
    setSaving(false)
    if (ok) onClose()
  }

  return (
    <Modal open onClose={onClose} size="md">
      <Modal.Header>
        <Modal.Title>
          <span className="inline-flex items-center gap-2">
            <IconSettings size={16} /> {t('settings.title')}
          </span>
        </Modal.Title>
      </Modal.Header>
      <Modal.Body>
        <div className="flex items-center gap-1 mb-4 border-b border-slate-700/70">
          {[
            { id: 'proxy' as const, label: t('settings.proxyTab') },
            { id: 'merge' as const, label: t('settings.mergeToolTab') }
          ].map((item) => (
            <button
              key={item.id}
              className={`main-tab !h-9 ${tab === item.id ? 'active' : ''}`}
              onClick={() => setTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>

        {tab === 'proxy' ? (
          <div className="space-y-4">
            <div className="text-xs text-slate-400 leading-relaxed">{t('settings.proxyHint')}</div>

            <div className="space-y-2">
              {[
                { id: 'auto' as const, title: t('settings.autoMode'), desc: t('settings.autoDesc') },
                {
                  id: 'specified' as const,
                  title: t('settings.specifiedMode'),
                  desc: t('settings.specifiedDesc')
                },
                { id: 'none' as const, title: t('settings.noneMode'), desc: t('settings.noneDesc') }
              ].map((option) => (
                <label
                  key={option.id}
                  className={`flex items-start gap-2.5 rounded-lg border px-3 py-2.5 cursor-pointer transition-colors ${
                    proxyMode === option.id
                      ? 'border-blue-500/60 bg-blue-500/10'
                      : 'border-slate-800 bg-[var(--surface)] hover:border-slate-700'
                  }`}
                >
                  <input
                    type="radio"
                    name="proxy-mode"
                    checked={proxyMode === option.id}
                    onChange={() => setProxyMode(option.id)}
                    className="mt-0.5 accent-blue-500"
                  />
                  <span>
                    <span className="block text-xs font-semibold text-slate-100">
                      {option.title}
                    </span>
                    <span className="block text-[11px] text-slate-500 mt-0.5">{option.desc}</span>
                  </span>
                </label>
              ))}
            </div>

            {proxyMode === 'specified' && (
              <div className="space-y-2.5 pt-1">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    {t('settings.proxyAddress')}
                  </label>
                  <input
                    className="w-full bg-[var(--bg)] border border-slate-700 rounded-md px-2.5 py-1.5 text-xs mono text-slate-200 focus:outline-none focus:border-blue-500"
                    value={proxyUrl}
                    onChange={(e) => setProxyUrl(e.target.value)}
                    placeholder="http://127.0.0.1:7890 or socks5://127.0.0.1:1080"
                  />
                  {proxyInvalid && (
                    <div className="mt-1.5 text-[11px] text-red-400">{t('settings.proxyInvalid')}</div>
                  )}
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[10px] text-slate-500">{t('settings.commonPorts')}</span>
                  {PROXY_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      className="text-[10px] px-2 py-1 rounded border border-slate-700 bg-slate-800/60 text-slate-300 hover:border-blue-500/60 hover:text-blue-300"
                      onClick={() => setProxyUrl(preset.url)}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
                <div className="text-[10px] text-slate-500 leading-relaxed">
                  {t('settings.authHint')}{' '}
                  <code className="text-blue-300">http://user:pass@host:port</code>{' '}
                  {t('settings.authHintTail')}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-5">
            <div>
              <div className="text-xs font-semibold text-slate-300 mb-2">
                {t('settings.selectTool')}
              </div>
              <div className="grid grid-cols-2 gap-2">
                {presets.map((preset) => (
                  <button
                    key={preset.id}
                    className={`text-left rounded-lg border px-3 py-2.5 transition-colors ${
                      toolId === preset.id
                        ? 'border-blue-500/60 bg-blue-500/10'
                        : 'border-slate-800 bg-[var(--surface)] hover:border-slate-700'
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
                  {t('settings.executable')}
                </label>
                <div className="flex gap-2">
                  <input
                    className="flex-1 bg-[var(--bg)] border border-slate-700 rounded-md px-2.5 py-1.5 text-xs mono text-slate-200 focus:outline-none focus:border-blue-500"
                    value={executable}
                    onChange={(e) => setExecutable(e.target.value)}
                    placeholder="C:\\Program Files\\Beyond Compare 4\\BComp.exe"
                  />
                  <Button size="xs" onClick={() => void browseExecutable()}>
                    {t('common.browse')}
                  </Button>
                  <Button size="xs" appearance="ghost" onClick={() => void detect()}>
                    {t('settings.detect')}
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
                        <IconCheck size={11} /> {t('settings.detected', { path: detected.path })}
                      </>
                    ) : (
                      <>
                        <IconClose size={11} /> {t('settings.notDetected')}
                      </>
                    )}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  {t('settings.argsTemplate')}
                </label>
                <input
                  className="w-full bg-[var(--bg)] border border-slate-700 rounded-md px-2.5 py-1.5 text-xs mono text-slate-200 focus:outline-none focus:border-blue-500"
                  value={args}
                  onChange={(e) => setArgs(e.target.value)}
                  placeholder='"%local" "%remote" "%base" "%merged"'
                />
                <div className="mt-1.5 text-[10px] text-slate-500 leading-relaxed">
                  {t('settings.argsHint')}
                  <code className="text-blue-300">%local</code> {t('settings.argsLocal')}、
                  <code className="text-blue-300">%remote</code> {t('settings.argsRemote')}、
                  <code className="text-blue-300">%base</code> {t('settings.argsBase')}、
                  <code className="text-blue-300">%merged</code> {t('settings.argsMerged')}
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={autoLaunch}
                  onChange={(e) => setAutoLaunch(e.target.checked)}
                  className="accent-blue-500"
                />
                {t('settings.autoLaunch')}
              </label>
            </div>
          </div>
        )}
      </Modal.Body>
      <Modal.Footer>
        <Button
          appearance="primary"
          loading={saving}
          disabled={proxyInvalid}
          onClick={() => void submit()}
        >
          {t('settings.save')}
        </Button>
        <Button appearance="subtle" onClick={onClose}>
          {t('common.cancel')}
        </Button>
      </Modal.Footer>
    </Modal>
  )
}

export default function SettingsModal({
  open,
  onClose,
  initialTab = 'proxy'
}: {
  open: boolean
  onClose: () => void
  initialTab?: 'merge' | 'proxy'
}): JSX.Element {
  if (!open) return <></>
  return <SettingsDialog initialTab={initialTab} onClose={onClose} />
}
