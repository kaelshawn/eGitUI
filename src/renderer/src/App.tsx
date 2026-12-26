import type { JSX } from 'react'
import { useEffect } from 'react'
import { useAppStore } from './stores/appStore'
import HomeView from './components/HomeView'
import RepoView from './components/RepoView'
import { IconCpu, IconClose } from './components/Icons'

export default function App(): JSX.Element {
  const view = useAppStore((s) => s.view)
  const busy = useAppStore((s) => s.busy)
  const toast = useAppStore((s) => s.toast)
  const clearToast = useAppStore((s) => s.clearToast)
  const bindProgress = useAppStore((s) => s.bindProgress)

  useEffect(() => {
    bindProgress()
  }, [bindProgress])

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => clearToast(), toast.type === 'error' ? 6000 : 3500)
    return () => clearTimeout(timer)
  }, [toast, clearToast])

  return (
    <div className="app-shell">
      <header className="app-topbar">
        <div className="brand-mark">
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="white"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <circle cx="6" cy="5" r="2.2" />
            <circle cx="6" cy="19" r="2.2" />
            <circle cx="18" cy="7" r="2.2" />
            <path d="M6 7.2v9.6" />
            <path d="M18 9.2c0 4.2-3.2 6-8.2 6.2L8.2 17" />
          </svg>
        </div>
        <span className="brand-title">eGitUI</span>
        <span className="native-badge">
          <IconCpu size={12} /> C++ / libgit2
        </span>
        {busy && (
          <span className="text-[11px] text-blue-300 animate-pulse capitalize">
            {busy.replace(/ing$/, '')}...
          </span>
        )}
        <span className="ml-auto text-[11px] text-slate-500">
          Electron + React + node-addon-api
        </span>
      </header>

      {view === 'home' ? <HomeView /> : <RepoView />}

      {toast && (
        <div className={`toast ${toast.type}`} onClick={clearToast}>
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              toast.type === 'error'
                ? 'bg-red-400'
                : toast.type === 'success'
                  ? 'bg-emerald-400'
                  : 'bg-blue-400'
            }`}
          />
          <span className="flex-1 text-slate-200">{toast.message}</span>
          <IconClose size={13} className="text-slate-500" />
        </div>
      )}
    </div>
  )
}
