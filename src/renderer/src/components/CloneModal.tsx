import type { JSX } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Button, Input, Modal, Progress } from 'rsuite'
import { useAppStore } from '../stores/appStore'
import { repoNameFromUrl } from '../lib/git'
import { useT } from '../i18n'
import { IconClone, IconFolder } from './Icons'

interface Props {
  open: boolean
  onClose: () => void
}

export default function CloneModal({ open, onClose }: Props): JSX.Element {
  const [url, setUrl] = useState('')
  const [parentDir, setParentDir] = useState('')
  const [branch, setBranch] = useState('')
  const [showAuth, setShowAuth] = useState(false)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [cloneSubmodules, setCloneSubmodules] = useState(false)
  const [chunked, setChunked] = useState(false)
  const [canResume, setCanResume] = useState(false)
  const [existingClone, setExistingClone] = useState(false)
  const [logExpanded, setLogExpanded] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const logRef = useRef<HTMLDivElement | null>(null)
  const t = useT()
  const clone = useAppStore((s) => s.clone)
  const clearCloneLogs = useAppStore((s) => s.clearCloneLogs)
  const openSettings = useAppStore((s) => s.openSettings)
  const progress = useAppStore((s) => s.progress)
  const cloneLogs = useAppStore((s) => s.cloneLogs)

  useEffect(() => {
    if (logExpanded && logRef.current) {
      logRef.current.scrollTop = logRef.current.scrollHeight
    }
  }, [cloneLogs, logExpanded])

  const repoName = url.trim() ? repoNameFromUrl(url) : ''
  const targetPath = parentDir && repoName ? `${parentDir.replace(/[\\/]+$/, '')}\\${repoName}` : ''

  useEffect(() => {
    if (!targetPath || busy) return
    let active = true
    void window.api.checkDirectory({ path: targetPath }).then((check) => {
      if (active) setExistingClone(Boolean(check.hasGit))
    })
    return () => {
      active = false
    }
  }, [targetPath, busy])

  const chooseDir = async (): Promise<void> => {
    const result = await window.api.selectDirectory({ title: t('clone.chooseParent') })
    if (!result.canceled && result.path) {
      setParentDir(result.path)
      setError('')
      setCanResume(false)
      setExistingClone(false)
    }
  }

  const submit = async (): Promise<void> => {
    setError('')
    if (!url.trim()) {
      setError(t('clone.errorUrl'))
      return
    }
    if (!parentDir) {
      setError(t('clone.errorDir'))
      return
    }
    const check = await window.api.checkDirectory({ path: targetPath })
    if (check.exists && !check.hasGit) {
      setError(t('clone.errorExists', { path: targetPath }))
      return
    }
    setExistingClone(Boolean(check.hasGit))
    setBusy(true)
    try {
      const ok = await clone({
        url: url.trim(),
        localPath: targetPath,
        branch: branch.trim(),
        username: username.trim(),
        password,
        recursiveSubmodules: cloneSubmodules,
        chunked
      })
      if (ok) {
        setUrl('')
        setBranch('')
        setUsername('')
        setPassword('')
        setCanResume(false)
        setExistingClone(false)
        onClose()
      } else {
        setCanResume(true)
        setError(useAppStore.getState().toast?.message || t('repo.notifyGenericError'))
      }
    } finally {
      setBusy(false)
    }
  }

  const percent = progress?.method === 'clone' ? progress.percent : 0
  const showLog = cloneLogs.length > 0 || busy
  const handleClose = (): void => {
    if (busy) return
    clearCloneLogs()
    setCanResume(false)
    setExistingClone(false)
    onClose()
  }

  return (
    <Modal open={open} onClose={handleClose} size="md" backdrop="static">
      <Modal.Header>
        <Modal.Title>
          <span className="inline-flex items-center gap-2">
            <IconClone size={17} /> {t('clone.title')}
          </span>
        </Modal.Title>
      </Modal.Header>
      <Modal.Body>
        <div className="space-y-4 pt-1">
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">
              {t('clone.remoteUrl')}
            </label>
            <Input
              placeholder="https://github.com/kaelshawn/eGitUI.git or local path"
              value={url}
              onChange={(v) => {
                setUrl(v as string)
                setError('')
                setCanResume(false)
                setExistingClone(false)
              }}
              disabled={busy}
            />
            <p className="text-[11px] text-slate-500 mt-1">{t('clone.remoteHint')}</p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">
              {t('clone.destination')}
            </label>
            <div className="flex gap-2">
              <Input value={parentDir} placeholder={t('clone.chooseParent')} readOnly />
              <Button appearance="default" onClick={chooseDir} disabled={busy}>
                <IconFolder size={14} /> {t('common.browse')}
              </Button>
            </div>
            {targetPath && (
              <p className="text-[11px] mono text-slate-400 mt-1.5 truncate" title={targetPath}>
                → {targetPath}
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                {t('clone.branch')}
              </label>
              <Input
                placeholder={t('clone.defaultBranch')}
                value={branch}
                onChange={(v) => setBranch(v as string)}
                disabled={busy}
              />
            </div>
            <div className="flex items-end pb-1">
              <button
                type="button"
                className="text-xs text-blue-400 hover:text-blue-300"
                onClick={() => setShowAuth((s) => !s)}
              >
                {showAuth ? t('clone.hideAuth') : t('clone.auth')}
              </button>
            </div>
          </div>

          <label
            className={`flex items-start gap-2.5 rounded-lg border px-3 py-2.5 cursor-pointer transition-colors ${
              cloneSubmodules
                ? 'border-blue-500/60 bg-blue-500/10'
                : 'border-slate-700/60 bg-slate-800/30 hover:border-slate-600'
            }`}
          >
            <input
              type="checkbox"
              checked={cloneSubmodules}
              onChange={(e) => setCloneSubmodules(e.target.checked)}
              disabled={busy}
              className="mt-0.5 accent-blue-500"
            />
            <span>
              <span className="block text-xs font-semibold text-slate-200">
                {t('clone.submodules')}
              </span>
              <span className="block text-[11px] text-slate-500 mt-0.5">
                {t('clone.submodulesDesc')}
              </span>
            </span>
          </label>

          <label
            className={`flex items-start gap-2.5 rounded-lg border px-3 py-2.5 cursor-pointer transition-colors ${
              chunked
                ? 'border-blue-500/60 bg-blue-500/10'
                : 'border-slate-700/60 bg-slate-800/30 hover:border-slate-600'
            }`}
          >
            <input
              type="checkbox"
              checked={chunked}
              onChange={(e) => setChunked(e.target.checked)}
              disabled={busy}
              className="mt-0.5 accent-blue-500"
            />
            <span>
              <span className="block text-xs font-semibold text-slate-200">
                {t('clone.chunked')}
              </span>
              <span className="block text-[11px] text-slate-500 mt-0.5">
                {t('clone.chunkedDesc')}
              </span>
            </span>
          </label>

          {showAuth && (
            <div className="grid grid-cols-2 gap-3 p-3 rounded-lg bg-slate-800/40 border border-slate-700/60">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">{t('clone.username')}</label>
                <Input
                  value={username}
                  onChange={(v) => setUsername(v as string)}
                  disabled={busy}
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">{t('clone.password')}</label>
                <Input
                  type="password"
                  value={password}
                  onChange={(v) => setPassword(v as string)}
                  disabled={busy}
                />
              </div>
              <p className="col-span-2 text-[11px] text-slate-500">{t('clone.authHint')}</p>
            </div>
          )}

          {busy && progress?.method === 'clone' && (
            <div className="space-y-1.5">
              <Progress.Line percent={percent} strokeColor="#5b8cff" showInfo />
              {progress.message && (
                <div className="text-[11px] text-slate-400 truncate" title={progress.message}>
                  {progress.message}
                </div>
              )}
            </div>
          )}

          {showLog && (
            <div className="rounded-lg border border-slate-700/70 bg-[var(--bg)] overflow-hidden">
              <button
                type="button"
                className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-slate-800/60 transition-colors"
                onClick={() => setLogExpanded((v) => !v)}
              >
                <span
                  className={`text-[10px] text-slate-400 transition-transform ${
                    logExpanded ? 'rotate-90' : ''
                  }`}
                >
                  ▶
                </span>
                <span className="text-xs font-semibold text-slate-200">{t('clone.log')}</span>
                <span className="text-[10px] text-slate-500">
                  {t('clone.logLines', { count: cloneLogs.length })}
                </span>
                {busy && (
                  <span className="ml-auto text-[10px] text-blue-300 animate-pulse">
                    {t('clone.autoScroll')}
                  </span>
                )}
              </button>
              {logExpanded && (
                <div
                  ref={logRef}
                  className="clone-log-box h-44 overflow-y-auto px-3 py-2 border-t border-slate-800 mono text-[11px] leading-5 select-text"
                >
                  {cloneLogs.length === 0 ? (
                    <div className="text-slate-600">{t('clone.waiting')}</div>
                  ) : (
                    cloneLogs.map((entry) => (
                      <div
                        key={entry.id}
                        className={`flex gap-2 ${
                          entry.level === 'error'
                            ? 'text-red-400'
                            : entry.level === 'info'
                              ? 'text-blue-300'
                              : 'text-slate-300'
                        }`}
                      >
                        <span className="text-slate-600 shrink-0">{entry.time}</span>
                        <span className="break-all">{entry.message}</span>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          )}

          {error && (
            <div className="text-xs text-red-400 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2 space-y-1.5">
              <div>{error}</div>
              {canResume && (
                <div className="text-[11px] text-slate-300 leading-relaxed">
                  {t('clone.resumeHint')}{' '}
                  <button
                    type="button"
                    className="text-blue-300 hover:text-blue-200 underline"
                    onClick={() => openSettings('proxy')}
                  >
                    {t('clone.resumeHintTail')}
                  </button>{' '}
                  {t('clone.resumeHintEnd')}
                </div>
              )}
            </div>
          )}
        </div>
      </Modal.Body>
      <Modal.Footer>
        <Button appearance="primary" onClick={submit} loading={busy} disabled={busy}>
          {canResume || existingClone ? t('clone.continue') : t('clone.start')}
        </Button>
        <Button appearance="subtle" onClick={handleClose} disabled={busy}>
          {t('common.cancel')}
        </Button>
      </Modal.Footer>
    </Modal>
  )
}
