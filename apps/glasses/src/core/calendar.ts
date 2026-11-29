// Calendar maths for the views on the glasses (dates are local YYYY-MM-DD strings, no time zone).
import type { CalendarDay, CalendarResponse, Meeting } from '@glance/shared'

const DAY = 86_400_000
const WEEK_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export const addDays = (date: string, n: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10)
export const monthOf = (date: string) => `${date.slice(0, 7)}-01`
export const nextMonth = (month: string) => {
  const d = new Date(`${month}T00:00:00Z`)
  d.setUTCMonth(d.getUTCMonth() + 1)
  return d.toISOString().slice(0, 10)
}
/** 0 = Monday … 6 = Sunday. */
export const weekdayMon = (date: string) => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7
export const mondayOf = (date: string) => addDays(date, -weekdayMon(date))

/** "WED 25 NOV". */
export function dayTitle(date: string): string {
  const d = new Date(`${date}T00:00:00Z`)
  return `${WEEK_LABELS[weekdayMon(date)]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`.toUpperCase()
}
/** "23–29 NOV" (or "30 NOV – 6 DEC"). */
export function weekTitle(monday: string): string {
  const a = new Date(`${monday}T00:00:00Z`)
  const b = new Date(`${addDays(monday, 6)}T00:00:00Z`)
  return (
    a.getUTCMonth() === b.getUTCMonth()
      ? `${a.getUTCDate()}–${b.getUTCDate()} ${MONTHS[b.getUTCMonth()]}`
      : `${a.getUTCDate()} ${MONTHS[a.getUTCMonth()]} – ${b.getUTCDate()} ${MONTHS[b.getUTCMonth()]}`
  ).toUpperCase()
}

/** The event's own local time ("14:30"), as the calendar gives it. */
export const hhmm = (iso: string) => iso.slice(11, 16)

export const duration = (min: number) =>
  min < 60
    ? `${min} min`
    : `${Math.floor(min / 60)} h${min % 60 ? ` ${String(min % 60).padStart(2, '0')}` : ''}`

export function dayOf(cal: CalendarResponse | undefined, date: string): CalendarDay | undefined {
  return cal?.days.find(d => d.date === date)
}

/** True when the loaded range covers every date in [from, from + count). */
export function covers(cal: CalendarResponse | undefined, from: string, count: number): boolean {
  return !!dayOf(cal, from) && !!dayOf(cal, addDays(from, count - 1))
}

/** Meetings per day of a month, for the month grid marks. */
export function marksFor(cal: CalendarResponse | undefined, month: string): number[] {
  const days = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate()
  return Array.from(
    { length: days },
    (_, i) => dayOf(cal, `${month.slice(0, 8)}${String(i + 1).padStart(2, '0')}`)?.meetings.length ?? 0,
  )
}

export type WeekSummary = {
  monday: string
  days: {
    date: string
    label: string
    day: number
    min: number
    count: number
    free: boolean
    today: boolean
  }[]
  busiest: number
  total: { count: number; min: number }
  free: string[]
}

/** Monday-to-Sunday load around `date`: busiest working day, free working days, totals. */
export function weekSummary(cal: CalendarResponse | undefined, date: string): WeekSummary {
  const monday = mondayOf(date)
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = addDays(monday, i)
    const day = dayOf(cal, d)
    const count = day?.meetings.length ?? 0
    return {
      date: d,
      label: WEEK_LABELS[i].slice(0, 2),
      day: Number(d.slice(8)),
      min: day?.busyMin ?? 0,
      count,
      free: i < 5 && count === 0,
      today: d === cal?.today,
    }
  })
  const work = days.slice(0, 5)
  const top = work.reduce((best, d, i) => (d.min > work[best].min ? i : best), 0)
  return {
    monday,
    days,
    busiest: work[top].min > 0 ? top : -1,
    total: { count: days.reduce((n, d) => n + d.count, 0), min: days.reduce((n, d) => n + d.min, 0) },
    free: days.filter(d => d.free).map(d => d.date),
  }
}

export function agendaLines(meetings: Meeting[], max: number): string[] {
  const lines = meetings.slice(0, max).map(m => `${hhmm(m.startIso)}  ${m.title}`)
  if (meetings.length > max) lines.push(`+ ${meetings.length - max} more`)
  return lines
}
