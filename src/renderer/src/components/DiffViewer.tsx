import type { JSX } from 'react'
import { useState } from 'react'
import { useAppStore, type DiffMode } from '../stores/appStore'
import { IconDiff, IconFile } from './Icons'

interface Props {
  /** External diff override (e.g. for a selected commit) */
  files?: import('../../../preload/index.d').GitDiffFile[]
  commitOid?: string | null
}

export default function DiffViewer({ files, commitOid }: Props): JSX.Element {
  const storeDiff = useAppStore((s) => s.diff)
  const diffMode = useAppStore((s) => s.diffMode)
  const loadDiff = useAppStore((s) => s.loadDiff)
  const busy = useAppStore((s) => s.busy)
  const diffFiles = files ?? storeDiff.files
  const [selected, setSelected] = useState<string | null>(null)

  const activeFile = diffFiles.find((f) => f.path === selected) ?? diffFiles[0]

  const modes: { key: DiffMode; label: string }[] = [
    { key: 'unstaged', label: 'Working tree' },
    { key: 'staged', label: 'Staged' },
    { key: 'commit', label: 'Last commit' }
  ]

  return (
    <div className="flex flex-col flex-1 min-h-0">
      {!files && (
        <div className="flex items-center gap-2 px-4 py-2.5 border-b border-slate-800 bg-[#11161d] shrink-0">
          <IconDiff size={14} className="text-slate-500" />
          <div className="flex gap-1">
            {modes.map((m) => (
              <button
                key={m.key}
                className={`px-3 py-1 rounded-md text-xs font-medium transition ${
                  diffMode === m.key
                    ? 'bg-blue-500/15 text-blue-400 border border-blue-500/30'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
                onClick={() => void loadDiff(m.key, m.key === 'commit' ? null : null)}
              >
                {m.label}
              </button>
            ))}
          </div>
          <span className="ml-auto text-[11px] text-slate-500">
            {diffFiles.length} file{diffFiles.length === 1 ? '' : 's'} changed
          </span>
        </div>
      )}

      {files && commitOid && (
        <div className="px-4 py-2 border-b border-slate-800 text-[11px] text-slate-400 mono">
          Commit {commitOid.slice(0, 8)} · {diffFiles.length} file(s)
        </div>
      )}

      {diffFiles.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-2 text-slate-500">
          <IconDiff size={28} />
          <span className="text-xs">
            {busy === 'diff' ? 'Computing diff...' : 'No differences in this view'}
          </span>
        </div>
      ) : (
        <div className="flex flex-1 min-h-0">
          <div className="w-64 shrink-0 border-r border-slate-800 overflow-y-auto bg-[#11161d] py-2">
            {diffFiles.map((file) => (
              <div
                key={file.path}
                className={`file-row ${activeFile?.path === file.path ? 'selected' : ''}`}
                onClick={() => setSelected(file.path)}
                title={file.path}
              >
                <IconFile size={13} className="text-slate-500 shrink-0" />
                <span className="flex-1 truncate mono text-[11px]">{file.path}</span>
                <span className="text-[10px] mono shrink-0">
                  {file.additions > 0 && (
                    <span className="text-emerald-400">+{file.additions}</span>
                  )}
                  {file.deletions > 0 && (
                    <span className="text-red-400 ml-1">-{file.deletions}</span>
                  )}
                </span>
              </div>
            ))}
          </div>

          <div className="flex-1 overflow-auto diff-container">
            {activeFile && (
              <>
                <div className="sticky top-0 z-10 px-4 py-2 bg-[#161d26] border-b border-slate-800 flex items-center gap-2 text-xs">
                  <span className={`status-chip ${activeFile.status}`} title={activeFile.status}>
                    {activeFile.status[0]?.toUpperCase()}
                  </span>
                  <span className="mono font-semibold truncate">{activeFile.path}</span>
                  {activeFile.binary && (
                    <span className="text-[10px] text-slate-500 ml-2">binary file</span>
                  )}
                </div>
                {activeFile.binary ? (
                  <div className="p-6 text-xs text-slate-500">
                    Binary content cannot be displayed as text.
                  </div>
                ) : activeFile.hunks.length === 0 ? (
                  <div className="p-6 text-xs text-slate-500">
                    No textual hunks available for this file.
                  </div>
                ) : (
                  activeFile.hunks.map((hunk, hi) => (
                    <div key={hi}>
                      <div className="diff-hunk-header">{hunk.header}</div>
                      {hunk.lines.map((line, li) => (
                        <div
                          key={li}
                          className={`diff-line ${
                            line.type === '+' ? 'add' : line.type === '-' ? 'del' : 'context'
                          }`}
                        >
                          <span className="ln">{line.oldLine > 0 ? line.oldLine : ''}</span>
                          <span className="ln">{line.newLine > 0 ? line.newLine : ''}</span>
                          <span className="marker">{line.type}</span>
                          <span className="content">{line.content}</span>
                        </div>
                      ))}
                    </div>
                  ))
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
