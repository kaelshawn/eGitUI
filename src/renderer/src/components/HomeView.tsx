import type { JSX } from 'react'
import { useState } from 'react'
import { Button, Input, InputGroup } from 'rsuite'
import { useAppStore } from '../stores/appStore'
import { baseName } from '../lib/git'
import CloneModal from './CloneModal'
import CreateRepoModal from './CreateRepoModal'
import { useT } from '../i18n'
import { IconClone, IconFolder, IconPlus, IconSearch, IconTrash } from './Icons'

export default function HomeView(): JSX.Element {
  const t = useT()
  const recent = useAppStore((s) => s.recent)
  const openRepository = useAppStore((s) => s.openRepository)
  const removeRecent = useAppStore((s) => s.removeRecent)
  const notify = useAppStore((s) => s.notify)
  const [cloneOpen, setCloneOpen] = useState(false)
  const [createOpen, setCreateOpen] = useState(false)
  const [filter, setFilter] = useState('')

  const handleOpen = async (path?: string): Promise<void> => {
    let target = path
    if (!target) {
      const res = await window.api.selectDirectory({ title: t('home.openDialog') })
      if (res.canceled || !res.path) return
      target = res.path
    }
    const check = await window.api.checkDirectory({ path: target })
    if (!check.exists || !check.hasGit) {
      notify('error', t('home.notGit', { path: target }))
      return
    }
    await openRepository(target)
  }

  const filtered = recent.filter((item) => item.toLowerCase().includes(filter.trim().toLowerCase()))

  return (
    <div className="flex-1 overflow-y-auto home-hero">
      <div className="flex items-start justify-between gap-6 mb-9">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-blue-400 mb-2">
            {t('home.eyebrow')}
          </div>
          <h1 className="home-greeting">{t('home.welcome')}</h1>
          <p className="home-subtitle">{t('home.subtitle')}</p>
        </div>
        <div className="hidden md:flex items-center gap-2 text-[11px] text-slate-500 mono border border-slate-800 rounded-lg px-3 py-2 bg-slate-900/40">
          <span className="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399]" />
          {t('home.ready')}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-10">
        <button className="action-card" onClick={() => void handleOpen()}>
          <span className="action-icon">
            <IconFolder size={19} />
          </span>
          <span className="text-sm font-semibold">{t('home.openLocal')}</span>
          <span className="text-xs text-slate-400 leading-relaxed">
            {t('home.openLocalDesc')}
          </span>
        </button>

        <button className="action-card" onClick={() => setCloneOpen(true)}>
          <span
            className="action-icon"
            style={{ background: 'rgba(163,113,247,0.14)', color: '#a371f7' }}
          >
            <IconClone size={19} />
          </span>
          <span className="text-sm font-semibold">{t('home.clone')}</span>
          <span className="text-xs text-slate-400 leading-relaxed">
            {t('home.cloneDesc')}
          </span>
        </button>

        <button className="action-card" onClick={() => setCreateOpen(true)}>
          <span
            className="action-icon"
            style={{ background: 'rgba(63,185,80,0.14)', color: '#3fb950' }}
          >
            <IconPlus size={19} />
          </span>
          <span className="text-sm font-semibold">{t('home.create')}</span>
          <span className="text-xs text-slate-400 leading-relaxed">
            {t('home.createDesc')}
          </span>
        </button>
      </div>

      <div className="rounded-xl border border-slate-800 bg-[var(--surface)] overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold">{t('home.recent')}</h2>
            <span className="text-[11px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">
              {recent.length}
            </span>
          </div>
          <div className="w-56">
            <InputGroup inside>
              <Input
                placeholder={t('home.filter')}
                size="xs"
                value={filter}
                onChange={(v) => setFilter(v as string)}
              />
              <InputGroup.Addon>
                <IconSearch size={13} />
              </InputGroup.Addon>
            </InputGroup>
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-500">
            {recent.length === 0 ? t('home.noRecent') : t('home.noMatch')}
          </div>
        ) : (
          <div className="p-2">
            {filtered.map((item) => (
              <div
                key={item}
                className="recent-row group"
                onClick={() => void handleOpen(item)}
                title={item}
              >
                <span className="w-8 h-8 rounded-lg bg-slate-800 flex items-center justify-center text-blue-400 shrink-0">
                  <IconFolder size={16} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-medium truncate">{baseName(item)}</div>
                  <div className="text-[11px] text-slate-500 mono truncate">{item}</div>
                </div>
                <button
                  className="p-1.5 rounded text-slate-500 hover:text-red-400 hover:bg-red-500/10 opacity-0 group-hover:opacity-100 transition"
                  onClick={(e) => {
                    e.stopPropagation()
                    removeRecent(item)
                  }}
                  title={t('home.removeRecent')}
                >
                  <IconTrash size={13} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="mt-8 flex items-center justify-between text-[11px] text-slate-600">
        <span>{t('home.footer')}</span>
        <Button appearance="link" size="xs" onClick={() => setCloneOpen(true)}>
          {t('home.cloneUrl')}
        </Button>
      </div>

      <CloneModal open={cloneOpen} onClose={() => setCloneOpen(false)} />
      <CreateRepoModal open={createOpen} onClose={() => setCreateOpen(false)} />
    </div>
  )
}
