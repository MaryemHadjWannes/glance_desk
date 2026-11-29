// Types shared by the glasses app and the API. Times are epoch milliseconds unless named *Iso.

// ---- Calendar (Google Workspace) ----

export type Meeting = {
  id: string
  title: string
  startIso: string
  endIso: string
  location?: string
  /** Display names (or emails) of the other attendees. */
  attendees: string[]
  attendeeEmails?: string[]
  etag?: string
  description?: string
  /** Opens the event in Google Calendar. */
  url?: string
}

// ---- Telegram ----

export type ChatKind = 'private' | 'group' | 'channel'

export type ChatMessage = {
  id: string
  chatId: number
  chatTitle: string
  chatKind: ChatKind
  from?: string
  text: string
  at: number
  /** Telegram message id, used to reply in place. */
  messageId: number
  threadId?: number
  /** Set for Telegram Business chats (a personal account connected to the bot). */
  businessConnectionId?: string
  /** Voice note waiting for transcription (server only). */
  voiceFileId?: string
  /** The text is a speech-to-text transcript of a voice note. */
  transcribed?: boolean
  /** A summary of a file sent to the bot, not a message from someone: read-only. */
  file?: boolean
  read: boolean
}

export type KnownChat = {
  id: number
  title: string
  kind: ChatKind
  /** Only watched chats are stored and shown. Everything else is ignored. */
  watched: boolean
  lastSeen: number
}

export type TelegramStatus = {
  enabled: boolean
  demo: boolean
  botUsername?: string
  linked: boolean
  ownerName?: string
  chats: KnownChat[]
}

export type PairResponse = { code: string; expiresAt: number; botUsername?: string }

// ---- Gmail (Google Workspace) ----

export type Email = {
  /** Gmail message id. */
  id: string
  threadId: string
  from: string
  /** Bare address, used for the reply. */
  fromEmail: string
  replyTo?: string
  subject: string
  /** Gmail snippet: plain text, already short. */
  snippet: string
  at: number
  /** Gmail labels we act on: important, category (updates, promotions…). */
  important: boolean
  category?: string
  /** Opens the thread in Gmail. */
  url?: string
  /** One line from the assistant: what the sender wants (filled by /api/mail). */
  gist?: string
  /** The rule that ranked it: { action: 'reply', rule: 'question with a deadline' }. */
  triage?: { action: TriageAction; rule: string }
}

/** What to do with an email, decided by a named rule (see api/domain/triage). */
export type TriageAction = 'reply' | 'act' | 'read' | 'archive'

export type MailResponse = { emails: Email[]; unread: number }

// ---- Google Drive ----

export type DocRef = { id: string; title: string; url?: string; source: 'Notion' | 'Drive' }

// ---- AI engines (Track 04: Claude, ChatGPT, OpenRouter) ----

export type AiEngineId = 'claude' | 'chatgpt' | 'gemini' | 'openrouter'

export type AiEngine = {
  id: AiEngineId
  /** What the user sees: "Claude", "ChatGPT", "Gemini via OpenRouter". */
  label: string
  /** Provider API actually called. Gemini is reached through OpenRouter (a listed Track 04 app). */
  via: 'anthropic' | 'openai' | 'openrouter' | 'demo'
  model: string
  available: boolean
}

export type AiStatus = { active: AiEngineId; engines: AiEngine[]; demo: boolean }

// ---- API responses ----

export type Services = {
  calendar: boolean
  notes: boolean
  telegram: boolean
  ai: boolean
  stt: boolean
  gmail: boolean
  drive: boolean
}

export type HomeResponse = {
  now: number
  demo: boolean
  meeting?: Meeting
  /** The next few meetings (today's agenda on the companion page). */
  upcoming?: Meeting[]
  unread: number
  /** Unread Gmail messages in the "act on it" set (Primary + Important). */
  mail: number
  /** Label of the assistant in use, e.g. "Claude". */
  engine?: string
  /** Speech: real transcription, the demo's scripted phrases, or none. */
  voice?: 'live' | 'scripted' | 'off'
  services: Services
  /** Partial failures ("calendar: token expired") so one broken service never blanks the screen. */
  problems: string[]
}

export type BriefResponse = { meetingId: string; lines: string[]; sources: string[]; engine?: string }

export type DigestResponse = { lines: string[]; sources: string[]; count: number; engine?: string }

export type InboxResponse = { messages: ChatMessage[]; unread: number }

export type AskAnswer = {
  found: boolean
  answer: string
  checklist?: string[]
  view?: 'daily' | 'commitments' | 'search'
  evidence?: { category?: string; location: string }[]
  notice?: string
  /** Page or event the answer came from. Always present when found. */
  source?: string
  engine?: string
  /** General knowledge from the model, not from the user's notes (labelled as such on the glasses). */
  general?: boolean
  /** A calendar answer about one day (YYYY-MM-DD): the glasses can open the calendar on it. */
  day?: string
}

// ---- Calendar views ----

export type CalendarDay = {
  /** Local date, YYYY-MM-DD. */
  date: string
  meetings: Meeting[]
  /** Minutes in meetings that day. */
  busyMin: number
}

export type CalendarResponse = {
  /** Today's local date, YYYY-MM-DD. */
  today: string
  /** UTC offset used for the dates, in minutes. */
  offset: number
  days: CalendarDay[]
}

// ---- Meeting notes ----

export type NoteLine = { at: number; text: string }
export type MeetingNotes = { meetingId: string; title: string; lines: NoteLine[] }

// ---- Presenter notes (sent from Telegram with /presentation) ----

export type Slide = { title: string; notes: string }
export type Deck = { title: string; slides: Slide[]; updatedAt: number; from: 'telegram' | 'page' | 'demo' }

export type DraftKind =
  | 'reply'
  | 'task'
  | 'move'
  | 'email'
  | 'archive'
  | 'notes'
  | 'newEmail'
  | 'meeting'
  | 'remind'
  | 'forward'
  | 'deck'

/** A write waiting for YES. The server stores it; confirm takes only the id. */
export type Draft = {
  id: string
  kind: DraftKind
  /** Card header, e.g. "Reply to Anna · Work Group". */
  title: string
  /** Exactly what will be written or sent. */
  body: string
  /** Where it goes, e.g. "Telegram" / "Notion · Tasks" / "Google Calendar" / "Gmail". */
  target: string
  /** Which assistant wrote the body, when an AI wrote it. */
  engine?: string
  expiresAt: number
}

export type CommandResponse =
  | { kind: 'draft'; heard: string; draft: Draft }
  | { kind: 'answer'; heard: string; answer: AskAnswer }
  /** Settings that are instant and reversible (e.g. "use Gemini"): no confirm needed. */
  | { kind: 'done'; heard: string; message: string; open?: OpenScreen }

/** Screens a phrase can open: "open files", "show my tasks"… */
export type OpenScreen =
  'notes' | 'calendar' | 'slides' | 'files' | 'tasks' | 'mail' | 'chats' | 'digest' | 'brief'

/** Saved people to email, invite and remind: name, email, and their Telegram @username if known. */
export type Contact = { name: string; email: string; telegram?: string }

/** A row of the Notion Tasks database. */
export type TaskItem = { id: string; title: string; done: boolean; url?: string; due?: string }

export const contextProfiles = [
  'manager',
  'student',
  'engineer',
  'sales',
  'developer',
  'admin',
  'custom',
] as const
export type ContextProfile = (typeof contextProfiles)[number]
export function contextIntent(text: string): 'daily' | 'commitments' | 'meeting-commitments' | undefined {
  text = text
    .trim()
    .replace(/[.!?]+$/, '')
    .trim()
    .replace(/[’‘]/g, "'")
    .replace(/\s+/g, ' ')
  if (
    /^(?:daily brief|today's priorities|brief du jour|priorit[ée]s du jour|(?:show(?: me)?|open) (?:my )?(?:daily brief|today's priorities)|(?:affiche|montre(?:-moi)?|ouvre) (?:mon brief du jour|mes priorit[ée]s|les priorit[ée]s du jour)|quelles sont mes priorit[ée]s(?: aujourd'hui)?)$/i.test(
      text,
    )
  )
    return 'daily'
  if (
    /^(?:find meeting commitments|retrouve les engagements de cette réunion(?: et propose les relances)?)$/i.test(
      text,
    )
  )
    return 'meeting-commitments'
  if (
    /^(?:find commitments|propose follow.ups|show (?:my )?follow.ups|retrouve les engagements(?: et propose les relances)?|(?:affiche|montre(?:-moi)?|propose) (?:mes|les) relances)$/i.test(
      text,
    )
  )
    return 'commitments'
}
/** Explicit read-only workspace search. Never interprets an action as a search query. */
export function workspaceSearchQuery(text: string): string | undefined {
  const match =
    /^(?:search (?:my |the )?workspace for|search everywhere for|cherche partout|recherche partout|cherche dans mon espace|recherche dans mon espace)\s+(.+)$/i.exec(
      text.trim(),
    )
  const query = match?.[1]
    .trim()
    .replace(/[.!?]+$/, '')
    .trim()
  return query && query.length >= 2 && query.length <= 160 ? query : undefined
}
export type ContextSource = 'Calendar' | 'Gmail' | 'Telegram' | 'Drive' | 'Notion' | 'Meeting notes'
export type ContextKind = 'meeting' | 'reply' | 'task' | 'document' | 'commitment' | 'update'
export type ContextOptions = {
  profile: ContextProfile
  focus?: boolean
  prefer?: ContextKind
  important?: string
  tz?: number
}
export type ContextItem = {
  id: string
  ref: string
  title: string
  excerpt: string
  source: ContextSource
  kind: ContextKind
  due?: string
  at?: number
  url?: string
  why: string[]
  action?: 'followup-task'
  responsibility?: 'external' | 'unassigned' | 'self-reported'
  actor?: string
}
export type DailyBrief = {
  profile: ContextProfile
  priorities: ContextItem[]
  meetings: ContextItem[]
  tasks: ContextItem[]
  documents: ContextItem[]
  commitments: ContextItem[]
  unavailable: ContextSource[]
  workHours: { startHour: number; endHour: number }
  date: string
}

export type DriveQuery = {
  any?: string
  name?: string
  content?: string
  mime?: string
  from?: string
  to?: string
  folder?: string
  cursor?: string
}
export type DrivePage = {
  files: FileItem[]
  folders: { id: string; name: string }[]
  parent?: string
  cursor?: string
  incomplete?: boolean
}
export type FileShare = {
  id: string
  medium: 'gmail' | 'telegram'
  mode: 'link' | 'summary' | 'original'
  to: string
  comment: string
}

/** A file sent to the bot, or one in the chosen Google Drive folder. */
export type FileItem = {
  id: string
  name: string
  source: 'telegram' | 'drive'
  at: number
  opened: boolean
  /** Filled once the file was read (on arrival for Telegram, on first open for Drive). */
  summary?: string[]
  engine?: string
  url?: string
  mime?: string
  size?: number
  notice?: string
}

export type ActionStep = { label: string; status: 'done' | 'uncertain' | 'skipped' | 'rejected' }
export type ConfirmResponse = { ok: boolean; message: string; steps?: ActionStep[]; retryId?: string }
export type ActionRecord = {
  id: string
  kind: Draft['kind']
  status: 'pending' | 'started' | 'done' | 'cancelled' | 'uncertain' | 'expired' | 'failed'
  updatedAt: number
  expiresAt: number
  message?: string
  steps?: ActionStep[]
}

export type SttResponse = { text: string }

export type ApiError = { error: string }
