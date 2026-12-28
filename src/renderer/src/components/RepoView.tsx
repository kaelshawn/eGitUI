import type { JSX, MouseEvent } from 'react'
import { useMemo, useState } from 'react'
import { Button, Input, Modal } from 'rsuite'
import { useAppStore } from '../stores/appStore'
import { baseName, git } from '../lib/git'
import { computeBranchColors } from '../lib/graph'
import type { CheckoutAnalysis, GitStash } from '../../../preload/index.d'
import ChangesPanel from './ChangesPanel'
import DiffViewer from './DiffViewer'
import HistoryPanel from './HistoryPanel'
import BranchesPanel from './BranchesPanel'
import CheckoutModal from './CheckoutModal'
import ContextMenu from './ContextMenu'
import type { ContextMenuItem } from './ContextMenu'
import { useContextMenu } from '../lib/useContextMenu'
import {
  IconBack,
  IconBranch,
  IconChanges,
  IconDiff,
  IconFetch,
  IconHistory,
  IconMerge,
  IconPlus,
  IconPull,
  IconPush,
  IconRefresh,
  IconRemote,
  IconTrash
} from './Icons'

export default function RepoView(): JSX.Element | null {
  const repo = useAppStore((s) => s.repo)
  const status = useAppStore((s) => s.status)
  const branches = useAppStore((s) => s.branches)
  const graph = useAppStore((s) => s.graph)
  const highlightedBranch = useAppStore((s) => s.highlightedBranch)
  const setHighlightedBranch = useAppStore((s) => s.setHighlightedBranch)
  const renameBranch = useAppStore((s) => s.renameBranch)
  const cherryPick = useAppStore((s) => s.cherryPick)
  const resetToCommit = useAppStore((s) => s.resetToCommit)
  const pushBranch = useAppStore((s) => s.pushBranch)
  const activeTab = useAppStore((s) => s.activeTab)
  const setActiveTab = useAppStore((s) => s.setActiveTab)
  const busy = useAppStore((s) => s.busy)
  const progress = useAppStore((s) => s.progress)
  const goHome = useAppStore((s) => s.goHome)
  const refresh = useAppStore((s) => s.refresh)
  const fetch = useAppStore((s) => s.fetch)
  const pull = useAppStore((s) => s.pull)
  const push = useAppStore((s) => s.push)
  const checkoutBranch = useAppStore((s) => s.checkoutBranch)
  const analyzeCheckout = useAppStore((s) => s.analyzeCheckout)
  const discard = useAppStore((s) => s.discard)
  const stashSave = useAppStore((s) => s.stashSave)
  const stashApply = useAppStore((s) => s.stashApply)
  const createBranch = useAppStore((s) => s.createBranch)
  const deleteBranch = useAppStore((s) => s.deleteBranch)
  const addRemote = useAppStore((s) => s.addRemote)
  const notify = useAppStore((s) => s.notify)
  const openSettings = useAppStore((s) => s.openSettings)

  const [branchModal, setBranchModal] = useState(false)
  const [newBranch, setNewBranch] = useState('')
  const [checkoutAfterCreate, setCheckoutAfterCreate] = useState(true)
  const [remoteModal, setRemoteModal] = useState(false)
  const [remoteName, setRemoteName] = useState('origin')
  const [remoteUrl, setRemoteUrl] = useState('')
  const [branchSearch, setBranchSearch] = useState('')
  const [pendingDelete, setPendingDelete] = useState<string | null>(null)
  const [checkoutModalOpen, setCheckoutModalOpen] = useState(false)
  const [checkoutAnalysis, setCheckoutAnalysis] = useState<CheckoutAnalysis | null>(null)
  const [renameTarget, setRenameTarget] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [createFromOid, setCreateFromOid] = useState<string | null>(null)
  const [createFromName, setCreateFromName] = useState('')
  const [createFromCheckout, setCreateFromCheckout] = useState(true)
  const [resetTarget, setResetTarget] = useState<string | null>(null)
  const [resetMode, setResetMode] = useState<'soft' | 'mixed' | 'hard'>('mixed')
  const { menu, open: openMenu, close: closeMenu } = useContextMenu()

  const colors = useMemo(
    () => computeBranchColors(graph, branches, highlightedBranch),
    [graph, branches, highlightedBranch]
  )

  if (!repo) return null

  const localBranches = branches.filter((b) => !b.isRemote)
  const remoteBranches = branches.filter((b) => b.isRemote)
  const remotes = repo.remotes || []
  const totalChanges = status.staged + status.unstaged
  const hasRemote = remotes.length > 0
  const isBusy = Boolean(busy)

  const openBranchMenu = (event: MouseEvent, name: string, isRemote: boolean): void => {
    if (isBusy) return
    const items: ContextMenuItem[] = [
      {
        label: '重命名分支',
        disabled: isRemote,
        onClick: () => {
          setRenameTarget(name)
          setRenameValue(name)
        }
      },
      {
        label: '推送分支',
        disabled: isRemote || !hasRemote,
        onClick: () => void pushBranch(name)
      },
      {
        label: highlightedBranch === name ? '取消高亮' : '高亮分支',
        onClick: () => setHighlightedBranch(highlightedBranch === name ? null : name)
      }
    ]
    openMenu(event, items)
  }

  const openCommitMenu = (event: MouseEvent, oid: string): void => {
    if (isBusy) return
    openMenu(event, [
      {
        label: '创建新分支',
        onClick: () => {
          setCreateFromOid(oid)
          setCreateFromName('')
        }
      },
      {
        label: '优选（Cherry Pick）',
        onClick: () => void cherryPick(oid)
      },
      {
        label: '重置到此提交',
        danger: true,
        onClick: () => {
          setResetTarget(oid)
          setResetMode('mixed')
        }
      }
    ])
  }

  const submitBranch = async (): Promise<void> => {
    const name = newBranch.trim()
    if (!name) return
    const ok = await createBranch(name, checkoutAfterCreate)
    if (ok) {
      setNewBranch('')
      setBranchModal(false)
    }
  }

  const submitRemote = async (): Promise<void> => {
    const ok = await addRemote(remoteName.trim(), remoteUrl.trim())
    if (ok) {
      setRemoteUrl('')
      setRemoteModal(false)
    }
  }

  const confirmDelete = (name: string): void => {
    if (pendingDelete === name) {
      setPendingDelete(null)
      void deleteBranch(name)
      return
    }
    setPendingDelete(name)
    notify('info', `Click delete again to confirm deleting "${name}"`)
    setTimeout(() => {
      setPendingDelete((current) => (current === name ? null : current))
    }, 4000)
  }

  const requestCheckout = async (target: string): Promise<void> => {
    if (!target || target === status.headBranch || isBusy) return
    const analysis = await analyzeCheckout(target)
    if (!analysis) return
    if (
      analysis.needStash ||
      analysis.blockingFiles.length > 0 ||
      analysis.inMerge ||
      analysis.hasConflicts
    ) {
      setCheckoutAnalysis(analysis)
      setCheckoutModalOpen(true)
      return
    }
    await checkoutBranch(target)
  }

  const confirmCheckout = async (
    strategy: 'stash' | 'keep' | 'discard',
    autoApply: boolean
  ): Promise<void> => {
    if (!checkoutAnalysis) return
    const target = checkoutAnalysis.targetBranch
    const hasLocalChanges = status.staged + status.unstaged > 0
    let force = false
    if (strategy === 'stash') {
      if (hasLocalChanges) {
        const stashed = await stashSave(`Before switching to ${target}`)
        if (!stashed) return
      }
      // Blocking paths with no local changes are ignored/untracked files colliding with the target tree.
      force = !hasLocalChanges && checkoutAnalysis.blockingFiles.length > 0
    } else if (strategy === 'discard') {
      const discarded = await discard([], true)
      if (!discarded) return
      force = true
    }
    const switched = await checkoutBranch(target, force)
    if (!switched) return
    if (strategy === 'stash' && autoApply && hasLocalChanges) {
      const stashes = await git<GitStash[]>('stashList', { repoId: repo.repoId }).catch(
        () => [] as GitStash[]
      )
      if (stashes[0]) await stashApply(0, false)
    }
    setCheckoutModalOpen(false)
    setCheckoutAnalysis(null)
  }

  const matches = (name: string): boolean =>
    name.toLowerCase().includes(branchSearch.trim().toLowerCase())

  return (
    <div className="flex flex-col flex-1 min-h-0">
      {/* Repository toolbar */}
      <div className="flex items-center gap-3 px-4 py-2.5 border-b border-slate-800 bg-[#11161d] shrink-0">
        <button className="toolbar-btn !px-2" onClick={goHome} title="Back to home">
          <IconBack size={15} />
        </button>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold truncate">{baseName(repo.path)}</span>
            <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-md bg-blue-500/15 text-blue-300 border border-blue-500/25">
              <IconBranch size={11} /> {status.headBranch || 'detached'}
            </span>
            {(status.ahead > 0 || status.behind > 0) && (
              <span className="text-[10px] mono text-slate-400">
                {status.ahead > 0 && <span className="text-emerald-400">↑{status.ahead}</span>}
                {status.behind > 0 && <span className="text-amber-400">↓{status.behind}</span>}
              </span>
            )}
          </div>
          <div className="text-[10px] text-slate-500 mono truncate max-w-[460px]" title={repo.path}>
            {repo.path}
          </div>
        </div>

        <div className="ml-auto flex items-center gap-2 shrink-0">
          <button
            className="toolbar-btn"
            onClick={() => void fetch()}
            disabled={isBusy || !hasRemote}
          >
            <IconFetch size={14} /> Fetch
          </button>
          <button
            className="toolbar-btn"
            onClick={() => void pull()}
            disabled={isBusy || !hasRemote}
          >
            <IconPull size={14} /> Pull
            {status.behind > 0 && (
              <span className="text-[10px] bg-amber-500/20 text-amber-300 px-1.5 rounded-full">
                {status.behind}
              </span>
            )}
          </button>
          <button
            className="toolbar-btn primary"
            onClick={() => void push()}
            disabled={isBusy || !hasRemote}
          >
            <IconPush size={14} /> Push
            {status.ahead > 0 && (
              <span className="text-[10px] bg-white/20 px-1.5 rounded-full">{status.ahead}</span>
            )}
          </button>
          <button
            className="toolbar-btn !px-2"
            onClick={() => void refresh()}
            disabled={isBusy}
            title="Refresh"
          >
            <IconRefresh size={14} />
          </button>
        </div>
      </div>

      {progress && (
        <div className="px-4 py-1 bg-blue-500/10 border-b border-blue-500/20 text-[11px] text-blue-300 flex items-center gap-3">
          <span className="capitalize">{progress.method} in progress...</span>
          <div className="flex-1 h-1.5 rounded-full bg-slate-700 overflow-hidden max-w-xs">
            <div
              className="h-full bg-blue-400 transition-all duration-150"
              style={{ width: `${Math.max(progress.percent, 5)}%` }}
            />
          </div>
          <span>{progress.percent}%</span>
        </div>
      )}

      <div className="repo-layout">
        {/* Sidebar */}
        <aside className="repo-sidebar">
          <div className="sidebar-section border-b border-slate-800">
            <div className="sidebar-heading">
              <span>Branches</span>
              <button
                className="p-1 rounded hover:bg-slate-700/60 text-slate-400 hover:text-blue-400"
                onClick={() => setBranchModal(true)}
                title="Create branch"
              >
                <IconPlus size={13} />
              </button>
            </div>
            <Input
              size="xs"
              placeholder="Filter branches"
              value={branchSearch}
              onChange={(v) => setBranchSearch(v as string)}
            />
            <div className="mt-2 space-y-0.5 max-h-[42vh] overflow-y-auto">
              {localBranches
                .filter((b) => matches(b.name))
                .map((b) => (
                  <div
                    key={b.name}
                    className={`tree-row ${b.isHead ? 'active' : ''}`}
                    onClick={() => void requestCheckout(b.name)}
                    onContextMenu={(e) => openBranchMenu(e, b.name, false)}
                    title={`Checkout ${b.name}（右键更多操作）`}
                  >
                    <span style={{ color: colors.branchColor(b.name) }} className="shrink-0 flex">
                      <IconBranch size={13} />
                    </span>
                    <span className="truncate flex-1">{b.name}</span>
                    {b.isHead && <span className="text-[10px] text-blue-400 font-bold">HEAD</span>}
                    {!b.isHead && (
                      <button
                        className={`trash-btn ${pendingDelete === b.name ? '!opacity-100 !text-red-400' : ''}`}
                        onClick={(e) => {
                          e.stopPropagation()
                          confirmDelete(b.name)
                        }}
                        title={
                          pendingDelete === b.name ? 'Click again to confirm' : 'Delete branch'
                        }
                      >
                        <IconTrash size={12} />
                      </button>
                    )}
                  </div>
                ))}
              {remoteBranches.filter((b) => matches(b.name)).length > 0 && (
                <div className="pt-2 pb-1 px-2 text-[10px] uppercase tracking-wider text-slate-600">
                  Remote
                </div>
              )}
              {remoteBranches
                .filter((b) => matches(b.name))
                .map((b) => (
                  <div
                    key={b.name}
                    className="tree-row"
                    onClick={() => void requestCheckout(b.name)}
                    onContextMenu={(e) => openBranchMenu(e, b.name, true)}
                    title={`Checkout ${b.name}（右键更多操作）`}
                  >
                    <span style={{ color: colors.branchColor(b.name) }} className="shrink-0 flex">
                      <IconRemote size={12} />
                    </span>
                    <span className="truncate flex-1">{b.name}</span>
                  </div>
                ))}
            </div>
          </div>

          <div className="sidebar-section flex-1 overflow-y-auto">
            <div className="sidebar-heading">
              <span>Remotes</span>
              <button
                className="p-1 rounded hover:bg-slate-700/60 text-slate-400 hover:text-blue-400"
                onClick={() => setRemoteModal(true)}
                title="Add remote"
              >
                <IconPlus size={13} />
              </button>
            </div>
            {remotes.length === 0 ? (
              <div className="text-[11px] text-slate-600 px-2 py-2">No remotes configured</div>
            ) : (
              remotes.map((r) => (
                <div key={r.name} className="px-2 py-2 rounded-md hover:bg-slate-800/60">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-slate-300">
                    <IconRemote size={12} className="text-slate-500" /> {r.name}
                  </div>
                  <div
                    className="text-[10px] text-slate-500 mono truncate mt-0.5 pl-4"
                    title={r.url}
                  >
                    {r.url}
                  </div>
                </div>
              ))
            )}
          </div>
        </aside>

        {/* Main workspace */}
        <main className="repo-main">
          <div className="main-tabs">
            <button
              className={`main-tab ${activeTab === 'changes' ? 'active' : ''}`}
              onClick={() => setActiveTab('changes')}
            >
              <IconChanges size={14} /> Changes
              {totalChanges > 0 && <span className="tab-count">{totalChanges}</span>}
            </button>
            <button
              className={`main-tab ${activeTab === 'diff' ? 'active' : ''}`}
              onClick={() => setActiveTab('diff')}
            >
              <IconDiff size={14} /> Diff
            </button>
            <button
              className={`main-tab ${activeTab === 'history' ? 'active' : ''}`}
              onClick={() => setActiveTab('history')}
            >
              <IconHistory size={14} /> History
            </button>
            <button
              className={`main-tab ${activeTab === 'branches' ? 'active' : ''}`}
              onClick={() => setActiveTab('branches')}
            >
              <IconMerge size={14} /> Branches
            </button>
          </div>

          {activeTab === 'changes' && <ChangesPanel />}
          {activeTab === 'diff' && <DiffViewer />}
          {activeTab === 'history' && (
            <HistoryPanel
              onBranchContextMenu={openBranchMenu}
              onCommitContextMenu={openCommitMenu}
            />
          )}
          {activeTab === 'branches' && (
            <BranchesPanel
              onRequestCheckout={(target) => void requestCheckout(target)}
              onOpenSettings={() => openSettings('merge')}
            />
          )}
        </main>
      </div>

      {/* Create branch modal */}
      <Modal open={branchModal} onClose={() => setBranchModal(false)} size="xs">
        <Modal.Header>
          <Modal.Title>Create branch</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Branch name
              </label>
              <Input
                placeholder="feature/my-change"
                value={newBranch}
                onChange={(v) => setNewBranch(v as string)}
                onPressEnter={() => void submitBranch()}
              />
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-400 cursor-pointer">
              <input
                type="checkbox"
                checked={checkoutAfterCreate}
                onChange={(e) => setCheckoutAfterCreate(e.target.checked)}
              />
              Checkout the new branch
            </label>
          </div>
        </Modal.Body>
        <Modal.Footer>
          <Button
            appearance="primary"
            onClick={() => void submitBranch()}
            disabled={!newBranch.trim()}
          >
            Create
          </Button>
          <Button appearance="subtle" onClick={() => setBranchModal(false)}>
            Cancel
          </Button>
        </Modal.Footer>
      </Modal>

      {/* Add remote modal */}
      <Modal open={remoteModal} onClose={() => setRemoteModal(false)} size="sm">
        <Modal.Header>
          <Modal.Title>Add remote</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">Name</label>
              <Input value={remoteName} onChange={(v) => setRemoteName(v as string)} />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                URL / Path
              </label>
              <Input
                placeholder="https://github.com/..."
                value={remoteUrl}
                onChange={(v) => setRemoteUrl(v as string)}
                onPressEnter={() => void submitRemote()}
              />
            </div>
          </div>
        </Modal.Body>
        <Modal.Footer>
          <Button
            appearance="primary"
            onClick={() => void submitRemote()}
            disabled={!remoteName.trim() || !remoteUrl.trim()}
          >
            Add
          </Button>
          <Button appearance="subtle" onClick={() => setRemoteModal(false)}>
            Cancel
          </Button>
        </Modal.Footer>
      </Modal>

      <ContextMenu state={menu} onClose={closeMenu} />

      {/* Rename branch modal */}
      <Modal open={renameTarget !== null} onClose={() => setRenameTarget(null)} size="xs">
        <Modal.Header>
          <Modal.Title>重命名分支</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <label className="block text-xs font-semibold text-slate-300 mb-1.5">
            新分支名（原：{renameTarget}）
          </label>
          <Input
            value={renameValue}
            onChange={(v) => setRenameValue(v as string)}
            onPressEnter={() => {
              if (renameTarget && renameValue.trim()) {
                const oldName = renameTarget
                setRenameTarget(null)
                void renameBranch(oldName, renameValue)
              }
            }}
          />
        </Modal.Body>
        <Modal.Footer>
          <Button
            appearance="primary"
            loading={isBusy}
            disabled={!renameValue.trim() || renameValue.trim() === renameTarget}
            onClick={() => {
              if (renameTarget && renameValue.trim()) {
                const oldName = renameTarget
                setRenameTarget(null)
                void renameBranch(oldName, renameValue)
              }
            }}
          >
            重命名
          </Button>
          <Button appearance="subtle" onClick={() => setRenameTarget(null)}>
            取消
          </Button>
        </Modal.Footer>
      </Modal>

      {/* Create branch from commit modal */}
      <Modal open={createFromOid !== null} onClose={() => setCreateFromOid(null)} size="xs">
        <Modal.Header>
          <Modal.Title>从提交创建新分支</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <div className="space-y-3">
            <div className="text-[11px] text-slate-500 mono">
              基于提交 {createFromOid?.slice(0, 10)}
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                分支名称
              </label>
              <Input
                placeholder="feature/my-change"
                value={createFromName}
                onChange={(v) => setCreateFromName(v as string)}
                onPressEnter={() => {
                  if (createFromOid && createFromName.trim()) {
                    const oid = createFromOid
                    setCreateFromOid(null)
                    void createBranch(createFromName.trim(), createFromCheckout, oid)
                  }
                }}
              />
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-400 cursor-pointer">
              <input
                type="checkbox"
                checked={createFromCheckout}
                onChange={(e) => setCreateFromCheckout(e.target.checked)}
              />
              创建后立即迁出到新分支
            </label>
          </div>
        </Modal.Body>
        <Modal.Footer>
          <Button
            appearance="primary"
            loading={isBusy}
            disabled={!createFromName.trim()}
            onClick={() => {
              if (createFromOid && createFromName.trim()) {
                const oid = createFromOid
                setCreateFromOid(null)
                void createBranch(createFromName.trim(), createFromCheckout, oid)
              }
            }}
          >
            创建分支
          </Button>
          <Button appearance="subtle" onClick={() => setCreateFromOid(null)}>
            取消
          </Button>
        </Modal.Footer>
      </Modal>

      {/* Reset to commit modal */}
      <Modal open={resetTarget !== null} onClose={() => setResetTarget(null)} size="xs">
        <Modal.Header>
          <Modal.Title>重置当前分支到此提交</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <div className="space-y-3">
            <div className="text-[11px] text-slate-500 mono">
              目标提交 {resetTarget?.slice(0, 10)}
            </div>
            <div className="space-y-2">
              {[
                { id: 'soft' as const, label: 'Soft', desc: '仅移动 HEAD，保留暂存区与工作区' },
                { id: 'mixed' as const, label: 'Mixed（默认）', desc: '移动 HEAD 并重置暂存区，保留工作区文件' },
                { id: 'hard' as const, label: 'Hard', desc: '重置暂存区与工作区，丢弃所有本地修改（不可撤销）' }
              ].map((opt) => (
                <label
                  key={opt.id}
                  className={`flex items-start gap-2 rounded-lg border px-3 py-2 cursor-pointer ${
                    resetMode === opt.id
                      ? 'border-blue-500/60 bg-blue-500/10'
                      : 'border-slate-800 bg-[#11161d]'
                  }`}
                >
                  <input
                    type="radio"
                    name="reset-mode"
                    checked={resetMode === opt.id}
                    onChange={() => setResetMode(opt.id)}
                    className="mt-0.5 accent-blue-500"
                  />
                  <span>
                    <span className="block text-xs font-semibold text-slate-100">{opt.label}</span>
                    <span className="block text-[11px] text-slate-500 mt-0.5">{opt.desc}</span>
                  </span>
                </label>
              ))}
            </div>
            {resetMode === 'hard' && (
              <div className="text-[11px] text-red-400 bg-red-500/10 border border-red-500/30 rounded px-2.5 py-1.5">
                警告：Hard 重置会永久丢弃未提交的改动，此操作不可撤销。
              </div>
            )}
          </div>
        </Modal.Body>
        <Modal.Footer>
          <Button
            appearance="primary"
            loading={isBusy}
            onClick={() => {
              if (resetTarget) {
                const oid = resetTarget
                setResetTarget(null)
                void resetToCommit(oid, resetMode)
              }
            }}
          >
            重置
          </Button>
          <Button appearance="subtle" onClick={() => setResetTarget(null)}>
            取消
          </Button>
        </Modal.Footer>
      </Modal>

      <CheckoutModal
        open={checkoutModalOpen}
        analysis={checkoutAnalysis}
        busy={isBusy}
        onClose={() => {
          setCheckoutModalOpen(false)
          setCheckoutAnalysis(null)
        }}
        onConfirm={(strategy, autoApply) => void confirmCheckout(strategy, autoApply)}
      />

    </div>
  )
}
