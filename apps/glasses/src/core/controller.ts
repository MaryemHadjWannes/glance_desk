// App controller: the screen state machine.
// Pure TypeScript with injected dependencies, so it runs and is tested without the G2 bridge.
//
// The home level is a carousel of cards:
//   [ next meeting ] [ calendar ] [ message 1 … N ] [ email 1 … M ] [ digest ]
//   swipe  → next / previous card         tap   → act on the card (brief / calendar / draft a reply)
//   hold   → speak (push-to-talk)         dbl   → back; on the meeting card: "Close?", again: exit
// From the menu: Calendar (agenda · week · two months), Notes (dictate, share to Telegram),
// Slides (presenter notes sent from Telegram, with a timer).
// Every write goes through a confirm card: the server drafts, YES sends, NO or timeout cancels.
import { contextIntent, workspaceSearchQuery } from '@glance/shared'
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
  HomeResponse,
  MeetingNotes,
  OpenScreen,
  TaskItem,
  TelegramStatus,
} from '@glance/shared'
import type { Api } from '../api/client'
import type { Layout } from '../display/layout'
import { covers, monthOf, mondayOf } from './calendar'
import {
  MenuAction,
  answerLayout,
  briefLayout,
  calendarLayout,
  confirmLayout,
  reviewPages,
  deckStartLayout,
  digestLayout,
  emailLayout,
  emptyInboxLayout,
  listeningLayout,
  loadingLayout,
  meetingLayout,
  messageLayout,
  notesLayout,
  paginate,
  presentEndLayout,
  presentLayout,
  closingLayout,
  fileLayout,
  filesLayout,
  tasksLayout,
  resultLayout,
  stepDate,
  thinkingLayout,
  type CalendarView,
} from './screens'

export type Screen =
  | { name: 'carousel' }
  | { name: 'brief' }
  | {
      name: 'listening'
      startedAt: number
      reply?: ChatMessage
      email?: Email
      note?: boolean
      file?: string
    }
  | { name: 'calendar'; view: CalendarView; date: string }
  | { name: 'notes' }
  | { name: 'slides' }
  | { name: 'present'; slide: number; page: number; startedAt: number }
  | { name: 'presentEnd'; startedAt: number; endedAt: number }
  | { name: 'thinking'; heard?: string; step?: string; startedAt: number }
  | { name: 'confirm'; draft: Draft; yes: boolean; page: number; pages: string[]; expiresAt: number }
  | { name: 'answer'; answer: AskAnswer; item?: number }
  | { name: 'result'; ok: boolean; text: string; until: number }
  | { name: 'closing'; until: number }
  | { name: 'files'; sel: number }
  | { name: 'file'; id: string }
  | { name: 'tasks'; sel: number }

export type LogKind = 'heard' | 'info' | 'error' | 'sent'

export type ControllerDeps = {
  api: Pick<
    Api,
    | 'home'
    | 'inbox'
    | 'markRead'
    | 'brief'
    | 'digest'
    | 'stt'
    | 'command'
    | 'replyDraft'
    | 'confirm'
    | 'cancel'
    | 'telegram'
    | 'mail'
    | 'markMailSeen'
    | 'emailDraft'
    | 'calendar'
    | 'notes'
    | 'addNote'
    | 'shareNotes'
    | 'deck'
    | 'files'
    | 'openFile'
    | 'fileCommand'
    | 'tasks'
    | 'setTask'
  >
  render: (layout: Layout) => void
  mic: (on: boolean) => void
  log?: (kind: LogKind, text: string) => void
  onHome?: (home: HomeResponse, messages: ChatMessage[], emails: Email[]) => void
  onTelegram?: (status: TelegramStatus | undefined) => void
  now?: () => number
}

export const MAX_LISTEN_MS = 15_000
/** Voice commands: short phrase, read it, decide. */
export const COMMAND_TIMEOUT_MS = 15_000
/** AI reply drafts get longer: the wearer reads who wrote and what was drafted. */
export const REPLY_TIMEOUT_MS = 30_000
export const RESULT_MS = 3_000
export const TELEGRAM_STATUS_TTL_MS = 30_000
export const DIGEST_TTL_MS = 60_000
/** A menu opened right after a tap/hold must not leave a started action running. */
/** Phrases that stay commands on the notes screen. */
/** On an email or message card these start a new command instead of answering that item. */
const CARD_COMMAND =
  /^\s*(?:(?:add|schedule|book|set\s+up|create|plan|put)\s+(?:a\s+|an\s+|the\s+)?(?:new\s+)?(?:meeting|call|event|task|reminder)\b|(?:move|cancel|reschedule)\s+(?:the\s+|my\s+)?(?:meeting|call|event)\b|remind\s+(?:me|the\s+team|everyone)\b|(?:email|mail)\s+(?:the\s+team|everyone)\b|(?:tell|message|notify)\s+(?:the\s+team|everyone)\b|note\s*:|open\s+\w+|use\s+(?:claude|chatgpt|gemini|openrouter)\b)/i
/** "send the notes to the team", "share notes with Tom please": captures the target. */
const SEND_NOTES =
  /^\s*(?:please\s+)?(?:send|share|post|forward)\s+(?:the\s+|my\s+|these\s+|our\s+)?(?:meeting\s+)?notes?\b(?:\s+(?:to|in|on|with)\s+(.+?))?(?:\s+please)?[\s.!]*$/i
const NOTES_COMMAND = /^\s*(?:(?:send|share|post)\s+(?:the\s+|my\s+)?notes?\b|open\s+\w+)/i
const MENU_UNDO_MS = 1_500
/** How long "Close Glance Desk?" waits for a second double-tap. */
const CLOSE_ASK_MS = 4_000
/** The mail list is asked at most this often unless the unread count changes. */
const MAIL_POLL_MS = 60_000

export const CALENDAR_TTL_MS = 60_000
const HINT = {
  reply: 'Say: "yes, 3pm works"  ·  or just tap',
  email: 'Say: "yes, lead with annual"  ·  or "archive"',
  note: 'Say what to remember: "Tom owns pricing"',
  calendar: 'Say: "busiest day next week?", "free tomorrow?"',
  general: 'Say: "add task…", "busiest day?", "note: …"',
  forward: 'Say: "to the team, tag Anna: please check page 2"',
}

type Card =
  | { kind: 'meeting' }
  | { kind: 'calendar' }
  | { kind: 'message'; msg: ChatMessage }
  | { kind: 'email'; email: Email }
  | { kind: 'digest' }

export class Controller {
  screen: Screen = { name: 'carousel' }
  home?: HomeResponse
  messages: ChatMessage[] = []
  emails: Email[] = []
  /** Position in `cards`: 0 = meeting, 1 = calendar, then messages, emails, digest. */
  index = 0
  error?: string
  telegram?: TelegramStatus
  brief?: BriefResponse
  digest?: DigestResponse
  calendar?: CalendarResponse
  notes?: MeetingNotes
  deck?: Deck | null

  private pcm: Uint8Array[] = []
  /** Messages swiped past: hidden even if a poll lands before the server has marked them read. */
  private readLocally = new Set<string>()
  private seenLocally = new Set<string>()
  private telegramAt = 0
  private briefError?: string
  private digestAt = 0
  private digestError?: string
  private calendarAt = 0
  fileList?: FileItem[]
  private filesError?: string
  private openedFile?: FileItem
  private fileError?: string
  taskList?: TaskItem[]
  private tasksError?: string
  private tasksNote?: string
  private mailAt = -Infinity
  private mailCount = -1
  private calendarError?: string
  private notesError?: string
  /** Bumped by every user-visible transition; async results from an older operation are dropped. */
  private op = 0
  private readonly d: Required<ControllerDeps>

  constructor(deps: ControllerDeps) {
    this.d = {
      ...deps,
      log: deps.log ?? (() => {}),
      onHome: deps.onHome ?? (() => {}),
      onTelegram: deps.onTelegram ?? (() => {}),
      now: deps.now ?? (() => Date.now()),
    }
  }

  // ---------- derived ----------

  get cards(): Card[] {
    return [
      { kind: 'meeting' },
      { kind: 'calendar' },
      ...this.messages.map(msg => ({ kind: 'message' as const, msg })),
      ...this.emails.map(email => ({ kind: 'email' as const, email })),
      { kind: 'digest' },
    ]
  }
  private get card(): Card {
    return this.cards[this.index] ?? { kind: 'meeting' }
  }
  private get digestIndex(): number {
    return this.cards.length - 1
  }
  private get cardCount(): number {
    return this.cards.length
  }
  get currentEmail(): Email | undefined {
    const c = this.card
    return c.kind === 'email' ? c.email : undefined
  }
  private get position(): string {
    return `${this.index + 1}/${this.cardCount}`
  }
  get currentMessage(): ChatMessage | undefined {
    const c = this.card
    return c.kind === 'message' ? c.msg : undefined
  }
  /** The wearer's "today" (from the calendar when loaded). */
  private get today(): string {
    return (
      this.calendar?.today ??
      new Date(this.d.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10)
    )
  }
  /** Screens that show live data and are refreshed by the poll. */
  get pollable(): boolean {
    return this.screen.name === 'carousel'
  }

  // ---------- rendering ----------

  layout(): Layout {
    const s = this.screen
    const now = this.d.now()
    switch (s.name) {
      case 'carousel':
        return this.cardLayout(now)
      case 'brief': {
        const meeting = this.home?.meeting
        return meeting ? briefLayout(meeting, this.brief, this.briefError) : loadingLayout('No meeting')
      }
      case 'listening':
        return listeningLayout(
          s.reply
            ? HINT.reply
            : s.email
              ? HINT.email
              : s.note
                ? HINT.note
                : s.file
                  ? HINT.forward
                  : HINT.general,
          Math.ceil((now - s.startedAt) / 1000),
        )
      case 'calendar':
        return calendarLayout(s.view, this.calendar, s.date)
      case 'notes':
        return notesLayout(this.notes, this.notesError)
      case 'slides':
        return this.deck ? deckStartLayout(this.deck) : presentEndLayout(undefined, 0)
      case 'present':
        return this.deck
          ? presentLayout(this.deck, s.slide, s.page, now - s.startedAt)
          : presentEndLayout(undefined, 0)
      case 'presentEnd':
        return presentEndLayout(this.deck ?? undefined, s.endedAt - s.startedAt)
      case 'thinking':
        return thinkingLayout(s.heard, s.step)
      case 'confirm':
        return confirmLayout(
          s.draft,
          s.yes,
          Math.max(0, Math.ceil((s.expiresAt - now) / 1000)),
          s.page,
          s.pages,
        )
      case 'answer':
        return answerLayout(s.answer, s.item)
      case 'result':
        return resultLayout(s.ok, s.text)
      case 'closing':
        return closingLayout()
      case 'files':
        return filesLayout(this.fileList, s.sel, this.filesError)
      case 'file':
        return fileLayout(this.openedFile?.id === s.id ? this.openedFile : undefined, this.fileError)
      case 'tasks':
        return tasksLayout(this.taskList, s.sel, this.tasksNote, this.tasksError)
    }
  }

  private cardLayout(now: number): Layout {
    if (!this.home)
      return loadingLayout(this.error ? `Can't reach the server · ${this.error}` : 'Connecting…')
    const c = this.card
    switch (c.kind) {
      case 'meeting':
        return meetingLayout({
          meeting: this.home.meeting,
          now,
          unread: this.messages.length,
          mail: this.emails.length,
          notes: this.notes?.lines.length,
          engine: this.home.engine,
          position: this.position,
          problem: this.home.problems[0],
          calendarConnected: this.home.services.calendar,
        })
      case 'calendar':
        return calendarLayout('agenda', this.calendar, this.today, this.position)
      case 'digest':
        return digestLayout(this.digest, this.position, this.digestError)
      case 'email':
        return emailLayout(c.email, this.position, now, this.emails.length)
      case 'message':
        return messageLayout(c.msg, this.position, now, this.messages.length)
    }
    return emptyInboxLayout(this.position)
  }

  draw(): void {
    this.d.render(this.layout())
  }

  private go(screen: Screen): void {
    this.op++
    this.screen = screen
    this.draw()
  }

  private showResult(ok: boolean, text: string): void {
    this.d.log(ok ? 'info' : 'error', text)
    this.go({ name: 'result', ok, text, until: this.d.now() + RESULT_MS })
  }

  /** Back to the meeting card, cancelling whatever is open (guided tour, page buttons). */
  goHome(): void {
    const s = this.screen
    if (s.name === 'listening') this.cancelListening()
    if (s.name === 'confirm') this.decline(s.draft, 'Cancelled. Nothing was sent.', false)
    this.index = 0
    this.go({ name: 'carousel' })
  }

  // ---------- data ----------

  /**
   * Polls home + inbox. Redraws only on screens that show them. The mail list (and its AI gists)
   * is fetched only when the unread count changed, once a minute, or on Refresh.
   */
  async refresh(force = false): Promise<void> {
    try {
      const [home, inbox] = await Promise.all([this.d.api.home(), this.d.api.inbox().catch(() => undefined)])
      const mailDue = force || home.mail !== this.mailCount || this.d.now() - this.mailAt >= MAIL_POLL_MS
      const mail = !home.services.gmail
        ? { emails: [] }
        : mailDue
          ? await this.d.api.mail().catch(() => undefined)
          : undefined
      if (mail && home.services.gmail) {
        this.mailAt = this.d.now()
        this.mailCount = home.mail
      }
      this.home = home
      this.error = undefined
      if (inbox) this.messages = inbox.messages.filter(m => !this.readLocally.has(m.id))
      if (mail) this.emails = mail.emails.filter(e => !this.seenLocally.has(e.id))
      // Keep the wearer on the same card when the list changes underneath them.
      this.index = Math.min(this.index, this.cardCount - 1)
      this.d.onHome(home, this.messages, this.emails)
      if (home.problems.length) this.d.log('error', home.problems.join('; '))
    } catch (err) {
      this.error = (err as Error).message
      this.d.log('error', `Refresh failed: ${this.error}`)
    }
    await this.syncTelegram()
    if (this.home?.services.calendar) await this.loadCalendar(this.today)
    if (this.pollable) this.draw()
  }

  /** Loads the month around `date` (and the next one) unless a recent copy covers it. */
  private async loadCalendar(date: string, force = false): Promise<void> {
    const from = mondayOf(monthOf(date))
    const fresh = this.d.now() - this.calendarAt < CALENDAR_TTL_MS
    if (!force && fresh && covers(this.calendar, from, 63)) return
    try {
      this.calendar = await this.d.api.calendar(from, 70)
      this.calendarAt = this.d.now()
      this.calendarError = undefined
    } catch (err) {
      this.calendarError = (err as Error).message
      this.d.log('error', `Calendar: ${this.calendarError}`)
    }
  }

  async openCalendar(date = this.today, view: CalendarView = 'agenda'): Promise<void> {
    this.go({ name: 'calendar', view, date })
    const op = this.op
    await this.loadCalendar(date)
    if (op === this.op || this.screen.name === 'calendar') this.draw()
  }

  async openNotes(): Promise<void> {
    this.go({ name: 'notes' })
    try {
      this.notes = await this.d.api.notes()
      this.notesError = undefined
    } catch (err) {
      this.notesError = (err as Error).message
    }
    if (this.screen.name === 'notes') this.draw()
  }

  async openSlides(): Promise<void> {
    this.go({ name: 'slides' })
    try {
      this.deck = (await this.d.api.deck()).deck
    } catch (err) {
      this.d.log('error', `Slides: ${(err as Error).message}`)
    }
    if (this.screen.name === 'slides') this.draw()
  }

  async openFiles(sel = 0): Promise<void> {
    this.go({ name: 'files', sel })
    try {
      this.fileList = (await this.d.api.files()).files
      this.filesError = undefined
    } catch (err) {
      this.filesError = (err as Error).message
    }
    if (this.screen.name === 'files') {
      this.screen = { name: 'files', sel: Math.min(sel, Math.max(0, (this.fileList?.length ?? 1) - 1)) }
      this.draw()
    }
  }

  /** A file picked on the phone page: open its summary on the glasses. */
  async showFile(id: string): Promise<void> {
    if (!this.fileList) {
      try {
        this.fileList = (await this.d.api.files()).files
      } catch {
        // openFile reports the error
      }
    }
    const file = this.fileList?.find(f => f.id === id)
    await this.openFile(
      file ?? {
        id,
        name: 'File',
        source: id.startsWith('drive:') ? 'drive' : 'telegram',
        at: 0,
        opened: false,
      },
    )
  }

  /** Opens one file: its summary (read and written once for a Drive file), marked as opened. */
  private async openFile(file: FileItem): Promise<void> {
    this.openedFile = file.summary ? file : undefined
    this.fileError = undefined
    this.go({ name: 'file', id: file.id })
    const op = this.op
    try {
      const { file: full } = await this.d.api.openFile(file.id)
      if (op !== this.op) return
      this.openedFile = full
      this.fileList = this.fileList?.map(f => (f.id === full.id ? full : f))
    } catch (err) {
      if (op !== this.op) return
      this.fileError = (err as Error).message
    }
    this.draw()
  }

  async runFileCommand(id: string, instruction: string): Promise<void> {
    this.go({ name: 'thinking', heard: instruction, step: 'Reading file', startedAt: this.d.now() })
    const op = this.op
    try {
      const res = await this.d.api.fileCommand(id, instruction)
      if (op !== this.op) return
      if (res.kind === 'draft') this.askConfirm(res.draft, REPLY_TIMEOUT_MS)
      else if (res.kind === 'answer') this.go({ name: 'answer', answer: res.answer })
    } catch (err) {
      if (op === this.op) this.showResult(false, (err as Error).message)
    }
  }

  async openTasks(sel = 0, message?: string): Promise<void> {
    this.tasksNote = message
    this.go({ name: 'tasks', sel })
    try {
      this.taskList = (await this.d.api.tasks()).tasks
      this.tasksError = undefined
    } catch (err) {
      this.tasksError = (err as Error).message
    }
    if (this.screen.name === 'tasks') this.draw()
  }

  /** Tap on a task: ticks or unticks it in Notion at once (tap again to undo). */
  private async toggleTask(sel: number): Promise<void> {
    const task = this.taskList?.[sel]
    if (!task) return
    // Shown at once; Notion follows.
    this.taskList = this.taskList!.map(t => (t.id === task.id ? { ...t, done: !t.done } : t))
    this.tasksNote = `${task.done ? '☐' : '☑'} ${task.title}`
    this.draw()
    try {
      const res = await this.d.api.setTask(task.id, !task.done)
      this.tasksNote = res.message
      this.d.log('sent', res.message)
    } catch (err) {
      this.taskList = this.taskList!.map(t => (t.id === task.id ? task : t))
      this.tasksNote = (err as Error).message
    }
    if (this.screen.name === 'tasks') this.draw()
  }

  /** "open files", "show my tasks", and the result of "tick …": go to that screen. */
  private openScreen(screen: OpenScreen, message?: string): void {
    switch (screen) {
      case 'notes':
        return void this.openNotes()
      case 'files':
        return void this.openFiles()
      case 'tasks':
        return void this.openTasks(0, message)
      case 'slides':
        return void this.openSlides()
      case 'calendar':
        return void this.openCalendar()
      case 'brief':
        return this.onMenu(MenuAction.Brief)
      case 'mail':
        return this.onMenu(MenuAction.Mail)
      case 'chats':
        return this.onMenu(MenuAction.Chats)
      case 'digest':
        return this.onMenu(MenuAction.Digest)
    }
  }

  private async syncTelegram(): Promise<void> {
    const now = this.d.now()
    if (this.telegram && now - this.telegramAt < TELEGRAM_STATUS_TTL_MS) return
    try {
      this.telegram = await this.d.api.telegram()
      this.telegramAt = now
    } catch {
      // Telegram status is informational: the glasses keep working without it.
    }
    this.d.onTelegram(this.telegram)
  }

  /** Re-summarising calls the AI: reuse a recent digest unless the wearer asks again (tap). */
  private async loadDigest(force = false): Promise<void> {
    if (!force && this.digest && this.d.now() - this.digestAt < DIGEST_TTL_MS) return this.draw()
    const op = this.op
    this.digest = undefined
    this.digestError = undefined
    this.draw()
    try {
      const digest = await this.d.api.digest()
      if (op !== this.op) return
      this.digest = digest
      this.digestAt = this.d.now()
    } catch (err) {
      if (op !== this.op) return
      this.digestError = (err as Error).message
    }
    if (this.screen.name === 'carousel' && this.index === this.digestIndex) this.draw()
  }

  private async openBrief(): Promise<void> {
    const meeting = this.home?.meeting
    if (!meeting) return
    this.go({ name: 'brief' })
    if (this.brief?.meetingId === meeting.id) return
    this.brief = undefined
    this.briefError = undefined
    const op = this.op
    try {
      const brief = await this.d.api.brief(meeting.id)
      if (op !== this.op) return
      this.brief = brief
    } catch (err) {
      if (op !== this.op) return
      this.briefError = (err as Error).message
    }
    this.draw()
  }

  // ---------- timers ----------

  /** Called every second: countdowns and timeouts. */
  tick(): void {
    const s = this.screen
    const now = this.d.now()
    switch (s.name) {
      case 'listening':
        if (now - s.startedAt >= MAX_LISTEN_MS) void this.stopListening()
        else this.draw()
        break
      case 'confirm':
        if (now < s.expiresAt) this.draw()
        else this.decline(s.draft, 'Timed out. Nothing was sent.')
        break
      case 'result':
      case 'closing':
        if (now >= s.until) this.go({ name: 'carousel' })
        break
      case 'present':
        // The timer in the header: a text-only update, cheap over Bluetooth.
        this.draw()
        break
      case 'carousel':
        // The countdown on the meeting card moves once a minute; a cheap redraw keeps it honest.
        if (this.index === 0 && this.home?.meeting && now % 60_000 < 1_000) this.draw()
        break
    }
  }

  // ---------- input ----------

  onTap(): void {
    const s = this.screen
    switch (s.name) {
      case 'carousel':
        return this.tapCard()
      case 'brief':
        return this.go({ name: 'carousel' })
      case 'listening':
        return void this.stopListening()
      case 'confirm':
        if (this.d.now() >= s.expiresAt) return this.decline(s.draft, 'Timed out. Nothing was sent.')
        if (s.page < s.pages.length - 1) return this.go({ ...s, page: s.page + 1 })
        return s.yes ? void this.confirm(s.draft) : this.decline(s.draft, 'Cancelled. Nothing was sent.')
      case 'answer':
        if (s.answer.day) return void this.openCalendar(s.answer.day)
        return this.go({ name: 'carousel' })
      case 'result':
      case 'closing':
        return this.go({ name: 'carousel' })
      case 'files': {
        const file = this.fileList?.[s.sel]
        return file ? void this.openFile(file) : undefined
      }
      case 'file':
        return void this.openFiles(Math.max(0, this.fileList?.findIndex(f => f.id === s.id) ?? 0))
      case 'tasks':
        return void this.toggleTask(s.sel)
      case 'calendar': {
        const next: Record<CalendarView, CalendarView> = { agenda: 'week', week: 'months', months: 'agenda' }
        return this.go({ ...s, view: next[s.view] })
      }
      case 'notes':
        return void this.shareNotes()
      case 'slides':
        return this.deck
          ? this.go({ name: 'present', slide: 0, page: 0, startedAt: this.d.now() })
          : undefined
      case 'present':
        return this.presentStep(s, 1)
      case 'presentEnd':
        return this.go({ name: 'present', slide: 0, page: 0, startedAt: this.d.now() })
      case 'thinking':
        return
    }
  }

  private tapCard(): void {
    const c = this.card
    switch (c.kind) {
      case 'meeting':
        return void this.openBrief()
      case 'calendar':
        return void this.openCalendar()
      case 'digest':
        return void this.loadDigest(true)
      case 'email':
        return void this.draftEmail(c.email)
      case 'message':
        if (c.msg.file) return this.showResult(true, 'File summary · swipe for the next card')
        if (c.msg.chatKind === 'channel') return this.showResult(false, 'Channels are read-only')
        return void this.draftReply(c.msg)
    }
  }

  /** Presenter: forward = next page, then next slide, then the end card. Back = the reverse. */
  private presentStep(s: Extract<Screen, { name: 'present' }>, dir: 1 | -1): void {
    const deck = this.deck
    if (!deck) return
    const pages = (i: number) => paginate(deck.slides[i].notes).length
    if (dir === 1) {
      if (s.page < pages(s.slide) - 1) return this.go({ ...s, page: s.page + 1 })
      if (s.slide < deck.slides.length - 1) return this.go({ ...s, slide: s.slide + 1, page: 0 })
      return this.go({ name: 'presentEnd', startedAt: s.startedAt, endedAt: this.d.now() })
    }
    if (s.page > 0) return this.go({ ...s, page: s.page - 1 })
    if (s.slide > 0) return this.go({ ...s, slide: s.slide - 1, page: pages(s.slide - 1) - 1 })
    this.go({ name: 'slides' })
  }

  onSwipe(dir: 1 | -1): void {
    const s = this.screen
    if (s.name === 'closing') return this.go({ name: 'carousel' })
    if (s.name === 'answer' && s.answer.checklist?.length) {
      const item = Math.min(s.answer.checklist.length - 1, Math.max(0, (s.item ?? 0) + dir))
      return this.go({ ...s, item })
    }
    if (s.name === 'files' || s.name === 'tasks') {
      const n = (s.name === 'files' ? this.fileList : this.taskList)?.length ?? 0
      if (n) this.go({ ...s, sel: (s.sel + dir + n) % n })
      return
    }
    if (s.name === 'confirm') {
      if (dir < 0 && s.page > 0 && s.yes) return this.go({ ...s, page: s.page - 1 })
      if (s.page < s.pages.length - 1) return this.go({ ...s, page: Math.max(0, s.page + dir) })
      return this.go({ ...s, yes: !s.yes })
    }
    if (s.name === 'calendar') {
      const date = stepDate(s.view, s.date, dir)
      this.go({ ...s, date })
      return void this.loadCalendar(date).then(() => this.screen.name === 'calendar' && this.draw())
    }
    if (s.name === 'present') {
      const slide = Math.max(0, Math.min((this.deck?.slides.length ?? 1) - 1, s.slide + dir))
      return this.go({ ...s, slide, page: 0 })
    }
    if (s.name !== 'carousel' || !this.home) return
    // Swiping forward past a message or email means "seen": it leaves the list.
    const leaving = this.currentMessage
    const leavingMail = this.currentEmail
    if (dir === 1 && leaving) this.markRead(leaving)
    if (dir === 1 && leavingMail) this.markSeen(leavingMail)
    const target = dir === 1 && (leaving || leavingMail) ? this.index : this.index + dir
    this.index = (target + this.cardCount) % this.cardCount
    this.go({ name: 'carousel' })
    if (this.index === this.digestIndex) void this.loadDigest()
  }

  private markRead(msg: ChatMessage): void {
    this.readLocally.add(msg.id)
    this.messages = this.messages.filter(m => m.id !== msg.id)
    void this.d.api
      .markRead([msg.id])
      .catch(err => this.d.log('error', `Mark read: ${(err as Error).message}`))
  }

  /** Hidden on the glasses only: Gmail is never changed without a YES. */
  private markSeen(email: Email): void {
    this.seenLocally.add(email.id)
    this.emails = this.emails.filter(e => e.id !== email.id)
    void this.d.api
      .markMailSeen([email.id])
      .catch(err => this.d.log('error', `Mail: ${(err as Error).message}`))
  }

  onLongPress(): void {
    const s = this.screen.name
    if (s === 'carousel' || s === 'calendar' || s === 'answer' || s === 'files' || s === 'tasks')
      this.startListening()
    else if (s === 'notes') this.startListening({ note: true })
    else if (s === 'file')
      this.startListening({ file: this.screen.name === 'file' ? this.screen.id : undefined })
  }

  onLongPressRelease(): void {
    if (this.screen.name === 'listening') void this.stopListening()
  }

  /**
   * Double-tap goes back; on the root card it asks first ("Close Glance Desk?"), and a second
   * double-tap closes (Even Hub rule: exit only from the root). Tap, swipe or 4 s keep it open.
   */
  onDoubleTap(): 'exit' | 'back' {
    const s = this.screen
    if (s.name === 'closing') return 'exit'
    if (s.name === 'carousel' && this.index === 0) {
      this.go({ name: 'closing', until: this.d.now() + CLOSE_ASK_MS })
      return 'back'
    }
    if (s.name === 'listening') this.cancelListening()
    if (s.name === 'confirm') this.decline(s.draft, 'Cancelled. Nothing was sent.', false)
    if (s.name === 'present') {
      this.presentStep(s, -1)
      return 'back'
    }
    if (s.name === 'presentEnd') {
      this.go({ name: 'slides' })
      return 'back'
    }
    if (s.name === 'file') {
      void this.openFiles(Math.max(0, this.fileList?.findIndex(f => f.id === s.id) ?? 0))
      return 'back'
    }
    // Back from a view returns to the card it came from.
    this.index = s.name === 'calendar' ? 1 : 0
    this.go({ name: 'carousel' })
    return 'back'
  }

  onMenu(id: number): void {
    if (id === MenuAction.Today) {
      // Never abandon a pending approval or leave the microphone running.
      this.goHome()
      return void this.handleSpeech('daily brief', null, null)
    }
    switch (id) {
      case MenuAction.Brief:
        this.index = 0
        return void this.openBrief()
      case MenuAction.Calendar:
        return void this.openCalendar()
      case MenuAction.Notes:
        return void this.openNotes()
      case MenuAction.Slides:
        return void this.openSlides()
      case MenuAction.Chats:
        this.index = this.messages.length ? 2 : this.digestIndex
        return this.go({ name: 'carousel' })
      case MenuAction.Mail:
        this.index = this.emails.length ? this.messages.length + 2 : this.digestIndex
        return this.go({ name: 'carousel' })
      case MenuAction.Digest:
        this.index = this.digestIndex
        this.go({ name: 'carousel' })
        return void this.loadDigest()
      case MenuAction.Files:
        return void this.openFiles()
      case MenuAction.Tasks:
        return void this.openTasks()
      case MenuAction.Cancel:
        if (this.screen.name === 'listening') this.cancelListening()
        return this.go({ name: 'carousel' })
    }
  }

  /**
   * The OS menu opens with "tap, then long-press": a tap or hold that just started something must
   * not leave it running behind the menu.
   */
  onMenuOpen(): void {
    const s = this.screen
    const startedAt = s.name === 'listening' || s.name === 'thinking' ? s.startedAt : undefined
    if (startedAt !== undefined && this.d.now() - startedAt < MENU_UNDO_MS) {
      if (s.name === 'listening') this.cancelListening()
      this.go({ name: 'carousel' })
    }
  }

  /** WebView hidden (phone locked, app backgrounded): capture would stop anyway. */
  onHidden(): void {
    if (this.screen.name === 'listening') {
      this.cancelListening()
      this.go({ name: 'carousel' })
    }
  }

  /** The recording had no voice in it (browser microphone): send nothing. */
  discardPcm(): void {
    this.pcm = []
  }

  onPcm(chunk: Uint8Array): void {
    if (this.screen.name === 'listening') this.pcm.push(chunk)
  }

  // ---------- voice ----------

  private startListening(opts: { note?: boolean; file?: string } = {}): void {
    const onCard = this.screen.name === 'carousel'
    this.pcm = []
    this.d.mic(true)
    this.go({
      name: 'listening',
      startedAt: this.d.now(),
      reply: onCard && this.currentMessage?.chatKind !== 'channel' ? this.currentMessage : undefined,
      email: onCard ? this.currentEmail : undefined,
      note: opts.note,
      file: opts.file,
    })
  }

  private cancelListening(): void {
    this.d.mic(false)
    this.pcm = []
  }

  async stopListening(): Promise<void> {
    const s = this.screen
    if (s.name !== 'listening') return
    this.d.mic(false)
    this.go({ name: 'thinking', step: 'Listening', startedAt: this.d.now() })
    const op = this.op

    const audio = new Uint8Array(this.pcm.reduce((n, c) => n + c.byteLength, 0))
    let offset = 0
    for (const chunk of this.pcm) {
      audio.set(chunk, offset)
      offset += chunk.byteLength
    }
    this.pcm = []

    try {
      const kind = s.reply ? 'reply' : s.email ? 'email' : s.note ? 'note' : s.file ? 'forward' : 'command'
      const { text } = await this.d.api.stt(audio, kind)
      if (op !== this.op) return
      if (!text) return this.showResult(false, "Didn't hear anything. Hold and try again.")
      if (!contextIntent(text) && !workspaceSearchQuery(text)) {
        if (s.note) {
          const send = SEND_NOTES.exec(text)
          if (send) return await this.shareNotes(send[1]?.trim())
          if (!NOTES_COMMAND.test(text)) return await this.saveNote(text)
        }
        if (s.file) return await this.runFileCommand(s.file, text)
      }
      await this.handleSpeech(text, s.reply ?? null, s.email ?? null)
    } catch (err) {
      if (op === this.op) this.showResult(false, `Voice error: ${(err as Error).message}`)
    }
  }

  /** Voice transcript or a line typed on the companion page. `reply` = answering that message. */
  /**
   * Voice transcript or a line typed on the companion page. On a message or email card it answers
   * that item; `null` forces a general command.
   */
  async handleSpeech(text: string, reply?: ChatMessage | null, email?: Email | null): Promise<void> {
    const onCard = this.screen.name === 'carousel'
    if (reply === undefined)
      reply = onCard && this.currentMessage?.chatKind !== 'channel' ? this.currentMessage : null
    if (email === undefined) email = onCard ? this.currentEmail : null
    this.d.log('heard', text)
    if (!contextIntent(text) && !workspaceSearchQuery(text)) {
      // On the notes screen everything is a note, except "send / share the notes …" and "open …".
      if (this.screen.name === 'notes') {
        const send = SEND_NOTES.exec(text)
        if (send) return this.shareNotes(send[1]?.trim())
        if (!NOTES_COMMAND.test(text)) return this.saveNote(text)
      }
      if (this.screen.name === 'file') return this.runFileCommand(this.screen.id, text)
      if (reply && !CARD_COMMAND.test(text)) return this.draftReply(reply, text)
      if (email && !CARD_COMMAND.test(text)) return this.draftEmail(email, text)
    }
    this.go({ name: 'thinking', heard: text, step: 'Working', startedAt: this.d.now() })
    const op = this.op
    try {
      const res = await this.d.api.command(text)
      if (op !== this.op) return
      if (res.kind === 'draft') this.askConfirm(res.draft, COMMAND_TIMEOUT_MS)
      else if (res.kind === 'done') {
        this.d.log('sent', res.message)
        if (res.open) return this.openScreen(res.open, res.message)
        this.showResult(true, res.message)
        void this.refresh()
      } else this.go({ name: 'answer', answer: res.answer })
    } catch (err) {
      if (op === this.op) this.showResult(false, (err as Error).message)
    }
  }

  // ---------- notes ----------

  private async saveNote(raw: string): Promise<void> {
    // On the notes screen "note: …" is implied; keep only what to remember.
    const text =
      raw.replace(/^\s*(?:take (?:a )?|add (?:a )?)?note\b(?:\s+that)?\s*[:,]?\s*/i, '').trim() || raw
    try {
      const res = await this.d.api.addNote(text)
      this.notes = res.notes
      this.d.log('sent', res.message)
    } catch (err) {
      this.d.log('error', (err as Error).message)
    }
    this.go({ name: 'notes' })
  }

  private async shareNotes(target?: string): Promise<void> {
    if (!this.notes?.lines.length)
      return this.showResult(false, 'No notes yet. Hold and say what to remember.')
    this.go({ name: 'thinking', step: 'Cleaning up your notes', startedAt: this.d.now() })
    const op = this.op
    try {
      const { draft } = await this.d.api.shareNotes(target)
      if (op === this.op) this.askConfirm(draft, REPLY_TIMEOUT_MS)
    } catch (err) {
      if (op === this.op) this.showResult(false, (err as Error).message)
    }
  }

  // ---------- writes: draft → confirm ----------

  private async draftReply(msg: ChatMessage, instruction?: string): Promise<void> {
    this.go({
      name: 'thinking',
      heard: instruction,
      step: `Drafting reply to ${msg.from ?? msg.chatTitle}`,
      startedAt: this.d.now(),
    })
    const op = this.op
    try {
      const { draft } = await this.d.api.replyDraft(msg.id, instruction)
      if (op !== this.op) return
      this.askConfirm(draft, REPLY_TIMEOUT_MS)
    } catch (err) {
      if (op === this.op) this.showResult(false, (err as Error).message)
    }
  }

  private async draftEmail(email: Email, instruction?: string): Promise<void> {
    this.go({
      name: 'thinking',
      heard: instruction,
      step: `Drafting email to ${email.from}`,
      startedAt: this.d.now(),
    })
    const op = this.op
    try {
      const { draft } = await this.d.api.emailDraft(email.id, instruction)
      if (op !== this.op) return
      this.askConfirm(draft, REPLY_TIMEOUT_MS)
    } catch (err) {
      if (op === this.op) this.showResult(false, (err as Error).message)
    }
  }

  askConfirm(draft: Draft, timeoutMs = REPLY_TIMEOUT_MS): void {
    const pages = reviewPages(draft)
    this.d.log('info', `Reviewing ${draft.kind}`)
    this.go({
      name: 'confirm',
      draft,
      yes: true,
      page: 0,
      pages,
      expiresAt: Math.min(draft.expiresAt, this.d.now() + timeoutMs + (pages.length - 1) * 12_000),
    })
  }

  private async confirm(draft: Draft): Promise<void> {
    this.go({ name: 'thinking', step: 'Sending', startedAt: this.d.now() })
    const op = this.op
    try {
      const res = await this.d.api.confirm(draft.id)
      if (op !== this.op) return
      if (res.ok && (draft.kind === 'reply' || draft.kind === 'email' || draft.kind === 'archive'))
        this.dropAnswered()
      if (res.ok && draft.kind === 'notes') this.notes = this.notes && { ...this.notes, lines: [] }
      this.d.log(res.ok ? 'sent' : 'error', res.message)
      this.showResult(res.ok, res.message)
      void this.refresh()
    } catch (err) {
      if (op === this.op) this.showResult(false, (err as Error).message)
    }
  }

  /** After a reply is sent the server marks the message read: drop it locally too. */
  private dropAnswered(): void {
    const msg = this.currentMessage
    const email = this.currentEmail
    if (msg) {
      this.readLocally.add(msg.id)
      this.messages = this.messages.filter(m => m.id !== msg.id)
    } else if (email) {
      this.seenLocally.add(email.id)
      this.emails = this.emails.filter(e => e.id !== email.id)
    } else return
    this.index = Math.min(this.index, this.cardCount - 1)
  }

  private decline(draft: Draft, text: string, show = true): void {
    void this.d.api.cancel(draft.id).catch(() => {})
    if (show) this.showResult(false, text)
    else this.d.log('info', text)
  }
}
