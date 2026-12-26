import type { JSX } from 'react'
import { useState } from 'react'
import { git, relativeTime, shortHash } from '../lib/git'
import { useAppStore } from '../stores/appStore'
import type { GitDiff } from '../../../preload/index.d'
import DiffViewer from './DiffViewer'
import { IconHistory } from './Icons'

export default function HistoryPanel(): JSX.Element {
  const commits = useAppStore((s) => s.commits)
  const repo = useAppStore((s) => s.repo)
  const branches = useAppStore((s) => s.branches)
  const selectedBranch = useAppStore((s) => s.selectedBranch)
  const [branchFilter, setBranchFilter] = useState('')
  const [selectedOid, setSelectedOid] = useState<string | null>(null)
  const [commitDiff, setCommitDiff] = useState<GitDiff>({ mode: 'commit', files: [] })
  const [loading, setLoading] = useState(false)

  const loadCommits = async (branch: string): Promise<void> => {
    if (!repo) return
    const data = await git<typeof commits>('listCommits', {
      repoId: repo.repoId,
      branchName: branch,
      limit: 100,
      skip: 0
    })
    useAppStore.setState({ commits: data })
  }

  const selectCommit = async (oid: string): Promise<void> => {
    setSelectedOid(oid)
    if (!repo) return
    setLoading(true)
    try {
      const diff = await git<GitDiff>('getDiff', { repoId: repo.repoId, mode: 'commit', oid })
      setCommitDiff(diff)
    } finally {
      setLoading(false)
    }
  }

  const localBranches = branches.filter((b) => !b.isRemote)

  return (
    <div className="flex flex-1 min-h-0">
      <div className="w-[46%] min-w-[320px] border-r border-slate-800 flex flex-col">
        <div className="flex items-center gap-2 px-4 py-2.5 border-b border-slate-800 bg-[#11161d] shrink-0">
          <IconHistory size={14} className="text-slate-500" />
          <select
            value={branchFilter}
            onChange={(e) => {
              setBranchFilter(e.target.value)
              setSelectedOid(null)
              setCommitDiff({ mode: 'commit', files: [] })
              void loadCommits(e.target.value)
            }}
            className="bg-slate-800 border border-slate-700 text-xs rounded-md px-2 py-1 text-slate-200 outline-none focus:border-blue-500"
          >
            <option value="">HEAD ({selectedBranch || 'current'})</option>
            {localBranches.map((b) => (
              <option key={b.name} value={b.name}>
                {b.name}
              </option>
            ))}
          </select>
          <span className="ml-auto text-[11px] text-slate-500">{commits.length} commits</span>
        </div>

        <div className="flex-1 overflow-y-auto py-2">
          {commits.length === 0 ? (
            <div className="text-xs text-slate-500 text-center py-10">No commits yet</div>
          ) : (
            commits.map((c) => (
              <div
                key={c.oid}
                className={`commit-row ${selectedOid === c.oid ? 'selected' : ''}`}
                onClick={() => void selectCommit(c.oid)}
              >
                <span className="commit-dot" />
                <div className="min-w-0 flex-1">
                  <div className="text-[12px] font-medium text-slate-100 truncate">
                    {c.summary || c.message.split('\n')[0]}
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-slate-500 mt-1">
                    <span>{c.author?.name}</span>
                    <span>·</span>
                    <span>{relativeTime(c.author?.time || c.time)}</span>
                    <span className="mono text-blue-400/80 ml-auto">{shortHash(c.oid)}</span>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      <div className="flex-1 min-w-0 flex flex-col">
        {selectedOid ? (
          loading ? (
            <div className="flex-1 flex items-center justify-center text-xs text-slate-500">
              Loading commit diff...
            </div>
          ) : (
            <DiffViewer files={commitDiff.files} commitOid={selectedOid} />
          )
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center gap-2 text-slate-600">
            <IconHistory size={30} />
            <span className="text-xs">Select a commit to inspect its changes</span>
          </div>
        )}
      </div>
    </div>
  )
}
