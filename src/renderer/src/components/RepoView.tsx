import type { JSX, MouseEvent } from 'react'
import { useMemo, useState } from 'react'
import { Button, Input, Modal } from 'rsuite'
import { useAppStore } from '../stores/appStore'
import { baseName, git } from '../lib/git'
import { computeBranchColors } from '../lib/graph'
import { useT } from '../i18n'
import type { CheckoutAnalysis, GitStash } from '../../../preload/index.d'
import ChangesPanel from './ChangesPanel'
import DiffViewer from './DiffViewer'
import HistoryPanel from './HistoryPanel'
import BranchesPanel from './BranchesPanel'
import CheckoutModal from './CheckoutModal'
import RemoteAuthModal from './RemoteAuthModal'
import ContextMenu from './ContextMenu'
import type { ContextMenuItem } from './ContextMenu'
import { useContextMenu } from '../lib/useContextMenu'
import {
  IconBack,
  IconBranch,
  IconChanges,
  IconChevronDown,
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
  const activeRemote = useAppStore((s) => s.activeRemote)
  const setActiveRemote = useAppStore((s) => s.setActiveRemote)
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
  const authRequired = useAppStore((s) => s.authRequired)
  const authErrorKind = useAppStore((s) => s.authErrorKind)
  const lastError = useAppStore((s) => s.lastError)
  const clearLastError = useAppStore((s) => s.clearLastError)
  const remoteCredentials = useAppStore((s) => s.remoteCredentials)
  const setRemoteCredentials = useAppStore((s) => s.setRemoteCredentials)
  const dismissAuthRequired = useAppStore((s) => s.dismissAuthRequired)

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
  const [authRetry, setAuthRetry] = useState<{
    action: 'fetch' | 'pull' | 'push'
    remote?: string
    prune?: boolean
  }>({ action: 'push' })
  const { menu, open: openMenu, close: closeMenu } = useContextMenu()
  const t = useT()

  const colors = useMemo(
    () => computeBranchColors(graph, branches, highlightedBranch),
    [graph, branches, highlightedBranch]
  )

  if (!repo) return null

  const localBranches = branches.filter((b) => !b.isRemote)
  const remoteBranches = branches.filter((b) => b.isRemote)
  const remotes = repo.remotes || []
  const selectedRemote =
    (activeRemote && remotes.some((r) => r.name === activeRemote)
      ? activeRemote
      : remotes.find((r) => r.name === 'origin')?.name || remotes[0]?.name) || ''
  const multipleRemotes = remotes.length > 1
  const totalChanges = status.staged + status.unstaged
  const hasRemote = remotes.length > 0
  const isBusy = Boolean(busy)

  const triggerFetch = (remote?: string, prune = false): void => {
    const target = remote || selectedRemote
    setAuthRetry({ action: 'fetch', remote: target, prune })
    void fetch({ remote: target, prune })
  }

  const triggerPull = (remote?: string): void => {
    const target = remote || selectedRemote
    setAuthRetry({ action: 'pull', remote: target })
    void pull(target)
  }

  const triggerPush = (remote?: string): void => {
    const target = remote || selectedRemote
    setAuthRetry({ action: 'push', remote: target })
    void push(target)
  }

  const openRemoteSelectorMenu = (event: MouseEvent): void => {
    openMenu(
      event,
      remotes.map((r) => ({
        label: r.name,
        selected: r.name === selectedRemote,
        onClick: () => setActiveRemote(r.name)
      }))
    )
  }

  const openRemoteActionMenu = (event: MouseEvent, action: 'fetch' | 'pull' | 'push'): void => {
    openMenu(
      event,
      remotes.map((r) => ({
        label: r.name,
        selected: r.name === selectedRemote,
        onClick: () => {
          setActiveRemote(r.name)
          if (action === 'fetch') triggerFetch(r.name)
          else if (action === 'pull') triggerPull(r.name)
          else triggerPush(r.name)
        }
      }))
    )
  }

  const openRemoteContextMenu = (event: MouseEvent, name: string): void => {
    if (isBusy) return
    openMenu(event, [
      { label: `${t('repo.fetch')} (${name})`, onClick: () => triggerFetch(name) },
      { label: `${t('repo.menuFetchPrune')} (${name})`, onClick: () => triggerFetch(name, true) },
      {
        label: t('repo.menuSetActiveRemote'),
        selected: name === selectedRemote,
        divider: true,
        onClick: () => setActiveRemote(name)
      }
    ])
  }

  const openBranchMenu = (event: MouseEvent, name: string, isRemote: boolean): void => {
    if (isBusy) return
    const items: ContextMenuItem[] = [
      {
        label: t('repo.menuRename'),
        disabled: isRemote,
        onClick: () => {
          setRenameTarget(name)
          setRenameValue(name)
        }
      },
      {
        label: t('repo.menuPush'),
        disabled: isRemote || !hasRemote,
        onClick: () => void pushBranch(name)
      },
      {
        label: highlightedBranch === name ? t('repo.menuUnhighlight') : t('repo.menuHighlight'),
        onClick: () => setHighlightedBranch(highlightedBranch === name ? null : name)
      }
    ]
    openMenu(event, items)
  }

  const openCommitMenu = (event: MouseEvent, oid: string): void => {
    if (isBusy) return
    openMenu(event, [
      {
        label: t('repo.menuCreateBranch'),
        onClick: () => {
          setCreateFromOid(oid)
          setCreateFromName('')
        }
      },
      {
        label: t('repo.menuCherryPick'),
        onClick: () => void cherryPick(oid)
      },
      {
        label: t('repo.menuReset'),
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
    notify('info', t('repo.notifyDeleteConfirm', { name }))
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
        const stashed = await stashSave(t('notify.stashBeforeSwitch', { target }))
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
      <div className="flex items-center gap-3 px-4 py-2.5 border-b border-slate-800 bg-[var(--surface)] shrink-0">
        <button className="toolbar-btn !px-2" onClick={goHome} title={t('repo.backHome')}>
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
          {hasRemote && (
            <button
              className="toolbar-btn remote-selector"
              onClick={openRemoteSelectorMenu}
              disabled={isBusy}
              title={t('repo.remoteSelector')}
              data-remote-selector
            >
              <IconRemote size={12} />
              <span className="max-w-[110px] truncate">{selectedRemote}</span>
              <IconChevronDown size={11} />
            </button>
          )}
          <div className="toolbar-split">
            <button
              className="toolbar-btn toolbar-split-main"
              onClick={() => triggerFetch()}
              disabled={isBusy || !hasRemote}
            >
              <IconFetch size={14} /> {t('repo.fetch')}
            </button>
            {multipleRemotes && (
              <button
                className="toolbar-btn toolbar-split-caret"
                onClick={(e) => openRemoteActionMenu(e, 'fetch')}
                disabled={isBusy}
                title={t('repo.remoteSelector')}
              >
                <IconChevronDown size={11} />
              </button>
            )}
          </div>
          <div className="toolbar-split">
            <button
              className="toolbar-btn toolbar-split-main"
              onClick={() => triggerPull()}
              disabled={isBusy || !hasRemote}
            >
              <IconPull size={14} /> {t('repo.pull')}
              {status.behind > 0 && (
                <span className="text-[10px] bg-amber-500/20 text-amber-300 px-1.5 rounded-full">
                  {status.behind}
                </span>
              )}
            </button>
            {multipleRemotes && (
              <button
                className="toolbar-btn toolbar-split-caret"
                onClick={(e) => openRemoteActionMenu(e, 'pull')}
                disabled={isBusy}
                title={t('repo.remoteSelector')}
              >
                <IconChevronDown size={11} />
              </button>
            )}
          </div>
          <div className="toolbar-split">
            <button
              className="toolbar-btn primary toolbar-split-main"
              onClick={() => triggerPush()}
              disabled={isBusy || !hasRemote}
            >
              <IconPush size={14} /> {t('repo.push')}
              {status.ahead > 0 && (
                <span className="text-[10px] bg-white/20 px-1.5 rounded-full">{status.ahead}</span>
              )}
            </button>
            {multipleRemotes && (
              <button
                className="toolbar-btn primary toolbar-split-caret"
                onClick={(e) => openRemoteActionMenu(e, 'push')}
                disabled={isBusy}
                title={t('repo.remoteSelector')}
              >
                <IconChevronDown size={11} />
              </button>
            )}
          </div>
          <button
            className="toolbar-btn !px-2"
            onClick={() => void refresh()}
            disabled={isBusy}
            title={t('repo.refresh')}
          >
            <IconRefresh size={14} />
          </button>
        </div>
      </div>

      {isBusy && progress && (
        <div
          className="px-4 py-1 bg-blue-500/10 border-b border-blue-500/20 text-[11px] text-blue-300 flex items-center gap-3"
          title={progress.message || undefined}
        >
          <span className="shrink-0">{t('repo.inProgress', { method: progress.method })}</span>
          {progress.message && (
            <span className="text-[10px] text-blue-200/70 truncate max-w-md">{progress.message}</span>
          )}
          <div className="flex-1 h-1.5 rounded-full bg-slate-700 overflow-hidden max-w-xs ml-auto">
            <div
              className="h-full bg-blue-400 transition-all duration-150"
              style={{ width: `${Math.max(progress.percent, 5)}%` }}
            />
          </div>
          <span>{progress.percent}%</span>
        </div>
      )}

      {lastError && (
        <div className="px-4 py-1.5 bg-red-500/10 border-b border-red-500/30 text-[11px] text-red-300 flex items-start gap-2">
          <span className="flex-1 break-words mono">{lastError}</span>
          <button
            className="shrink-0 text-red-300/70 hover:text-red-200"
            onClick={clearLastError}
            title={t('common.close')}
          >
            ✕
          </button>
        </div>
      )}

      <div className="repo-layout">
        {/* Sidebar */}
        <aside className="repo-sidebar">
          <div className="sidebar-section border-b border-slate-800">
            <div className="sidebar-heading">
              <span>{t('repo.branches')}</span>
              <button
                className="p-1 rounded hover:bg-slate-700/60 text-slate-400 hover:text-blue-400"
                onClick={() => setBranchModal(true)}
                title={t('repo.createBranch')}
              >
                <IconPlus size={13} />
              </button>
            </div>
            <Input
              size="xs"
              placeholder={t('repo.filterBranches')}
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
                    title={t('repo.checkoutTooltip', { name: b.name })}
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
                          pendingDelete === b.name
                            ? t('repo.notifyDeleteConfirm', { name: b.name })
                            : t('common.delete')
                        }
                      >
                        <IconTrash size={12} />
                      </button>
                    )}
                  </div>
                ))}
              {remoteBranches.filter((b) => matches(b.name)).length > 0 && (
                <div className="pt-2 pb-1 px-2 text-[10px] uppercase tracking-wider text-slate-600">
                  {t('common.remote')}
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
                    title={t('repo.checkoutTooltip', { name: b.name })}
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
              <span>{t('repo.remotes')}</span>
              <button
                className="p-1 rounded hover:bg-slate-700/60 text-slate-400 hover:text-blue-400"
                onClick={() => setRemoteModal(true)}
                title={t('repo.addRemote')}
              >
                <IconPlus size={13} />
              </button>
            </div>
            {remotes.length === 0 ? (
              <div className="text-[11px] text-slate-600 px-2 py-2">{t('repo.noRemotes')}</div>
            ) : (
              remotes.map((r) => (
                <div
                  key={r.name}
                  className={`px-2 py-2 rounded-md cursor-pointer ${
                    r.name === selectedRemote
                      ? 'bg-blue-500/10 hover:bg-blue-500/15'
                      : 'hover:bg-slate-800/60'
                  }`}
                  onClick={() => setActiveRemote(r.name)}
                  onContextMenu={(e) => openRemoteContextMenu(e, r.name)}
                  title={`${r.name} — ${r.url}`}
                >
                  <div className="flex items-center gap-1.5 text-xs font-medium text-slate-300">
                    <IconRemote
                      size={12}
                      className={r.name === selectedRemote ? 'text-blue-400' : 'text-slate-500'}
                    />
                    <span className="truncate flex-1">{r.name}</span>
                    {r.name === selectedRemote && (
                      <span className="text-[9px] text-blue-400">ACTIVE</span>
                    )}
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
              <IconChanges size={14} /> {t('repo.changes')}
              {totalChanges > 0 && <span className="tab-count">{totalChanges}</span>}
            </button>
            <button
              className={`main-tab ${activeTab === 'diff' ? 'active' : ''}`}
              onClick={() => setActiveTab('diff')}
            >
              <IconDiff size={14} /> {t('repo.diff')}
            </button>
            <button
              className={`main-tab ${activeTab === 'history' ? 'active' : ''}`}
              onClick={() => setActiveTab('history')}
            >
              <IconHistory size={14} /> {t('repo.history')}
            </button>
            <button
              className={`main-tab ${activeTab === 'branches' ? 'active' : ''}`}
              onClick={() => setActiveTab('branches')}
            >
              <IconMerge size={14} /> {t('repo.branches')}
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
          <Modal.Title>{t('repo.branchModalTitle')}</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                {t('repo.branchName')}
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
              {t('repo.checkoutAfterCreate')}
            </label>
          </div>
        </Modal.Body>
        <Modal.Footer>
          <Button
            appearance="primary"
            onClick={() => void submitBranch()}
            disabled={!newBranch.trim()}
          >
            {t('common.create')}
          </Button>
          <Button appearance="subtle" onClick={() => setBranchModal(false)}>
            {t('common.cancel')}
          </Button>
        </Modal.Footer>
      </Modal>

      {/* Add remote modal */}
      <Modal open={remoteModal} onClose={() => setRemoteModal(false)} size="sm">
        <Modal.Header>
          <Modal.Title>{t('repo.addRemote')}</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                {t('repo.remoteName')}
              </label>
              <Input value={remoteName} onChange={(v) => setRemoteName(v as string)} />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                {t('repo.remoteUrl')}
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
            {t('repo.add')}
          </Button>
          <Button appearance="subtle" onClick={() => setRemoteModal(false)}>
            {t('common.cancel')}
          </Button>
        </Modal.Footer>
      </Modal>

      <ContextMenu state={menu} onClose={closeMenu} />

      {/* Rename branch modal */}
      <Modal open={renameTarget !== null} onClose={() => setRenameTarget(null)} size="xs">
        <Modal.Header>
          <Modal.Title>{t('repo.renameModalTitle')}</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <label className="block text-xs font-semibold text-slate-300 mb-1.5">
            {t('repo.newBranchName', { name: renameTarget || '' })}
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
            {t('repo.rename')}
          </Button>
          <Button appearance="subtle" onClick={() => setRenameTarget(null)}>
            {t('common.cancel')}
          </Button>
        </Modal.Footer>
      </Modal>

      {/* Create branch from commit modal */}
      <Modal open={createFromOid !== null} onClose={() => setCreateFromOid(null)} size="xs">
        <Modal.Header>
          <Modal.Title>{t('repo.createFromTitle')}</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <div className="space-y-3">
            <div className="text-[11px] text-slate-500 mono">
              {t('repo.basedOn', { oid: createFromOid?.slice(0, 10) || '' })}
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                {t('repo.branchName')}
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
              {t('repo.checkoutAfterCreate')}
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
            {t('repo.createBranch')}
          </Button>
          <Button appearance="subtle" onClick={() => setCreateFromOid(null)}>
            {t('common.cancel')}
          </Button>
        </Modal.Footer>
      </Modal>

      {/* Reset to commit modal */}
      <Modal open={resetTarget !== null} onClose={() => setResetTarget(null)} size="xs">
        <Modal.Header>
          <Modal.Title>{t('repo.resetTitle')}</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <div className="space-y-3">
            <div className="text-[11px] text-slate-500 mono">
              {t('repo.resetTarget', { oid: resetTarget?.slice(0, 10) || '' })}
            </div>
            <div className="space-y-2">
              {[
                { id: 'soft' as const, label: t('repo.soft'), desc: t('repo.softDesc') },
                { id: 'mixed' as const, label: t('repo.mixed'), desc: t('repo.mixedDesc') },
                { id: 'hard' as const, label: t('repo.hard'), desc: t('repo.hardDesc') }
              ].map((opt) => (
                <label
                  key={opt.id}
                  className={`flex items-start gap-2 rounded-lg border px-3 py-2 cursor-pointer ${
                    resetMode === opt.id
                      ? 'border-blue-500/60 bg-blue-500/10'
                      : 'border-slate-800 bg-[var(--surface)]'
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
                {t('repo.hardWarning')}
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
            {t('repo.reset')}
          </Button>
          <Button appearance="subtle" onClick={() => setResetTarget(null)}>
            {t('common.cancel')}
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

      {authRequired && (
        <RemoteAuthModal
          open
          busy={isBusy}
          initialUsername={remoteCredentials?.username || ''}
          initialPassword={remoteCredentials?.password || ''}
          errorKind={authErrorKind}
          errorDetail={lastError}
          onClose={dismissAuthRequired}
          onSubmit={(credentials) => {
            setRemoteCredentials(credentials)
            if (authRetry.action === 'fetch') void fetch({ remote: authRetry.remote, prune: authRetry.prune })
            else if (authRetry.action === 'pull') void pull(authRetry.remote)
            else void push(authRetry.remote)
          }}
        />
      )}

    </div>
  )
}
