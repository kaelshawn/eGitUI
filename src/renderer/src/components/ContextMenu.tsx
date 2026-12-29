import type { JSX } from 'react'

export interface ContextMenuItem {
  label: string
  onClick: () => void
  disabled?: boolean
  danger?: boolean
  divider?: boolean
}

export interface ContextMenuState {
  x: number
  y: number
  items: ContextMenuItem[]
}

export default function ContextMenu({
  state,
  onClose
}: {
  state: ContextMenuState | null
  onClose: () => void
}): JSX.Element | null {
  if (!state) return null
  const width = 186
  const height = state.items.length * 32 + 8
  const left = Math.max(4, Math.min(state.x, window.innerWidth - width - 4))
  const top = Math.max(4, Math.min(state.y, window.innerHeight - height - 4))
  return (
    <div
      className="context-menu fixed z-[9999] rounded-lg border border-slate-700 bg-[var(--surface-2)] shadow-2xl py-1"
      style={{ left, top, minWidth: width }}
      onMouseDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
    >
      {state.items.map((item, index) => (
        <div key={`${item.label}-${index}`}>
          {item.divider && <div className="my-1 border-t border-slate-700/80" />}
          <button
            type="button"
            disabled={item.disabled}
            className={`w-full text-left px-3 py-1.5 text-xs rounded transition-colors ${
              item.disabled
                ? 'text-slate-600 cursor-not-allowed'
                : item.danger
                  ? 'text-red-300 hover:bg-red-500/15'
                  : 'text-slate-200 hover:bg-blue-500/15 hover:text-blue-200'
            }`}
            onClick={() => {
              onClose()
              item.onClick()
            }}
          >
            {item.label}
          </button>
        </div>
      ))}
    </div>
  )
}
