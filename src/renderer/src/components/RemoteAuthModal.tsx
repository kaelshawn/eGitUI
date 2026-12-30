import type { JSX } from 'react'
import type { KeyboardEvent } from 'react'
import { useState } from 'react'
import { Button, Modal } from 'rsuite'
import { useT } from '../i18n'

interface RemoteAuthModalProps {
  open: boolean
  busy: boolean
  initialUsername?: string
  initialPassword?: string
  errorKind?: 'forbidden' | 'unauthorized' | null
  errorDetail?: string | null
  onClose: () => void
  onSubmit: (credentials: { username: string; password: string }) => void
}

export default function RemoteAuthModal({
  open,
  busy,
  initialUsername = '',
  initialPassword = '',
  errorKind = null,
  errorDetail = null,
  onClose,
  onSubmit
}: RemoteAuthModalProps): JSX.Element {
  const t = useT()
  const [username, setUsername] = useState(initialUsername)
  const [password, setPassword] = useState(initialPassword)

  const submit = (): void => {
    if (!username.trim() || !password) return
    onSubmit({ username: username.trim(), password })
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Enter') submit()
  }

  return (
    <Modal open={open} onClose={onClose} size="xs">
      <Modal.Header>
        <Modal.Title>{t('repo.authTitle')}</Modal.Title>
      </Modal.Header>
      <Modal.Body>
        <div className="space-y-3">
          {errorDetail && (
            <div className="text-[11px] text-red-300 bg-red-500/10 border border-red-500/30 rounded px-2.5 py-2 leading-relaxed break-words mono">
              {errorDetail}
            </div>
          )}
          {errorKind === 'forbidden' && (
            <div className="text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded px-2.5 py-2 leading-relaxed">
              {t('repo.authForbiddenHint')}
            </div>
          )}
          {errorKind === 'unauthorized' && (
            <div className="text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded px-2.5 py-2 leading-relaxed">
              {t('repo.authRejectedHint')}
            </div>
          )}
          <div className="text-[11px] text-slate-400 leading-relaxed">{t('repo.authHint')}</div>
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">
              {t('repo.authUsername')}
            </label>
            <input
              className="w-full bg-[var(--bg)] border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-blue-500"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              onKeyDown={onKeyDown}
              autoFocus
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">
              {t('repo.authPassword')}
            </label>
            <input
              type="password"
              className="w-full bg-[var(--bg)] border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-blue-500"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder="ghp_..."
            />
          </div>
        </div>
      </Modal.Body>
      <Modal.Footer>
        <Button
          appearance="primary"
          loading={busy}
          disabled={!username.trim() || !password}
          onClick={submit}
        >
          {t('repo.authSubmit')}
        </Button>
        <Button appearance="subtle" onClick={onClose}>
          {t('common.cancel')}
        </Button>
      </Modal.Footer>
    </Modal>
  )
}
