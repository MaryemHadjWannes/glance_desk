// Screen layouts for the 576 × 288 glasses display, in the native Even G2 style:
// a dim header line, one thing in the middle, a thin rounded card, a dim hint line.
//
// One thing per glance. Black is see-through on G2, so every lit pixel covers the wearer's
// view: a few words, one big number. Everything else is on demand (swipe, speak, menu).
//
//   header  y 0–38      what you look at (dim) · position or timer (dim)
//   body    y 40–246    one card, or a dot-matrix number plus a card
//   footer  y 250–288   gesture hints, dim
import type {
  AskAnswer,
  BriefResponse,
  CalendarResponse,
  ChatMessage,
  Deck,
  DigestResponse,
  Draft,
  Email,
  FileItem,
  Meeting,
  MeetingNotes,
  TaskItem,
} from '@glance/shared'
import type { IconName } from '../display/icons'
import type { Box, Brightness, ImageBox, Layout, MenuItem, TextBox } from '../display/layout'
import {
  addDays,
  agendaLines,
  dayOf,
  dayTitle,
  duration,
  marksFor,
  monthOf,
  nextMonth,
  weekSummary,
  weekTitle,
} from './calendar'
import { ago, clip, clock, minutesUntil } from './format'

/** Contextual-menu action ids (stable, non-zero). */
export const MenuAction = {
  Brief: 1,
  Chats: 2,
  Digest: 3,
  Files: 4,
  Tasks: 5,
  Cancel: 6,
  Mail: 7,
  Calendar: 8,
  Notes: 9,
  Slides: 10,
  Today: 11,
} as const

/** The contextual menu (tap + hold): ten entries, the G2 maximum, in the order of a work day. */
export const MENU: MenuItem[] = [
  { id: MenuAction.Today, name: 'Today' },
  { id: MenuAction.Brief, name: 'Brief' },
  { id: MenuAction.Calendar, name: 'Calendar' },
  { id: MenuAction.Mail, name: 'Mail' },
  { id: MenuAction.Chats, name: 'Chats' },
  { id: MenuAction.Files, name: 'Files' },
  { id: MenuAction.Tasks, name: 'Tasks' },
  { id: MenuAction.Notes, name: 'Notes' },
  { id: MenuAction.Slides, name: 'Slides' },
  { id: MenuAction.Cancel, name: 'Close' },
]

const CARD_BORDER = { width: 1, color: 9, radius: 8 } as const
const BUTTON_ON = { width: 2, color: 15, radius: 8 } as const
const BUTTON_OFF = { width: 1, color: 4, radius: 8 } as const

/**
 * The left header box captures input on every screen (exactly one capture box per page).
 * With an icon, a 24×24 glyph sits before the title.
 */
function header(left: string, right = '', leftColor: Brightness = 2, icon?: IconName): Box[] {
  const x = icon ? 34 : 0
  return [
    ...(icon ? [glyph(icon)] : []),
    {
      kind: 'text',
      id: 1,
      name: 'hdrL',
      x,
      y: 0,
      w: 420 - x,
      h: 38,
      padding: 5,
      color: leftColor,
      content: clip(left, icon ? 36 : 40),
      capture: true,
    },
    { kind: 'text', id: 2, name: 'hdrR', x: 420, y: 0, w: 156, h: 38, padding: 5, color: 2, content: right },
  ]
}

const glyph = (icon: IconName): ImageBox => ({
  kind: 'image',
  id: 8,
  name: 'hdrIcon',
  x: 6,
  y: 7,
  w: 24,
  h: 24,
  spec: { type: 'glyph', icon },
})

const footer = (text: string): TextBox => ({
  kind: 'text',
  id: 9,
  name: 'footer',
  x: 0,
  y: 250,
  w: 576,
  h: 38,
  padding: 5,
  color: 2,
  content: text,
})

type CardOpts = { y?: number; h?: number; color?: Brightness; id?: number; border?: boolean }
const card = (content: string, o: CardOpts = {}): TextBox => ({
  kind: 'text',
  id: o.id ?? 3,
  name: o.id === 6 ? 'note' : 'card',
  x: 16,
  y: o.y ?? 44,
  w: 544,
  h: o.h ?? 150,
  padding: 8,
  ...(o.border === false ? {} : { border: CARD_BORDER }),
  color: o.color ?? 4,
  content,
})

/** A dim line under a card. */
const note = (content: string, y: number, secondary = false): TextBox => ({
  ...card(content, { id: 6, y, h: 36, color: 2, border: false }),
  padding: 4,
  ...(secondary && { id: 7, name: 'note2' }),
})

const layout = (name: string, boxes: Box[], menu: MenuItem[] = []): Layout => ({ name, boxes, menu })

/** Approximate centring for the proportional firmware font (~9.5 px per char). */
export function center(text: string, width = 576): string {
  const pad = Math.max(0, Math.floor((width / 9.5 - text.length) / 2))
  return ' '.repeat(pad) + text
}

// ---------- screens ----------

export function loadingLayout(text = 'Connecting…'): Layout {
  return layout('loading', [
    ...header('GLANCE DESK', '', 2, 'logo'),
    card(center(text), { y: 100, h: 64 }),
    footer(''),
  ])
}

export function meetingLayout(o: {
  meeting?: Meeting
  now: number
  unread: number
  mail?: number
  notes?: number
  engine?: string
  position: string
  problem?: string
  calendarConnected: boolean
}): Layout {
  // A status strip like the system bar: what waits for you, and who answers.
  const items = [
    ...(o.mail ? [{ icon: 'mail' as const, text: String(o.mail) }] : []),
    ...(o.unread ? [{ icon: 'chat' as const, text: String(o.unread) }] : []),
    ...(o.notes ? [{ icon: 'notes' as const, text: String(o.notes) }] : []),
    ...(o.engine ? [{ icon: 'ai' as const, text: o.engine }] : []),
    { text: o.position },
  ]
  const head: Box[] = [
    ...header('NEXT MEETING', '', 2, 'calendar'),
    { kind: 'image', id: 7, name: 'strip', x: 280, y: 5, w: 288, h: 28, spec: { type: 'strip', items } },
  ]
  const menu = MENU
  if (!o.meeting) {
    const text = !o.calendarConnected
      ? 'Calendar not connected'
      : o.problem
        ? clip(o.problem, 80)
        : 'No more meetings today'
    return layout(
      'meeting-none',
      [...head, card(center(text), { y: 90, h: 80 }), footer('swipe: chats  ·  hold: speak  ·  dbl: exit')],
      menu,
    )
  }
  const mins = minutesUntil(o.meeting.startIso, o.now)
  const live = mins <= 0
  const hero = live
    ? { value: 'NOW', label: `UNTIL ${clock(o.meeting.endIso)}`, fraction: 1 }
    : mins < 100
      ? { value: String(mins), label: 'MIN TO GO', fraction: Math.min(mins, 60) / 60 }
      : {
          value: `${Math.floor(mins / 60)}h${String(mins % 60).padStart(2, '0')}`,
          label: 'TO GO',
          fraction: 1,
        }
  const who = [
    live ? '' : `at ${clock(o.meeting.startIso)}`,
    o.meeting.attendees.slice(0, 2).join(', '),
    o.meeting.location,
  ]
    .filter(Boolean)
    .join(' · ')
  return layout(
    'meeting',
    [
      ...head,
      { kind: 'image', id: 4, name: 'hero', x: 144, y: 40, w: 288, h: 124, spec: { type: 'ring', ...hero } },
      card(clip(o.meeting.title, 44), { y: 168, h: 48 }),
      note(clip(who, 64), 218),
      footer('tap: brief  ·  hold: speak  ·  swipe: chats'),
    ],
    menu,
  )
}

export function briefLayout(meeting: Meeting, brief: BriefResponse | undefined, error?: string): Layout {
  const head = header(`BRIEF · ${clip(meeting.title, 24)}`, clock(meeting.startIso), 2, 'ai')
  if (!brief) {
    return layout('brief-wait', [
      ...head,
      card(center(error ?? 'Preparing your brief…'), { y: 90, h: 80 }),
      footer('dbl: back'),
    ])
  }
  return layout(
    'brief',
    [
      // The writer replaces the start time in the header ("by Claude 0.8s"); the sources get the line.
      ...(brief.engine
        ? header(
            `BRIEF · ${clip(meeting.title, 24)}`,
            `by ${clip(shortEngine(brief.engine).replace(/ \(.*\)$/, ''), 13)}`,
            2,
            'ai',
          )
        : head),
      card(brief.lines.map(l => `• ${clip(l, 60)}`).join('\n'), { h: 158 }),
      note(`built from ${brief.sources.join(', ')}`, 206),
      footer('tap: back  ·  hold: speak  ·  dbl: back'),
    ],
    MENU,
  )
}

export function messageLayout(msg: ChatMessage, position: string, now: number, unread: number): Layout {
  const readonly = msg.chatKind === 'channel'
  const who = msg.from && !readonly ? `${clip(msg.from, 30)}: ` : ''
  const kind = msg.file
    ? 'file summary · sent to the bot'
    : readonly
      ? 'channel · read-only'
      : msg.chatKind === 'private'
        ? 'direct'
        : 'group'
  return layout(
    'message',
    [
      ...header(msg.chatTitle, position, 2, msg.file ? 'doc' : 'chat'),
      card(
        msg.file
          ? msg.text
              .split('\n')
              .slice(0, 3)
              .map(l => clip(l, 56))
              .join('\n')
          : `${who}${clip(msg.text, 230)}`,
        { h: 150 },
      ),
      note(`${ago(now - msg.at)}  ·  ${kind}${unread > 1 ? `  ·  ${unread} unread` : ''}`, 200),
      footer(
        readonly
          ? 'swipe: next  ·  hold: speak  ·  dbl: back'
          : 'tap: reply  ·  hold: say it  ·  swipe: next',
      ),
    ],
    MENU,
  )
}

const TRIAGE = { reply: 'REPLY', act: 'ACT', read: 'READ', archive: 'ARCHIVE' } as const

/** Gmail, one email per glance: who, what about, and what they want (the assistant's one line). */
export function emailLayout(email: Email, position: string, now: number, count: number): Layout {
  const want = email.gist ?? email.snippet
  return layout(
    'email',
    [
      ...header(`${email.important ? '★ ' : ''}${clip(email.from, 30)}`, position, 2, 'mail'),
      card(`${clip(email.subject, 60)}\n→ ${clip(want, 150)}`, { h: 150 }),
      note(
        [
          email.triage ? `${TRIAGE[email.triage.action]} · ${email.triage.rule}` : '',
          ago(now - email.at),
          count > 1 ? `${count} to act on` : '',
        ]
          .filter(Boolean)
          .join('  ·  '),
        200,
      ),
      footer('tap: AI reply  ·  hold: say it / "archive"  ·  swipe: next'),
    ],
    MENU,
  )
}

export function emptyInboxLayout(position: string): Layout {
  return layout(
    'inbox-empty',
    [
      ...header('CHATS', position, 2, 'chat'),
      card(center('● All caught up'), { y: 90, h: 80 }),
      footer('swipe: next  ·  dbl: back'),
    ],
    MENU,
  )
}

export function digestLayout(digest: DigestResponse | undefined, position: string, error?: string): Layout {
  const head = header('DIGEST', position, 2, 'ai')
  if (!digest)
    return layout(
      'digest-wait',
      [...head, card(center(error ?? 'Summarising…'), { y: 90, h: 80 }), footer('swipe: next  ·  dbl: back')],
      MENU,
    )
  if (!digest.lines.length)
    return layout(
      'digest-empty',
      [
        ...head,
        card(center('Nothing new to summarise'), { y: 90, h: 80 }),
        footer('swipe: next  ·  dbl: back'),
      ],
      MENU,
    )
  return layout(
    'digest',
    [
      ...head,
      card(digest.lines.map(l => `• ${clip(l, 62)}`).join('\n'), { h: 158 }),
      note(
        `${digest.count} unread from ${digest.sources.join(', ')}${digest.engine ? `  ·  by ${shortEngine(digest.engine)}` : ''}`,
        206,
      ),
      footer('tap: refresh  ·  swipe: next  ·  dbl: back'),
    ],
    MENU,
  )
}

export function listeningLayout(hint: string, seconds: number): Layout {
  return layout('listening', [
    ...header('LISTENING', `${seconds}s`),
    {
      kind: 'image',
      id: 4,
      name: 'pulse',
      x: 144,
      y: 48,
      w: 288,
      h: 108,
      spec: { type: 'pulse', seed: seconds },
    },
    card(clip(hint, 70), { y: 164, h: 60 }),
    footer('release or tap: send  ·  dbl: cancel'),
  ])
}

/** The native "AI is working" card: a rounded border around the whole screen. */
export function thinkingLayout(heard?: string, step = 'Working'): Layout {
  const lines = [`${step}…`, heard ? `└─ heard: "${clip(heard, 56)}"` : '└─ one moment']
  return layout('thinking', [
    {
      kind: 'text',
      id: 1,
      name: 'work',
      x: 4,
      y: 4,
      w: 568,
      h: 280,
      padding: 14,
      border: { width: 1, color: 9, radius: 10 },
      color: 4,
      content: lines.join('\n'),
      capture: true,
    },
  ])
}

/** Keep every code point, including whitespace. A page budgets five G2 lines of 42 columns (measured in the simulator: ~52 fit). */
export function reviewPages(draft: Draft): string[] {
  const text = [
    draft.title,
    '→ ' + draft.target + (draft.engine ? ' · by ' + draft.engine : ''),
    draft.body,
  ].join('\n')
  const pages: string[] = []
  let page = '',
    rows = 1,
    columns = 0
  for (const ch of text) {
    const width = ch.codePointAt(0)! > 255 ? 2 : 1
    if (columns + width > 42 && ch !== '\n') {
      rows++
      columns = 0
    }
    if (rows > 5) {
      // Break at the last line start when there is one, so a page does not open mid-line.
      const cut = page.lastIndexOf('\n') + 1
      const carry = cut > 0 && page.length - cut < 84 ? page.slice(cut) : ''
      pages.push(page.slice(0, page.length - carry.length))
      page = carry
      rows = 1 + Math.floor(carry.length / 42)
      columns = carry.length % 42
    }
    page += ch
    if (ch === '\n') {
      rows++
      columns = 0
    } else columns += width
  }
  if (page) pages.push(page)
  return pages
}

export function confirmLayout(
  draft: Draft,
  yes: boolean,
  secondsLeft: number,
  page = 0,
  pages = reviewPages(draft),
): Layout {
  const last = page === pages.length - 1
  const button = (id: number, name: string, x: number, label: string, on: boolean): TextBox => ({
    kind: 'text',
    id,
    name,
    x,
    y: 206,
    w: 264,
    h: 44,
    padding: 6,
    border: on ? BUTTON_ON : BUTTON_OFF,
    color: on ? 4 : 1,
    content: center(label, 264),
  })
  return layout('confirm', [
    ...header('Review action', `${page + 1}/${pages.length} · ${secondsLeft}s`, 4),
    card(pages[page], { h: 155 }),
    ...(last
      ? [button(4, 'yes', 16, 'YES · confirm', yes), button(5, 'no', 296, 'NO', !yes)]
      : [note('Tap for next page', 202)]),
    footer(
      last
        ? 'swipe: choose  ·  tap: confirm  ·  dbl: cancel'
        : 'tap: next  ·  swipe up: back  ·  dbl: cancel',
    ),
  ])
}

export function answerLayout(a: AskAnswer, item = 0): Layout {
  if (a.checklist) {
    const line = a.checklist[item]
    return layout(a.view ?? 'requirements', [
      ...header(
        a.view === 'daily'
          ? 'DAILY BRIEF'
          : a.view === 'commitments'
            ? 'FOLLOW-UPS'
            : a.view === 'search'
              ? 'WORKSPACE SEARCH'
              : 'REQUIREMENTS',
        line ? `${item + 1}/${a.checklist.length}` : '',
        2,
        'doc',
      ),
      card(
        clip(line ?? a.notice ?? (a.view ? 'Nothing to show yet.' : 'No explicit requirements found.'), 160),
        { y: 50, h: 120 },
      ),
      note([a.evidence?.[item]?.category, a.evidence?.[item]?.location].filter(Boolean).join(' · '), 168),
      note(
        a.view
          ? (a.notice ?? 'rules · open Today for details')
          : `from: ${clip(a.source ?? '', 41)}${a.notice ? ' · ' + (a.source?.startsWith('Telegram') ? 'summary only' : 'limited text') : ''}`,
        198,
        true,
      ),
      footer(a.checklist.length > 1 ? 'swipe: next or previous  ·  tap: ok' : 'tap: ok'),
    ])
  }
  if (!a.found) {
    return layout('answer-none', [
      ...header('ANSWER', a.engine ?? '', 2, 'ai'),
      card(center('Not in your notes'), { y: 80, h: 70 }),
      note(center(a.notice ?? 'Nothing was guessed.'), 156),
      footer('tap: ok  ·  hold: ask again'),
    ])
  }
  if (a.general) {
    return layout('answer-general', [
      ...header(`ASK ${(a.engine ?? 'AI').toUpperCase()}`, '', 2, 'ai'),
      card(clip(a.answer, 160), { y: 50, h: 120 }),
      note('general knowledge  ·  not from your notes', 176),
      footer('tap: ok  ·  hold: ask again'),
    ])
  }
  const fromCalendar = a.source === 'Calendar'
  return layout('answer', [
    ...header(fromCalendar ? 'CALENDAR' : 'ANSWER', '', 2, fromCalendar ? 'calendar' : 'notes'),
    card(clip(a.answer, 160), { y: 50, h: 120 }),
    note(`from: ${clip(a.source ?? '', 50)}${a.engine && !fromCalendar ? `  ·  ${a.engine}` : ''}`, 176),
    ...(a.evidence?.[0] || a.notice
      ? [note(clip([a.evidence?.[0]?.location, a.notice].filter(Boolean).join(' · '), 72), 200, true)]
      : []),
    footer(a.day ? 'tap: open in calendar  ·  hold: ask again' : 'tap: ok  ·  hold: ask again'),
  ])
}

// ---------- calendar ----------

export type CalendarView = 'agenda' | 'week' | 'months'
const CAL_FOOTER = 'tap: week  ·  swipe: day  ·  hold: ask  ·  dbl: back'
const monthBox = (
  id: number,
  name: string,
  x: number,
  month: string,
  cal: CalendarResponse | undefined,
  selected: string,
): ImageBox => ({
  kind: 'image',
  id,
  name,
  x,
  y: 44,
  w: 288,
  h: 144,
  spec: { type: 'month', month, today: cal?.today, selected, marks: marksFor(cal, month) },
})

/** Month grid on the left, the selected day's meetings on the right. */
export function calendarLayout(
  view: CalendarView,
  cal: CalendarResponse | undefined,
  selected: string,
  position?: string,
): Layout {
  const day = dayOf(cal, selected)
  const count = day?.meetings.length ?? 0
  const summary = !cal
    ? 'Loading your calendar…'
    : count
      ? `${count} meeting${count > 1 ? 's' : ''} · ${duration(day!.busyMin)}`
      : 'No meetings · free'
  const name = position ? 'calendar-card' : `calendar-${view}`
  if (view === 'months') {
    return layout(
      name,
      [
        ...header(`MONTHS · ${dayTitle(selected)}`, position ?? '3/3 views', 2, 'calendar'),
        monthBox(4, 'month1', 0, monthOf(selected), cal, selected),
        monthBox(5, 'month2', 288, nextMonth(monthOf(selected)), cal, selected),
        note(`${dayTitle(selected)}  ·  ${summary}`, 196),
        footer(position ? 'tap: open  ·  swipe: next' : 'tap: day view  ·  swipe: month  ·  dbl: back'),
      ],
      MENU,
    )
  }
  if (view === 'week') {
    const w = weekSummary(cal, selected)
    const sel = w.days.findIndex(d => d.date === selected)
    const busiest = w.busiest >= 0 ? w.days[w.busiest] : undefined
    const lines = [
      busiest ? `Busiest: ${dayTitle(busiest.date)}` : 'No meetings this week',
      busiest ? `  ${busiest.count} meetings · ${duration(busiest.min)}` : '',
      w.free.length
        ? `Free: ${w.free.map(d => dayTitle(d).slice(0, 6)).join(', ')}`
        : 'Free: no free work day',
      `Total: ${w.total.count} meetings · ${duration(w.total.min)}`,
    ].filter(Boolean)
    return layout(
      name,
      [
        ...header(`WEEK · ${weekTitle(w.monday)}`, position ?? '2/3 views', 2, 'calendar'),
        {
          kind: 'image',
          id: 4,
          name: 'week',
          x: 8,
          y: 44,
          w: 288,
          h: 144,
          spec: {
            type: 'week',
            days: w.days.map(d => ({
              label: d.label,
              date: d.day,
              min: d.min,
              free: d.free,
              today: d.today,
            })),
            busiest: w.busiest,
            selected: sel,
          },
        },
        { ...card(lines.join('\n'), { y: 44, h: 144 }), x: 304, w: 264 },
        note(`${dayTitle(selected)}  ·  ${summary}`, 196),
        footer(position ? 'tap: open  ·  swipe: next' : 'tap: 2 months  ·  swipe: week  ·  dbl: back'),
      ],
      MENU,
    )
  }
  const lines = day ? agendaLines(day.meetings, 5) : []
  return layout(
    name,
    [
      ...header(
        position ? `CALENDAR · ${dayTitle(selected)}` : `DAY · ${dayTitle(selected)}`,
        position ?? '1/3 views',
        2,
        'calendar',
      ),
      monthBox(4, 'month', 0, monthOf(selected), cal, selected),
      {
        ...card(lines.length ? lines.map(l => clip(l, 28)).join('\n') : center('Free day', 264), {
          y: 44,
          h: 144,
          color: lines.length ? 4 : 2,
        }),
        x: 296,
        w: 272,
      },
      note(summary, 196),
      footer(position ? 'tap: open calendar  ·  swipe: next' : CAL_FOOTER),
    ],
    MENU,
  )
}

/** Where a swipe goes: the next day, the next week, or the same day next month. */
export const stepDate = (view: CalendarView, date: string, dir: 1 | -1) =>
  view === 'agenda' ? addDays(date, dir) : view === 'week' ? addDays(date, 7 * dir) : addMonths(date, dir)

function addMonths(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number)
  const first = new Date(Date.UTC(y, m - 1 + n, 1))
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate()
  first.setUTCDate(Math.min(d, last))
  return first.toISOString().slice(0, 10)
}

/**
 * The writer, short enough for one line: "Claude · claude-haiku-4-5 · 0.8s" → "Claude 0.8s",
 * "rules · Claude: HTTP 429" → "rules (Claude failed)", "rules · no AI key" → "rules".
 */
export function shortEngine(engine: string): string {
  const parts = engine.split(' · ')
  if (parts[0] === 'rules')
    return parts[1]?.includes(':') ? `rules (${parts[1].split(':')[0]} failed)` : 'rules'
  const time = parts.find(p => /^\d+(\.\d+)?s$/.test(p))
  return time ? `${parts[0]} ${time}` : parts[0]
}

// ---------- files and tasks: a list, one row selected ----------

/** Up to 5 rows around the selection, "▶" on the selected one. */
function rows<T>(items: T[], sel: number, line: (t: T) => string, width = 52): string {
  const start = Math.max(0, Math.min(sel - 2, items.length - 5))
  return items
    .slice(start, start + 5)
    .map((t, i) => `${start + i === sel ? '▶' : '  '} ${clip(line(t), width)}`)
    .join('\n')
}

export function filesLayout(files: FileItem[] | undefined, sel: number, error?: string): Layout {
  const head = header('FILES', files?.length ? `${sel + 1}/${files.length}` : '', 2, 'doc')
  if (!files?.length) {
    return layout(
      'files-empty',
      [
        ...head,
        card(center(error ?? (files ? 'No files yet' : 'Loading…')), { y: 70, h: 70 }),
        note(center('Send a PDF, Word or PowerPoint file to the bot.'), 150),
        footer('dbl: back'),
      ],
      MENU,
    )
  }
  const fresh = files.filter(f => !f.opened).length
  return layout(
    'files',
    [
      ...head,
      card(
        rows(
          files,
          sel,
          f => `${f.opened ? '○' : '●'} ${f.name}  ·  ${f.source === 'drive' ? 'Drive' : 'Telegram'}`,
        ),
        {
          h: 150,
        },
      ),
      note(`${fresh ? `${fresh} new  ·  ` : ''}● new  ○ opened`, 200),
      footer('tap: summary  ·  swipe: next  ·  dbl: back'),
    ],
    MENU,
  )
}

export function fileLayout(file: FileItem | undefined, error?: string): Layout {
  const summary = file?.summary?.length
    ? file.summary
        .slice(0, 4)
        .map(l => `• ${clip(l, 50)}`)
        .join('\n')
    : center(error ?? 'Reading the file…')
  return layout(
    'file',
    [
      ...header(
        `FILE · ${clip(file?.name ?? '', 30)}`,
        file?.source === 'drive' ? 'Drive' : 'Telegram',
        2,
        'doc',
      ),
      card(summary, { h: 150 }),
      note(
        file?.notice ||
          (file?.source === 'telegram'
            ? 'Saved Telegram summary'
            : file?.engine
              ? `summary by ${shortEngine(file.engine)}`
              : ''),
        200,
      ),
      footer('hold: ask, email or share  ·  double-tap: back'),
    ],
    MENU,
  )
}

export function tasksLayout(
  tasks: TaskItem[] | undefined,
  sel: number,
  message?: string,
  error?: string,
): Layout {
  const open = tasks?.filter(t => !t.done).length ?? 0
  const head = header('TASKS · Notion', tasks?.length ? `${open} open` : '', 2, 'check')
  if (!tasks?.length) {
    return layout(
      'tasks-empty',
      [
        ...head,
        card(center(error ?? (tasks ? 'No tasks' : 'Loading…')), { y: 70, h: 70 }),
        note(center('Hold and say "add task …"'), 150),
        footer('hold: speak  ·  dbl: back'),
      ],
      MENU,
    )
  }
  return layout(
    'tasks',
    [
      ...head,
      card(
        rows(tasks, sel, t => `${t.done ? '☑' : '☐'} ${t.title}`),
        { h: 150 },
      ),
      note(message ?? 'tap ticks or unticks in Notion', 200),
      footer('tap: tick  ·  swipe: next  ·  hold: add  ·  dbl: back'),
    ],
    MENU,
  )
}

// ---------- meeting notes ----------

export function notesLayout(notes: MeetingNotes | undefined, error?: string): Layout {
  const head = header(
    `NOTES · ${clip(notes?.title ?? '', 26)}`,
    notes ? String(notes.lines.length) : '',
    2,
    'notes',
  )
  if (!notes || !notes.lines.length) {
    return layout(
      'notes-empty',
      [
        ...head,
        card(center(error ?? (notes ? 'No notes yet' : 'Loading…')), { y: 70, h: 70 }),
        note(center('Hold and say what to remember. Tap later to share.'), 150),
        footer('hold: dictate  ·  dbl: back'),
      ],
      MENU,
    )
  }
  const last = notes.lines.slice(-5)
  return layout(
    'notes',
    [
      ...head,
      card(last.map(l => `• ${clip(l.text, 58)}`).join('\n'), { h: 150 }),
      note(
        notes.lines.length > 5
          ? `+ ${notes.lines.length - 5} earlier  ·  the AI cleans them up before sharing`
          : 'the AI cleans them up before sharing',
        200,
      ),
      footer('hold: add  ·  tap: share to Telegram  ·  dbl: back'),
    ],
    MENU,
  )
}

// ---------- presenter ----------

const PAGE_LINES = 7
const LINE_CHARS = 56

/** Word-wraps speaker notes into pages that fit the card. */
export function paginate(text: string, lines = PAGE_LINES, width = LINE_CHARS): string[] {
  const out: string[] = []
  for (const para of text.split('\n')) {
    if (!para.trim()) {
      if (out.length && out.at(-1) !== '') out.push('')
      continue
    }
    let line = ''
    // Words longer than a line (URLs) are cut so a page never overflows.
    const words = para
      .trim()
      .split(/\s+/)
      .flatMap(w => w.match(new RegExp(`.{1,${width}}`, 'g')) ?? [])
    for (const word of words) {
      if (line && (line + ' ' + word).length > width) {
        out.push(line)
        line = word
      } else line = line ? `${line} ${word}` : word
    }
    if (line) out.push(line)
  }
  while (out.at(-1) === '') out.pop()
  const pages: string[] = []
  for (let i = 0; i < out.length; i += lines)
    pages.push(
      out
        .slice(i, i + lines)
        .join('\n')
        .replace(/^\n+/, ''),
    )
  return pages.length ? pages : ['']
}

const mmss = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

export function presentLayout(deck: Deck, slide: number, page: number, elapsedMs: number): Layout {
  const s = deck.slides[slide]
  const pages = paginate(s.notes)
  const more =
    page < pages.length - 1 ? 'tap: more' : slide < deck.slides.length - 1 ? 'tap: next slide' : 'tap: end'
  return layout(
    'present',
    [
      ...header(
        `${mmss(elapsedMs)}   ${clip(s.title, 30)}`,
        `${slide + 1}/${deck.slides.length}`,
        4,
        'slides',
      ),
      {
        ...card(pages[page] || '(no notes for this slide)', {
          y: 44,
          h: 196,
          border: false,
          color: pages[page] ? 4 : 1,
        }),
        x: 6,
        w: 564,
      },
      {
        kind: 'image',
        id: 4,
        name: 'progress',
        x: 8,
        y: 250,
        w: 272,
        h: 30,
        spec: { type: 'progress', total: deck.slides.length, current: slide, page, pages: pages.length },
      },
      { ...footer(`${more}  ·  dbl: back`), x: 288, w: 288 },
    ],
    MENU,
  )
}

export function presentEndLayout(deck: Deck | undefined, elapsedMs: number): Layout {
  if (!deck)
    return layout(
      'slides-empty',
      [
        ...header('SLIDES', '', 2, 'slides'),
        card(center('No presentation yet'), { y: 60, h: 64 }),
        note('Send your notes to the bot: /presentation, then "Slide 1: …"', 132),
        footer('dbl: back'),
      ],
      MENU,
    )
  return layout(
    'present-end',
    [
      ...header(`END · ${clip(deck.title, 30)}`, mmss(elapsedMs), 2, 'slides'),
      card(center(`● ${deck.slides.length} slides in ${mmss(elapsedMs)}`), { y: 70, h: 64 }),
      note(center('Thank the room, then take questions.'), 140),
      footer('tap: start again  ·  dbl: back'),
    ],
    MENU,
  )
}

export function deckStartLayout(deck: Deck): Layout {
  const list = deck.slides.slice(0, 6).map((s, i) => `${i + 1}  ${clip(s.title, 44)}`)
  return layout(
    'slides',
    [
      ...header(`SLIDES · ${clip(deck.title, 30)}`, `${deck.slides.length}`, 2, 'slides'),
      card(list.join('\n') + (deck.slides.length > 6 ? `\n+ ${deck.slides.length - 6} more` : ''), {
        h: 170,
      }),
      note(
        `from ${deck.from === 'telegram' ? 'Telegram' : deck.from === 'page' ? 'the companion page' : 'the demo'}`,
        218,
      ),
      footer('tap: start  ·  timer starts  ·  dbl: back'),
    ],
    MENU,
  )
}

/** Asked on the root card before closing, so a stray double-tap never closes the app. */
export function closingLayout(): Layout {
  return layout('closing', [
    ...header('GLANCE DESK', '', 2, 'logo'),
    card(center('Close Glance Desk?'), { y: 80, h: 90 }),
    footer('double-tap: close  ·  tap: stay'),
  ])
}

export function resultLayout(ok: boolean, text: string): Layout {
  return layout('result', [
    ...header(ok ? 'DONE' : 'NOT DONE'),
    card(center(`${ok ? '●' : '○'} ${clip(text, 60)}`), { y: 80, h: 90 }),
    footer('tap: continue'),
  ])
}
