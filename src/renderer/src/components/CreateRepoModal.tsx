import type { JSX } from 'react'
import { useState } from 'react'
import { Button, Checkbox, Input, Modal } from 'rsuite'
import { useAppStore } from '../stores/appStore'
import { IconFolder, IconPlus } from './Icons'

interface Props {
  open: boolean
  onClose: () => void
}

export default function CreateRepoModal({ open, onClose }: Props): JSX.Element {
  const [path, setPath] = useState('')
  const [bare, setBare] = useState(false)
  const [createReadme, setCreateReadme] = useState(true)
  const [message, setMessage] = useState('Initial commit')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const openRepository = useAppStore((s) => s.openRepository)
  const notify = useAppStore((s) => s.notify)

  const chooseDir = async (): Promise<void> => {
    const result = await window.api.selectDirectory({ title: 'Select folder for new repository' })
    if (!result.canceled && result.path) {
      setPath(result.path)
      setError('')
    }
  }

  const submit = async (): Promise<void> => {
    setError('')
    if (!path) {
      setError('Please choose a directory.')
      return
    }
    setBusy(true)
    try {
      const res = await window.api.initRepository({
        path,
        bare,
        createReadme: createReadme && !bare,
        initialCommitMessage: message
      })
      if (!res.success) {
        setError(res.error || 'Unable to create repository')
        return
      }
      notify('success', 'Repository initialized')
      if (!bare) {
        await openRepository(path)
      }
      setPath('')
      onClose()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open={open} onClose={busy ? () => undefined : onClose} size="md" backdrop="static">
      <Modal.Header>
        <Modal.Title>
          <span className="inline-flex items-center gap-2">
            <IconPlus size={17} /> Create repository
          </span>
        </Modal.Title>
      </Modal.Header>
      <Modal.Body>
        <div className="space-y-4 pt-1">
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">Directory</label>
            <div className="flex gap-2">
              <Input value={path} placeholder="Choose an empty folder" readOnly />
              <Button onClick={chooseDir} disabled={busy}>
                <IconFolder size={14} /> Browse
              </Button>
            </div>
          </div>
          <Checkbox checked={bare} onChange={(_, checked) => setBare(checked)} disabled={busy}>
            <span className="text-xs">Bare repository (for sharing / remote)</span>
          </Checkbox>
          {!bare && (
            <>
              <Checkbox
                checked={createReadme}
                onChange={(_, checked) => setCreateReadme(checked)}
                disabled={busy}
              >
                <span className="text-xs">Create README.md with an initial commit</span>
              </Checkbox>
              {createReadme && (
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Initial commit message
                  </label>
                  <Input
                    value={message}
                    onChange={(v) => setMessage(v as string)}
                    disabled={busy}
                  />
                </div>
              )}
            </>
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
          Create
        </Button>
        <Button appearance="subtle" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
      </Modal.Footer>
    </Modal>
  )
}
