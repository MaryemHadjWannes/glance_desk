import type {
  CalendarResponse,
  ChatMessage,
  CommandResponse,
  Deck,
  Draft,
  Email,
  FileItem,
  HomeResponse,
  Meeting,
  MeetingNotes,
  TaskItem,
} from '@glance/shared'
import { addDays } from '../src/core/calendar'
import type { ControllerDeps } from '../src/core/controller'

export const T0 = Date.parse('2026-11-24T10:00:00Z')

export const meeting: Meeting = {
  id: 'm1',
  title: 'Design review',
  startIso: new Date(T0 + 14 * 60_000).toISOString(),
  endIso: new Date(T0 + 44 * 60_000).toISOString(),
  location: 'Room 2',
  attendees: ['Anna Roy', 'Tom Becker'],
}

export const msg = (id: string, over: Partial<ChatMessage> = {}): ChatMessage => ({
  id,
  chatId: -100,
  chatTitle: 'Work Group',
  chatKind: 'group',
  from: 'Anna Roy',
  text: `Message ${id}`,
  at: T0 - 5 * 60_000,
  messageId: Number(id.split(':')[1] ?? 1),
  read: false,
  ...over,
})

export const email = (id: string, over: Partial<Email> = {}): Email => ({
  id,
  threadId: `t-${id}`,
  from: 'Sam Ortiz',
  fromEmail: 'sam@x.example',
  subject: 'Retention chart',
  snippet: 'Could you send the retention chart before Thursday?',
  gist: 'Wants the retention chart before Thursday',
  at: T0 - 30 * 60_000,
  important: true,
  ...over,
})

export const home = (over: Partial<HomeResponse> = {}): HomeResponse => ({
  now: T0,
  demo: true,
  meeting,
  unread: 0,
  mail: 0,
  services: { calendar: true, notes: true, telegram: true, ai: true, stt: true, gmail: true, drive: true },
  problems: [],
  ...over,
})

export const draft = (over: Partial<Draft> = {}): Draft => ({
  id: '11111111-1111-1111-1111-111111111111',
  kind: 'task',
  title: 'Add task',
  body: 'Order badges',
  target: 'Notion · Tasks',
  expiresAt: T0 + 60_000,
  ...over,
})

export const FILES: FileItem[] = [
  {
    id: 'tg-1',
    name: 'Q4 notes.pdf',
    source: 'telegram',
    at: T0 - 60_000,
    opened: false,
    summary: ['Revenue up 12%', 'Hire two engineers'],
    engine: 'Claude',
  },
  { id: 'drive:d1', name: 'Roadmap.docx', source: 'drive', at: T0 - 120_000, opened: true },
]

export const TASKS: TaskItem[] = [
  { id: 't1', title: 'Send the pricing mockups', done: false },
  { id: 't2', title: 'Book the room', done: true },
]

/** A scriptable fake of the API: every call is recorded, every response can be overridden. */
/** A calendar around T0's day: one meeting on most work days, Wednesdays busy, one free Friday. */
export function calendarFixture(today = new Date(T0).toISOString().slice(0, 10)): CalendarResponse {
  const from = addDays(today, -40)
  const days = Array.from({ length: 110 }, (_, i) => {
    const date = addDays(from, i)
    const wd = new Date(`${date}T00:00:00Z`).getUTCDay()
    const n = wd === 3 ? 3 : wd === 0 || wd === 6 || (wd === 5 && i % 14 < 7) ? 0 : 1
    const meetings: Meeting[] = Array.from({ length: n }, (_, k) => ({
      id: `${date}-${k}`,
      title: wd === 3 ? ['Stand-up', 'Sprint planning', 'Design sync'][k] : 'Customer call',
      startIso: `${date}T${String(9 + k * 2).padStart(2, '0')}:00:00Z`,
      endIso: `${date}T${String(10 + k * 2).padStart(2, '0')}:00:00Z`,
      attendees: [],
    }))
    return { date, meetings, busyMin: n * 60 }
  })
  return { today, offset: 0, days }
}

export const DECK: Deck = {
  title: 'Q4 review',
  from: 'telegram',
  updatedAt: T0,
  slides: [
    { title: 'Welcome', notes: 'Thank the team.' },
    {
      title: 'Results',
      notes: Array.from({ length: 12 }, (_, i) => `Point ${i + 1} about the results of the quarter.`).join(
        '\n',
      ),
    },
    { title: 'Ask', notes: 'Two reviewers by Friday.' },
  ],
}

export function fakeApi(
  overrides: Partial<ControllerDeps['api']> = {},
  messages: ChatMessage[] = [],
  emails: Email[] = [],
) {
  const calls: { name: string; args: unknown[] }[] = []
  const noteLines: MeetingNotes['lines'] = []
  const rec =
    <T>(name: string, value: () => T | Promise<T>) =>
    async (...args: unknown[]) => {
      calls.push({ name, args })
      return value()
    }
  const api: ControllerDeps['api'] = {
    home: rec('home', () => home({ unread: messages.length })),
    inbox: rec('inbox', () => ({ messages, unread: messages.length })),
    markRead: rec('markRead', () => ({ ok: true })),
    brief: rec('brief', () => ({
      meetingId: 'm1',
      lines: ['Decide pricing layout', 'Anna: clash at 3pm'],
      sources: ['Calendar', 'Notion'],
    })),
    digest: rec('digest', () => ({
      lines: ['Work Group: 2 new'],
      sources: ['Telegram'],
      count: messages.length,
    })),
    stt: rec('stt', () => ({ text: 'add task order badges' })),
    command: rec('command', (): CommandResponse => ({ kind: 'draft', heard: 'x', draft: draft() })),
    replyDraft: rec('replyDraft', () => ({
      draft: draft({
        kind: 'reply',
        title: 'Reply to Anna Roy · Work Group',
        body: 'Yes, 3pm works',
        target: 'Telegram',
      }),
    })),
    confirm: rec('confirm', () => ({ ok: true, message: 'Saved to Notion' })),
    cancel: rec('cancel', () => ({ ok: true })),
    telegram: rec('telegram', () => ({ enabled: false, demo: true, linked: true, chats: [] })),
    mail: rec('mail', () => ({ emails, unread: emails.length })),
    calendar: rec('calendar', () => calendarFixture()),
    notes: rec('notes', (): MeetingNotes => ({
      meetingId: 'm1',
      title: 'Design review',
      lines: [...noteLines],
    })),
    addNote: rec('addNote', () => {
      noteLines.push({ at: T0, text: 'added' })
      return {
        message: `Note ${noteLines.length}`,
        notes: { meetingId: 'm1', title: 'Design review', lines: [...noteLines] },
      }
    }),
    shareNotes: rec('shareNotes', () => ({
      draft: draft({
        kind: 'notes',
        title: 'Share notes · Design review',
        body: '📝 Design review\n• added',
        target: 'Telegram · your bot chat',
      }),
    })),
    deck: rec('deck', () => ({ deck: DECK })),
    markMailSeen: rec('markMailSeen', () => ({ ok: true })),
    emailDraft: rec('emailDraft', () => ({
      draft: draft({
        kind: 'email',
        title: 'Email Sam Ortiz · Re: Retention chart',
        body: 'Hi Sam,\n\nSending it tomorrow morning.\n\nBest',
        target: 'Gmail → sam@x.example',
        engine: 'Claude',
      }),
    })),
    files: rec('files', () => ({ files: FILES.map(f => ({ ...f })) })),
    openFile: rec('openFile', () => ({ file: { ...FILES[0], opened: true } })),
    fileCommand: rec('fileCommand', () => ({
      kind: 'draft' as const,
      heard: 'forward',
      draft: draft({
        kind: 'forward',
        title: 'Forward · Q4 notes.pdf',
        body: '@annaroy please review',
        target: 'Telegram · Team',
      }),
    })),
    tasks: rec('tasks', () => ({ tasks: TASKS.map(t => ({ ...t })) })),
    setTask: rec('setTask', () => ({ ok: true, message: '☑ Send the pricing mockups' })),
    ...overrides,
  } as ControllerDeps['api']
  return { api, calls, count: (name: string) => calls.filter(c => c.name === name).length }
}
