import type { JSX } from 'react'
import { useState } from 'react'
import { Button, Modal } from 'rsuite'
import type { CheckoutAnalysis } from '../../../preload/index.d'
import { IconBranch, IconFile } from './Icons'

type Strategy = 'stash' | 'keep' | 'discard'

interface CheckoutModalProps {
  open: boolean
  analysis: CheckoutAnalysis | null
  busy: boolean
  onClose: () => void
  onConfirm: (strategy: Strategy, autoApply: boolean) => void
}

function statusClass(status: string): string {
  if (status.includes('untracked') || status === 'added') return 'added'
  if (status.includes('conflict') || status === 'conflicted') return 'conflicted'
  if (status.includes('deleted')) return 'deleted'
  if (status.includes('renamed')) return 'renamed'
  return 'modified'
}

function statusLetter(status: string): string {
  if (status.includes('conflict') || status === 'conflicted') return '!'
  if (status.includes('untracked') || status === 'added') return 'A'
  if (status.includes('deleted')) return 'D'
  if (status.includes('renamed')) return 'R'
  return 'M'
}

export default function CheckoutModal({
  open,
  analysis,
  busy,
  onClose,
  onConfirm
}: CheckoutModalProps): JSX.Element {
  const [strategy, setStrategy] = useState<Strategy>('stash')
  const [autoApply, setAutoApply] = useState(false)

  const files = analysis?.files || []
  const blocked = Boolean(analysis && (analysis.blockingFiles.length > 0 || analysis.inMerge))

  return (
    <Modal open={open} onClose={onClose} size="sm">
      <Modal.Header>
        <Modal.Title>
          <span className="inline-flex items-center gap-2">
            <IconBranch size={15} /> 切换分支前的本地修改
          </span>
        </Modal.Title>
      </Modal.Header>
      <Modal.Body>
        {analysis && (
          <div className="space-y-4">
            <div className="rounded-lg border border-slate-700/60 bg-[#161d26] px-3 py-2.5 text-xs flex flex-wrap items-center gap-2">
              <span className="text-slate-400">从</span>
              <span className="font-semibold text-slate-100">{analysis.currentBranch}</span>
              <span className="text-blue-400">→</span>
              <span className="font-semibold text-blue-300">{analysis.targetBranch}</span>
              {analysis.ahead > 0 && (
                <span className="text-[10px] mono text-emerald-400">领先 {analysis.ahead}</span>
              )}
              {analysis.behind > 0 && (
                <span className="text-[10px] mono text-amber-400">落后 {analysis.behind}</span>
              )}
              {analysis.targetIsRemote && (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-700/70 text-slate-300">
                  远程分支
                </span>
              )}
            </div>

            {analysis.inMerge && (
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                当前存在进行中的合并，请先完成或中止合并后再切换分支。
              </div>
            )}

            <div>
              <div className="text-xs font-semibold text-slate-300 mb-2">
                改动文件 ({files.length})
              </div>
              <div className="max-h-52 overflow-y-auto rounded-lg border border-slate-800 bg-[#0d1117]">
                {files.length === 0 ? (
                  <div className="px-3 py-4 text-[11px] text-slate-500 text-center">
                    工作区干净，没有需要处理的本地修改
                  </div>
                ) : (
                  files.map((file) => (
                    <div
                      key={file.path}
                      className="flex items-center gap-2 px-3 py-1.5 text-xs border-b border-slate-800/60 last:border-0"
                    >
                      <span className={`status-chip ${statusClass(file.status)}`}>
                        {statusLetter(file.status)}
                      </span>
                      <IconFile size={12} className="text-slate-500 shrink-0" />
                      <span className="mono truncate flex-1 text-slate-200">{file.path}</span>
                      <span className="text-[10px] text-slate-500">
                        {file.staged ? '已暂存' : file.untracked ? '未跟踪' : '未暂存'}
                      </span>
                    </div>
                  ))
                )}
              </div>
              {blocked && analysis.blockingFiles.length > 0 && (
                <div className="mt-3">
                  <div className="text-[11px] text-amber-300/90 mb-1.5">
                    有 {analysis.blockingFiles.length} 个文件会与切换冲突（可能是被忽略或未跟踪的文件与目标分支路径重叠）：
                  </div>
                  <div className="max-h-32 overflow-y-auto rounded-lg border border-amber-500/25 bg-amber-500/5">
                    {analysis.blockingFiles.map((path) => (
                      <div
                        key={path}
                        className="flex items-center gap-2 px-3 py-1.5 text-xs border-b border-amber-500/10 last:border-0"
                      >
                        <span className="status-chip conflicted">!</span>
                        <IconFile size={12} className="text-amber-400/70 shrink-0" />
                        <span className="mono truncate flex-1 text-slate-200">{path}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-300">处理方式</div>
              {[
                {
                  id: 'stash' as const,
                  title: '暂存本地修改并切换（推荐）',
                  desc: '将改动保存到 Stash，之后可在 Stash 列表中随时应用或弹出'
                },
                {
                  id: 'keep' as const,
                  title: '保留修改直接切换',
                  desc: '不创建 Stash，若文件冲突则切换会被 libgit2 拒绝'
                },
                {
                  id: 'discard' as const,
                  title: '丢弃本地修改并切换',
                  desc: '强制覆盖冲突路径，重置工作区与未跟踪文件，此操作不可撤销'
                }
              ].map((option) => (
                <label
                  key={option.id}
                  className={`flex items-start gap-2.5 rounded-lg border px-3 py-2.5 cursor-pointer transition-colors ${
                    strategy === option.id
                      ? 'border-blue-500/60 bg-blue-500/10'
                      : 'border-slate-800 bg-[#11161d] hover:border-slate-700'
                  }`}
                >
                  <input
                    type="radio"
                    name="checkout-strategy"
                    checked={strategy === option.id}
                    onChange={() => setStrategy(option.id)}
                    className="mt-0.5 accent-blue-500"
                  />
                  <div>
                    <div className="text-xs font-semibold text-slate-100">{option.title}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">{option.desc}</div>
                  </div>
                </label>
              ))}
              {strategy === 'stash' && (
                <label className="flex items-center gap-2 text-[11px] text-slate-400 pl-6 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoApply}
                    onChange={(e) => setAutoApply(e.target.checked)}
                    className="accent-blue-500"
                  />
                  切换完成后自动应用该 Stash（有冲突时会提示）
                </label>
              )}
            </div>
          </div>
        )}
      </Modal.Body>
      <Modal.Footer>
        <Button
          appearance="primary"
          loading={busy}
          disabled={!analysis || analysis.inMerge}
          onClick={() => onConfirm(strategy, autoApply)}
        >
          确认切换
        </Button>
        <Button appearance="subtle" onClick={onClose} disabled={busy}>
          取消
        </Button>
      </Modal.Footer>
    </Modal>
  )
}
