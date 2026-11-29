// Offline demo data. Times are relative to "now" so the demo always has a meeting coming up.
import type { DriveQuery, Email, Meeting, TaskItem } from '@glance/shared'
import { addDays, localDate, startOfDay, weekday } from '../domain/agenda'
import { format } from '../domain/time'
import {
  ServiceError,
  type CalendarProvider,
  type DocsProvider,
  type MailProvider,
  type NotePage,
  type NotesProvider,
} from './types'

const MIN = 60_000

type Slot = [hour: number, minute: number, minutes: number, title: string, who?: string]
/** Recurring demo week, by weekday (0 = Sunday). */
const WEEK: Record<number, Slot[]> = {
  1: [
    [9, 30, 15, 'Team stand-up'],
    [14, 0, 30, '1:1 with Dana', 'Dana Lee'],
  ],
  2: [[11, 0, 45, 'Customer call · Acme', 'Lea Martin']],
  3: [
    [9, 30, 15, 'Team stand-up'],
    [10, 0, 90, 'Sprint planning'],
    [15, 0, 60, 'Design sync', 'Anna Roy'],
    [16, 30, 45, 'Hiring interview'],
  ],
  4: [
    [9, 0, 60, 'Investor prep', 'Sam Ortiz'],
    [13, 0, 60, 'Lunch & learn'],
  ],
  5: [[9, 30, 15, 'Team stand-up']],
}

export function createMockCalendar(now: () => number = Date.now): CalendarProvider & { meetings: Meeting[] } {
  const t0 = now()
  // Like Google Calendar: times carry the owner's UTC offset. The demo follows the viewer's zone
  // (useOffset), so "09:30 stand-up" is 09:30 wherever the page is opened.
  let offset = -new Date(t0).getTimezoneOffset()
  const at = (min: number) => format(Math.floor((t0 + min * MIN) / MIN) * MIN, offset)
  const meetings: Meeting[] = []
  const fixed: Meeting[] = [
    {
      id: 'mock-1',
      title: 'Design review',
      startIso: at(14),
      endIso: at(44),
      location: 'Room 2',
      attendees: ['Anna Roy', 'Tom Becker'],
      description: 'Walk through the onboarding flow mockups. Decide on the pricing page layout.',
    },
    {
      id: 'mock-2',
      title: 'Weekly sync with Dana',
      startIso: at(135),
      endIso: at(165),
      attendees: ['Dana Lee'],
    },
    {
      id: 'mock-3',
      title: 'Investor update call',
      startIso: at(300),
      endIso: at(345),
      location: 'Google Meet',
      attendees: ['Sam Ortiz'],
    },
  ]
  // A realistic recurring week around today (5 weeks back, 6 ahead), for the month views and
  // "which day is busiest / free". Today keeps only the three meetings above.
  function build() {
    const today = localDate(t0, offset)
    const recurring: Meeting[] = []
    for (let d = -35; d <= 42; d++) {
      if (d === 0) continue
      const date = addDays(today, d)
      const week = Math.floor((startOfDay(date, offset) - Date.UTC(2026, 0, 5)) / (7 * 86_400_000))
      for (const [i, [h, m, len, title, who]] of (WEEK[weekday(date)] ?? []).entries()) {
        // Every other Friday has no stand-up: a free day to find.
        if (weekday(date) === 5 && week % 2 === 0) continue
        const start = startOfDay(date, offset) + (h * 60 + m) * MIN
        recurring.push({
          id: `r-${date}-${i}`,
          title,
          startIso: format(start, offset),
          endIso: format(start + len * MIN, offset),
          attendees: who ? [who] : [],
        })
      }
    }
    // Fixed meetings keep their instant (they may have been moved); only their zone changes.
    for (const m of fixed) {
      m.startIso = format(Date.parse(m.startIso), offset)
      m.endIso = format(Date.parse(m.endIso), offset)
    }
    meetings.splice(0, meetings.length, ...fixed, ...recurring)
  }
  build()
  // Like the Google client: what has not ended yet and starts within 36 hours.
  const live = (at: number) =>
    meetings
      .filter(m => Date.parse(m.endIso) > at && Date.parse(m.startIso) < at + 36 * 60 * MIN)
      .sort((a, b) => a.startIso.localeCompare(b.startIso))
  return {
    meetings,
    useOffset(o) {
      if (o === offset) return
      offset = o
      build()
    },
    async range(from, to) {
      return meetings
        .filter(m => Date.parse(m.endIso) > from && Date.parse(m.startIso) < to)
        .sort((a, b) => a.startIso.localeCompare(b.startIso))
    },
    async next(at) {
      return live(at)[0]
    },
    async upcoming(at, limit) {
      return live(at).slice(0, limit)
    },
    async move(id, startIso, endIso) {
      const m = meetings.find(x => x.id === id)
      if (!m) throw new ServiceError('calendar', 'Meeting not found', 404)
      m.startIso = startIso
      m.endIso = endIso
    },
    async create(e) {
      const id = `new-${meetings.length + 1}`
      meetings.push({
        id,
        title: e.title,
        startIso: e.startIso,
        endIso: e.endIso,
        attendees: e.attendees,
        description: e.description,
      })
      return { id }
    },
  }
}

const PAGES: NotePage[] = [
  {
    id: 'n1',
    title: 'Design review notes',
    text: [
      'Goal: pick the onboarding flow for the Q1 release.',
      'Open question: does the pricing page show annual or monthly first? Anna prefers annual.',
      'Tom to bring the usability test results (7 of 9 users finished sign-up).',
      '[ ] Decide on the empty-state illustration',
    ].join('\n'),
  },
  {
    id: 'n2',
    title: 'Q4 roadmap',
    text: [
      'Launch date: December 12.',
      'Beta feedback deadline: November 30.',
      'Owner of the launch checklist: Dana.',
      'Budget for ads: 4,000 EUR.',
    ].join('\n'),
  },
  {
    id: 'n3',
    title: 'Sam Ortiz – investor call prep',
    text: [
      'Sam asked for the retention chart and the new burn estimate.',
      'Runway: 14 months at current spend.',
    ].join('\n'),
  },
]

const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []

function searchPages(pages: NotePage[], query: string, limit: number): NotePage[] {
  const q = new Set(words(query))
  return pages
    .map(p => ({ p, score: words(`${p.title} ${p.title} ${p.text}`).filter(w => q.has(w)).length }))
    .filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(x => x.p)
}

const DOCS: NotePage[] = [
  {
    id: 'd1',
    title: 'Pricing proposal v3',
    source: 'Drive',
    text: [
      'Monthly plan: 10 EUR per seat.',
      'Annual plan: 96 EUR per seat per year (20% off monthly).',
      'Team plan starts at 5 seats.',
      'Decision owner: Anna Roy. Final review at the design review.',
    ].join('\n'),
  },
  {
    id: 'd2',
    title: 'Onboarding spec – Q1',
    source: 'Drive',
    text: [
      'Sign-up in 3 steps: email, workspace name, invite teammates.',
      'Target: 80% of new users finish sign-up.',
      'Empty state shows a 30-second tour.',
    ].join('\n'),
  },
]

/** The demo's "Team folder" in Drive: two documents and a board report. */
const FOLDER = [
  { ...DOCS[0], mime: 'application/vnd.google-apps.document', ageMin: 60 * 26 },
  { ...DOCS[1], mime: 'application/vnd.google-apps.document', ageMin: 60 * 50 },
  {
    id: 'd3',
    title: 'Partner programme – draft.pdf',
    source: 'Drive' as const,
    mime: 'application/pdf',
    ageMin: 60 * 5,
    text: [
      'Partner programme, draft for the February launch.',
      'Partners get 20% of the first-year revenue they bring.',
      'Legal must approve the contract template before 15 January.',
      'Goal: 12 agencies signed by the end of Q1.',
    ].join('\n'),
  },
]

export function createMockDrive(now: () => number = Date.now): DocsProvider {
  const seededAt = now()
  const mime = 'text/plain'
  const samples = [
    [
      'industrial',
      'Cahier industriel.txt',
      '# Sécurité\nLes armoires doivent être verrouillées.\n# Recette\nLa tolérance doit rester inférieure à 0,2 mm.',
    ],
    ['course', 'Support de cours.txt', '# Évaluation\nLe dossier doit être rendu avant le 15 mai.'],
    ['quote', 'Devis atelier.txt', '# Offre\nBudget: 4 800 EUR maximum.'],
    ['minutes', 'Compte rendu.txt', '# Décisions\nAction: préparer la prochaine revue.'],
    ['admin', 'Procédure administrative.txt', '# Accès\nApplicants must use the secure portal.'],
    ...Array.from({ length: 23 }, (_, i) => [
      'archive-' + i,
      'Archive ' + (i + 1) + '.txt',
      'Archived fixture ' + (i + 1),
    ]),
  ].map(([id, title, text], index) => ({
    id,
    title,
    text,
    mime,
    ageMin: 3000 + index * 30,
    section: 'samples',
  }))
  const docs = [...FOLDER, ...samples]
  const metadata = (f: (typeof docs)[number]) => ({
    id: f.id,
    name: f.title,
    mime: f.mime,
    at: seededAt - f.ageMin * MIN,
    url: `https://drive.example/files/${f.id}`,
    size: f.mime === mime ? new TextEncoder().encode(f.text).length : undefined,
  })
  const file = (id: string) => {
    const f = docs.find(x => x.id === id)
    if (!f) throw new ServiceError('Google Drive', 'File not found', 404)
    return f
  }
  const browsing = async (q: DriveQuery) => {
    if (q.folder && q.folder !== 'samples') throw new ServiceError('Google Drive', 'Folder not found', 404)
    const search = q.any || q.name || q.content || q.mime || q.from || q.to
    const matches = (q.folder ? samples : search ? docs : FOLDER)
      .filter(
        f =>
          (!q.any || (f.title + ' ' + f.text).toLowerCase().includes(q.any.toLowerCase())) &&
          (!q.name || f.title.toLowerCase().startsWith(q.name.toLowerCase())) &&
          (!q.content || f.text.toLowerCase().includes(q.content.toLowerCase())) &&
          (!q.mime || f.mime === q.mime) &&
          (!q.from || metadata(f).at >= Date.parse(q.from)) &&
          (!q.to || metadata(f).at < Date.parse(q.to)),
      )
      .sort((a, b) => a.ageMin - b.ageMin)
    const offset = q.cursor ? Number(q.cursor) : 0
    if (!Number.isInteger(offset) || offset < 0)
      throw new ServiceError('Google Drive', 'Invalid page token', 400)
    return {
      files: matches.slice(offset, 25 + offset).map(metadata),
      folders: !q.folder && !search ? [{ id: 'samples', name: 'Validation samples' }] : [],
      cursor: matches.length > offset + 25 ? String(offset + 25) : undefined,
    }
  }
  return {
    search: async (query, limit) => searchPages(DOCS, query, limit),
    browse: browsing,
    metadata: async id => metadata(file(id)),
    async download(id) {
      const f = file(id)
      if (f.mime !== mime)
        throw new ServiceError(
          'Google Drive',
          'Choose a text fixture for an original attachment in the demo',
          415,
        )
      return { name: f.title, mime, bytes: new TextEncoder().encode(f.text) }
    },
    async folder(limit) {
      return FOLDER.slice(0, limit)
        .map(f => ({
          id: f.id,
          name: f.title,
          mime: f.mime,
          at: seededAt - f.ageMin * MIN,
          url: `https://drive.example/files/${f.id}`,
        }))
        .sort((a, b) => b.at - a.at)
    },
    async read(id) {
      const f = file(id)
      return { name: f.title, text: f.text }
    },
  }
}

/** Seeded Gmail inbox: the emails worth acting on before the next meeting. */
export function createMockMail(
  now: () => number = Date.now,
): MailProvider & { sent: { to: string; text: string; subject?: string }[]; archived: string[] } {
  const t0 = now()
  const mail = (
    id: string,
    from: string,
    fromEmail: string,
    subject: string,
    snippet: string,
    ageMin: number,
    important = false,
    category?: string,
  ): Email => ({
    id,
    threadId: `t-${id}`,
    from,
    fromEmail,
    subject,
    snippet,
    at: t0 - ageMin * MIN,
    important,
    category,
  })
  const inbox: Email[] = [
    mail(
      'm1',
      'Anna Roy',
      'anna@northwind.example',
      'Pricing page: annual or monthly first?',
      'Before the design review: I would lead with annual (20% off). Can you confirm by 3pm so Tom can update the mockups?',
      18,
      true,
    ),
    mail(
      'm2',
      'Sam Ortiz',
      'sam@ortiz.vc.example',
      'Thursday call: retention chart',
      'Could you send the retention chart and the new burn estimate before our call on Thursday? A one-pager is enough.',
      55,
      true,
    ),
    mail(
      'm3',
      'Claire Martin',
      'claire@talent-lille.example',
      'Senior full-stack role in Lille (hybrid)',
      'Your profile matches a senior TypeScript role at a Lille scale-up. Are you open to a 20-minute call this week?',
      95,
      false,
      'personal',
    ),
    mail(
      'm4',
      'Dana Lee',
      'dana@northwind.example',
      'Launch checklist v2',
      'I updated the launch checklist. Two items need your sign-off: the legal copy and the press embargo date.',
      140,
      false,
      'updates',
    ),
    mail(
      'm5',
      'Workspace reports',
      'no-reply@reports.example',
      'Your weekly usage report',
      'Your team used 38 seats this week. View the full report in the admin console.',
      200,
    ),
  ]
  const sent: { to: string; text: string; subject?: string }[] = []
  const archived: string[] = []
  return {
    sent,
    archived,
    async unread(limit) {
      return inbox
        .filter(m => !archived.includes(m.id))
        .sort((a, b) => b.at - a.at)
        .slice(0, limit)
    },
    async get(id) {
      return inbox.find(m => m.id === id)
    },
    async reply(email, text) {
      sent.push({ to: email.fromEmail, text })
      archived.push(email.id)
    },
    async archive(id) {
      if (!inbox.some(m => m.id === id)) throw new ServiceError('Gmail', 'Email not found', 404)
      archived.push(id)
    },
    async send(to, subject, text) {
      sent.push({ to: to.join(', '), subject, text })
    },
  }
}

export function createMockNotes(): NotesProvider & { added: string[]; list: TaskItem[] } {
  const added: string[] = []
  const list: TaskItem[] = [
    { id: 't1', title: 'Send the pricing mockups to Anna', done: false },
    { id: 't2', title: 'Book the room for the launch review', done: false },
    { id: 't3', title: 'Review the partner contract', done: false },
    { id: 't4', title: 'Update the onboarding copy', done: true },
  ]
  return {
    added,
    list,
    canAddTask: true,
    async search(query, limit) {
      return searchPages(PAGES, query, limit)
    },
    async findTask(title) {
      return list.some(t => t.title.toLowerCase() === title.toLowerCase())
    },
    async supportsDueDate() {
      return true
    },
    async addTask(title, due) {
      added.push(title)
      list.unshift({ id: `t${list.length + added.length + 10}`, title, done: false, ...(due && { due }) })
      return { url: undefined }
    },
    async tasks(limit) {
      return list.slice(0, limit).map(t => ({ ...t }))
    },
    async setDone(id, done) {
      const t = list.find(x => x.id === id)
      if (!t) throw new ServiceError('notes', 'Task not found', 404)
      t.done = done
    },
  }
}
