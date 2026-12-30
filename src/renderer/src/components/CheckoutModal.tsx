import type { JSX } from 'react'
import { useState } from 'react'
import { Button, Modal } from 'rsuite'
import type { CheckoutAnalysis } from '../../../preload/index.d'
import { useT } from '../i18n'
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
  const t = useT()

  const files = analysis?.files || []
  const blocked = Boolean(analysis && (analysis.blockingFiles.length > 0 || analysis.inMerge))

  return (
    <Modal open={open} onClose={onClose} size="sm">
      <Modal.Header>
        <Modal.Title>
          <span className="inline-flex items-center gap-2">
            <IconBranch size={15} /> {t('checkout.title')}
          </span>
        </Modal.Title>
      </Modal.Header>
      <Modal.Body>
        {analysis && (
          <div className="space-y-4">
            <div className="rounded-lg border border-slate-700/60 bg-[var(--surface-2)] px-3 py-2.5 text-xs flex flex-wrap items-center gap-2">
              <span className="text-slate-400">{t('checkout.from')}</span>
              <span className="font-semibold text-slate-100">{analysis.currentBranch}</span>
              <span className="text-blue-400">→</span>
              <span className="font-semibold text-blue-300">{analysis.targetBranch}</span>
              {analysis.ahead > 0 && (
                <span className="text-[10px] mono text-emerald-400">
                  {t('checkout.ahead', { count: analysis.ahead })}
                </span>
              )}
              {analysis.behind > 0 && (
                <span className="text-[10px] mono text-amber-400">
                  {t('checkout.behind', { count: analysis.behind })}
                </span>
              )}
              {analysis.targetIsRemote && (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-700/70 text-slate-300">
                  {t('checkout.remoteBranch')}
                </span>
              )}
            </div>

            {analysis.inMerge && (
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                {t('checkout.inMerge')}
              </div>
            )}

            <div>
              <div className="text-xs font-semibold text-slate-300 mb-2">
                {t('checkout.changedFiles', { count: files.length })}
              </div>
              <div className="max-h-52 overflow-y-auto rounded-lg border border-slate-800 bg-[var(--bg)]">
                {files.length === 0 ? (
                  <div className="px-3 py-4 text-[11px] text-slate-500 text-center">
                    {t('checkout.clean')}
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
                        {file.staged
                          ? t('checkout.staged')
                          : file.untracked
                            ? t('checkout.untracked')
                            : t('checkout.unstaged')}
                      </span>
                    </div>
                  ))
                )}
              </div>
              {blocked && analysis.blockingFiles.length > 0 && (
                <div className="mt-3">
                  <div className="text-[11px] text-amber-300/90 mb-1.5">
                    {t('checkout.blockingHint', { count: analysis.blockingFiles.length })}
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
              <div className="text-xs font-semibold text-slate-300">{t('checkout.strategy')}</div>
              {[
                {
                  id: 'stash' as const,
                  title: t('checkout.stashTitle'),
                  desc: t('checkout.stashDesc')
                },
                {
                  id: 'keep' as const,
                  title: t('checkout.keepTitle'),
                  desc: t('checkout.keepDesc')
                },
                {
                  id: 'discard' as const,
                  title: t('checkout.discardTitle'),
                  desc: t('checkout.discardDesc')
                }
              ].map((option) => (
                <label
                  key={option.id}
                  className={`flex items-start gap-2.5 rounded-lg border px-3 py-2.5 cursor-pointer transition-colors ${
                    strategy === option.id
                      ? 'border-blue-500/60 bg-blue-500/10'
                      : 'border-slate-800 bg-[var(--surface)] hover:border-slate-700'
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
                  {t('checkout.autoApply')}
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
          {t('checkout.confirm')}
        </Button>
        <Button appearance="subtle" onClick={onClose} disabled={busy}>
          {t('common.cancel')}
        </Button>
      </Modal.Footer>
    </Modal>
  )
}
