import type { JSX } from 'react'
import { useEffect } from 'react'
import appIcon from '../../../resources/icon.png'
import { useAppStore } from './stores/appStore'
import HomeView from './components/HomeView'
import RepoView from './components/RepoView'
import SettingsModal from './components/SettingsModal'
import LanguageSwitcher from './components/LanguageSwitcher'
import ThemeSwitcher from './components/ThemeSwitcher'
import WindowControls from './components/WindowControls'
import { useT } from './i18n'
import { IconCpu, IconClose, IconSettings } from './components/Icons'

export default function App(): JSX.Element {
  const view = useAppStore((s) => s.view)
  const busy = useAppStore((s) => s.busy)
  const toast = useAppStore((s) => s.toast)
  const clearToast = useAppStore((s) => s.clearToast)
  const bindProgress = useAppStore((s) => s.bindProgress)
  const loadSettings = useAppStore((s) => s.loadSettings)
  const settingsOpen = useAppStore((s) => s.settingsOpen)
  const settingsTab = useAppStore((s) => s.settingsTab)
  const openSettings = useAppStore((s) => s.openSettings)
  const closeSettings = useAppStore((s) => s.closeSettings)
  const t = useT()

  useEffect(() => {
    bindProgress()
    void loadSettings()
  }, [bindProgress, loadSettings])

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => clearToast(), toast.type === 'error' ? 6000 : 3500)
    return () => clearTimeout(timer)
  }, [toast, clearToast])

  return (
    <div className="app-shell">
      <header
        className="app-topbar"
        onDoubleClick={(event) => {
          const target = event.target as HTMLElement
          if (target.closest('button, input, select, a, .window-no-drag')) return
          void window.api.windowControls.toggleMaximize()
        }}
      >
        <div className="brand-mark bg-transparent! shadow-none!">
          <img src={appIcon} alt="eGitUI" className="w-full h-full rounded-lg" />
        </div>
        <span className="brand-title">eGitUI</span>
        <span className="native-badge">
          <IconCpu size={12} /> C++ / libgit2
        </span>
        {busy && (
          <span className="text-[11px] text-blue-300 animate-pulse">
            {t('repo.inProgress', { method: busy })}
          </span>
        )}
        <LanguageSwitcher />
        <ThemeSwitcher />
        <button
          className="toolbar-btn h-7! px-2.5!"
          onClick={() => openSettings('proxy')}
          title={t('app.settingsTooltip')}
        >
          <IconSettings size={13} /> {t('common.settings')}
        </button>
        <span className="text-[11px] text-slate-500 window-no-drag">{t('app.stack')}</span>
        <WindowControls />
      </header>

      {view === 'home' ? <HomeView /> : <RepoView />}

      <SettingsModal open={settingsOpen} initialTab={settingsTab} onClose={closeSettings} />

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
