import type { JSX } from 'react'
import { Input } from 'rsuite'
import { useAppStore } from '../stores/appStore'
import { useT } from '../i18n'
import type { GitStatusFile } from '../../../preload/index.d'
import { IconCheck, IconCommit, IconFile, IconStage, IconUnstage } from './Icons'

const statusLetter: Record<string, string> = {
  added: 'A',
  modified: 'M',
  deleted: 'D',
  renamed: 'R',
  untracked: 'U',
  conflicted: '!',
  typechange: 'T'
}

export default function ChangesPanel(): JSX.Element {
  const status = useAppStore((s) => s.status)
  const config = useAppStore((s) => s.config)
  const commitMessage = useAppStore((s) => s.commitMessage)
  const setCommitMessage = useAppStore((s) => s.setCommitMessage)
  const busy = useAppStore((s) => s.busy)
  const stage = useAppStore((s) => s.stage)
  const unstage = useAppStore((s) => s.unstage)
  const discard = useAppStore((s) => s.discard)
  const commit = useAppStore((s) => s.commit)
  const loadDiff = useAppStore((s) => s.loadDiff)
  const repo = useAppStore((s) => s.repo)
  const t = useT()

  const staged = status.files.filter((f) => f.staged)
  const unstaged = status.files.filter((f) => f.unstaged)

  const renderFile = (file: GitStatusFile, isStaged: boolean): JSX.Element => (
    <div
      key={`${isStaged ? 's' : 'w'}:${file.path}`}
      className="file-row group"
      onClick={() => void loadDiff(isStaged ? 'staged' : 'unstaged', null)}
      title={t('changes.viewDiff', { path: file.path })}
    >
      <span className={`status-chip ${file.status}`}>{statusLetter[file.status] || 'M'}</span>
      <IconFile size={13} className="text-slate-500 shrink-0" />
      <span className="mono text-[11px] flex-1 truncate">{file.path}</span>
      <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition">
        <button
          className="p-1 rounded text-slate-400 hover:text-emerald-400 hover:bg-emerald-500/10"
          title={isStaged ? t('changes.unstageFile') : t('changes.stageFile')}
          onClick={(e) => {
            e.stopPropagation()
            void (isStaged ? unstage([file.path]) : stage([file.path]))
          }}
        >
          {isStaged ? <IconUnstage size={13} /> : <IconStage size={13} />}
        </button>
        {!isStaged && (
          <button
            className="p-1 rounded text-slate-400 hover:text-red-400 hover:bg-red-500/10"
            title={t('changes.discard')}
            onClick={(e) => {
              e.stopPropagation()
              void discard([file.path])
            }}
          >
            <IconCheck size={12} className="rotate-45" />
          </button>
        )}
      </div>
    </div>
  )

  return (
    <div className="flex flex-1 min-h-0">
      <div className="flex-1 flex flex-col min-w-0">
        <div className="flex-1 overflow-y-auto">
          {/* Staged */}
          <div className="px-4 pt-4 pb-2 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-slate-200">{t('changes.staged')}</span>
              <span className="tab-count">{staged.length}</span>
            </div>
            {staged.length > 0 && (
              <button
                className="text-[11px] text-slate-400 hover:text-blue-400"
                onClick={() => void unstage()}
              >
                {t('changes.unstageAll')}
              </button>
            )}
          </div>
          <div className="px-2 pb-2">
            {staged.length === 0 ? (
              <div className="text-[11px] text-slate-600 px-3 py-2">{t('changes.nothingStaged')}</div>
            ) : (
              staged.map((f) => renderFile(f, true))
            )}
          </div>

          {/* Unstaged */}
          <div className="px-4 pt-3 pb-2 flex items-center justify-between border-t border-slate-800/70">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-slate-200">{t('changes.unstaged')}</span>
              <span className="tab-count">{unstaged.length}</span>
            </div>
            {unstaged.length > 0 && (
              <button
                className="text-[11px] text-slate-400 hover:text-blue-400"
                onClick={() => void stage()}
              >
                {t('changes.stageAll')}
              </button>
            )}
          </div>
          <div className="px-2 pb-4">
            {unstaged.length === 0 ? (
              <div className="text-[11px] text-slate-600 px-3 py-2">{t('changes.clean')}</div>
            ) : (
              unstaged.map((f) => renderFile(f, false))
            )}
          </div>
        </div>

        {/* Commit box */}
        <div className="border-t border-slate-800 bg-[var(--surface)] p-4 shrink-0">
          <div className="flex items-center gap-2 mb-2">
            <span className="text-xs font-semibold text-slate-200">{t('changes.commitMessage')}</span>
            <span className="text-[11px] text-slate-500 ml-auto">
              {config.userName || t('changes.userNameMissing')} &lt;
              {config.userEmail || t('changes.userEmailMissing')}&gt;
            </span>
          </div>
          <Input
            as="textarea"
            rows={2}
            placeholder={t('changes.placeholder')}
            value={commitMessage}
            onChange={(v) => setCommitMessage(v as string)}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && commitMessage.trim()) {
                void commit()
              }
            }}
          />
          <div className="flex items-center justify-between mt-2.5">
            <span className="text-[11px] text-slate-500">
              {t('changes.ctrlEnter', { branch: repo?.headBranch || t('changes.detached') })}
            </span>
            <button
              className={`toolbar-btn primary ${!commitMessage.trim() || staged.length === 0 ? 'opacity-50' : ''}`}
              disabled={!commitMessage.trim() || staged.length === 0 || Boolean(busy)}
              onClick={() => void commit()}
            >
              <IconCommit size={14} /> {t('changes.commit')} {staged.length > 0 ? `(${staged.length})` : ''}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
