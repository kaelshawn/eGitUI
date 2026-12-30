import { useCallback } from 'react'
import { useLocaleStore } from './store'
import type { Locale } from './store'
import { MESSAGES } from './messages'
import type { MessageKey } from './messages'

export type { Locale, MessageKey }
export { LOCALES, useLocaleStore } from './store'

export type Translate = (key: MessageKey, vars?: Record<string, string | number>) => string

function format(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in vars ? String(vars[name]) : match
  )
}

export function translate(locale: Locale, key: MessageKey, vars?: Record<string, string | number>): string {
  return format(MESSAGES[locale][key] ?? MESSAGES.zh[key] ?? key, vars)
}

export function useT(): Translate {
  const locale = useLocaleStore((s) => s.locale)
  return useCallback(
    (key: MessageKey, vars?: Record<string, string | number>) => translate(locale, key, vars),
    [locale]
  )
}
