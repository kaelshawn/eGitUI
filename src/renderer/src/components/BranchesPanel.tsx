import type { JSX } from 'react'
import { useState } from 'react'
import { Button, Input } from 'rsuite'
import { useAppStore } from '../stores/appStore'
import { useT } from '../i18n'
import type { CheckoutAnalysis, GitConflictFile, MergeAnalysis } from '../../../preload/index.d'
import { IconBranch, IconCheck, IconFile, IconMerge, IconSettings, IconTrash } from './Icons'

type WorkflowTab = 'checkout' | 'merge' | 'conflicts' | 'stashes'

interface BranchesPanelProps {
  onRequestCheckout: (target: string) => void
  onOpenSettings: () => void
}

function statusChip(status: string): string {
  if (status === 'added' || status.includes('untracked')) return 'added'
  if (status === 'deleted') return 'deleted'
  if (status === 'renamed') return 'renamed'
  if (status === 'conflicted') return 'conflicted'
  return 'modified'
}

function statusLetter(status: string): string {
  if (status === 'added' || status.includes('untracked')) return 'A'
  if (status === 'deleted') return 'D'
  if (status === 'renamed') return 'R'
  if (status === 'conflicted') return '!'
  return 'M'
}

function formatTime(seconds: number): string {
  if (!seconds) return ''
  return new Date(seconds * 1000).toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  })
}

export default function BranchesPanel({
  onRequestCheckout,
  onOpenSettings
}: BranchesPanelProps): JSX.Element {
  const branches = useAppStore((s) => s.branches)
  const status = useAppStore((s) => s.status)
  const busy = useAppStore((s) => s.busy)
  const stashes = useAppStore((s) => s.stashes)
  const conflicts = useAppStore((s) => s.conflicts)
  const settings = useAppStore((s) => s.settings)
  const presets = useAppStore((s) => s.presets)
  const analyzeCheckout = useAppStore((s) => s.analyzeCheckout)
  const analyzeMerge = useAppStore((s) => s.analyzeMerge)
  const mergeBranch = useAppStore((s) => s.mergeBranch)
  const resolveConflict = useAppStore((s) => s.resolveConflict)
  const resolveConflictWithContent = useAppStore((s) => s.resolveConflictWithContent)
  const continueMerge = useAppStore((s) => s.continueMerge)
  const abortMerge = useAppStore((s) => s.abortMerge)
  const launchMergeTool = useAppStore((s) => s.launchMergeTool)
  const stashSave = useAppStore((s) => s.stashSave)
  const stashApply = useAppStore((s) => s.stashApply)
  const stashDrop = useAppStore((s) => s.stashDrop)
  const t = useT()

  const [workflowTab, setWorkflowTab] = useState<WorkflowTab>('checkout')
  const [checkoutTarget, setCheckoutTarget] = useState('')
  const [checkoutAnalysis, setCheckoutAnalysis] = useState<CheckoutAnalysis | null>(null)
  const [mergeSource, setMergeSource] = useState('')
  const [mergeAnalysis, setMergeAnalysis] = useState<MergeAnalysis | null>(null)
  const [mergeMessage, setMergeMessage] = useState('')
  const [stashMessage, setStashMessage] = useState('')
  const [editingPath, setEditingPath] = useState<string | null>(null)
  const [editContent, setEditContent] = useState('')
  const [toolBusy, setToolBusy] = useState(false)

  const currentBranch = status.headBranch || ''
  const localBranches = branches.filter((b) => !b.isRemote)
  const remoteBranches = branches.filter((b) => b.isRemote)
  const checkoutCandidates = [...localBranches, ...remoteBranches].filter(
    (b) => b.name !== currentBranch
  )
  const mergeCandidates = [...localBranches, ...remoteBranches].filter(
    (b) => b.name !== currentBranch
  )
  const conflictList = conflicts.files || []
  const toolLabel =
    presets.find((preset) => preset.id === settings?.mergeTool)?.label ||
    t('branches.externalMergeTool')

  const runCheckoutAnalysis = async (): Promise<void> => {
    const target = checkoutTarget || checkoutCandidates[0]?.name || ''
    if (!target) return
    setCheckoutTarget(target)
    const result = await analyzeCheckout(target)
    setCheckoutAnalysis(result)
  }

  const runMergeAnalysis = async (): Promise<void> => {
    const source = mergeSource || mergeCandidates[0]?.name || ''
    if (!source) return
    setMergeSource(source)
    const result = await analyzeMerge(source)
    setMergeAnalysis(result)
  }

  const doMerge = async (): Promise<void> => {
    const source = mergeSource || mergeCandidates[0]?.name || ''
    if (!source) return
    const result = await mergeBranch(source, mergeMessage)
    if (result?.status === 'conflicts' && settings?.autoLaunch) {
      await useAppStore.getState().loadConflicts()
      const first = useAppStore.getState().conflicts.files[0]
      if (first) {
        await openExternalTool(first)
      }
    }
    if (result?.status === 'conflicts') setWorkflowTab('conflicts')
  }

  const openExternalTool = async (file: GitConflictFile): Promise<void> => {
    setToolBusy(true)
    const result = await launchMergeTool({
      path: file.path,
      base: file.base,
      ours: file.ours,
      theirs: file.theirs,
      binary: file.binary
    })
    if (result) {
      await resolveConflictWithContent(file.path, result.content)
    }
    setToolBusy(false)
  }

  const startEditing = (file: GitConflictFile): void => {
    setEditingPath(file.path)
    setEditContent(file.ours)
  }

  const saveEdit = async (): Promise<void> => {
    if (!editingPath) return
    const ok = await resolveConflictWithContent(editingPath, editContent)
    if (ok) {
      setEditingPath(null)
      setEditContent('')
    }
  }

  const saveStash = async (): Promise<void> => {
    const ok = await stashSave(stashMessage.trim())
    if (ok) setStashMessage('')
  }

  const tabs: { id: WorkflowTab; label: string; count?: number }[] = [
    { id: 'checkout', label: t('branches.checkoutTab') },
    { id: 'merge', label: t('branches.mergeTab') },
    { id: 'conflicts', label: t('branches.conflictsTab'), count: conflictList.length || undefined },
    { id: 'stashes', label: t('branches.stashesTab'), count: stashes.length || undefined }
  ]

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex items-center gap-2 px-5 py-3 border-b border-slate-800 bg-[var(--surface)] shrink-0">
        <IconBranch size={15} className="text-blue-400" />
        <span className="text-xs font-semibold text-slate-200">{t('branches.workflow')}</span>
        <span className="text-[11px] text-slate-500">
          {t('branches.current', { branch: currentBranch || 'detached' })}
        </span>
        <button className="toolbar-btn ml-auto !h-7" onClick={onOpenSettings}>
          <IconSettings size={13} /> {t('branches.mergeToolSettings')}
        </button>
      </div>

      <div className="flex items-center gap-1 px-5 pt-2 border-b border-slate-800 shrink-0">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            className={`main-tab !h-9 ${workflowTab === tab.id ? 'active' : ''}`}
            onClick={() => setWorkflowTab(tab.id)}
          >
            {tab.label}
            {tab.count ? <span className="tab-count">{tab.count}</span> : null}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto p-5">
        {conflicts.inMerge && workflowTab !== 'conflicts' && (
          <div className="mb-4 rounded-lg border border-amber-500/35 bg-amber-500/10 px-4 py-2.5 flex items-center gap-3 text-xs text-amber-200">
            <span className="flex-1">
              {t('branches.inMergeBanner', { count: conflictList.length })}
            </span>
            <button className="toolbar-btn !h-7" onClick={() => setWorkflowTab('conflicts')}>
              {t('branches.goResolve')}
            </button>
          </div>
        )}

        {workflowTab === 'checkout' && (
          <div className="max-w-3xl space-y-5">
            <div className="rounded-xl border border-slate-800 bg-[var(--surface)] p-4 space-y-3">
              <div className="text-xs font-semibold text-slate-200">{t('branches.checkoutTitle')}</div>
              <div className="flex items-center gap-2">
                <select
                  className="flex-1 bg-[var(--bg)] border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-blue-500"
                  value={checkoutTarget || checkoutCandidates[0]?.name || ''}
                  onChange={(e) => {
                    setCheckoutTarget(e.target.value)
                    setCheckoutAnalysis(null)
                  }}
                >
                  {checkoutCandidates.length === 0 && (
                    <option value="">{t('branches.noCheckoutCandidates')}</option>
                  )}
                  {localBranches
                    .filter((b) => b.name !== currentBranch)
                    .map((b) => (
                      <option key={b.name} value={b.name}>
                        {b.name} ({t('common.local')})
                      </option>
                    ))}
                  {remoteBranches.length > 0 && (
                    <optgroup label={t('common.remote')}>
                      {remoteBranches.map((b) => (
                        <option key={b.name} value={b.name}>
                          {b.name}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
                <Button size="xs" appearance="ghost" onClick={() => void runCheckoutAnalysis()}>
                  {t('branches.analyzeChanges')}
                </Button>
                <Button
                  size="xs"
                  appearance="primary"
                  onClick={() =>
                    onRequestCheckout(checkoutTarget || checkoutCandidates[0]?.name || '')
                  }
                  disabled={!checkoutTarget && !checkoutCandidates[0]}
                >
                  {t('branches.checkoutBtn')}
                </Button>
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed">{t('branches.checkoutHint')}</p>
            </div>

            {checkoutAnalysis && (
              <div className="rounded-xl border border-slate-800 bg-[var(--surface)] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-200">
                    {t('branches.checkoutAnalysis', { target: checkoutAnalysis.targetBranch })}
                  </span>
                  <span
                    className={`text-[10px] px-2 py-0.5 rounded-full ${
                      checkoutAnalysis.canSwitch
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : 'bg-amber-500/15 text-amber-300'
                    }`}
                  >
                    {checkoutAnalysis.canSwitch
                      ? t('branches.canSwitch')
                      : t('branches.needHandle')}
                  </span>
                </div>
                <div className="flex flex-wrap gap-3 text-[11px] text-slate-400">
                  <span>{t('branches.ahead', { count: checkoutAnalysis.ahead })}</span>
                  <span>{t('branches.behind', { count: checkoutAnalysis.behind })}</span>
                  <span>{t('branches.changedFiles', { count: checkoutAnalysis.files.length })}</span>
                  {checkoutAnalysis.needStash && (
                    <span className="text-amber-300">{t('branches.suggestStash')}</span>
                  )}
                </div>
                {checkoutAnalysis.files.length > 0 && (
                  <div className="rounded-lg border border-slate-800 bg-[var(--bg)] max-h-60 overflow-y-auto">
                    {checkoutAnalysis.files.map((file) => (
                      <div
                        key={file.path}
                        className="flex items-center gap-2 px-3 py-1.5 text-xs border-b border-slate-800/60 last:border-0"
                      >
                        <span className={`status-chip ${statusChip(file.status)}`}>
                          {statusLetter(file.status)}
                        </span>
                        <span className="mono truncate flex-1 text-slate-200">{file.path}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {workflowTab === 'merge' && (
          <div className="max-w-3xl space-y-5">
            <div className="rounded-xl border border-slate-800 bg-[var(--surface)] p-4 space-y-3">
              <div className="text-xs font-semibold text-slate-200">{t('branches.mergeTitle')}</div>
              <div className="flex items-center gap-2">
                <select
                  className="flex-1 bg-[var(--bg)] border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-blue-500"
                  value={mergeSource || mergeCandidates[0]?.name || ''}
                  onChange={(e) => {
                    setMergeSource(e.target.value)
                    setMergeAnalysis(null)
                  }}
                >
                  {mergeCandidates.length === 0 && (
                    <option value="">{t('branches.noMergeCandidates')}</option>
                  )}
                  {localBranches
                    .filter((b) => b.name !== currentBranch)
                    .map((b) => (
                      <option key={b.name} value={b.name}>
                        {b.name} ({t('common.local')})
                      </option>
                    ))}
                  {remoteBranches.length > 0 && (
                    <optgroup label={t('common.remote')}>
                      {remoteBranches.map((b) => (
                        <option key={b.name} value={b.name}>
                          {b.name}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
                <Button size="xs" appearance="ghost" onClick={() => void runMergeAnalysis()}>
                  {t('branches.analyzeMerge')}
                </Button>
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  {t('branches.mergeMessageLabel')}
                </label>
                <Input
                  size="xs"
                  placeholder={t('branches.mergeMessagePlaceholder', {
                    source: mergeSource || mergeCandidates[0]?.name || 'branch',
                    current: currentBranch
                  })}
                  value={mergeMessage}
                  onChange={(v) => setMergeMessage(v as string)}
                />
              </div>
              <Button
                size="xs"
                appearance="primary"
                loading={Boolean(busy)}
                onClick={() => void doMerge()}
                disabled={!mergeSource && !mergeCandidates[0]}
              >
                <span className="inline-flex items-center gap-1.5">
                  <IconMerge size={13} /> {t('branches.startMerge')}
                </span>
              </Button>
            </div>

            {mergeAnalysis && (
              <div className="rounded-xl border border-slate-800 bg-[var(--surface)] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-200">
                    {t('branches.mergeAnalysis', {
                      source: mergeAnalysis.source,
                      current: currentBranch
                    })}
                  </span>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-300 mono">
                    {mergeAnalysis.status}
                  </span>
                </div>
                <div className="flex flex-wrap gap-3 text-[11px] text-slate-400">
                  <span>{t('branches.ahead', { count: mergeAnalysis.ahead })}</span>
                  <span>{t('branches.behind', { count: mergeAnalysis.behind })}</span>
                  <span>{t('branches.diffFiles', { count: mergeAnalysis.files.length })}</span>
                </div>
                {mergeAnalysis.files.length > 0 && (
                  <div className="rounded-lg border border-slate-800 bg-[var(--bg)] max-h-60 overflow-y-auto">
                    {mergeAnalysis.files.map((file) => (
                      <div
                        key={file.path}
                        className="flex items-center gap-2 px-3 py-1.5 text-xs border-b border-slate-800/60 last:border-0"
                      >
                        <span className={`status-chip ${statusChip(file.status)}`}>
                          {statusLetter(file.status)}
                        </span>
                        <span className="mono truncate flex-1 text-slate-200">{file.path}</span>
                        <span className="text-[10px] text-emerald-400">+{file.additions}</span>
                        <span className="text-[10px] text-red-400">-{file.deletions}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {workflowTab === 'conflicts' && (
          <div className="space-y-4">
            {!conflicts.inMerge && conflictList.length === 0 ? (
              <div className="rounded-xl border border-slate-800 bg-[var(--surface)] p-8 text-center text-xs text-slate-500">
                {t('branches.noConflicts')}
              </div>
            ) : (
              <>
                <div className="flex items-center gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
                  <span className="flex-1">
                    {t('branches.conflictsBanner', { count: conflictList.length })}{' '}
                    <strong>{toolLabel}</strong> {t('branches.conflictsBannerTail')}
                  </span>
                  <button className="toolbar-btn !h-7" onClick={onOpenSettings}>
                    <IconSettings size={12} /> {t('branches.configureTool')}
                  </button>
                </div>

                {conflictList.map((file) => (
                  <div
                    key={file.path}
                    className="rounded-xl border border-slate-800 bg-[var(--surface)] p-4 space-y-3"
                  >
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="status-chip conflicted">!</span>
                      <IconFile size={13} className="text-slate-500" />
                      <span className="text-xs font-semibold mono text-slate-100 flex-1">
                        {file.path}
                      </span>
                      {file.binary && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-700 text-slate-300">
                          {t('branches.binary')}
                        </span>
                      )}
                      {file.truncated && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300">
                          {t('branches.truncated')}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      <Button
                        size="xs"
                        disabled={Boolean(busy)}
                        onClick={() => void resolveConflict(file.path, 'ours')}
                      >
                        {t('branches.ours')}
                      </Button>
                      <Button
                        size="xs"
                        disabled={Boolean(busy)}
                        onClick={() => void resolveConflict(file.path, 'theirs')}
                      >
                        {t('branches.theirs')}
                      </Button>
                      <Button
                        size="xs"
                        appearance="primary"
                        loading={toolBusy}
                        disabled={Boolean(busy) || file.binary}
                        onClick={() => void openExternalTool(file)}
                      >
                        {t('branches.useTool', { tool: toolLabel })}
                      </Button>
                      <Button
                        size="xs"
                        appearance="ghost"
                        disabled={Boolean(busy) || file.binary}
                        onClick={() => startEditing(file)}
                      >
                        {t('branches.manualEdit')}
                      </Button>
                    </div>

                    {editingPath === file.path && (
                      <div className="space-y-2 pt-1">
                        <div className="text-[10px] text-slate-500">{t('branches.editHint')}</div>
                        <textarea
                          className="w-full h-52 bg-[var(--bg)] border border-slate-700 rounded-md p-2.5 text-xs mono text-slate-200 focus:outline-none focus:border-blue-500 resize-y"
                          value={editContent}
                          onChange={(e) => setEditContent(e.target.value)}
                        />
                        <div className="flex gap-2">
                          <Button size="xs" appearance="primary" onClick={() => void saveEdit()}>
                            <span className="inline-flex items-center gap-1">
                              <IconCheck size={12} /> {t('branches.saveResult')}
                            </span>
                          </Button>
                          <Button
                            size="xs"
                            appearance="subtle"
                            onClick={() => {
                              setEditingPath(null)
                              setEditContent('')
                            }}
                          >
                            {t('common.cancel')}
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}

                {conflicts.inMerge && (
                  <div className="rounded-xl border border-slate-800 bg-[var(--surface)] p-4 space-y-3">
                    <div className="text-xs font-semibold text-slate-200">
                      {t('branches.completeMerge')}
                    </div>
                    <Input
                      size="xs"
                      placeholder={t('branches.mergeMessageLabel')}
                      value={mergeMessage}
                      onChange={(v) => setMergeMessage(v as string)}
                    />
                    <div className="flex gap-2">
                      <Button
                        size="xs"
                        appearance="primary"
                        loading={Boolean(busy)}
                        disabled={conflictList.length > 0}
                        onClick={() => void continueMerge(mergeMessage)}
                      >
                        {t('branches.commitMerge')}
                      </Button>
                      <Button
                        size="xs"
                        appearance="ghost"
                        loading={Boolean(busy)}
                        onClick={() => void abortMerge()}
                      >
                        {t('branches.abortMerge')}
                      </Button>
                    </div>
                    {conflictList.length > 0 && (
                      <div className="text-[11px] text-amber-300/80">
                        {t('branches.waitResolve', { count: conflictList.length })}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {workflowTab === 'stashes' && (
          <div className="max-w-3xl space-y-4">
            <div className="rounded-xl border border-slate-800 bg-[var(--surface)] p-4 space-y-3">
              <div className="text-xs font-semibold text-slate-200">{t('branches.stashTitle')}</div>
              <div className="flex gap-2">
                <Input
                  size="xs"
                  placeholder={t('branches.stashPlaceholder')}
                  value={stashMessage}
                  onChange={(v) => setStashMessage(v as string)}
                  onPressEnter={() => void saveStash()}
                />
                <Button
                  size="xs"
                  appearance="primary"
                  loading={Boolean(busy)}
                  disabled={status.staged + status.unstaged === 0}
                  onClick={() => void saveStash()}
                >
                  {t('branches.stashBtn')}
                </Button>
              </div>
              <div className="text-[11px] text-slate-500">
                {status.staged + status.unstaged === 0
                  ? t('branches.stashClean')
                  : t('branches.stashDetected', {
                      count: status.staged + status.unstaged
                    })}
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-[var(--surface)] p-4 space-y-3">
              <div className="text-xs font-semibold text-slate-200">
                {t('branches.stashList', { count: stashes.length })}
              </div>
              {stashes.length === 0 ? (
                <div className="text-[11px] text-slate-500 py-4 text-center">
                  {t('branches.noStashes')}
                </div>
              ) : (
                stashes.map((entry) => (
                  <div
                    key={`${entry.index}-${entry.oid}`}
                    className="flex items-center gap-3 rounded-lg border border-slate-800 bg-[var(--bg)] px-3 py-2.5"
                  >
                    <span className="text-[10px] mono px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-300">
                      #{entry.index}
                    </span>
                    <div className="flex-1 min-w-0">
                      <div className="text-xs text-slate-200 truncate" title={entry.message}>
                        {entry.message}
                      </div>
                      <div className="text-[10px] mono text-slate-500">
                        {entry.oid.slice(0, 8)} · {formatTime(entry.time)}
                      </div>
                    </div>
                    <Button
                      size="xs"
                      appearance="ghost"
                      loading={Boolean(busy)}
                      onClick={() => void stashApply(entry.index, false)}
                    >
                      {t('common.apply')}
                    </Button>
                    <Button
                      size="xs"
                      appearance="ghost"
                      loading={Boolean(busy)}
                      onClick={() => void stashApply(entry.index, true)}
                    >
                      {t('common.pop')}
                    </Button>
                    <button
                      className="p-1.5 rounded text-slate-500 hover:text-red-400 hover:bg-red-500/10"
                      title={t('branches.deleteStash')}
                      onClick={() => void stashDrop(entry.index)}
                    >
                      <IconTrash size={13} />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
