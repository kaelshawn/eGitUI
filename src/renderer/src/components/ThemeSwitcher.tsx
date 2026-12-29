import type { JSX } from 'react'
import { useThemeStore } from '../stores/themeStore'
import { useT } from '../i18n'
import { IconSun, IconMoon } from './Icons'

export default function ThemeSwitcher(): JSX.Element {
  const theme = useThemeStore((s) => s.theme)
  const toggleTheme = useThemeStore((s) => s.toggleTheme)
  const t = useT()
  const isDark = theme === 'dark'

  return (
    <button
      className="toolbar-btn !h-7 !px-2"
      onClick={toggleTheme}
      title={isDark ? t('common.themeLight') : t('common.themeDark')}
      aria-label={isDark ? t('common.themeLight') : t('common.themeDark')}
      data-theme-toggle="true"
    >
      {isDark ? <IconSun size={13} /> : <IconMoon size={13} />}
    </button>
  )
}
