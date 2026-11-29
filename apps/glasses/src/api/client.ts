// Typed client for the Glance Desk API.
import type {
  ActionRecord,
  AiEngineId,
  AiStatus,
  ApiError,
  CalendarResponse,
  Deck,
  MeetingNotes,
  BriefResponse,
  CommandResponse,
  ConfirmResponse,
  Contact,
  DigestResponse,
  FileItem,
  DriveQuery,
  DrivePage,
  FileShare,
  ContextOptions,
  ContextItem,
  DailyBrief,
  Draft,
  HomeResponse,
  InboxResponse,
  KnownChat,
  MailResponse,
  PairResponse,
  SttResponse,
  TaskItem,
  TelegramStatus,
} from '@glance/shared'
import { config } from '../config'

export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

const TIMEOUT_MS = 20_000
const tzOffset = () => -new Date().getTimezoneOffset()
let context: ContextOptions = { profile: 'manager' }
export function setContext(options: ContextOptions) {
  context = options
}

/**
 * Hosted demo (VITE_LOCAL_DEMO=1): the real Worker code runs inside the page in demo mode,
 * so the whole product can be tried from a link with no server and no keys.
 */
type Handler = (req: Request) => Promise<Response>
let local: Promise<Handler> | undefined
const localHandler = (): Promise<Handler> =>
  (local ??=
    // Folded at build time: a normal build does not ship the API code at all.
    import.meta.env.VITE_LOCAL_DEMO === '1'
      ? import('../../../api/src/index').then(m => (req: Request) => m.handle(req, { MOCK: '1' }))
      : Promise.reject(new Error('Local demo is not built in')))

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response
  try {
    const opts = {
      ...init,
      headers: { 'x-app-token': config.appToken, ...init.headers },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    }
    res = config.localDemo
      ? await (
          await localHandler()
        )(new Request(`https://demo.local${path}`, opts))
      : await fetch(`${config.apiUrl}${path}`, opts)
  } catch {
    throw new ApiRequestError(0, 'No connection')
  }
  const body = (await res.json().catch(() => ({}))) as T | ApiError
  if (!res.ok) {
    const message = (body as ApiError).error ?? `HTTP ${res.status}`
    throw new ApiRequestError(res.status, message)
  }
  return body as T
}

const postJson = <T>(path: string, body: unknown) =>
  request<T>(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

export const api = {
  actions: () => request<{ actions: ActionRecord[] }>('/api/actions'),
  review: (id: string) => postJson<{ draft: Draft }>('/api/draft/review', { id }),
  home: () => request<HomeResponse>(`/api/home?tz=${tzOffset()}`),
  inbox: () => request<InboxResponse>('/api/inbox'),
  markRead: (ids: string[]) => postJson<{ ok: boolean }>('/api/inbox/read', { ids }),
  brief: (meetingId?: string) =>
    request<BriefResponse>(`/api/brief${meetingId ? `?meeting=${encodeURIComponent(meetingId)}` : ''}`),
  digest: () => request<DigestResponse>('/api/digest'),
  mail: () => request<MailResponse>('/api/mail'),
  markMailSeen: (ids: string[]) => postJson<{ ok: boolean }>('/api/mail/seen', { ids }),
  emailDraft: (id: string, instruction?: string) =>
    postJson<{ draft: Draft }>('/api/mail/reply', { id, instruction }),
  ai: () => request<AiStatus>('/api/ai'),
  setAi: (engine: AiEngineId) => postJson<AiStatus>('/api/ai', { engine }),
  stt: (pcm: Uint8Array, kind: 'reply' | 'email' | 'note' | 'command' | 'forward' = 'command') =>
    request<SttResponse>(`/api/stt?for=${kind}`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body: pcm as Uint8Array<ArrayBuffer>,
    }),
  /** `tz`: the wearer's UTC offset, so "tomorrow" and "next week" mean their days. */
  command: (text: string) => postJson<CommandResponse>('/api/command', { text, tz: tzOffset(), ...context }),
  today: (options: ContextOptions) =>
    postJson<DailyBrief>('/api/context/today', { ...options, tz: tzOffset() }),
  searchContext: (q: string) =>
    request<{ results: ContextItem[]; unavailable: DailyBrief['unavailable']; driveMore: boolean }>(
      '/api/context/search?' + new URLSearchParams({ q, tz: String(tzOffset()) }),
    ),
  prepareContext: (id: string) => postJson<{ draft: Draft }>('/api/context/prepare', { id, tz: tzOffset() }),
  calendar: (from?: string, days = 70) =>
    request<CalendarResponse>(
      `/api/calendar?${new URLSearchParams({ ...(from && { from }), days: String(days), tz: String(tzOffset()) })}`,
    ),
  notes: () => request<MeetingNotes>('/api/notes'),
  addNote: (text: string) => postJson<{ message: string; notes: MeetingNotes }>('/api/notes', { text }),
  shareNotes: (target?: string) => postJson<{ draft: Draft }>('/api/notes/share', { target }),
  clearNotes: () => postJson<{ ok: boolean }>('/api/notes/clear', {}),
  deck: () => request<{ deck: Deck | null }>('/api/deck'),
  files: () => request<{ files: FileItem[] }>('/api/files'),
  driveFiles: (query: DriveQuery) =>
    request<DrivePage>(
      '/api/files/drive?' +
        new URLSearchParams(Object.entries(query).filter(([, value]) => value !== undefined)).toString(),
    ),
  shareFile: (share: FileShare) => postJson<{ draft: Draft }>('/api/files/share', share),
  openFile: (id: string) => postJson<{ file: FileItem }>('/api/files/open', { id }),
  fileCommand: (id: string, text: string) => postJson<CommandResponse>('/api/files/command', { id, text }),
  forwardFile: (id: string, instruction: string) =>
    postJson<{ draft: Draft }>('/api/files/forward', { id, instruction }),
  tasks: () => request<{ tasks: TaskItem[] }>('/api/tasks'),
  setTask: (id: string, done: boolean) =>
    postJson<{ ok: boolean; message: string }>('/api/tasks/done', { id, done }),
  contacts: () => request<{ contacts: Contact[]; team?: { id: number; title: string } }>('/api/contacts'),
  saveContacts: (contacts: Contact[]) => postJson<{ contacts: Contact[] }>('/api/contacts', { contacts }),
  saveDeck: (title: string, text: string) => postJson<{ deck: Deck }>('/api/deck', { title, text }),
  replyDraft: (id: string, instruction?: string) =>
    postJson<{ draft: Draft }>('/api/inbox/reply', { id, instruction }),
  confirm: (id: string) => postJson<ConfirmResponse>('/api/draft/confirm', { id }),
  cancel: (id: string) => postJson<{ ok: boolean }>('/api/draft/cancel', { id }),
  telegram: () => request<TelegramStatus>('/api/telegram'),
  pair: () => postJson<PairResponse>('/api/telegram/pair', {}),
  watch: (chatId: number, watched: boolean) =>
    postJson<{ chat: KnownChat }>('/api/telegram/chats', { chatId, watched }),
}

/** A message the bot sent, in the offline Telegram simulator (demo mode only). */
export type SimOutbox = {
  id: number
  chatId: number
  text: string
  replyTo?: number
  at: number
  buttons?: { text: string; data: string }[][]
  edited?: boolean
}

/** Offline Telegram simulator: only answers in demo mode (404 otherwise). */
export const devTelegram = {
  outbox: () => request<{ outbox: SimOutbox[]; chats: string[]; ownerChatId: number }>('/api/dev/telegram'),
  send: (body: { chat?: string; from?: string; text: string }) =>
    postJson<{ stored: boolean }>('/api/dev/telegram', body),
  /** The owner's private chat with the bot: type a message or press an inline button. */
  owner: (body: { text: string } | { press: string; messageId: number } | { file: 'report' }) =>
    postJson<{ outbox: SimOutbox[] }>('/api/dev/telegram/owner', body),
}

export type Api = typeof api
