// The desk: everything the glasses app can ask for, built from ports
// (calendar, notes, docs, mail, Telegram, AI).
// Rules it enforces:
//  • Reads degrade gracefully: one broken service never blanks the home screen.
//  • Every write (Telegram reply, email reply, archive, Notion task, calendar move) is a Draft first.
//    The server keeps the draft and /confirm takes only its id, so what is sent is exactly what the
//    glasses showed.
//  • Answers come only from the user's notes, documents and calendar, with the source, or "not found".
import { rank } from './domain/relevance'
import { contextIntent, workspaceSearchQuery } from '@glance/shared'
import type {
  AiStatus,
  AskAnswer,
  BriefResponse,
  CalendarResponse,
  ChatMessage,
  CommandResponse,
  ConfirmResponse,
  Contact,
  FileItem,
  FileShare,
  DriveQuery,
  DrivePage,
  ContextItem,
  ContextOptions,
  KnownChat,
  TaskItem,
  Deck,
  DigestResponse,
  Draft,
  Email,
  HomeResponse,
  MailResponse,
  Meeting,
  MeetingNotes,
  Services,
} from '@glance/shared'
import type { Assistant } from './ai/assistant'
import { engineFromText, type Current, type Engines } from './ai/engines'
import { createHeuristicAssistant } from './ai/heuristic'
import { track, type Tracked } from './ai/provenance'
import {
  addDays,
  answerCalendar,
  dayLabel,
  groupByDay,
  localDate,
  parseDayOffset,
  rangeOf,
  startOfDay,
  weekday,
  type CalendarAsk,
  type When,
} from './domain/agenda'
import { executeSteps, type Operation } from './domain/workflow'
import { parseDeck } from './domain/deck'
import { byTriage, triage } from './domain/triage'
import { offsetMinutes, wallTime, zoneOffset } from './domain/time'
import { parseCommand, parseForward } from './domain/command'
import { readable } from './domain/extract'
import { contextFacts, dailyBrief, normalized, type Snapshot } from './domain/context'
import { answerFromEvidence, documentEvidence, explicitRequirements } from './domain/document'
import { clockOf, format, shiftMeeting, type Shift } from './domain/time'
import { HttpError } from './http'
import type {
  Attachment,
  CalendarProvider,
  DocsProvider,
  DocumentText,
  DriveEntry,
  MailProvider,
  NotesProvider,
  NotePage,
} from './providers/types'
import { ServiceError } from './providers/types'
import type { Store } from './store'
import type { TelegramApi } from './telegram/api'
import { durableDrafts, memoryDrafts, type DraftBook } from './drafts'
import type { Inbox } from './telegram/inbox'

export const DRAFT_TTL_MS = 60_000
const BRIEF_CACHE_S = 300
const GIST_CACHE_S = 6 * 3600
const SEEN_TTL_S = 3 * 24 * 3600
export const MAIL_LIMIT = 6
/** How old the shared copy of the Gmail list may be. */
const MAIL_LIST_MS = 60_000
const STOP = new Set([
  'the',
  'and',
  'with',
  'for',
  'meeting',
  'call',
  'sync',
  'weekly',
  'team',
  'review',
  'update',
  'from',
  'about',
])
/** Spoken on an email card: archive instead of replying. */
const ARCHIVE = /^(?:please\s+)?(?:archive|done|clear|skip it|mark (?:as )?done)\b/i

type AttachmentRef = { id: string; name: string; mime: string; size: number; sha256: string }
const fingerprint = async (bytes: Uint8Array) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes)))]
    .map(n => n.toString(16).padStart(2, '0'))
    .join('')

type Action =
  | {
      kind: 'reply'
      chatId: number
      messageId: number
      threadId?: number
      businessConnectionId?: string
      text: string
      messageKey: string
    }
  | { kind: 'deck'; title: string; text: string }
  | { kind: 'task'; title: string; followup?: { key: string; due?: string } }
  | {
      kind: 'move'
      meetingId: string
      etag?: string
      conflicts: string[]
      startIso: string
      endIso: string
      title: string
      team?: { id: number; title: string }
      post?: string
      attendees: string[]
    }
  | { kind: 'email'; email: Email; text: string }
  | { kind: 'archive'; emailId: string; subject: string }
  | { kind: 'notes'; chatId: number; chatTitle: string; text: string; toOwner: boolean }
  | { kind: 'newEmail'; to: string[]; subject: string; text: string; attachment?: AttachmentRef }
  | {
      kind: 'meeting'
      conflicts: string[]
      title: string
      startIso: string
      endIso: string
      attendees: string[]
      chatId?: number
      post?: string
    }
  | { kind: 'remind'; chatId?: number; text: string; emails: string[]; subject: string }
  | {
      kind: 'forward'
      chatId: number
      chatTitle: string
      fileId?: string
      attachment?: AttachmentRef
      name: string
      caption: string
      task?: string
      url?: string
    }

export type StoredDraft = { draft: Draft; action: Action }

export type DeskDeps = {
  drafts?: DraftBook
  zone?: string
  work?: { startHour: number; endHour: number }
  store: Store
  inbox: Inbox
  telegram: TelegramApi
  telegramEnabled: boolean
  calendar?: CalendarProvider
  notes?: NotesProvider
  docs?: DocsProvider
  mail?: MailProvider
  /** Runtime-selectable assistant (Claude, ChatGPT, Gemini…). */
  engines?: Engines
  /** Fixed assistant, used when no engine registry is given (tests). */
  assistant?: Assistant
  sttEnabled: boolean
  /** A speech-to-text key is configured (real transcription, also in the demo). */
  sttLive?: boolean
  demo: boolean
  /** Saved contacts from the configuration (CONTACTS); the ones saved on the phone page win. */
  contacts?: Contact[]
  /** Receipt to the owner's private Telegram chat after a confirmed write. */
  notifyOwner?: (text: string) => Promise<void>
  now?: () => number
}

/** Same word, or the same first 3 letters ("Annah" heard for "Anna" does not need to match). */
const near = (a: string, b: string) =>
  a === b || (a.length > 3 && b.length > 3 && a.slice(0, 3) === b.slice(0, 3))
/**
 * Meetings whose title shares the most words with what was said, if at least half of them:
 * "weekly sync with Annah" still finds "Weekly sync with Anna".
 */
const TITLE_FILLER = new Set(['the', 'and', 'with', 'for', 'our', 'my'])
const titleWords = (s: string) =>
  (s.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []).filter(w => !TITLE_FILLER.has(w))
function bestMatches<T extends { title: string }>(items: T[], said: string): T[] {
  const wanted = titleWords(said)
  const score = (m: T) => wanted.filter(w => titleWords(m.title).some(t => near(t, w))).length
  const best = Math.max(0, ...items.map(score))
  if (best === 0 || best * 2 < wanted.length) return []
  return items.filter(m => score(m) === best)
}
const tokens = (s: string) => (s.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []).filter(w => !STOP.has(w))

const need = <T>(v: T | undefined, what: string): T => {
  if (v === undefined) throw new ServiceError(what, `${what} is not connected`, 503)
  return v
}

const NOTES_TTL_S = 12 * 3600
const FILES_TTL_S = 30 * 24 * 3600
const EMAIL_RE = /^[^\s@<>,]+@[^\s@<>,]+\.[^\s@<>,]+$/

/** The three people the demo can email, invite and remind. */
export const DEMO_CONTACTS: Contact[] = [
  { name: 'Anna Roy', email: 'anna@northwind.example', telegram: '@annaroy' },
  { name: 'Tom Becker', email: 'tom@northwind.example', telegram: '@tombecker' },
  { name: 'Dana Lee', email: 'dana@northwind.example', telegram: '@danalee' },
]

type StoredFile = FileItem & { tgFileId?: string }
const MAX_NOTE_LINES = 40
const DECK_TTL_S = 30 * 24 * 3600
const CALENDAR_MAX_DAYS = 93
type StoredNotes = MeetingNotes & { attendees: string[]; startIso?: string }

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s)

export class Desk {
  private readonly now: () => number
  readonly drafts: DraftBook
  private readonly rules = createHeuristicAssistant()

  constructor(private readonly d: DeskDeps) {
    this.now = d.now ?? Date.now
    this.drafts = d.drafts ?? (d.demo ? memoryDrafts(d.store, this.now) : durableDrafts())
  }

  get services(): Services {
    return {
      calendar: !!this.d.calendar,
      notes: !!this.d.notes,
      telegram: this.d.telegramEnabled,
      ai: !!this.d.engines || !!this.d.assistant,
      stt: this.d.sttEnabled,
      gmail: !!this.d.mail,
      drive: !!this.d.docs,
    }
  }

  /** The chosen assistant, timed, with the rule-based stand-in behind it (see ai/provenance). */
  private async ai(engine?: Current): Promise<Tracked & { label: string }> {
    const c = engine ?? (this.d.engines ? await this.d.engines.current() : undefined)
    // No AI key at all: the rules write briefs, gists and drafts, and say so. Free, and never blank.
    if (!c && !this.d.assistant)
      return { assistant: this.rules, via: () => 'rules · no AI key', label: 'rules' }
    const primary = c?.assistant ?? need(this.d.assistant, 'AI')
    const label = c?.label ?? 'AI'
    return { ...track(primary, this.rules, label, c?.model, this.now), label }
  }

  // ---------- context (read-only unless a suggestion is explicitly prepared) ----------

  private async invalidateContext(): Promise<void> {
    // Version timezone-specific snapshots without changing a completed provider outcome.
    await this.d.store.put('context:revision', crypto.randomUUID()).catch(() => {})
  }

  private async contextSnapshot(tz?: number, fresh = false): Promise<Snapshot> {
    const offset = this.d.zone ? zoneOffset(this.now(), this.d.zone) : Math.round(tz ?? 0)
    this.d.calendar?.useOffset?.(offset)
    const revision = (await this.d.store.get<string>('context:revision')) ?? 'initial'
    const key = `context:snapshot:${offset}:${revision}`
    const cached = fresh ? undefined : await this.d.store.get<Omit<Snapshot, 'chats' | 'notes'>>(key)
    const unavailable: Snapshot['unavailable'] = []
    const read = async <T>(
      source: Snapshot['unavailable'][number],
      value: Promise<T> | undefined,
      otherwise: T,
    ) => {
      if (!value) {
        unavailable.push(source)
        return otherwise
      }
      try {
        return await value
      } catch {
        unavailable.push(source)
        return otherwise
      }
    }
    const chats = read('Telegram', this.d.telegramEnabled ? this.d.inbox.unread() : undefined, [])
    const notes = this.notesKey()
      .then(id => this.d.store.get<StoredNotes>(id))
      .catch(() => undefined)
    if (cached) {
      const opened = new Set((await this.d.store.get<string[]>('files:opened')) ?? [])
      const telegramFiles = (await this.storedFiles()).map(({ tgFileId: _, ...f }) => f)
      return {
        ...cached,
        files: [...cached.files, ...telegramFiles].map(f => ({ ...f, opened: f.opened || opened.has(f.id) })),
        chats: (await chats).slice(0, 30),
        notes: await notes,
        unavailable: [...cached.unavailable, ...unavailable],
      }
    }
    const [meetings, mail, files, tasks, contacts] = await Promise.all([
      read('Calendar', this.d.calendar?.upcoming(this.now(), 6), []),
      read('Gmail', this.d.mail && this.unseenMail(), []),
      read('Drive', this.files(true), []),
      read('Notion', this.d.notes?.tasks ? this.tasks() : undefined, []),
      this.contacts().catch(() => []),
    ])
    if (!this.d.docs) unavailable.push('Drive')
    const cachedSnapshot = {
      meetings,
      mail,
      files: files.filter(f => f.source === 'drive'),
      tasks,
      contacts: contacts.flatMap(c => [c.email, c.name, ...(c.telegram ? [c.telegram] : [])]),
      unavailable: unavailable.filter(source => source !== 'Telegram'),
    }
    if (!fresh) await this.d.store.put(key, cachedSnapshot, 60)
    return { ...cachedSnapshot, files, chats: (await chats).slice(0, 30), notes: await notes, unavailable }
  }

  async today(options: ContextOptions) {
    return dailyBrief(
      await this.contextSnapshot(options.tz),
      options,
      this.now(),
      this.d.zone ?? Math.round(options.tz ?? 0),
      this.d.work ?? { startHour: 9, endHour: 18 },
    )
  }

  async searchContext(query: string, tz?: number) {
    const snapshot = await this.contextSnapshot(tz)
    const unavailable = new Set(snapshot.unavailable)
    const raw = contextFacts(snapshot, true).filter(
      f => f.kind !== 'commitment' && normalized(f.title + ' ' + f.excerpt).includes(normalized(query)),
    )
    const [drive, notion] = await Promise.all([
      this.d.docs?.browse?.({ any: query }).catch(() => {
        unavailable.add('Drive')
        return undefined
      }),
      this.d.notes?.search(query, 4).catch(() => {
        unavailable.add('Notion')
        return []
      }),
    ])
    const rows: ContextItem[] = [
      ...raw.map(({ contact: _, important: __, ...f }) => ({ ...f, why: ['Matched recent workspace data'] })),
      ...(drive?.files.slice(0, 8) ?? []).map((f): ContextItem => ({
        id: 'file/drive:' + f.id,
        ref: 'drive:' + f.id,
        title: f.name,
        excerpt: '',
        kind: 'document',
        source: 'Drive',
        url: f.url,
        why: ['Matched the Drive index'],
      })),
      ...(notion ?? []).map((p): ContextItem => ({
        id: 'page/' + p.id,
        ref: p.id,
        title: p.title,
        excerpt: p.text.slice(0, 480),
        kind: 'document',
        source: 'Notion',
        url: p.url,
        why: ['Matched pages shared with Notion'],
      })),
    ]
    const seen = new Set<string>()
    const results = rows
      .filter(v => {
        if (seen.has(v.id)) return false
        seen.add(v.id)
        return true
      })
      .slice(0, 40)
    return { results, unavailable: [...unavailable], driveMore: !!(drive?.cursor || drive?.incomplete) }
  }

  async prepareContext(id: string, tz?: number): Promise<Draft> {
    const fact = contextFacts(await this.contextSnapshot(tz, true)).find(
      x => x.id === id && x.action === 'followup-task',
    )
    if (!fact) throw new HttpError(404, 'Follow-up is no longer in the authorized context. Refresh Today.')
    const notes = need(this.d.notes, 'Notion')
    if (!notes.canAddTask || !notes.findTask) throw new HttpError(503, 'Configure the Notion Tasks database')
    if (await notes.findTask(fact.title)) throw new HttpError(409, 'A matching Notion task already exists')
    const due = fact.due && (await notes.supportsDueDate?.()) ? fact.due : undefined
    const message = fact.due
      ? due
        ? 'Notion due date: ' + due
        : 'Source date: ' + fact.due + ' · no compatible Notion date property'
      : 'No explicit date in the source'
    const key = await fingerprint(new TextEncoder().encode(normalized(fact.title)))
    return this.keep(
      {
        kind: 'task',
        title: 'Prepare a follow-up task',
        target: 'Notion · Tasks',
        body: [
          fact.title,
          message,
          'Source: ' + fact.source,
          fact.actor && 'Source author: ' + fact.actor,
          fact.responsibility === 'unassigned' && 'Owner not established. Create a personal tracking task?',
          fact.excerpt,
        ]
          .filter(Boolean)
          .join('\n'),
      },
      { kind: 'task', title: fact.title, followup: { key, due } },
    )
  }

  // ---------- reads ----------

  async home(opts: { tz?: number } = {}): Promise<HomeResponse> {
    if (opts.tz !== undefined) await this.offset(opts.tz)
    const problems: string[] = []
    const guard = async <T>(what: string, p: Promise<T> | undefined, fallback: T): Promise<T> => {
      try {
        return (await p) ?? fallback
      } catch (err) {
        problems.push(`${what}: ${(err as Error).message}`)
        return fallback
      }
    }
    const [upcoming, unread, mail, engine] = await Promise.all([
      guard('calendar', this.d.calendar?.upcoming(this.now(), 4), [] as Meeting[]),
      this.d.telegramEnabled ? this.d.inbox.unread().then(m => m.length) : 0,
      guard(
        'gmail',
        this.unseenMail().then(m => m.length),
        0,
      ),
      this.d.engines
        ? this.d.engines
            .current()
            .then(c => c.label)
            .catch(() => undefined)
        : undefined,
    ])
    return {
      now: this.now(),
      demo: this.d.demo,
      meeting: upcoming[0],
      upcoming,
      unread,
      mail,
      engine,
      voice: this.d.sttLive ? 'live' : this.d.sttEnabled ? 'scripted' : 'off',
      services: this.services,
      problems,
    }
  }

  /** Unread messages from watched chats. */
  async inbox(): Promise<{ messages: ChatMessage[]; unread: number }> {
    const messages = await this.d.inbox.unread()
    return { messages, unread: messages.length }
  }

  async markRead(ids: string[]): Promise<void> {
    await this.d.inbox.markRead(ids)
  }

  // ---------- Gmail: inbox in 30 seconds ----------

  private async seen(): Promise<string[]> {
    return (await this.d.store.get<string[]>('mail:seen')) ?? []
  }

  private async unseenMail(): Promise<Email[]> {
    if (!this.d.mail) return []
    const [list, seen] = await Promise.all([this.mailList(), this.seen()])
    const skip = new Set(seen)
    // Ranked by named rules (questions with a deadline first), then important, then newest.
    return list
      .filter(e => !skip.has(e.id))
      .map(e => ({ ...e, triage: triage(e) }))
      .sort(byTriage)
      .slice(0, MAIL_LIMIT)
  }

  /**
   * Gmail is asked at most once a minute: the home screen, the mail list, the phone page and a
   * simulator all poll, and they share this copy. Swiped, replied and archived mail is filtered
   * out by `mail:seen`, so the copy never shows something already handled.
   */
  private async mailList(): Promise<Email[]> {
    const mail = this.d.mail!
    const cached = await this.d.store.get<{ at: number; list: Email[] }>('mail:list')
    if (cached && this.now() - cached.at < MAIL_LIST_MS) return cached.list
    const list = await mail.unread(MAIL_LIMIT * 2)
    await this.d.store.put('mail:list', { at: this.now(), list }, 120)
    return list
  }

  /** The emails worth acting on, each with a one-line gist from the assistant (cached). */
  async mail(): Promise<MailResponse> {
    const emails = await this.unseenMail()
    if (!emails.length) return { emails, unread: 0 }
    const cached = await Promise.all(emails.map(e => this.d.store.get<string>(`gist:${e.id}`)))
    const missing = emails.filter((_, i) => !cached[i])
    if (missing.length && (this.d.engines || this.d.assistant)) {
      try {
        const { assistant } = await this.ai()
        const lines = await assistant.gists(missing)
        await Promise.all(
          missing.map((e, i) =>
            lines[i] ? this.d.store.put(`gist:${e.id}`, lines[i], GIST_CACHE_S) : undefined,
          ),
        )
        missing.forEach((e, i) => (cached[emails.indexOf(e)] = lines[i] || undefined))
      } catch {
        // The snippet is shown instead: a broken AI never hides the inbox.
      }
    }
    return { emails: emails.map((e, i) => ({ ...e, gist: cached[i] || undefined })), unread: emails.length }
  }

  /** Swiped past on the glasses: hidden here, left unread in Gmail (no silent writes). */
  async markMailSeen(ids: string[]): Promise<void> {
    const seen = await this.seen()
    await this.d.store.put('mail:seen', [...new Set([...seen, ...ids])].slice(-200), SEEN_TTL_S)
    await this.invalidateContext()
  }

  // ---------- meetings ----------

  private async findMeeting(id?: string): Promise<Meeting> {
    const calendar = need(this.d.calendar, 'Calendar')
    const list = await calendar.upcoming(this.now(), 8)
    const meeting = id ? list.find(m => m.id === id) : list[0]
    if (!meeting) throw new HttpError(404, id ? 'Meeting not found' : 'No upcoming meeting')
    return meeting
  }

  /** Notion pages and Drive documents that match a query, never failing the caller. */
  private async pages(query: string, perSource: number): Promise<NotePage[]> {
    const [notes, docs] = await Promise.all([
      this.d.notes ? this.d.notes.search(query, perSource + 1).catch(() => [] as NotePage[]) : [],
      this.d.docs ? this.d.docs.search(query, perSource + 1).catch(() => [] as NotePage[]) : [],
    ])
    // The best matches across Notion and Drive first; if nothing matches by keyword, keep what the
    // services returned (the assistant still decides whether it answers).
    const all = [...notes, ...docs]
    const ranked = rank(all, query, perSource * 2)
    return ranked.length ? ranked : all.slice(0, perSource * 2)
  }

  async brief(meetingId?: string): Promise<BriefResponse> {
    const ai = await this.ai()
    const { assistant, label } = ai
    const meeting = await this.findMeeting(meetingId)
    const cacheKey = `brief:${meeting.id}:${meeting.startIso}:${label}`
    const cached = await this.d.store.get<BriefResponse>(cacheKey)
    if (cached) return cached

    const [pages, messages, emails] = await Promise.all([
      this.pages(meeting.title, 2),
      this.relatedMessages(meeting),
      this.relatedEmails(meeting),
    ])
    const lines = await assistant.brief({ meeting, pages, messages, emails })
    const sources = [
      'Calendar',
      ...(pages.some(p => (p.source ?? 'Notion') === 'Notion') ? ['Notion'] : []),
      ...(pages.some(p => p.source === 'Drive') ? ['Drive'] : []),
      ...(emails.length ? ['Gmail'] : []),
      ...(messages.length ? ['Telegram'] : []),
    ]
    const result: BriefResponse = {
      meetingId: meeting.id,
      lines: lines.length ? lines : ['Nothing to prepare for this meeting yet.'],
      sources,
      engine: ai.via(),
    }
    await this.d.store.put(cacheKey, result, BRIEF_CACHE_S)
    return result
  }

  /** Recent messages from watched chats that mention the meeting's topic or an attendee. */
  private async relatedMessages(meeting: Meeting): Promise<ChatMessage[]> {
    if (!this.d.telegramEnabled) return []
    const topic = new Set([...tokens(meeting.title), ...meeting.attendees.flatMap(tokens)])
    if (!topic.size) return []
    const recent = await this.d.inbox.recent(48 * 3_600_000, 60)
    return recent
      .filter(m => tokens(`${m.from ?? ''} ${m.text} ${m.chatTitle}`).some(w => topic.has(w)))
      .slice(-4)
  }

  /** Unread emails from an attendee or about the meeting's topic. */
  private async relatedEmails(meeting: Meeting): Promise<Email[]> {
    if (!this.d.mail) return []
    const people = new Set(meeting.attendees.flatMap(tokens))
    const topic = new Set(tokens(`${meeting.title} ${meeting.description ?? ''}`))
    const list = await this.d.mail.unread(10).catch(() => [] as Email[])
    return list
      .filter(
        e =>
          tokens(`${e.from} ${e.fromEmail}`).some(w => people.has(w)) ||
          tokens(e.subject).some(w => topic.has(w)),
      )
      .slice(0, 2)
  }

  async digest(): Promise<DigestResponse> {
    const ai = await this.ai()
    const { assistant, label } = ai
    const [messages, emails] = await Promise.all([this.d.inbox.unread(), this.unseenMail().catch(() => [])])
    if (!messages.length && !emails.length)
      return { lines: [], sources: ['Telegram'], count: 0, engine: label }
    return {
      lines: await assistant.digest(messages.slice(-40), emails),
      sources: [...(emails.length ? ['Gmail'] : []), ...(messages.length ? ['Telegram'] : [])],
      count: messages.length + emails.length,
      engine: ai.via(),
    }
  }

  /**
   * Notes first: an answer from Notion, Drive or the calendar, with its source. When the notes do
   * not have it, the assistant may answer from general knowledge, labelled as such ("not from your
   * notes"). `engine` asks one named model without switching ("ask Gemini …").
   */
  async ask(question: string, opts: { engine?: string; generalOnly?: boolean } = {}): Promise<AskAnswer> {
    const engineId = opts.engine ? engineFromText(opts.engine) : undefined
    const ai = await this.ai(
      engineId && this.d.engines
        ? await this.d.engines.get(engineId).catch(err => {
            throw new HttpError(400, (err as Error).message)
          })
        : undefined,
    )
    const { assistant, label } = ai
    if (!opts.generalOnly) {
      const [pages, meetings] = await Promise.all([
        this.pages(question, 3),
        this.d.calendar ? this.d.calendar.upcoming(this.now(), 5).catch(() => [] as Meeting[]) : [],
      ])
      const answer = await assistant.ask({ question, pages, meetings })
      if (answer.found) {
        const page = pages.find(p => p.title === answer.source)
        const where = page
          ? (page.source ?? 'Notion')
          : meetings.some(m => m.title === answer.source)
            ? 'Calendar'
            : undefined
        return { ...answer, source: where ? `${where} · ${answer.source}` : answer.source, engine: ai.via() }
      }
    }
    const general = await assistant.general(question).catch(() => '')
    if (!general) return { found: false, answer: '', engine: ai.via() }
    return {
      found: true,
      general: true,
      answer: general,
      source: `${label} · general knowledge`,
      engine: ai.via(),
    }
  }

  // ---------- calendar views and questions ----------

  /** The zone for "today": the client's offset when given, else the calendar's own events. */
  private async offset(tz?: number): Promise<number> {
    if (this.d.zone) return zoneOffset(this.now(), this.d.zone)
    if (tz !== undefined && Number.isFinite(tz) && Math.abs(tz) <= 14 * 60) {
      this.d.calendar?.useOffset?.(Math.round(tz))
      return Math.round(tz)
    }
    const next = await this.d.calendar?.upcoming(this.now(), 1).catch(() => [] as Meeting[])
    return next?.[0] ? offsetMinutes(next[0].startIso) : 0
  }

  /** Days with their meetings, for the month, two-month and week views. */
  async calendar(opts: { from?: string; days?: number; tz?: number } = {}): Promise<CalendarResponse> {
    const calendar = need(this.d.calendar, 'Calendar')
    const offset = await this.offset(opts.tz)
    const today = localDate(this.now(), offset)
    const from = opts.from && /^\d{4}-\d{2}-\d{2}$/.test(opts.from) ? opts.from : `${today.slice(0, 8)}01`
    const count = Math.max(1, Math.min(opts.days ?? 42, CALENDAR_MAX_DAYS))
    const meetings = await calendar.range(
      startOfDay(from, offset, this.d.zone),
      startOfDay(addDays(from, count), offset, this.d.zone),
    )
    return { today, offset, days: groupByDay(meetings, from, count, offset, this.d.zone) }
  }

  private async calendarAnswer(
    ask: CalendarAsk,
    when: When,
    dayWords: string | undefined,
    tz?: number,
  ): Promise<AskAnswer> {
    const calendar = need(this.d.calendar, 'Calendar')
    const offset = await this.offset(tz)
    const today = localDate(this.now(), offset)
    const resolved: When =
      when.kind === 'day'
        ? { kind: 'day', offset: parseDayOffset(dayWords ?? '', weekday(today)) ?? 0 }
        : when
    const { from, count } = rangeOf(resolved, today)
    const meetings = await calendar.range(
      startOfDay(from, offset, this.d.zone),
      startOfDay(addDays(from, count), offset, this.d.zone),
    )
    const days = groupByDay(meetings, from, count, offset, this.d.zone)
    const { answer, day } = answerCalendar(ask, resolved, days, {
      today,
      offset,
      now: this.now(),
      zone: this.d.zone,
      work: this.d.work,
    })
    return { found: true, answer, source: 'Calendar', day }
  }

  // ---------- meeting notes ----------

  private async notesKey(): Promise<string> {
    return (await this.d.store.get<string>('notes:current')) ?? 'notes:none'
  }

  /** The notes being taken (for the meeting in progress or the next one). */
  async notes(): Promise<MeetingNotes> {
    const stored = await this.d.store.get<StoredNotes>(await this.notesKey())
    if (stored) return { meetingId: stored.meetingId, title: stored.title, lines: stored.lines }
    const meeting = await this.d.calendar?.next(this.now()).catch(() => undefined)
    return { meetingId: meeting?.id ?? 'quick', title: meeting?.title ?? 'Quick notes', lines: [] }
  }

  /** One dictated line. Private and reversible, so no confirm: sharing them is the write. */
  async addNote(text: string): Promise<string> {
    const line = text.trim().slice(0, 300)
    if (!line) throw new HttpError(400, 'Empty note')
    let key = await this.notesKey()
    let notes = await this.d.store.get<StoredNotes>(key)
    if (!notes) {
      const meeting = await this.d.calendar?.next(this.now()).catch(() => undefined)
      key = `notes:${meeting?.id ?? `quick-${localDate(this.now(), 0)}`}`
      notes = (await this.d.store.get<StoredNotes>(key)) ?? {
        meetingId: meeting?.id ?? 'quick',
        title: meeting?.title ?? 'Quick notes',
        attendees: meeting?.attendees ?? [],
        startIso: meeting?.startIso,
        lines: [],
      }
      await this.d.store.put('notes:current', key, NOTES_TTL_S)
    }
    notes.lines = [...notes.lines, { at: this.now(), text: line }].slice(-MAX_NOTE_LINES)
    await this.d.store.put(key, notes, NOTES_TTL_S)
    return `Note ${notes.lines.length} · ${clip(notes.title, 28)}`
  }

  async clearNotes(): Promise<void> {
    const key = await this.notesKey()
    await Promise.all([this.d.store.delete(key), this.d.store.delete('notes:current')])
  }

  /** Clean notes from the assistant, as a Telegram message to approve. */
  async notesDraft(target?: string): Promise<Draft> {
    const notes = await this.d.store.get<StoredNotes>(await this.notesKey())
    if (!notes?.lines.length) throw new HttpError(400, 'No notes yet. Hold and say "note …"')
    if (!this.d.telegramEnabled) throw new ServiceError('Telegram', 'Telegram is not connected', 503)
    const chats = (await this.d.inbox.chats()).filter(c => c.watched && c.kind !== 'channel')
    // "the team" / "my team" / "the group": the team group picked with /team.
    const toTeam = !!target && /^\s*(?:the |my |our )?(?:team|group)\s*$/i.test(target)
    const wanted = target && !toTeam ? new Set(tokens(target)) : undefined
    const chat = toTeam
      ? await this.teamChat()
      : wanted && chats.find(c => tokens(c.title).some(w => wanted.has(w)))
    if (toTeam && !chat) throw new HttpError(404, 'No team group yet: send /team in your Telegram group')
    if (wanted && !chat && !/\b(me|myself|bot|private)\b/i.test(target ?? ''))
      throw new HttpError(404, `No watched chat matches "${target}"`)
    const owner = await this.d.inbox.owner()
    if (!chat && !owner) throw new ServiceError('Telegram', 'Pair the Telegram bot first', 503)
    const ai = await this.ai()
    const { assistant } = ai
    const when = notes.startIso ? dayLabel(notes.startIso.slice(0, 10)) : dayLabel(localDate(this.now(), 0))
    const text = (
      await assistant.notes({ title: notes.title, when, attendees: notes.attendees, lines: notes.lines })
    ).trim()
    const chatTitle = chat ? chat.title : 'your bot chat'
    return this.keep(
      {
        kind: 'notes',
        title: `Share notes · ${clip(notes.title, 30)}`,
        body: text,
        target: `Telegram · ${chatTitle}`,
        engine: ai.via(),
      },
      { kind: 'notes', chatId: chat ? chat.id : owner!.id, chatTitle, text, toOwner: !chat },
    )
  }

  // ---------- presenter notes ----------

  async deck(): Promise<Deck | undefined> {
    return this.d.store.get<Deck>('deck:current')
  }

  async saveDeck(title: string, text: string, from: Deck['from']): Promise<Deck> {
    const deck = parseDeck(title, text, from, this.now())
    if (!deck.slides.length) throw new HttpError(400, 'No slides found. Start each one with "Slide 1:".')
    await this.d.store.put('deck:current', deck, DECK_TTL_S)
    return deck
  }

  /**
   * A file sent to the bot: its text summarised by the assistant (or the rules), and the summary
   * put on the glasses as a read-only card in Chats. Reading only: nothing is written anywhere else.
   */
  async summarizeFile(
    name: string,
    text: string,
    tgFileId?: string,
    metadata?: { mime?: string; size?: number },
  ): Promise<{ lines: string[]; engine: string }> {
    const ai = await this.ai()
    const lines = (await ai.assistant.summarize({ title: name, text: text.slice(0, 12000) })).filter(Boolean)
    if (!lines.length) throw new HttpError(422, 'Nothing to summarise in that file.')
    const engine = ai.via()
    const file: StoredFile = {
      id: `tg-${this.now()}`,
      name: name.slice(0, 120),
      source: 'telegram',
      at: this.now(),
      opened: false,
      summary: lines,
      engine,
      tgFileId,
      ...metadata,
      notice:
        text.length > 12000
          ? 'Saved Telegram summary from a truncated extract.'
          : 'Saved Telegram summary. Original text is not retained.',
    }
    await this.d.store.put('files', [file, ...(await this.storedFiles())].slice(0, 30), FILES_TTL_S)
    return { lines, engine }
  }

  // ---------- contacts and the team ----------

  /** Saved people: the ones saved on the phone page or with /contacts, else CONTACTS, else the demo's. */
  async contacts(): Promise<Contact[]> {
    const saved = await this.d.store.get<Contact[]>('contacts')
    if (saved) return saved
    return this.d.contacts ?? (this.d.demo ? DEMO_CONTACTS : [])
  }

  async saveContacts(list: Contact[]): Promise<Contact[]> {
    const clean = list
      .map(c => ({
        name: String(c.name ?? '')
          .trim()
          .slice(0, 60),
        email: String(c.email ?? '')
          .trim()
          .toLowerCase()
          .slice(0, 120),
        telegram:
          String(c.telegram ?? '')
            .trim()
            .replace(/^@?(?=\w)/, '@')
            .slice(0, 40) || undefined,
      }))
      .filter(c => c.name && EMAIL_RE.test(c.email))
      .slice(0, 10)
    await this.d.store.put('contacts', clean)
    await this.invalidateContext()
    return clean
  }

  /** "the team", "everyone" → every saved contact; otherwise the contacts whose name is said. */
  private async people(words: string): Promise<Contact[]> {
    const all = await this.contacts()
    if (!all.length)
      throw new HttpError(
        400,
        'No saved contacts yet: add them on the phone page or with /contacts in Telegram.',
      )
    if (/^(?:the )?(team|everyone|everybody|all|them|us)$/i.test(words.trim())) return all
    const resolved = words.split(/\s*(?:,|\s+(?:and|et)\s+)\s*/i).map(name => {
      const key = name.trim().toLowerCase()
      const exact = all.filter(
        c =>
          c.name.toLowerCase() === key || c.email.toLowerCase() === key || c.telegram?.toLowerCase() === key,
      )
      const hits = exact.length
        ? exact
        : all.filter(
            c => key && (tokens(c.name).includes(key) || c.email.split('@')[0].toLowerCase() === key),
          )
      if (hits.length > 1)
        throw new HttpError(
          409,
          `Several contacts match "${name}": ${hits.map(c => c.email).join(', ')}. Select a full address.`,
        )
      if (!hits.length) throw new HttpError(404, `No saved contact matches "${name}"`)
      return hits[0]
    })
    return [...new Map(resolved.map(c => [c.email, c])).values()]
  }

  private mention = (c: Contact) => c.telegram ?? c.name.split(' ')[0]

  /** The Telegram group that gets reminders and invitations: set with /team, else the first watched group. */
  async teamChat(): Promise<KnownChat | undefined> {
    const chats = (await this.d.inbox.chats()).filter(c => c.watched && c.kind === 'group')
    const id = await this.d.store.get<number>('team:chat')
    return chats.find(c => c.id === id) ?? chats[0]
  }

  async setTeamChat(chatId: number): Promise<void> {
    await this.d.store.put('team:chat', chatId)
  }

  /** "email Anna: the deck is ready" → the assistant writes it, YES sends it from Gmail. */
  private async newEmailDraft(
    toWords: string,
    instruction: string,
    context?: string,
    title?: string,
  ): Promise<Draft> {
    const mail = need(this.d.mail, 'Gmail')
    if (!mail.send) throw new ServiceError('Gmail', 'Sending new emails is not available', 503)
    const people = await this.people(toWords)
    const ai = await this.ai()
    const { subject, body } = await ai.assistant.composeEmail({
      to: people.map(p => p.name),
      instruction,
      context,
    })
    const names = people.map(p => p.name.split(' ')[0]).join(', ')
    return this.keep(
      {
        kind: 'newEmail',
        title: [title ?? `Email ${names}`, subject].join(' · '),
        body,
        target: `Gmail → ${people.map(p => p.email).join(', ')}`,
        engine: ai.via(),
      },
      { kind: 'newEmail', to: people.map(p => p.email), subject, text: body },
    )
  }

  /** "email the team the design review page": the Notion page, written up as an email. */
  private async pageEmailDraft(toWords: string, pageWords: string): Promise<Draft> {
    const [page] = await this.pages(pageWords, 1)
    if (!page) throw new HttpError(404, `No Notion page or Drive document matches "${pageWords}"`)
    const context = [`${page.title}`, page.text.slice(0, 1_500), page.url ? `Link: ${page.url}` : '']
      .filter(Boolean)
      .join('\n')
    return this.newEmailDraft(
      toWords,
      `Sharing the "${page.title}" page with the key points.`,
      context,
      `Email · ${clip(page.title, 40)}`,
    )
  }

  /** "add a meeting launch review tomorrow at 3pm with the team": invite by email, tell the team group. */
  private async conflicts(start: string, end: string, except?: string) {
    const list = await need(this.d.calendar, 'Calendar').range(Date.parse(start), Date.parse(end))
    return list
      .filter(
        m =>
          m.id !== except &&
          Date.parse(m.startIso) < Date.parse(end) &&
          Date.parse(m.endIso) > Date.parse(start),
      )
      .map(m => `${m.title} (${m.startIso} – ${m.endIso})`)
      .sort()
  }

  private async meetingDraft(
    cmd: {
      title: string
      dayWords: string
      at?: { hour: number; minute: number }
      durationMin: number
      with?: string
    },
    tz?: number,
  ): Promise<Draft> {
    const calendar = need(this.d.calendar, 'Calendar')
    if (!calendar.create) throw new ServiceError('Calendar', 'Adding meetings is not available', 503)
    const offset = await this.offset(tz)
    const today = localDate(this.now(), offset)
    const date = addDays(today, parseDayOffset(cmd.dayWords, weekday(today)) ?? 0)
    // No time said: the next full hour today, 10:00 on another day.
    const nowLocal = new Date(this.now() + offset * 60_000)
    const at =
      cmd.at ??
      (date === today
        ? { hour: Math.min(nowLocal.getUTCHours() + 1, 20), minute: 0 }
        : { hour: 10, minute: 0 })
    const startMs = wallTime(date, at.hour, at.minute, offset, this.d.zone)
    const endMs = startMs + Math.max(5, Math.min(cmd.durationMin, 600)) * 60_000
    const startIso = format(startMs, this.d.zone ? zoneOffset(startMs, this.d.zone) : offset)
    const endIso = format(endMs, this.d.zone ? zoneOffset(endMs, this.d.zone) : offset)
    const conflicts = await this.conflicts(startIso, endIso)
    const people = cmd.with ? await this.people(cmd.with) : []
    const team = people.length ? await this.teamChat() : undefined
    const when = `${dayLabel(date, today)} ${clockOf(startIso)}–${clockOf(endIso)}`
    const post = team
      ? `📅 ${cmd.title} · ${when}\n${people.map(this.mention).join(' ')}\nInvitation sent by email.`
      : undefined
    return this.keep(
      {
        kind: 'meeting',
        title: `Add: ${cmd.title}`,
        body: [
          when,
          ...conflicts.map(c => 'Overlap: ' + c),
          people.length ? `With: ${people.map(p => p.name).join(', ')}` : 'No guests',
          people.length ? `Invite: ${people.map(p => p.email).join(', ')}` : '',
          post && team ? `Telegram · ${team.title}\n${post}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
        target: 'Google Calendar',
      },
      {
        kind: 'meeting',
        conflicts,
        title: cmd.title,
        startIso,
        endIso,
        attendees: people.map(p => p.email),
        chatId: team?.id,
        post,
      },
    )
  }

  /** "remind the team about the design review": a message in the team group and an email. */
  private async remindDraft(who: string, about?: string): Promise<Draft> {
    const calendar = need(this.d.calendar, 'Calendar')
    const upcoming = await calendar.upcoming(this.now(), 8)
    const wanted = about ? new Set(tokens(about)) : undefined
    const meeting = wanted ? upcoming.find(m => tokens(m.title).some(w => wanted.has(w))) : upcoming[0]
    if (!meeting)
      throw new HttpError(404, about ? `No upcoming meeting matches "${about}"` : 'No upcoming meeting')
    const people = await this.people(who)
    const team = await this.teamChat()
    const today = localDate(this.now(), offsetMinutes(meeting.startIso))
    const when = `${dayLabel(meeting.startIso.slice(0, 10), today)} ${clockOf(meeting.startIso)}`
    const line = `⏰ Reminder: ${meeting.title} · ${when}${meeting.location ? ` · ${meeting.location}` : ''}`
    const text = `${line}\n${people.map(this.mention).join(' ')}`
    const mail = this.d.mail?.send ? people.map(p => p.email) : []
    return this.keep(
      {
        kind: 'remind',
        title: `Remind ${people.length === (await this.contacts()).length ? 'the team' : people.map(p => p.name.split(' ')[0]).join(', ')}`,
        body: [
          team ? `Telegram · ${team.title}\n${text}` : '',
          mail.length
            ? `Email · ${mail.join(', ')}\nSubject: Reminder: ${meeting.title} · ${when}\n${line}`
            : '',
        ]
          .filter(Boolean)
          .join('\n'),
        target: [team && 'Telegram', mail.length && 'Gmail'].filter(Boolean).join(' + ') || 'nowhere',
      },
      {
        kind: 'remind',
        chatId: team?.id,
        text,
        emails: mail,
        subject: `Reminder: ${meeting.title} · ${when}`,
      },
    )
  }

  // ---------- Notion tasks ----------

  async tasks(): Promise<TaskItem[]> {
    const notes = this.d.notes
    if (!notes?.tasks) return []
    return notes.tasks(20)
  }

  /** Ticking is instant and reversible (tick again to undo), like a checkbox on paper. */
  async setTask(id: string, done: boolean): Promise<string> {
    const notes = need(this.d.notes, 'Notion')
    if (!notes.setDone) throw new ServiceError('Notion', 'Set NOTION_TASKS_DB to tick tasks', 503)
    const task = (await this.tasks()).find(t => t.id === id)
    if (!task) throw new HttpError(404, 'Task not found in the configured Notion workspace. Refresh tasks.')
    await notes.setDone(id, done)
    await this.invalidateContext()
    return `${done ? '☑' : '☐'} ${clip(task.title, 50)}`
  }

  private async tickTask(query: string, done: boolean): Promise<string> {
    const list = await this.tasks()
    const want = tokens(query)
    const best = list
      .map(t => ({ t, score: tokens(t.title).filter(w => want.includes(w)).length }))
      .filter(x => x.score > 0)
      .sort((a, b) => b.score - a.score)
    const exact = best.filter(x => x.t.title.toLowerCase() === query.trim().toLowerCase())
    const hits = exact.length ? exact : best.filter(x => x.score === best[0]?.score)
    if (!hits.length) throw new HttpError(404, `No task matches "${query}"`)
    if (hits.length > 1)
      throw new HttpError(
        409,
        `Several tasks match: ${hits.map(x => x.t.title).join(' / ')}. Pick the task in Smart Workspace.`,
      )
    return this.setTask(hits[0].t.id, done)
  }

  // ---------- files: sent to the bot, or in the Drive folder ----------

  private async storedFiles(): Promise<StoredFile[]> {
    return (await this.d.store.get<StoredFile[]>('files')) ?? []
  }

  private async driveItem(f: DriveEntry, opened: Set<string>): Promise<FileItem> {
    const id = 'drive:' + f.id
    const saved = await this.d.store.get<Pick<FileItem, 'summary' | 'engine' | 'notice'>>(
      `filesum:${id}:${f.at}`,
    )
    return {
      id,
      name: f.name,
      source: 'drive',
      at: f.at,
      opened: opened.has(id),
      url: f.url,
      mime: f.mime,
      size: f.size,
      ...saved,
    }
  }

  async browseDrive(query: DriveQuery): Promise<DrivePage> {
    if (!this.d.docs?.browse) throw new HttpError(503, 'Google Drive search is unavailable')
    const page = await this.d.docs.browse(query)
    const opened = new Set(await this.d.store.get<string[]>('files:opened'))
    return { ...page, files: await Promise.all(page.files.map(f => this.driveItem(f, opened))) }
  }

  /** Every file, newest first: the ones sent to the bot and the ones in the chosen Drive folder. */
  async files(reportFailure = false): Promise<FileItem[]> {
    const opened = new Set((await this.d.store.get<string[]>('files:opened')) ?? [])
    const stored = (await this.storedFiles()).map(({ tgFileId: _, ...f }) => ({
      ...f,
      opened: f.opened || opened.has(f.id),
    }))
    let drive: FileItem[] = []
    if (this.d.docs?.folder) {
      try {
        const list = await this.d.docs.folder(15)
        drive = await Promise.all(list.map(f => this.driveItem(f, opened)))
      } catch (err) {
        if (reportFailure) throw err
        // Drive unreachable: the Telegram files still show.
      }
    }
    return [...stored, ...drive].sort((a, b) => b.at - a.at).slice(0, 30)
  }

  private async fileById(id: string): Promise<FileItem> {
    const drive = id.startsWith('drive:') && this.d.docs?.metadata
    const file = drive
      ? await this.driveItem(await this.d.docs!.metadata!(id.slice(6)), new Set())
      : (await this.files()).find(f => f.id === id)
    if (!file) throw new HttpError(404, 'File not found')
    return file
  }

  /** Open and summarize when text is available. A binary can still be shared. */
  async openFile(id: string): Promise<FileItem> {
    const file = await this.fileById(id)
    const opened = (await this.d.store.get<string[]>('files:opened')) ?? []
    if (!opened.includes(id)) await this.d.store.put('files:opened', [...opened, id].slice(-200), FILES_TTL_S)
    if (!file.summary && file.source === 'drive' && this.d.docs?.read) {
      let doc
      try {
        doc = await this.d.docs.read(id.slice(6))
      } catch (err) {
        if (err instanceof ServiceError && [403, 413, 415, 422].includes(err.status))
          return { ...file, opened: true, notice: err.message }
        throw err
      }
      const { name, text, truncated } = doc
      if (!readable(text))
        return { ...file, opened: true, notice: 'No readable text. A scanned document may require OCR.' }
      const ai = await this.ai()
      const summary = (await ai.assistant.summarize({ title: name, text: text.slice(0, 12000) })).filter(
        Boolean,
      )
      const engine = ai.via()
      const notice =
        truncated || text.length > 12000
          ? 'Summary from a truncated extract (12,000 characters max).'
          : doc.notice
      await this.d.store.put(`filesum:${id}:${file.at}`, { summary, engine, notice }, FILES_TTL_S)
      return { ...file, opened: true, summary, engine, notice }
    }
    return { ...file, opened: true }
  }

  private async pinnedOriginal(file: FileItem): Promise<AttachmentRef> {
    const drive = this.d.docs
    if (file.source !== 'drive' || !drive?.download)
      throw new HttpError(415, 'Original attachment is unavailable for this file')
    const attachment = await drive.download(file.id.slice(6))
    return {
      id: file.id.slice(6),
      name: attachment.name,
      mime: attachment.mime,
      size: attachment.bytes.length,
      sha256: await fingerprint(attachment.bytes),
    }
  }

  private async checkedOriginal(ref: AttachmentRef): Promise<Attachment> {
    let attachment: Attachment
    try {
      attachment = await need(this.d.docs, 'Google Drive').download!(ref.id)
    } catch {
      throw new HttpError(
        409,
        'Original unavailable in Drive. Check access and prepare a new draft. No transmission attempted.',
      )
    }
    if (
      attachment.name !== ref.name ||
      attachment.mime !== ref.mime ||
      attachment.bytes.length !== ref.size ||
      (await fingerprint(attachment.bytes)) !== ref.sha256
    )
      throw new HttpError(
        409,
        'Original changed after review. Prepare a new draft. No transmission attempted.',
      )
    return attachment
  }

  async shareFile(input: FileShare): Promise<Draft> {
    if (input.medium === 'telegram') {
      return this.forwardDraft(input.id, '', undefined, input)
    }
    if (!this.d.mail?.send) throw new HttpError(503, 'Gmail sending is unavailable')
    const file = await (input.mode === 'summary' ? this.openFile(input.id) : this.fileById(input.id))
    const to = (await this.people(input.to)).map(c => c.email)
    const attachment = input.mode === 'original' ? await this.pinnedOriginal(file) : undefined
    const body = [input.comment, this.shareContent(file, input.mode)].filter(Boolean).join('\n\n')
    return this.keep(
      {
        kind: 'newEmail',
        title: `Email ${input.mode} · ${file.name}`,
        target: 'Gmail → ' + to.join(', '),
        body: this.sharePreview(file, body, attachment, input.mode),
      },
      { kind: 'newEmail', to, subject: file.name, text: body, attachment },
    )
  }

  private shareContent(file: FileItem, mode: FileShare['mode']) {
    if (mode === 'original') return ''
    if (mode === 'link') {
      if (!file.url) throw new HttpError(422, 'Drive has no shareable link for this file')
      if (!/^https:\/\//i.test(file.url)) throw new HttpError(422, 'The document link is unavailable')
      return file.url
    }
    if (!file.summary?.length) throw new HttpError(422, file.notice ?? 'No readable summary is available')
    return [`Summary · ${file.name}`, ...file.summary, file.notice].filter(Boolean).join('\n')
  }

  private sharePreview(
    file: FileItem,
    body: string,
    attachment: AttachmentRef | undefined,
    mode: FileShare['mode'],
  ) {
    const format = attachment?.mime ?? file.mime ?? 'format unknown'
    const size = attachment?.size ?? file.size
    return [
      `File: ${attachment?.name ?? file.name}`,
      `Format: ${format} · ${size === undefined ? 'size unavailable' : size + ' bytes'}`,
      mode === 'link' &&
        'Recipients need existing Drive access. Their access cannot be verified here. Current permissions stay in place.',
      body,
    ]
      .filter(Boolean)
      .join('\n')
  }

  /** "forward to Northwind, tag Anna: please check page 2" → a draft; YES sends the file there. */
  async forwardDraft(id: string, instruction: string, task?: string, share?: FileShare): Promise<Draft> {
    const file = await (share && share.mode !== 'summary' ? this.fileById(id) : this.openFile(id))
    const stored = (await this.storedFiles()).find(f => f.id === id)
    const { to, tags, message } = share
      ? { to: share.to, tags: [], message: share.comment }
      : parseForward(instruction)
    const chats = (await this.d.inbox.chats()).filter(c => c.watched && c.kind !== 'channel')
    const name = to
      ?.toLowerCase()
      .replace(/^the\s+/, '')
      .trim()
    const useTeam = !name || /^(team|everyone)$/.test(name)
    const candidates = useTeam ? [] : chats.filter(c => c.title.toLowerCase().includes(name!))
    const exactMatches = candidates.filter(c => c.title.toLowerCase() === name)
    const exact = exactMatches.length === 1 ? exactMatches[0] : undefined
    if (!exact && candidates.length > 1)
      throw new HttpError(409, 'Several groups match. Specify the full group name.')
    const chat = useTeam ? await this.teamChat() : (exact ?? candidates[0])
    if (!chat)
      throw new HttpError(404, to ? `No watched chat matches "${to}"` : 'Watch a Telegram group first')
    const all = await this.contacts()
    const mentions = tags.map((t: string) => {
      const c = all.find(x => tokens(x.name).some(w => tokens(t).includes(w)))
      const hits = all.filter(x => tokens(t).every(w => tokens(x.name).includes(w)))
      if (hits.length > 1) throw new HttpError(409, 'Several contacts match this tag. Specify the full name.')
      return c ? this.mention(hits[0] ?? c) : t
    })
    const attachment =
      share?.mode === 'original' && file.source === 'drive' ? await this.pinnedOriginal(file) : undefined
    const fileId = !share || share.mode === 'original' ? stored?.tgFileId : undefined
    if (share?.mode === 'original' && ((!attachment && !fileId) || !this.d.telegram.sendDocument))
      throw new HttpError(415, 'Original attachment is unavailable')
    const explicit = share && [message, this.shareContent(file, share.mode)].filter(Boolean).join('\n\n')
    const caption =
      explicit ??
      [
        [mentions.join(' '), message].filter(Boolean).join(' ').trim(),
        `📄 ${file.name}`,
        ...(file.summary ?? []).map(l => `• ${l}`),
      ]
        .filter(Boolean)
        .join('\n')
    const url = share ? undefined : file.url
    return this.keep(
      {
        kind: 'forward',
        title: `${share ? 'Share ' + share.mode : fileId ? 'Transfer file' : url ? 'Share existing link' : 'Share summary only'} · ${file.name}`,
        body: [
          share
            ? this.sharePreview(file, caption, attachment, share.mode)
            : fileId || !url
              ? caption
              : `${caption}\n${url}`,
          task && `Then add to Notion Tasks: ${task}`,
        ]
          .filter(Boolean)
          .join('\n\n'),
        target: `Telegram · ${chat.title}`,
      },
      {
        kind: 'forward',
        chatId: chat.id,
        chatTitle: chat.title,
        fileId,
        attachment,
        task,
        name: file.name,
        caption,
        url,
      },
    )
  }

  /** The selected file is resolved from the owner's current inventory on the server. */
  async fileCommand(id: string, text: string): Promise<CommandResponse> {
    const sharing =
      /^share (link|summary|original) (?:via|on) (gmail|telegram) to ([^:]+)(?::\s*(.*))?$/i.exec(text)
    if (sharing)
      return {
        kind: 'draft',
        heard: text,
        draft: await this.shareFile({
          id,
          mode: sharing[1].toLowerCase() as FileShare['mode'],
          medium: sharing[2].toLowerCase() as FileShare['medium'],
          to: sharing[3],
          comment: sharing[4] ?? '',
        }),
      }
    if (
      /^(?:share this spec(?:ification)? with the team and create a verification task|partage cette sp[ée]cification avec l.[ée]quipe et cr[ée]e une t[âa]che de v[ée]rification)$/i.test(
        text,
      )
    ) {
      const file = await this.fileById(id)
      if (!this.d.notes?.canAddTask)
        throw new HttpError(503, 'Configure Notion Tasks before preparing this plan')
      return {
        kind: 'draft',
        heard: text,
        draft: await this.forwardDraft(id, 'share to the team', 'Verify · ' + file.name.slice(0, 180)),
      }
    }
    if (
      /^(?:analyse ce support de cours et pr[ée]pare une t[âa]che de r[ée]vision|analyse this course and prepare a revision task)$/i.test(
        text,
      )
    ) {
      if (!this.d.notes?.canAddTask)
        throw new HttpError(503, 'Configure Notion Tasks before preparing this plan')
      const analysed = await this.fileCommand(id, 'requirements checklist')
      if (analysed.kind !== 'answer') throw new HttpError(422, 'Document evidence unavailable')
      const file = await this.fileById(id)
      const title = ('Revision · ' + file.name).slice(0, 200)
      return {
        kind: 'draft',
        heard: text,
        draft: await this.keep(
          {
            kind: 'task',
            title: 'Prepare a revision task',
            target: 'Notion · Tasks',
            body: [
              title,
              analysed.answer.source,
              ...(analysed.answer.checklist ?? []).slice(0, 2),
              analysed.answer.notice,
            ]
              .filter(Boolean)
              .join('\n'),
          },
          { kind: 'task', title },
        ),
      }
    }
    const withSummary =
      /^(?:email\s|summari[sz]e|summary|read(?:\s|$)|(?:prepare|create|generate) (?:presentation|speaker) notes)/i.test(
        text,
      )
    const file = await (withSummary ? this.openFile(id) : this.fileById(id))
    const task = /^(?:create|add)(?: a)? (revision|follow[- ]up|review) task(?: (?:for|on) (.+))?$/i.exec(
      text,
    )
    const follow = /\s+and (?:create|add)(?: a)? follow[- ]up task(?: for (.+))?$/i.exec(text)
    const taskTitle = (kind: string, when?: string) =>
      [kind + ' · ' + file.name, when].filter(Boolean).join(' · ').slice(0, 200)
    const ensureTasks = () => {
      if (!this.d.notes?.canAddTask) throw new HttpError(503, 'Configure the Notion Tasks database first.')
    }
    if (task) {
      ensureTasks()
      const title = taskTitle(task[1], task[2])
      return {
        kind: 'draft',
        heard: text,
        draft: await this.keep(
          { kind: 'task', title: 'Add document task', target: 'Notion · Tasks', body: title },
          { kind: 'task', title },
        ),
      }
    }
    if (/^(?:forward|share|send|to |tag )/i.test(text)) {
      if (follow) ensureTasks()
      return {
        kind: 'draft',
        heard: text,
        draft: await this.forwardDraft(
          id,
          follow ? text.slice(0, follow.index) : text,
          follow ? taskTitle('Follow-up', follow[1]) : undefined,
        ),
      }
    }
    const email = /^email(?: (?:the|this) (?:file|link|summary))? to ([^:]+)(?::\s*(.+))?$/i.exec(text)
    if (email) {
      if (!this.d.mail?.send) throw new HttpError(503, 'Gmail sending is unavailable')
      const recipients = (await this.people(email[1])).map(p => p.email)
      const body = [email[2], ...(file.summary ?? []), file.url].filter(Boolean).join('\n')
      const subject = file.name
      return {
        kind: 'draft',
        heard: text,
        draft: await this.keep(
          { kind: 'newEmail', title: 'Email · ' + subject, target: 'Gmail → ' + recipients.join(', '), body },
          { kind: 'newEmail', to: recipients, subject, text: body },
        ),
      }
    }
    const summary = file.summary?.join('\n') || ''
    const source = (file.source === 'drive' ? 'Drive' : 'Telegram') + ' · ' + file.name
    if (/^(?:prepare|create|generate) (?:presentation|speaker) notes$/i.test(text)) {
      if (!file.summary?.length) throw new HttpError(422, 'No readable summary for speaker notes')
      const title = file.name.slice(0, 60)
      const notes = file.summary.map((line, i) => `Slide ${i + 1}: ${file.name}\n${line}`).join('\n')
      return {
        kind: 'draft',
        heard: text,
        draft: await this.keep(
          { kind: 'deck', title: 'Replace speaker notes · ' + title, target: 'G2 · Slides', body: notes },
          { kind: 'deck', title, text: notes },
        ),
      }
    }
    if (/^(?:summari[sz]e|summary|read)(?:\s|$)/i.test(text))
      return {
        kind: 'answer',
        heard: text,
        answer: {
          found: !!summary,
          answer: summary,
          source: source + (file.source === 'telegram' ? ' (saved summary only)' : ''),
          engine: file.engine,
          notice: file.notice,
        },
      }
    let doc: DocumentText = { name: file.name, text: summary }
    let unavailable: string | undefined
    if (file.source === 'drive' && this.d.docs?.read) {
      try {
        doc = await this.d.docs.read(id.slice(6))
      } catch (err) {
        if (!(err instanceof ServiceError) || ![403, 413, 415, 422].includes(err.status)) throw err
        unavailable = err.message
      }
    }
    const sourceLabel = source + (file.source === 'telegram' ? ' (saved summary only)' : '')
    const { lines, truncated } = documentEvidence(doc, file.source === 'telegram')
    const notice =
      unavailable ??
      (!readable(doc.text)
        ? 'No readable text. A scanned file may require OCR.'
        : truncated
          ? 'Truncated extract (12,000 characters max).'
          : file.source === 'telegram'
            ? 'Saved summary only. Original text was not consulted.'
            : doc.notice)
    if (
      /^(?:requirements checklist|(?:prepare|create) (?:a )?(?:requirements )?checklist|extract (?:the )?(?:technical )?requirements(?: from this (?:document|file))?(?: and prepare (?:a )?checklist)?|(?:extrais|extraire|liste|lister) (?:les )?exigences(?: techniques)?|liste des exigences)\s*[.!]?$/i.test(
        text,
      )
    ) {
      const requirements = explicitRequirements(lines)
      const checklist = requirements.map(line => line.quote)
      return {
        kind: 'answer',
        heard: text,
        answer: {
          found: checklist.length > 0,
          answer: checklist.join('\n'),
          checklist,
          evidence: requirements.map(({ category, location }) => ({ category, location })),
          engine: 'rules',
          source: sourceLabel,
          notice,
        },
      }
    }
    const useAI = /^(?:analy[sz]e|ai analysis)\s*:/i.test(text)
    const question = text.replace(/^(?:analy[sz]e|ai analysis)\s*:\s*/i, '')
    let selected = answerFromEvidence(question, lines)
    let engine = 'rules'
    if (useAI && lines.length) {
      const ai = await this.ai()
      const candidates = lines.slice(0, 40)
      const answer = await ai.assistant.ask({
        question: 'Quote a relevant passage verbatim for this question: ' + question,
        pages: candidates.map((line, index) => ({
          id: String(index),
          title: `Extract ${index + 1}`,
          text: line.quote,
        })),
        meetings: [],
      })
      const ref = /^Extract (\d+)$/.exec(answer.source ?? '')
      const match = ref && candidates[Number(ref[1]) - 1]
      if (answer.found && match && answer.answer.length >= 12 && match.quote.includes(answer.answer)) {
        selected = match
        engine = ai.via()
      }
    }
    return {
      kind: 'answer',
      heard: text,
      answer: {
        found: !!selected,
        answer: selected?.quote ?? '',
        source: sourceLabel,
        engine,
        notice,
        ...(selected && { evidence: [{ location: selected.location }] }),
      },
    }
  }

  // ---------- writes: always a draft first ----------

  private async keep(draft: Omit<Draft, 'id' | 'expiresAt'>, action: Action): Promise<Draft> {
    if (action.kind === 'task' && action.title.length > 200)
      throw new HttpError(422, 'Task title exceeds 200 characters')
    const outbound =
      action.kind === 'forward'
        ? [action.caption, !action.fileId && !action.attachment && action.url].filter(Boolean).join('\n')
        : action.kind === 'reply' || action.kind === 'notes' || action.kind === 'remind'
          ? action.text
          : undefined
    if (
      outbound &&
      outbound.length > (action.kind === 'forward' && (action.fileId || action.attachment) ? 1000 : 4000)
    )
      throw new HttpError(422, 'Message exceeds the Telegram limit. Shorten it before approval.')
    const ttl = Math.min(
      600_000,
      Math.max(DRAFT_TTL_MS, (draft.title.length + draft.target.length + draft.body.length) * 180),
    )
    const full: Draft = { ...draft, id: crypto.randomUUID(), expiresAt: this.now() + ttl }
    await this.drafts.update(full.id, { op: 'create', value: { draft: full, action } })
    return full
  }

  /** Switches the assistant. Instant and reversible, so it needs no confirm. */
  async useEngine(text: string): Promise<string | undefined> {
    const id = engineFromText(text)
    if (!id || !this.d.engines) return undefined
    const e = await this.d.engines.use(id).catch(err => {
      throw new HttpError(400, (err as Error).message)
    })
    return `Assistant: ${e.label}${e.via === 'demo' ? ' (demo)' : ''}`
  }

  /** A voice command from anywhere but the inbox: task, move a meeting, switch AI, or a question. */
  async command(
    text: string,
    opts: { tz?: number; context?: ContextOptions } = {},
  ): Promise<CommandResponse> {
    const query = workspaceSearchQuery(text)
    if (query) {
      const result = await this.searchContext(query, opts.tz)
      const sources = [...new Set(result.results.map(row => row.source))]
      // Interleave providers so a long inbox cannot hide every other source on G2.
      const groups = sources.map(source => result.results.filter(row => row.source === source))
      const rows: ContextItem[] = []
      for (let i = 0; i < 8 && rows.length < 8; i++) {
        for (const group of groups) {
          if (group[i] && rows.length < 8) rows.push(group[i])
        }
      }
      const cards = rows.map(row => row.title)
      return {
        kind: 'answer',
        heard: text,
        answer: {
          view: 'search',
          checklist: cards,
          answer: cards.join('\n'),
          found: rows.length > 0,
          engine: 'rules',
          evidence: rows.map(row => ({ category: row.source, location: row.why[0] })),
          notice:
            [
              result.unavailable.length ? 'Some sources unavailable.' : '',
              result.driveMore || result.results.length > rows.length ? 'More in companion.' : '',
            ]
              .filter(Boolean)
              .join(' ') || 'Recent data and indexed files; see Today for details.',
        },
      }
    }
    const intent = contextIntent(text)
    if (intent) {
      const today = await this.today({
        ...opts.context,
        profile: opts.context?.profile ?? 'manager',
        tz: opts.tz,
      })
      const meeting = today.meetings[0]?.ref
      const priorities = opts.context?.focus ? today.priorities.slice(0, 2) : today.priorities
      const suggestion = today.commitments.find(
        item => item.action && !priorities.some(priority => priority.id === item.id),
      )
      const rows =
        intent === 'daily'
          ? opts.context?.focus && suggestion
            ? [...priorities, suggestion]
            : priorities
          : intent === 'commitments'
            ? today.commitments
            : today.commitments.filter(row =>
                row.source === 'Calendar'
                  ? row.ref === meeting
                  : row.id.startsWith('follow/note/' + meeting + '/'),
              )
      const cards = rows.map(row => row.title + (row.due ? ' · ' + row.due : ''))
      return {
        kind: 'answer',
        heard: text,
        answer: {
          view: intent === 'daily' ? 'daily' : 'commitments',
          checklist: cards,
          answer: cards.join('\n'),
          found: rows.length > 0,
          engine: 'rules',
          evidence: rows.map(row => ({ category: row.source, location: row.why[0] })),
          notice: today.unavailable.length ? 'Some sources are unavailable.' : undefined,
        },
      }
    }
    if (
      /^(?:prepare my next meeting|prépare ma prochaine réunion|prepare my next meeting brief|prépare le brief de ma prochaine réunion)\b/i.test(
        text,
      )
    ) {
      const b = await this.brief()
      return {
        kind: 'answer',
        heard: text,
        answer: {
          found: !!b.lines.length,
          answer: b.lines.join('\n'),
          source: b.sources.join(' · '),
          engine: b.engine,
        },
      }
    }
    const quote =
      /^retrouve le dernier devis ([^,]{2,120}), pr[ée]pare un r[ée]sum[ée] et une r[ée]ponse pour ([^:]+)(?::\s*(.*))?$/i.exec(
        text,
      )
    if (quote)
      return this.command(
        `find latest file ${quote[1]}, email the summary to ${quote[2]}:${quote[3] ?? 'Please review the quotation.'}`,
        opts,
      )
    const find =
      /^(?:find|summari[sz]e) (?:the )?(latest )?(?:file|document|specification) (.+?)(?:,\s*(.+))?$/i.exec(
        text,
      )
    if (find) {
      const needle = find[2].trim()
      const local = (this.d.docs?.browse ? await this.storedFiles() : await this.files()).filter(f =>
        f.name.toLowerCase().includes(needle.toLowerCase()),
      )
      const results = this.d.docs?.browse ? await this.browseDrive({ name: needle }) : undefined
      const matches = [...local, ...(results?.files ?? [])].sort((a, b) => b.at - a.at)
      const exact = matches.filter(f => f.name.toLowerCase() === needle.toLowerCase())
      const ambiguous = find[1]
        ? matches.length > 1 && matches[0].at === matches[1].at
        : (exact.length || matches.length) > 1
      if (results?.cursor || results?.incomplete || ambiguous)
        throw new HttpError(
          409,
          `Select a document in Smart Workspace: ${
            matches
              .slice(0, 6)
              .map(f => f.name)
              .join(' / ') || 'more results available'
          }`,
        )
      const picked = (!find[1] && exact[0]) || matches[0]
      if (!picked) throw new HttpError(404, 'No matching document in your workspace')
      return this.fileCommand(picked.id, find[3] || 'summary')
    }
    const cmd = parseCommand(text)
    if (cmd.type === 'note')
      return { kind: 'done', heard: text, message: await this.addNote(cmd.text), open: 'notes' }
    if (cmd.type === 'shareNotes')
      return { kind: 'draft', heard: text, draft: await this.notesDraft(cmd.target) }
    if (cmd.type === 'askEngine')
      return { kind: 'answer', heard: text, answer: await this.ask(cmd.question, { engine: cmd.name }) }
    if (cmd.type === 'calendar')
      return {
        kind: 'answer',
        heard: text,
        answer: await this.calendarAnswer(cmd.ask, cmd.when, cmd.dayWords, opts.tz),
      }
    if (cmd.type === 'engine') {
      const message = await this.useEngine(cmd.name)
      if (message) return { kind: 'done', heard: text, message }
      throw new HttpError(400, 'Say "use Claude", "use ChatGPT" or "use Gemini"')
    }
    if (cmd.type === 'ask') return { kind: 'answer', heard: text, answer: await this.ask(cmd.question) }
    if (cmd.type === 'open')
      return { kind: 'done', heard: text, message: `Opening ${cmd.screen}`, open: cmd.screen }
    if (cmd.type === 'email')
      return { kind: 'draft', heard: text, draft: await this.newEmailDraft(cmd.to, cmd.text) }
    if (cmd.type === 'emailPage')
      return { kind: 'draft', heard: text, draft: await this.pageEmailDraft(cmd.to, cmd.page) }
    if (cmd.type === 'meeting')
      return { kind: 'draft', heard: text, draft: await this.meetingDraft(cmd, opts.tz) }
    if (cmd.type === 'remind')
      return { kind: 'draft', heard: text, draft: await this.remindDraft(cmd.who, cmd.about) }
    if (cmd.type === 'taskDone')
      return { kind: 'done', heard: text, message: await this.tickTask(cmd.query, cmd.done), open: 'tasks' }

    if (cmd.type === 'task') {
      const notes = need(this.d.notes, 'Notion')
      if (!notes.canAddTask) throw new ServiceError('Notion', 'Set NOTION_TASKS_DB to add tasks', 503)
      const draft = await this.keep(
        { kind: 'task', title: 'Add task', body: cmd.title, target: 'Notion · Tasks' },
        { kind: 'task', title: cmd.title },
      )
      return { kind: 'draft', heard: text, draft }
    }

    const calendar = need(this.d.calendar, 'Calendar')
    // A named meeting may have started already today ("move the design review to 5pm" at 16:40).
    const upcoming = cmd.target
      ? await calendar.upcoming(this.now() - 8 * 3_600_000, 40)
      : await calendar.upcoming(this.now(), 8)
    const selectedId = /^id:([\w-]+)$/i.exec(cmd.target ?? '')?.[1]
    const wanted = cmd.target ? tokens(cmd.target) : undefined
    const exact = cmd.target ? upcoming.filter(m => m.title.toLowerCase() === cmd.target!.toLowerCase()) : []
    const candidates = selectedId
      ? upcoming.filter(m => m.id === selectedId)
      : exact.length
        ? exact
        : wanted
          ? bestMatches(upcoming, cmd.target!)
          : upcoming.slice(0, 1)
    // A recurring meeting (one per day) matches several times: take the next one.
    if (
      candidates.length > 1 &&
      candidates.every(m => m.title === candidates[0].title) &&
      new Set(candidates.map(m => m.startIso.slice(0, 10))).size === candidates.length
    )
      candidates.length = 1
    if (candidates.length > 1)
      throw new HttpError(
        409,
        `Several meetings match: ${candidates.map(m => m.title + ' (' + m.startIso + ', id:' + m.id + ')').join(' / ')}. Use move id:<id> by 30 minutes.`,
      )
    const meeting = candidates[0]
    if (!meeting)
      throw new HttpError(
        404,
        cmd.target ? `No upcoming meeting matches "${cmd.target}"` : 'No upcoming meeting',
      )
    const shift: Shift = cmd.shiftMin !== undefined ? { shiftMin: cmd.shiftMin } : { at: cmd.at! }
    const moved = shiftMeeting(meeting.startIso, meeting.endIso, shift, this.d.zone)
    const team = await this.teamChat()
    const conflicts = await this.conflicts(moved.startIso, moved.endIso, meeting.id)
    const attendees = meeting.attendeeEmails ?? meeting.attendees
    const post = team
      ? `📅 ${meeting.title} moved to ${clockOf(moved.startIso)}–${clockOf(moved.endIso)}`
      : undefined
    const draft = await this.keep(
      {
        kind: 'move',
        title: `Move: ${meeting.title}`,
        body: [
          `${clockOf(meeting.startIso)} → ${clockOf(moved.startIso)}–${clockOf(moved.endIso)}`,
          moved.startIso,
          ...conflicts.map(c => 'Overlap: ' + c),
          attendees.length && `Calendar updates: ${attendees.join(', ')}`,
          team && `Telegram · ${team.title}\n${post}`,
        ]
          .filter(Boolean)
          .join('\n'),
        target: 'Google Calendar',
      },
      {
        kind: 'move',
        meetingId: meeting.id,
        etag: meeting.etag,
        conflicts,
        ...moved,
        title: meeting.title,
        team,
        post,
        attendees,
      },
    )
    return { kind: 'draft', heard: text, draft }
  }

  /** AI draft for a reply to one chat message; `instruction` is the user's short spoken guidance. */
  async replyDraft(messageKey: string, instruction?: string): Promise<Draft> {
    const ai = await this.ai()
    const { assistant } = ai
    const message = await this.d.inbox.get(messageKey)
    if (!message) throw new HttpError(404, 'Message not found (it may have expired)')
    if (message.chatKind === 'channel') throw new HttpError(400, 'Channels are read-only')
    const chat = (await this.d.inbox.chats()).find(c => c.id === message.chatId)
    if (!chat?.watched) throw new HttpError(403, 'This chat is not watched')

    const text = (
      await assistant.reply({ message, thread: await this.d.inbox.thread(message), instruction })
    ).trim()
    if (!text) throw new HttpError(502, 'The AI could not draft a reply')
    return this.keep(
      {
        kind: 'reply',
        title: `Reply to ${message.from ?? message.chatTitle} · ${message.chatTitle}`,
        body: text,
        target: 'Telegram',
        engine: ai.via(),
      },
      {
        kind: 'reply',
        chatId: message.chatId,
        messageId: message.messageId,
        threadId: message.threadId,
        businessConnectionId: message.businessConnectionId,
        text,
        messageKey,
      },
    )
  }

  /** On an email card: an AI reply in the thread, or "archive" → an archive draft. */
  async emailDraft(emailId: string, instruction?: string): Promise<Draft> {
    const mail = need(this.d.mail, 'Gmail')
    const email = await mail.get(emailId)
    if (!email) throw new HttpError(404, 'Email not found')
    if (instruction && ARCHIVE.test(instruction.trim())) {
      return this.keep(
        { kind: 'archive', title: `Archive · ${clip(email.from, 24)}`, body: email.subject, target: 'Gmail' },
        { kind: 'archive', emailId, subject: email.subject },
      )
    }
    const ai = await this.ai()
    const { assistant } = ai
    const text = (await assistant.emailReply({ email, instruction })).trim()
    if (!text) throw new HttpError(502, 'The AI could not draft a reply')
    return this.keep(
      {
        kind: 'email',
        title: `Email ${email.from} · ${/^re:/i.test(email.subject) ? email.subject : 'Re: ' + email.subject}`,
        body: text,
        target: `Gmail → ${email.replyTo || email.fromEmail}`,
        engine: ai.via(),
      },
      { kind: 'email', email, text },
    )
  }

  /** Keeps a draft longer (Telegram buttons are pressed on a phone, not glanced at). */
  async hold(id: string, ttlMs: number): Promise<Draft> {
    return (await this.drafts.update(id, { op: 'hold', expiresAt: this.now() + ttlMs }))!.draft
  }

  async aiStatus(): Promise<AiStatus> {
    if (!this.d.engines) throw new ServiceError('AI', 'AI is not connected', 503)
    return this.d.engines.status()
  }

  /** `silent`: the confirm came from Telegram itself, so no receipt is posted there. */
  async confirm(id: string, opts: { silent?: boolean } = {}): Promise<ConfirmResponse> {
    const stored = (await this.drafts.update(id, { op: 'claim' }))!
    let result: ConfirmResponse
    try {
      result = await this.apply(stored.action, id)
    } catch (err) {
      const failed = err instanceof HttpError && err.status < 500
      const message = failed
        ? err.message
        : 'Delivery unverified. Check the destination before preparing another action.'
      await this.drafts.update(id, { op: 'finish', result: { ok: false, message }, failed })
      if (failed) throw err
      throw new HttpError(502, message)
    } finally {
      await this.invalidateContext()
    }
    await this.drafts.update(id, { op: 'finish', result })
    // A receipt in Telegram: the write is visible where the user already looks. Never blocks.
    const toOwner = stored.action.kind === 'notes' && stored.action.toOwner
    if (!opts.silent && !toOwner)
      await this.d
        .notifyOwner?.(`${result.ok ? '✅' : '⚠️'} ${result.message} · from your glasses`)
        .catch(() => {})
    return result
  }

  private async apply(a: Action, id: string): Promise<ConfirmResponse> {
    const run = (ops: Operation[], message: string) =>
      executeSteps(ops, message, async steps => {
        await this.drafts.update(id, { op: 'checkpoint', steps })
      })
    const groupPost = (chatId: number, text: string): Operation => ({
      prepareRetry: async () => {
        const chat = (await this.d.inbox.chats()).find(c => c.id === chatId && c.watched)
        if (!chat) throw new HttpError(409, 'The destination is no longer watched.')
        return (
          await this.keep(
            {
              kind: 'remind',
              title: 'Retry Telegram post only',
              body: text,
              target: `Telegram · ${chat.title}`,
            },
            { kind: 'remind', chatId, text, emails: [], subject: '' },
          )
        ).id
      },
      label: 'Telegram',
      execute: async () => {
        if (!(await this.d.inbox.chats()).some(c => c.id === chatId && c.watched && c.kind !== 'channel'))
          throw new HttpError(403, 'Group is no longer watched')
        if (!(await this.d.telegram.send({ chatId, text, checked: true })))
          throw new Error('Delivery unverified')
      },
    })

    if (a.kind === 'move' || a.kind === 'meeting') {
      const current = await this.conflicts(a.startIso, a.endIso, a.kind === 'move' ? a.meetingId : undefined)
      if (JSON.stringify(current) !== JSON.stringify(a.conflicts))
        throw new HttpError(409, 'Calendar conflicts changed. Review a fresh draft.')
    }
    switch (a.kind) {
      case 'reply': {
        const chat = (await this.d.inbox.chats()).find(c => c.id === a.chatId)
        if (!chat?.watched || chat.kind === 'channel') throw new HttpError(403, 'This chat is not watched')
        const sent = await this.d.telegram.send({
          chatId: a.chatId,
          text: a.text,
          replyTo: a.messageId,
          threadId: a.threadId,
          businessConnectionId: a.businessConnectionId,
        })
        if (!sent) throw new ServiceError('Telegram', 'Telegram did not accept the message', 502)
        await this.d.inbox.markRead([a.messageKey])
        return { ok: true, message: `Sent to ${chat.title}` }
      }
      case 'deck':
        await this.saveDeck(a.title, a.text, 'page')
        return { ok: true, message: 'Speaker notes ready in Slides' }
      case 'task': {
        const notes = need(this.d.notes, 'Notion')
        if (a.followup) {
          if (await notes.findTask?.(a.title))
            throw new HttpError(409, 'A matching Notion task already exists')
          if (!this.drafts.reserve || !(await this.drafts.reserve(a.followup.key, id)))
            throw new HttpError(
              409,
              'This follow-up has already been approved. Check Notion and Action Center.',
            )
          const result = await run(
            [{ label: 'Notion', execute: () => notes.addTask(a.title, a.followup?.due) }],
            'Follow-up saved to Notion',
          )
          // Only the holder of a definitively rejected claim can release it.
          if (result.steps?.[0]?.status === 'rejected')
            await this.drafts.release?.(a.followup.key, id).catch(() => {})
          return result
        }
        await notes.addTask(a.title)
        return { ok: true, message: 'Saved to Notion' }
      }
      case 'move': {
        const ops: Operation[] = [
          {
            label: 'Calendar',
            execute: () => need(this.d.calendar, 'Calendar').move(a.meetingId, a.startIso, a.endIso, a.etag),
          },
        ]
        if (a.team && a.post) ops.push(groupPost(a.team.id, a.post))
        return run(ops, `Moved to ${clockOf(a.startIso)}${a.team ? ' · ' + a.team.title + ' told' : ''}`)
      }
      case 'email': {
        const mail = need(this.d.mail, 'Gmail')
        const email = a.email
        await mail.reply(email, a.text)
        await this.markMailSeen([email.id])
        return { ok: true, message: `Email sent to ${email.from}` }
      }
      case 'notes': {
        const sent = await this.d.telegram.send({ chatId: a.chatId, text: a.text })
        if (!sent) throw new ServiceError('Telegram', 'Telegram did not accept the message', 502)
        await this.clearNotes()
        return { ok: true, message: `Notes sent to ${a.chatTitle}` }
      }
      case 'archive':
        await need(this.d.mail, 'Gmail').archive(a.emailId)
        await this.markMailSeen([a.emailId])
        return { ok: true, message: 'Archived in Gmail' }
      case 'newEmail': {
        const mail = need(this.d.mail, 'Gmail')
        if (a.attachment) {
          const attachment = await this.checkedOriginal(a.attachment)
          return run(
            [{ label: 'Gmail', execute: () => mail.send!(a.to, a.subject, a.text, attachment) }],
            `Email sent to ${clip(a.to.join(', '), 60)}`,
          )
        }
        await mail.send!(a.to, a.subject, a.text)
        return { ok: true, message: `Email sent to ${clip(a.to.join(', '), 60)}` }
      }
      case 'meeting': {
        const ops: Operation[] = [
          {
            label: 'Calendar',
            execute: () =>
              need(this.d.calendar, 'Calendar').create!({
                title: a.title,
                startIso: a.startIso,
                endIso: a.endIso,
                attendees: a.attendees,
              }),
          },
        ]
        if (a.chatId && a.post) ops.push(groupPost(a.chatId, a.post))
        return run(
          ops,
          `Added ${clip(a.title, 30)} · ${clockOf(a.startIso)}${a.attendees.length ? ' · invitations sent' : ''}`,
        )
      }
      case 'remind': {
        const ops: Operation[] = []
        if (a.chatId) ops.push(groupPost(a.chatId, a.text))
        if (a.emails.length)
          ops.push({
            label: 'email',
            execute: () => need(this.d.mail, 'Gmail').send!(a.emails, a.subject, a.text.split('\n')[0]),
          })
        if (!ops.length) throw new HttpError(409, 'No reminder recipient')
        return run(ops, 'Reminder sent · ' + ops.map(o => o.label).join(' + '))
      }
      case 'forward': {
        const group = (await this.d.inbox.chats()).find(
          c => c.id === a.chatId && c.watched && c.kind !== 'channel',
        )
        if (!group) throw new HttpError(403, 'The destination group is no longer watched')
        if ((a.fileId || a.attachment) && !this.d.telegram.sendDocument)
          throw new HttpError(503, 'Attachment delivery unavailable')
        const attachment = a.attachment ? await this.checkedOriginal(a.attachment) : undefined
        const deliver = async () => {
          const sent =
            (a.fileId || attachment) && this.d.telegram.sendDocument
              ? await this.d.telegram.sendDocument({
                  chatId: a.chatId,
                  ...(attachment ? { attachment } : { fileId: a.fileId! }),
                  caption: a.caption,
                  name: a.name,
                })
              : await this.d.telegram.send({
                  chatId: a.chatId,
                  text: [a.caption, a.url].filter(Boolean).join('\n'),
                })
          if (!sent) throw new ServiceError('Telegram', 'Telegram did not accept the file', 502)
        }
        const ops: Operation[] = [{ label: 'Telegram', execute: deliver }]
        if (a.task) {
          const title = a.task
          ops.push({ label: 'Notion', execute: () => need(this.d.notes, 'Notion').addTask(title) })
        }
        return run(ops, `Forwarded to ${a.chatTitle}${a.task ? ' · follow-up saved to Notion' : ''}`)
      }
    }
  }

  async cancel(id: string): Promise<void> {
    await this.drafts.update(id, { op: 'cancel' })
  }
}
