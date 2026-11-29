// Calendar questions answered by arithmetic, not by a model: "which is my busiest day?",
// "which day is free next week?", "when am I free tomorrow?", "what's on Thursday?".
// The numbers are exact and the answer is instant; the model is not needed to count meetings.
import type { CalendarDay, Meeting } from '@glance/shared'
import { zoneOffset, wallTime } from './time'

const DAY = 86_400_000
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const WEEKDAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** Working hours used for free slots and free days. */
export const WORK = { startHour: 9, endHour: 18 }

export type When = { kind: 'day'; offset: number } | { kind: 'week'; next: boolean } | { kind: 'month' }
export type CalendarAsk = 'busiest' | 'free' | 'slots' | 'agenda'

/** YYYY-MM-DD of an instant in a zone given by its UTC offset (minutes). */
export const localDate = (ms: number, offset: number) =>
  new Date(ms + offset * 60_000).toISOString().slice(0, 10)
/** Midnight of a local date, as an instant. */
export const startOfDay = (date: string, offset: number, zone?: string) => wallTime(date, 0, 0, offset, zone)
export const addDays = (date: string, n: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10)
/** 0 = Sunday. */
export const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay()
export const isWeekend = (date: string) => weekday(date) === 0 || weekday(date) === 6

/** "Wed 26 Nov". */
export function dayLabel(date: string, today?: string): string {
  if (today && date === today) return 'Today'
  if (today && date === addDays(today, 1)) return 'Tomorrow'
  const d = new Date(`${date}T00:00:00Z`)
  return `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`
}

export const duration = (min: number) =>
  min < 60
    ? `${min} min`
    : `${Math.floor(min / 60)} h${min % 60 ? ` ${String(min % 60).padStart(2, '0')}` : ''}`

/** One entry per local date in [from, from + count), meetings sorted by start. */
export function groupByDay(
  meetings: Meeting[],
  from: string,
  count: number,
  offset: number,
  zone?: string,
): CalendarDay[] {
  const sorted = [...meetings].sort((a, b) => Date.parse(a.startIso) - Date.parse(b.startIso))
  return Array.from({ length: count }, (_, i) => {
    const date = addDays(from, i)
    const start = startOfDay(date, offset, zone),
      end = startOfDay(addDays(date, 1), offset, zone)
    const list = sorted.filter(m => Date.parse(m.endIso) > start && Date.parse(m.startIso) < end)
    let cursor = start,
      busy = 0
    for (const m of list) {
      const left = Math.max(cursor, Date.parse(m.startIso)),
        right = Math.min(end, Date.parse(m.endIso))
      busy += Math.max(0, right - left)
      cursor = Math.max(cursor, right)
    }
    return { date, meetings: list, busyMin: Math.round(busy / 60000) }
  })
}

/** The dates a question covers. "this week" = today and the next 6 days; "next week" = Monday to Sunday. */
export function rangeOf(when: When, today: string): { from: string; count: number } {
  if (when.kind === 'day') return { from: addDays(today, when.offset), count: 1 }
  if (when.kind === 'month') {
    const end = new Date(`${today}T00:00:00Z`)
    end.setUTCMonth(end.getUTCMonth() + 1, 0)
    return { from: today, count: Math.round((end.getTime() - Date.parse(`${today}T00:00:00Z`)) / DAY) + 1 }
  }
  if (!when.next) return { from: today, count: 7 }
  const toMonday = (8 - weekday(today)) % 7 || 7
  return { from: addDays(today, toMonday), count: 7 }
}

const scopeLabel = (when: When) =>
  when.kind === 'week' ? (when.next ? 'next week' : 'this week') : when.kind === 'month' ? 'this month' : ''

/** Free intervals of at least `minGap` minutes inside working hours. */
export function freeSlots(
  day: CalendarDay,
  offset: number,
  now: number,
  minGap = 30,
  work = WORK,
  zone?: string,
): [number, number][] {
  let cursor = Math.max(wallTime(day.date, work.startHour, 0, offset, zone), now)
  const end = wallTime(day.date, work.endHour, 0, offset, zone)
  const slots: [number, number][] = []
  for (const m of day.meetings) {
    const s = Date.parse(m.startIso)
    const e = Date.parse(m.endIso)
    if (e <= cursor) continue
    if (s - cursor >= minGap * 60_000) slots.push([cursor, Math.min(s, end)])
    cursor = Math.max(cursor, e)
    if (cursor >= end) break
  }
  if (end - cursor >= minGap * 60_000) slots.push([cursor, end])
  return slots.filter(([a, b]) => b - a >= minGap * 60_000)
}

const hhmm = (ms: number, offset: number) => new Date(ms + offset * 60_000).toISOString().slice(11, 16)
const count = (n: number) => `${n} meeting${n === 1 ? '' : 's'}`

export type AgendaAnswer = { answer: string; day?: string }

/** The answer to one calendar question, in at most ~15 words. */
export function answerCalendar(
  ask: CalendarAsk,
  when: When,
  days: CalendarDay[],
  ctx: { today: string; offset: number; now: number; zone?: string; work?: typeof WORK },
): AgendaAnswer {
  const clock = (ms: number) => hhmm(ms, ctx.zone ? zoneOffset(ms, ctx.zone) : ctx.offset)
  const label = (d: string) => dayLabel(d, ctx.today)
  if (ask === 'agenda') {
    const day = days[0]
    if (!day?.meetings.length)
      return { answer: `${label(day?.date ?? ctx.today)}: no meetings.`, day: day?.date }
    const list = day.meetings.map(m => `${clock(Date.parse(m.startIso))} ${m.title}`).join(' · ')
    return { answer: `${label(day.date)}: ${list}`, day: day.date }
  }
  if (ask === 'slots') {
    const day = days[0]
    if (!day) return { answer: 'No calendar data for that day.' }
    const slots = freeSlots(day, ctx.offset, ctx.now, 30, ctx.work, ctx.zone)
    if (!slots.length) return { answer: `${label(day.date)}: no free slot of 30 min or more.`, day: day.date }
    const text = slots
      .slice(0, 3)
      .map(([a, b]) => `${clock(a)}–${clock(b)}`)
      .join(', ')
    return { answer: `${label(day.date)} you are free ${text}.`, day: day.date }
  }
  const workdays = days.filter(d => !isWeekend(d.date))
  const pool = workdays.length ? workdays : days
  if (ask === 'busiest') {
    const top = [...pool].sort((a, b) => b.busyMin - a.busyMin || b.meetings.length - a.meetings.length)[0]
    if (!top?.busyMin) return { answer: `No meetings ${scopeLabel(when)}.` }
    return {
      answer: `${label(top.date)}: ${count(top.meetings.length)}, ${duration(top.busyMin)}.`,
      day: top.date,
    }
  }
  // free
  const free = pool.filter(d => d.meetings.length === 0)
  if (free.length) {
    const names = free.slice(0, 3).map(d => label(d.date))
    const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]
    return { answer: `${list} ${free.length > 1 ? 'are' : 'is'} free.`, day: free[0].date }
  }
  const light = [...pool].sort((a, b) => a.busyMin - b.busyMin)[0]
  if (!light) return { answer: 'No working day in that range.' }
  return {
    answer: `No free day ${scopeLabel(when)}. Lightest: ${label(light.date)}, ${count(light.meetings.length)}.`,
    day: light.date,
  }
}

/** "tomorrow" / "on Thursday" / "next monday" → days from today; undefined when no day is named. */
export function parseDayOffset(text: string, todayWeekday: number): number | undefined {
  const t = text.toLowerCase()
  if (/\btoday\b|\bthis afternoon\b|\btonight\b/.test(t)) return 0
  if (/\bday after tomorrow\b/.test(t)) return 2
  if (/\btomorrow\b/.test(t)) return 1
  const m = /\b(next\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/.exec(t)
  if (!m) return undefined
  const target = WEEKDAYS_LONG.findIndex(d => d.toLowerCase() === m[2])
  // "next Thursday" = Thursday of next week (weeks start on Monday); "Thursday" = the coming one.
  if (m[1]) return ((8 - todayWeekday) % 7 || 7) + ((target + 6) % 7)
  return (target - todayWeekday + 7) % 7
}
