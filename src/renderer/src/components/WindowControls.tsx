import type { JSX } from 'react'
import { useEffect, useState } from 'react'
import { useT } from '../i18n'
import { IconClose, IconMaximize, IconMinimize, IconRestore } from './Icons'

export default function WindowControls(): JSX.Element {
  const t = useT()
  const [maximized, setMaximized] = useState(false)

  useEffect(() => {
    let active = true
    void window.api.windowControls.isMaximized().then((value) => {
      if (active) setMaximized(value)
    })
    const unsubscribe = window.api.windowControls.onMaximizedChange(setMaximized)
    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  return (
    <div className="window-controls window-no-drag">
      <button
        type="button"
        className="window-control"
        data-window-control="minimize"
        title={t('common.minimize')}
        aria-label={t('common.minimize')}
        onClick={() => void window.api.windowControls.minimize()}
      >
        <IconMinimize size={13} />
      </button>
      <button
        type="button"
        className="window-control"
        data-window-control="maximize"
        title={maximized ? t('common.restore') : t('common.maximize')}
        aria-label={maximized ? t('common.restore') : t('common.maximize')}
        onClick={() => void window.api.windowControls.toggleMaximize()}
      >
        {maximized ? <IconRestore size={13} /> : <IconMaximize size={13} />}
      </button>
      <button
        type="button"
        className="window-control close"
        data-window-control="close"
        title={t('common.close')}
        aria-label={t('common.close')}
        onClick={() => void window.api.windowControls.close()}
      >
        <IconClose size={14} />
      </button>
    </div>
  )
}
