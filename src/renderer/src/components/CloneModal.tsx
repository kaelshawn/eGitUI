import type { JSX } from 'react'
import { useState } from 'react'
import { Button, Input, Modal, Progress } from 'rsuite'
import { useAppStore } from '../stores/appStore'
import { repoNameFromUrl } from '../lib/git'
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
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const clone = useAppStore((s) => s.clone)
  const progress = useAppStore((s) => s.progress)

  const repoName = url.trim() ? repoNameFromUrl(url) : ''
  const targetPath = parentDir && repoName ? `${parentDir.replace(/[\\/]+$/, '')}\\${repoName}` : ''

  const chooseDir = async (): Promise<void> => {
    const result = await window.api.selectDirectory({ title: 'Select parent folder for clone' })
    if (!result.canceled && result.path) {
      setParentDir(result.path)
      setError('')
    }
  }

  const submit = async (): Promise<void> => {
    setError('')
    if (!url.trim()) {
      setError('Please enter a repository URL.')
      return
    }
    if (!parentDir) {
      setError('Please choose a local folder.')
      return
    }
    const check = await window.api.checkDirectory({ path: targetPath })
    if (check.exists) {
      setError(`Target folder already exists: ${targetPath}`)
      return
    }
    setBusy(true)
    try {
      const ok = await clone({
        url: url.trim(),
        localPath: targetPath,
        branch: branch.trim(),
        username: username.trim(),
        password
      })
      if (ok) {
        setUrl('')
        setBranch('')
        setUsername('')
        setPassword('')
        onClose()
      } else {
        setError(useAppStore.getState().toast?.message || 'Clone failed')
      }
    } finally {
      setBusy(false)
    }
  }

  const percent = progress?.method === 'clone' ? progress.percent : 0

  return (
    <Modal open={open} onClose={busy ? () => undefined : onClose} size="md" backdrop="static">
      <Modal.Header>
        <Modal.Title>
          <span className="inline-flex items-center gap-2">
            <IconClone size={17} /> Clone repository
          </span>
        </Modal.Title>
      </Modal.Header>
      <Modal.Body>
        <div className="space-y-4 pt-1">
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">Remote URL</label>
            <Input
              placeholder="https://github.com/kaelshawn/eGitUI.git or local path"
              value={url}
              onChange={(v) => {
                setUrl(v as string)
                setError('')
              }}
              disabled={busy}
            />
            <p className="text-[11px] text-slate-500 mt-1">
              Supports HTTPS, SSH, or a local repository path via libgit2.
            </p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">
              Local destination
            </label>
            <div className="flex gap-2">
              <Input value={parentDir} placeholder="Choose parent folder" readOnly />
              <Button appearance="default" onClick={chooseDir} disabled={busy}>
                <IconFolder size={14} /> Browse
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
                Branch (optional)
              </label>
              <Input
                placeholder="Default branch"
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
                {showAuth ? 'Hide credentials' : 'Authentication options'}
              </button>
            </div>
          </div>

          {showAuth && (
            <div className="grid grid-cols-2 gap-3 p-3 rounded-lg bg-slate-800/40 border border-slate-700/60">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Username</label>
                <Input
                  value={username}
                  onChange={(v) => setUsername(v as string)}
                  disabled={busy}
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Password / Token</label>
                <Input
                  type="password"
                  value={password}
                  onChange={(v) => setPassword(v as string)}
                  disabled={busy}
                />
              </div>
              <p className="col-span-2 text-[11px] text-slate-500">
                Leave blank to use the system credential helper or SSH agent.
              </p>
            </div>
          )}

          {busy && progress?.method === 'clone' && (
            <Progress.Line percent={percent} strokeColor="#5b8cff" showInfo />
          )}

          {error && (
            <div className="text-xs text-red-400 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2">
              {error}
            </div>
          )}
        </div>
      </Modal.Body>
      <Modal.Footer>
        <Button appearance="primary" onClick={submit} loading={busy} disabled={busy}>
          Clone
        </Button>
        <Button appearance="subtle" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
      </Modal.Footer>
    </Modal>
  )
}
