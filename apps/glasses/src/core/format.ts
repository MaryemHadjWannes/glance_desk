// Small formatting helpers shared by the glasses screens and the companion page.

export const clip = (s: string, max: number): string =>
  s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s

/** "14:30" in the viewer's local time. */
export const clock = (iso: string | number): string =>
  new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })

export function ago(ms: number): string {
  const min = Math.floor(ms / 60_000)
  if (min < 1) return 'just now'
  if (min < 60) return `${min} min ago`
  const h = Math.floor(min / 60)
  return h < 24 ? `${h} h ago` : `${Math.floor(h / 24)} d ago`
}

/** Minutes until an ISO time; negative once it has started. */
export const minutesUntil = (iso: string, now: number): number => Math.ceil((Date.parse(iso) - now) / 60_000)
