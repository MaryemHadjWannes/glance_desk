// Moving a meeting while keeping the event's own UTC offset (the calendar owner's zone).

const OFFSET = /([+-])(\d{2}):?(\d{2})$|Z$/

/** Offset in minutes of an ISO timestamp ("…+04:00" → 240, "…Z" → 0). */
export function offsetMinutes(iso: string): number {
  const m = OFFSET.exec(iso)
  if (!m || iso.endsWith('Z')) return 0
  return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]))
}

/** ISO time with an explicit UTC offset, e.g. 2026-11-25T15:42:00+01:00. */
export function format(ms: number, offsetMin: number): string {
  const local = new Date(ms + offsetMin * 60_000)
  const p = (n: number) => String(n).padStart(2, '0')
  const sign = offsetMin < 0 ? '-' : '+'
  const abs = Math.abs(offsetMin)
  return (
    `${local.getUTCFullYear()}-${p(local.getUTCMonth() + 1)}-${p(local.getUTCDate())}` +
    `T${p(local.getUTCHours())}:${p(local.getUTCMinutes())}:00${sign}${p(Math.floor(abs / 60))}:${p(abs % 60)}`
  )
}

const zones = new Map<string, Intl.DateTimeFormat>()
export function zoneOffset(ms: number, zone: string): number {
  let fmt = zones.get(zone)
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en', { timeZone: zone, timeZoneName: 'longOffset' })
    zones.set(zone, fmt)
  }
  const value = fmt.formatToParts(ms).find(p => p.type === 'timeZoneName')?.value ?? 'GMT'
  return value === 'GMT' ? 0 : offsetMinutes(value)
}

/** Validate the requested wall time on both sides of a clock change. */
export function wallTime(date: string, hour: number, minute: number, offset: number, zone?: string): number {
  const nominal = Date.parse(date + 'T00:00:00Z') + (hour * 60 + minute) * 60000
  if (!zone) return nominal - offset * 60000
  const offsets = new Set([-86400000, 0, 86400000].map(delta => zoneOffset(nominal + delta, zone)))
  const matches = [...offsets]
    .map(o => nominal - o * 60000)
    .filter(ms => ms + zoneOffset(ms, zone) * 60000 === nominal)
  if (matches.length !== 1)
    throw new RangeError(
      'This local time is ambiguous or missing during a clock change. Choose another time.',
    )
  return matches[0]
}

export type Shift = { shiftMin: number } | { at: { hour: number; minute: number } }

/** New start/end for a meeting; the duration is preserved. */
export function shiftMeeting(
  startIso: string,
  endIso: string,
  shift: Shift,
  zone?: string,
): { startIso: string; endIso: string } {
  const offset = zone ? zoneOffset(Date.parse(startIso), zone) : offsetMinutes(startIso)
  const start = Date.parse(startIso)
  const duration = Date.parse(endIso) - start
  let newStart: number
  if ('shiftMin' in shift) {
    newStart = start + shift.shiftMin * 60_000
  } else {
    const local = new Date(start + offset * 60_000)
    newStart = wallTime(local.toISOString().slice(0, 10), shift.at.hour, shift.at.minute, offset, zone)
  }
  return {
    startIso: format(newStart, zone ? zoneOffset(newStart, zone) : offset),
    endIso: format(newStart + duration, zone ? zoneOffset(newStart + duration, zone) : offset),
  }
}

/** "14:30" in the event's own zone. */
export function clockOf(iso: string): string {
  return format(Date.parse(iso), offsetMinutes(iso)).slice(11, 16)
}
