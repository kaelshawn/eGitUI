export async function git<T = unknown>(
  method: string,
  args: Record<string, unknown> = {}
): Promise<T> {
  const response = await window.api.git<T>(method, args)
  if (!response.ok || response.data === undefined) {
    throw new Error(response.error || `Git operation "${method}" failed`)
  }
  return response.data
}

export function shortHash(oid: string): string {
  return oid ? oid.slice(0, 7) : ''
}

export function formatTime(seconds: number): string {
  if (!seconds) return ''
  const date = new Date(seconds * 1000)
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function relativeTime(seconds: number): string {
  if (!seconds) return ''
  const diff = Math.floor(Date.now() / 1000) - seconds
  if (diff < 60) return 'just now'
  if (diff < 3600) return `${Math.floor(diff / 60)} min ago`
  if (diff < 86400) return `${Math.floor(diff / 3600)} hours ago`
  if (diff < 604800) return `${Math.floor(diff / 86400)} days ago`
  return formatTime(seconds).slice(0, 10)
}

export function baseName(path: string): string {
  const normalized = path.replace(/\\/g, '/')
  return normalized.split('/').filter(Boolean).pop() || path
}

export function repoNameFromUrl(url: string): string {
  const cleaned = url.trim().replace(/\\/g, '/').replace(/\/+$/, '')
  const name = cleaned.split('/').pop() || ''
  return name.replace(/\.git$/i, '') || 'repository'
}
