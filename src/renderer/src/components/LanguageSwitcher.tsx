import type { JSX } from 'react'
import { LOCALES, useLocaleStore } from '../i18n'
import type { Locale } from '../i18n'

export default function LanguageSwitcher(): JSX.Element {
  const locale = useLocaleStore((s) => s.locale)
  const setLocale = useLocaleStore((s) => s.setLocale)
  return (
    <select
      className="toolbar-btn !h-7 !px-2 text-[11px] cursor-pointer bg-transparent"
      value={locale}
      onChange={(e) => setLocale(e.target.value as Locale)}
      title="Language / 语言 / Idioma"
      aria-label="Language"
    >
      {LOCALES.map((item) => (
        <option key={item.id} value={item.id} className="bg-[var(--surface-2)] text-slate-200">
          {item.label}
        </option>
      ))}
    </select>
  )
}
