import type { JSX } from 'react'
import { useState } from 'react'
import { Button, Input } from 'rsuite'
import { useAppStore } from '../stores/appStore'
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
    presets.find((preset) => preset.id === settings?.mergeTool)?.label || '外部合并工具'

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
    { id: 'checkout', label: '迁出分支' },
    { id: 'merge', label: '合并分支' },
    { id: 'conflicts', label: '冲突解决', count: conflictList.length || undefined },
    { id: 'stashes', label: 'Stash', count: stashes.length || undefined }
  ]

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex items-center gap-2 px-5 py-3 border-b border-slate-800 bg-[#11161d] shrink-0">
        <IconBranch size={15} className="text-blue-400" />
        <span className="text-xs font-semibold text-slate-200">分支工作流</span>
        <span className="text-[11px] text-slate-500">
          当前：<span className="text-blue-300 mono">{currentBranch || 'detached'}</span>
        </span>
        <button className="toolbar-btn ml-auto !h-7" onClick={onOpenSettings}>
          <IconSettings size={13} /> 合并工具设置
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
              存在进行中的合并，尚有 {conflictList.length} 个冲突文件待解决。
            </span>
            <button className="toolbar-btn !h-7" onClick={() => setWorkflowTab('conflicts')}>
              前往处理
            </button>
          </div>
        )}

        {workflowTab === 'checkout' && (
          <div className="max-w-3xl space-y-5">
            <div className="rounded-xl border border-slate-800 bg-[#11161d] p-4 space-y-3">
              <div className="text-xs font-semibold text-slate-200">迁出到分支</div>
              <div className="flex items-center gap-2">
                <select
                  className="flex-1 bg-[#0d1117] border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-blue-500"
                  value={checkoutTarget || checkoutCandidates[0]?.name || ''}
                  onChange={(e) => {
                    setCheckoutTarget(e.target.value)
                    setCheckoutAnalysis(null)
                  }}
                >
                  {checkoutCandidates.length === 0 && <option value="">没有可切换的分支</option>}
                  {localBranches
                    .filter((b) => b.name !== currentBranch)
                    .map((b) => (
                      <option key={b.name} value={b.name}>
                        {b.name} (local)
                      </option>
                    ))}
                  {remoteBranches.length > 0 && (
                    <optgroup label="Remote">
                      {remoteBranches.map((b) => (
                        <option key={b.name} value={b.name}>
                          {b.name}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
                <Button size="xs" appearance="ghost" onClick={() => void runCheckoutAnalysis()}>
                  分析改动
                </Button>
                <Button
                  size="xs"
                  appearance="primary"
                  onClick={() =>
                    onRequestCheckout(checkoutTarget || checkoutCandidates[0]?.name || '')
                  }
                  disabled={!checkoutTarget && !checkoutCandidates[0]}
                >
                  迁出
                </Button>
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                如果工作区存在未提交修改，迁出前会弹出确认界面，列出改动文件并询问是否暂存到
                Stash。
              </p>
            </div>

            {checkoutAnalysis && (
              <div className="rounded-xl border border-slate-800 bg-[#11161d] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-200">
                    迁出分析：{checkoutAnalysis.targetBranch}
                  </span>
                  <span
                    className={`text-[10px] px-2 py-0.5 rounded-full ${
                      checkoutAnalysis.canSwitch
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : 'bg-amber-500/15 text-amber-300'
                    }`}
                  >
                    {checkoutAnalysis.canSwitch ? '可直接切换' : '需先处理本地修改'}
                  </span>
                </div>
                <div className="flex flex-wrap gap-3 text-[11px] text-slate-400">
                  <span>领先 {checkoutAnalysis.ahead} 个提交</span>
                  <span>落后 {checkoutAnalysis.behind} 个提交</span>
                  <span>改动 {checkoutAnalysis.files.length} 个文件</span>
                  {checkoutAnalysis.needStash && (
                    <span className="text-amber-300">建议暂存本地修改</span>
                  )}
                </div>
                {checkoutAnalysis.files.length > 0 && (
                  <div className="rounded-lg border border-slate-800 bg-[#0d1117] max-h-60 overflow-y-auto">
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
            <div className="rounded-xl border border-slate-800 bg-[#11161d] p-4 space-y-3">
              <div className="text-xs font-semibold text-slate-200">将分支合并到当前分支</div>
              <div className="flex items-center gap-2">
                <select
                  className="flex-1 bg-[#0d1117] border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-blue-500"
                  value={mergeSource || mergeCandidates[0]?.name || ''}
                  onChange={(e) => {
                    setMergeSource(e.target.value)
                    setMergeAnalysis(null)
                  }}
                >
                  {mergeCandidates.length === 0 && <option value="">没有可合并的分支</option>}
                  {localBranches
                    .filter((b) => b.name !== currentBranch)
                    .map((b) => (
                      <option key={b.name} value={b.name}>
                        {b.name} (local)
                      </option>
                    ))}
                  {remoteBranches.length > 0 && (
                    <optgroup label="Remote">
                      {remoteBranches.map((b) => (
                        <option key={b.name} value={b.name}>
                          {b.name}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
                <Button size="xs" appearance="ghost" onClick={() => void runMergeAnalysis()}>
                  分析合并
                </Button>
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  合并提交信息（可留空，使用默认信息）
                </label>
                <Input
                  size="xs"
                  placeholder={`Merge ${mergeSource || mergeCandidates[0]?.name || 'branch'} into ${currentBranch}`}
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
                  <IconMerge size={13} /> 开始合并
                </span>
              </Button>
            </div>

            {mergeAnalysis && (
              <div className="rounded-xl border border-slate-800 bg-[#11161d] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-200">
                    合并分析：{mergeAnalysis.source} → {currentBranch}
                  </span>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-300 mono">
                    {mergeAnalysis.status}
                  </span>
                </div>
                <div className="flex flex-wrap gap-3 text-[11px] text-slate-400">
                  <span>领先 {mergeAnalysis.ahead} 个提交</span>
                  <span>落后 {mergeAnalysis.behind} 个提交</span>
                  <span>差异 {mergeAnalysis.files.length} 个文件</span>
                </div>
                {mergeAnalysis.files.length > 0 && (
                  <div className="rounded-lg border border-slate-800 bg-[#0d1117] max-h-60 overflow-y-auto">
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
              <div className="rounded-xl border border-slate-800 bg-[#11161d] p-8 text-center text-xs text-slate-500">
                当前没有进行中的合并或待解决的冲突
              </div>
            ) : (
              <>
                <div className="flex items-center gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
                  <span className="flex-1">
                    尚有 <strong>{conflictList.length}</strong> 个冲突文件待解决。快捷采用一侧，或调用{' '}
                    <strong>{toolLabel}</strong> 进行可视化三方合并。
                  </span>
                  <button className="toolbar-btn !h-7" onClick={onOpenSettings}>
                    <IconSettings size={12} /> 配置工具
                  </button>
                </div>

                {conflictList.map((file) => (
                  <div
                    key={file.path}
                    className="rounded-xl border border-slate-800 bg-[#11161d] p-4 space-y-3"
                  >
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="status-chip conflicted">!</span>
                      <IconFile size={13} className="text-slate-500" />
                      <span className="text-xs font-semibold mono text-slate-100 flex-1">
                        {file.path}
                      </span>
                      {file.binary && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-700 text-slate-300">
                          二进制
                        </span>
                      )}
                      {file.truncated && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300">
                          内容已截断
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      <Button
                        size="xs"
                        disabled={Boolean(busy)}
                        onClick={() => void resolveConflict(file.path, 'ours')}
                      >
                        采用当前分支 (Ours)
                      </Button>
                      <Button
                        size="xs"
                        disabled={Boolean(busy)}
                        onClick={() => void resolveConflict(file.path, 'theirs')}
                      >
                        采用传入分支 (Theirs)
                      </Button>
                      <Button
                        size="xs"
                        appearance="primary"
                        loading={toolBusy}
                        disabled={Boolean(busy) || file.binary}
                        onClick={() => void openExternalTool(file)}
                      >
                        用 {toolLabel} 解决
                      </Button>
                      <Button
                        size="xs"
                        appearance="ghost"
                        disabled={Boolean(busy) || file.binary}
                        onClick={() => startEditing(file)}
                      >
                        手动编辑
                      </Button>
                    </div>

                    {editingPath === file.path && (
                      <div className="space-y-2 pt-1">
                        <div className="text-[10px] text-slate-500">
                          编辑合并后的文件内容（已预填当前分支版本），保存后会写入工作区并暂存。
                        </div>
                        <textarea
                          className="w-full h-52 bg-[#0d1117] border border-slate-700 rounded-md p-2.5 text-xs mono text-slate-200 focus:outline-none focus:border-blue-500 resize-y"
                          value={editContent}
                          onChange={(e) => setEditContent(e.target.value)}
                        />
                        <div className="flex gap-2">
                          <Button size="xs" appearance="primary" onClick={() => void saveEdit()}>
                            <span className="inline-flex items-center gap-1">
                              <IconCheck size={12} /> 保存解决结果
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
                            取消
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}

                {conflicts.inMerge && (
                  <div className="rounded-xl border border-slate-800 bg-[#11161d] p-4 space-y-3">
                    <div className="text-xs font-semibold text-slate-200">完成合并</div>
                    <Input
                      size="xs"
                      placeholder="合并提交信息（可选）"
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
                        提交合并
                      </Button>
                      <Button
                        size="xs"
                        appearance="ghost"
                        loading={Boolean(busy)}
                        onClick={() => void abortMerge()}
                      >
                        中止合并
                      </Button>
                    </div>
                    {conflictList.length > 0 && (
                      <div className="text-[11px] text-amber-300/80">
                        请先解决全部 {conflictList.length} 个冲突文件后再提交。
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
            <div className="rounded-xl border border-slate-800 bg-[#11161d] p-4 space-y-3">
              <div className="text-xs font-semibold text-slate-200">暂存当前本地修改</div>
              <div className="flex gap-2">
                <Input
                  size="xs"
                  placeholder="Stash 说明（可选）"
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
                  暂存
                </Button>
              </div>
              <div className="text-[11px] text-slate-500">
                {status.staged + status.unstaged === 0
                  ? '当前工作区干净，无需暂存'
                  : `检测到 ${status.staged + status.unstaged} 处改动`}
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-[#11161d] p-4 space-y-3">
              <div className="text-xs font-semibold text-slate-200">
                Stash 列表 ({stashes.length})
              </div>
              {stashes.length === 0 ? (
                <div className="text-[11px] text-slate-500 py-4 text-center">暂无暂存记录</div>
              ) : (
                stashes.map((entry) => (
                  <div
                    key={`${entry.index}-${entry.oid}`}
                    className="flex items-center gap-3 rounded-lg border border-slate-800 bg-[#0d1117] px-3 py-2.5"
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
                      Apply
                    </Button>
                    <Button
                      size="xs"
                      appearance="ghost"
                      loading={Boolean(busy)}
                      onClick={() => void stashApply(entry.index, true)}
                    >
                      Pop
                    </Button>
                    <button
                      className="p-1.5 rounded text-slate-500 hover:text-red-400 hover:bg-red-500/10"
                      title="删除该 Stash"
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
