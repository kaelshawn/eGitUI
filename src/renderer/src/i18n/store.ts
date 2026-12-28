import { create } from 'zustand'

export type Locale = 'zh' | 'en' | 'es'

export const LOCALES: { id: Locale; label: string }[] = [
  { id: 'zh', label: '中文' },
  { id: 'en', label: 'English' },
  { id: 'es', label: 'Español' }
]

const STORAGE_KEY = 'egitui.locale'

function readLocale(): Locale {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (saved === 'zh' || saved === 'en' || saved === 'es') return saved
  } catch {
    // ignore storage errors
  }
  return 'zh'
}

interface LocaleState {
  locale: Locale
  setLocale: (locale: Locale) => void
}

const initialLocale = readLocale()
if (typeof document !== 'undefined') {
  document.documentElement.lang = initialLocale
}

export const useLocaleStore = create<LocaleState>((set) => ({
  locale: initialLocale,
  setLocale: (locale) => {
    try {
      localStorage.setItem(STORAGE_KEY, locale)
    } catch {
      // ignore storage errors
    }
    document.documentElement.lang = locale
    set({ locale })
  }
}))
