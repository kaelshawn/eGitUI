import type { JSX } from 'react'
import { useState } from 'react'
import { Button, Checkbox, Input, Modal } from 'rsuite'
import { useAppStore } from '../stores/appStore'
import { useT } from '../i18n'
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
  const t = useT()
  const openRepository = useAppStore((s) => s.openRepository)
  const notify = useAppStore((s) => s.notify)

  const chooseDir = async (): Promise<void> => {
    const result = await window.api.selectDirectory({ title: t('create.chooseFolder') })
    if (!result.canceled && result.path) {
      setPath(result.path)
      setError('')
    }
  }

  const submit = async (): Promise<void> => {
    setError('')
    if (!path) {
      setError(t('create.chooseDirError'))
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
        setError(res.error || t('create.error'))
        return
      }
      notify('success', t('create.created'))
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
            <IconPlus size={17} /> {t('create.title')}
          </span>
        </Modal.Title>
      </Modal.Header>
      <Modal.Body>
        <div className="space-y-4 pt-1">
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">
              {t('create.directory')}
            </label>
            <div className="flex gap-2">
              <Input value={path} placeholder={t('create.placeholder')} readOnly />
              <Button onClick={chooseDir} disabled={busy}>
                <IconFolder size={14} /> {t('common.browse')}
              </Button>
            </div>
          </div>
          <Checkbox checked={bare} onChange={(_, checked) => setBare(checked)} disabled={busy}>
            <span className="text-xs">{t('create.bare')}</span>
          </Checkbox>
          {!bare && (
            <>
              <Checkbox
                checked={createReadme}
                onChange={(_, checked) => setCreateReadme(checked)}
                disabled={busy}
              >
                <span className="text-xs">{t('create.readme')}</span>
              </Checkbox>
              {createReadme && (
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    {t('create.initialMessage')}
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
          {t('create.create')}
        </Button>
        <Button appearance="subtle" onClick={onClose} disabled={busy}>
          {t('common.cancel')}
        </Button>
      </Modal.Footer>
    </Modal>
  )
}
