import type { MouseEvent } from 'react'
import { useCallback, useEffect, useState } from 'react'
import type { ContextMenuItem, ContextMenuState } from '../components/ContextMenu'

export function useContextMenu(): {
  menu: ContextMenuState | null
  open: (event: MouseEvent, items: ContextMenuItem[]) => void
  close: () => void
} {
  const [menu, setMenu] = useState<ContextMenuState | null>(null)
  const close = useCallback(() => setMenu(null), [])
  const open = useCallback((event: MouseEvent, items: ContextMenuItem[]): void => {
    event.preventDefault()
    event.stopPropagation()
    setMenu({ x: event.clientX, y: event.clientY, items })
  }, [])

  useEffect(() => {
    if (!menu) return
    const dismiss = (): void => setMenu(null)
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') dismiss()
    }
    document.addEventListener('mousedown', dismiss)
    document.addEventListener('contextmenu', dismiss)
    window.addEventListener('resize', dismiss)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', dismiss)
      document.removeEventListener('contextmenu', dismiss)
      window.removeEventListener('resize', dismiss)
      document.removeEventListener('keydown', onKey)
    }
  }, [menu])

  return { menu, open, close }
}
