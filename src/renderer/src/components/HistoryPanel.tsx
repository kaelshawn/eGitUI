import type { JSX, MouseEvent } from 'react'
import { useMemo, useState } from 'react'
import { git, relativeTime, shortHash } from '../lib/git'
import { useAppStore } from '../stores/appStore'
import type { GitDiff, GitGraphCommit } from '../../../preload/index.d'
import {
  buildGraphLayout,
  computeBranchColors,
  GRAPH_ROW_HEIGHT,
  laneX,
  rowY
} from '../lib/graph'
import DiffViewer from './DiffViewer'
import { IconBranch, IconHistory, IconMerge } from './Icons'

type Scope = 'all' | 'head'

interface HistoryPanelProps {
  onBranchContextMenu?: (event: MouseEvent, name: string, isRemote: boolean) => void
  onCommitContextMenu?: (event: MouseEvent, oid: string) => void
}

function refStyle(ref: string): string {
  if (ref === 'HEAD') return 'bg-blue-500/20 text-blue-300 border-blue-500/30'
  if (ref.startsWith('tag: ')) return 'bg-amber-500/15 text-amber-300 border-amber-500/30'
  if (ref.includes('/')) return 'bg-purple-500/15 text-purple-300 border-purple-500/30'
  return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
}

function CommitRefs({
  refs,
  onContextMenu
}: {
  refs: string[]
  onContextMenu?: (event: MouseEvent, name: string, isRemote: boolean) => void
}): JSX.Element | null {
  if (!refs.length) return null
  return (
    <span className="flex items-center gap-1 shrink-0">
      {refs.map((ref) => (
        <span
          key={ref}
          className={`text-[10px] px-1.5 py-0.5 rounded border font-medium ${refStyle(ref)}`}
          onContextMenu={(e) => {
            if (!onContextMenu || ref === 'HEAD' || ref.startsWith('tag: ')) return
            onContextMenu(e, ref, ref.includes('/'))
          }}
        >
          {ref}
        </span>
      ))}
    </span>
  )
}

export default function HistoryPanel({
  onBranchContextMenu,
  onCommitContextMenu
}: HistoryPanelProps): JSX.Element {
  const repo = useAppStore((s) => s.repo)
  const graph = useAppStore((s) => s.graph)
  const branches = useAppStore((s) => s.branches)
  const selectedBranch = useAppStore((s) => s.selectedBranch)
  const highlightedBranch = useAppStore((s) => s.highlightedBranch)
  const setHighlightedBranch = useAppStore((s) => s.setHighlightedBranch)
  const loadGraph = useAppStore((s) => s.loadGraph)
  const [scope, setScope] = useState<Scope>('all')
  const [selectedOid, setSelectedOid] = useState<string | null>(null)
  const [commitDiff, setCommitDiff] = useState<GitDiff>({ mode: 'commit', files: [] })
  const [loading, setLoading] = useState(false)

  const visibleCommits = useMemo<GitGraphCommit[]>(
    () => (scope === 'head' ? graph.commits.filter((c) => c.isOnHead) : graph.commits),
    [graph.commits, scope]
  )
  const layout = useMemo(
    () => buildGraphLayout(visibleCommits, graph.headOid),
    [visibleCommits, graph.headOid]
  )
  const colors = useMemo(
    () => computeBranchColors(graph, branches, highlightedBranch),
    [graph, branches, highlightedBranch]
  )
  const mergeCount = useMemo(
    () => visibleCommits.filter((c) => c.isMerge).length,
    [visibleCommits]
  )
  const branchTips = useMemo(() => {
    const tips: { name: string; isOnHead: boolean; color: string; oid: string }[] = []
    for (const commit of graph.commits) {
      for (const ref of commit.refs) {
        if (ref === 'HEAD' || ref.startsWith('tag: ')) continue
        tips.push({
          name: ref,
          isOnHead: commit.isOnHead,
          color: colors.branchColor(ref),
          oid: commit.oid
        })
      }
    }
    return tips
  }, [graph.commits, layout.nodes, colors])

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

  const reload = (): void => {
    setSelectedOid(null)
    setCommitDiff({ mode: 'commit', files: [] })
    void loadGraph()
  }

  const svgHeight = Math.max(visibleCommits.length, 1) * GRAPH_ROW_HEIGHT

  return (
    <div className="flex flex-1 min-h-0">
      <div className="w-[54%] min-w-[380px] border-r border-slate-800 flex flex-col">
        <div className="flex items-center gap-2 px-4 py-2.5 border-b border-slate-800 bg-[#11161d] shrink-0 flex-wrap">
          <IconHistory size={14} className="text-slate-500" />
          <div className="flex rounded-md border border-slate-700 overflow-hidden">
            <button
              className={`px-2.5 py-1 text-[11px] font-medium transition-colors ${
                scope === 'all'
                  ? 'bg-blue-500/20 text-blue-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              onClick={() => setScope('all')}
            >
              全部分支拓扑
            </button>
            <button
              className={`px-2.5 py-1 text-[11px] font-medium border-l border-slate-700 transition-colors ${
                scope === 'head'
                  ? 'bg-blue-500/20 text-blue-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              onClick={() => setScope('head')}
            >
              仅当前分支
            </button>
          </div>
          <span className="text-[11px] text-slate-500">
            {visibleCommits.length} commits · {mergeCount} merges
          </span>
          {highlightedBranch && (
            <button
              className="ml-auto text-[10px] px-2 py-0.5 rounded-full border border-blue-500/40 bg-blue-500/15 text-blue-200 hover:bg-blue-500/25"
              onClick={() => setHighlightedBranch(null)}
              title="取消高亮分支"
            >
              高亮：{highlightedBranch} ✕
            </button>
          )}
          <button
            className={`${highlightedBranch ? '' : 'ml-auto '}toolbar-btn !h-6 !px-2 text-[11px]`}
            onClick={reload}
            title="重新加载提交拓扑"
          >
            刷新
          </button>
        </div>

        {branchTips.length > 0 && (
          <div className="flex items-center gap-2 flex-wrap px-4 py-2 border-b border-slate-800 bg-[#0f141b] shrink-0">
            <IconBranch size={12} className="text-slate-500 shrink-0" />
            {branchTips.map((tip) => (
              <span
                key={tip.name}
                className={`inline-flex items-center gap-1.5 text-[10px] px-2 py-0.5 rounded-full border ${
                  tip.isOnHead
                    ? 'border-slate-700/70 bg-slate-800/60 text-slate-300'
                    : 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                }`}
                title={
                  tip.isOnHead
                    ? `${tip.name} 已合并入当前分支 (${selectedBranch})`
                    : `${tip.name} 尚未合并入当前分支 (${selectedBranch})`
                }
                onContextMenu={(e) => onBranchContextMenu?.(e, tip.name, tip.name.includes('/'))}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ background: tip.color }}
                />
                <span className="mono">{tip.name}</span>
                {tip.name === selectedBranch ? (
                  <span className="text-blue-300">当前</span>
                ) : (
                  <span className={tip.isOnHead ? 'text-emerald-400' : 'text-amber-300'}>
                    {tip.isOnHead ? '已合并' : '未合并'}
                  </span>
                )}
              </span>
            ))}
          </div>
        )}

        <div className="flex-1 overflow-y-auto relative">
          {visibleCommits.length === 0 ? (
            <div className="text-xs text-slate-500 text-center py-10">No commits yet</div>
          ) : (
            <div className="relative">
              <svg
                className="absolute top-0 left-0 pointer-events-none"
                width={layout.width}
                height={svgHeight}
              >
                {layout.segments.map((segment, index) => (
                  <path
                    key={index}
                    className="graph-edge"
                    d={segment.d}
                    fill="none"
                    stroke={colors.laneColor(segment.colorIndex)}
                    strokeWidth={segment.colorIndex === colors.brightLane ? 2.6 : 1.6}
                    opacity={colors.laneOpacity(segment.colorIndex)}
                    strokeLinecap="round"
                  />
                ))}
                {visibleCommits.map((commit, row) => {
                  const node = layout.nodes.get(commit.oid)
                  if (!node) return null
                  const color = colors.laneColor(node.colorIndex)
                  const opacity = colors.laneOpacity(node.colorIndex)
                  const x = laneX(node.lane)
                  const y = rowY(row)
                  const selected = selectedOid === commit.oid
                  return (
                    <g key={commit.oid}>
                      {selected && (
                        <circle className="graph-node-halo" cx={x} cy={y} r={9} fill={color} opacity={0.2} />
                      )}
                      {commit.isMerge ? (
                        <>
                          <circle
                            cx={x}
                            cy={y}
                            r={6}
                            fill="#0d1117"
                            stroke={color}
                            strokeWidth={2.5}
                            opacity={opacity}
                          />
                          <circle cx={x} cy={y} r={2.4} fill={color} opacity={opacity} />
                        </>
                      ) : (
                        <circle
                          cx={x}
                          cy={y}
                          r={5}
                          fill={color}
                          stroke="#0d1117"
                          strokeWidth={2}
                          opacity={commit.isOnHead ? opacity : opacity * 0.8}
                        />
                      )}
                    </g>
                  )
                })}
              </svg>

              {visibleCommits.map((commit) => (
                <div
                  key={commit.oid}
                  className={`graph-commit-row ${selectedOid === commit.oid ? 'selected' : ''} ${
                    commit.isOnHead ? '' : 'off-head'
                  }`}
                  style={{ height: GRAPH_ROW_HEIGHT, paddingLeft: layout.width }}
                  onClick={() => void selectCommit(commit.oid)}
                  onContextMenu={(e) => onCommitContextMenu?.(e, commit.oid)}
                >
                  <div className="min-w-0 flex-1 flex items-center gap-2 pr-3">
                    <span className="text-[12px] font-medium text-slate-100 truncate flex-1">
                      {commit.summary || commit.message.split('\n')[0]}
                    </span>
                    {commit.isMerge && (
                      <span
                        className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-purple-500/15 text-purple-300 border border-purple-500/25 shrink-0"
                        title={`合并提交（${commit.parents.length} 个父提交）`}
                      >
                        <IconMerge size={10} /> Merge
                      </span>
                    )}
                    {!commit.isOnHead && (
                      <span
                        className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-300 border border-amber-500/25 shrink-0"
                        title="该提交尚未合并入当前分支"
                      >
                        未合并
                      </span>
                    )}
                    <CommitRefs refs={commit.refs} onContextMenu={onBranchContextMenu} />
                    <span className="text-[10px] text-slate-500 truncate max-w-[90px]">
                      {commit.author?.name}
                    </span>
                    <span className="text-[10px] text-slate-500 shrink-0">
                      {relativeTime(commit.author?.time || commit.time)}
                    </span>
                    <span className="mono text-[10px] text-blue-400/80 shrink-0">
                      {shortHash(commit.oid)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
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
            <span className="text-xs">选择一个提交查看其改动，图中可见分支分叉与合并连线</span>
          </div>
        )}
      </div>
    </div>
  )
}
