// Cloudflare Worker entry. The only component that holds secrets:
// glasses app → this API → Telegram / Google Calendar / Notion / AI / speech-to-text.
//
//   GET  /api/health                      liveness, no auth
//   GET  /api/home                        next meeting, unread count, which services are connected
//   GET  /api/brief?meeting=ID            ≤3 bullets for a meeting, with sources
//   GET  /api/inbox                       unread messages from the chats the owner watches
//   POST /api/inbox/read   { ids }
//   POST /api/inbox/reply  { id, instruction? }  → Draft (AI reply, nothing sent yet)
//   GET  /api/mail                        Gmail: unread emails worth acting on, each with a one-line gist
//   POST /api/mail/seen    { ids }        hide on the glasses (Gmail itself is not changed)
//   POST /api/mail/reply   { id, instruction? }  → Draft (AI email reply, or archive)
//   GET  /api/digest                      short digest of unread chats, channels and Gmail
//   GET  /api/ai                          assistants available (Claude, ChatGPT, Gemini, OpenRouter)
//   POST /api/ai           { engine }     pick the assistant
//   POST /api/stt          (raw PCM)      → { text }
//   POST /api/command      { text }       → { kind:"answer" | "draft", … } (task, move meeting, question)
//   POST /api/draft/confirm { id }        → { ok, message }   the only way anything is written
//   POST /api/draft/cancel  { id }
//   GET|POST /api/contacts                saved people (email, Telegram) and the team group
//   GET  /api/tasks · POST /api/tasks/done { id, done }   Notion Tasks, tick and untick
//   GET  /api/files · POST /api/files/open { id } · POST /api/files/forward { id, instruction }
//   GET  /api/telegram                    link status, bot name, known chats
//   POST /api/telegram/pair               → { code, expiresAt } for "/start CODE"
//   POST /api/telegram/chats { chatId, watched }
//   POST /tg/webhook                      Telegram updates (secret header, no app token)
//   GET|POST /api/dev/telegram            demo simulator (MOCK=1 / DEV_TOOLS=1, no bot configured)
//   POST /api/dev/telegram/owner          demo: the owner's private chat with the bot (text or button press)
import {
  contextProfiles,
  type AiEngineId,
  type ConfirmResponse,
  type ContextKind,
  type ContextOptions,
} from '@glance/shared'
import type { Assistant } from './ai/assistant'
import { createEngines, type Engines } from './ai/engines'
import {
  DEMO_CHATS,
  DEMO_DECK,
  DEMO_FILES,
  OWNER,
  demoPhrase,
  seedDemo,
  simulateIncoming,
  simulateOwner,
} from './demo'
import { durableDrafts } from './drafts'
import { Desk } from './desk'
import { ConfigError, ENGINE_IDS, loadConfig, type Config, type Env } from './env'
import { HttpError, json, preflight, rateLimit, readJson, safeEqual } from './http'
import { createDrive } from './providers/drive'
import { createGmail } from './providers/gmail'
import { createGoogleAuth, createGoogleCalendar } from './providers/google'
import { createMockCalendar, createMockDrive, createMockMail, createMockNotes } from './providers/mock'
import { createNotion } from './providers/notion'
import {
  ServiceError,
  type CalendarProvider,
  type DocsProvider,
  type MailProvider,
  type NotesProvider,
} from './providers/types'
import { memoryKv, Store } from './store'
import { MAX_PCM_BYTES, MIN_PCM_BYTES, isSilent, transcribe, transcribeFile } from './stt/whisper'
import { createSimulatedTelegram, createTelegramApi, deliver, type TelegramApi } from './telegram/api'
import { Bot } from './telegram/bot'
import { Inbox } from './telegram/inbox'

// Per-isolate singletons for the offline demo and for local dev without a KV namespace.
let memoryStore: Store | undefined
let mockCalendar: CalendarProvider | undefined
let mockNotes: NotesProvider | undefined
let mockMail: MailProvider | undefined
let mockDrive: DocsProvider | undefined
const simulated = createSimulatedTelegram(Date.now, DEMO_FILES)

/** Overrides for tests. */
export type Deps = {
  store?: Store
  calendar?: CalendarProvider
  notes?: NotesProvider
  mail?: MailProvider
  docs?: DocsProvider
  assistant?: Assistant
  engines?: Engines
  telegram?: TelegramApi
  now?: () => number
}

const storeFor = (env: Env, deps: Deps): Store =>
  deps.store ?? (env.GLANCE_KV ? new Store(env.GLANCE_KV) : (memoryStore ??= new Store(memoryKv())))

function build(cfg: Config, env: Env, deps: Deps) {
  const store = storeFor(env, deps)
  const now = deps.now ?? Date.now
  const inbox = new Inbox({ store, now, ttlMs: cfg.messageTtlMs, ownerId: cfg.telegram?.ownerId })
  const telegram: TelegramApi =
    deps.telegram ?? (cfg.telegram ? createTelegramApi(cfg.telegram.botToken) : simulated)

  const g = cfg.google
  const google = !cfg.mock && g ? createGoogleAuth(g, store, fetch, now) : undefined
  const calendar =
    deps.calendar ??
    (cfg.mock
      ? (mockCalendar ??= createMockCalendar())
      : google && g!.services.has('calendar') && createGoogleCalendar(g!, store, fetch, now, google))
  const mail =
    deps.mail ??
    (cfg.mock ? (mockMail ??= createMockMail()) : google && g!.services.has('gmail') && createGmail(google))
  const docs =
    deps.docs ??
    (cfg.mock
      ? (mockDrive ??= createMockDrive())
      : google && g!.services.has('drive') && createDrive(google, g!.driveFolder))
  const notes =
    deps.notes ?? (cfg.mock ? (mockNotes ??= createMockNotes()) : cfg.notion && createNotion(cfg.notion))
  const engines = deps.engines ?? (deps.assistant ? undefined : createEngines(cfg, store))

  const zone = env.CALENDAR_TIME_ZONE || undefined
  if (zone) {
    try {
      new Intl.DateTimeFormat('en', { timeZone: zone })
    } catch {
      throw new ConfigError('Invalid CALENDAR_TIME_ZONE')
    }
  }
  const startHour = Number(env.WORK_START_HOUR ?? 9),
    endHour = Number(env.WORK_END_HOUR ?? 18)
  if (
    !Number.isInteger(startHour) ||
    !Number.isInteger(endHour) ||
    startHour < 0 ||
    endHour > 24 ||
    endHour <= startHour
  )
    throw new ConfigError('Invalid working hours')
  const desk = new Desk({
    zone,
    work: { startHour, endHour },
    drafts: env.ACTIONS || !cfg.mock ? durableDrafts(env.ACTIONS, cfg.mock ? 'demo' : 'owner') : undefined,
    store,
    inbox,
    telegram,
    telegramEnabled: !!cfg.telegram || cfg.mock,
    calendar: calendar || undefined,
    notes: notes || undefined,
    mail: mail || undefined,
    docs: docs || undefined,
    engines,
    assistant: deps.assistant,
    contacts: cfg.contacts.length ? cfg.contacts : undefined,
    // Demo mode replays scripted phrases when there is no microphone.
    sttEnabled: !!cfg.stt || cfg.mock,
    sttLive: !!cfg.stt,
    demo: cfg.mock,
    // Receipts go to the owner's private chat with the bot (its chat id is the user id).
    notifyOwner: async text => {
      const owner = await inbox.owner()
      if (owner) await telegram.send({ chatId: owner.id, text })
    },
    now,
  })
  const stt = cfg.stt
  const bot = new Bot({
    inbox,
    desk,
    telegram,
    transcribe: stt ? (audio, name) => transcribeFile(audio, name, 'audio/ogg', stt) : undefined,
    now,
  })
  return { desk, inbox, bot, store, telegram, now }
}

const PAID_ROUTES = new Set([
  'GET /api/brief',
  'GET /api/context/search',
  'POST /api/context/prepare',
  'GET /api/digest',
  'POST /api/stt',
  'POST /api/command',
  'POST /api/inbox/reply',
  'GET /api/mail',
  'POST /api/mail/reply',
  'POST /api/notes/share',
  'POST /api/files/open',
  'POST /api/files/forward',
  'POST /api/files/command',
  'POST /api/files/share',
  'GET /api/files/drive',
  'POST /api/dev/telegram/owner',
])

const ID = /^[0-9a-f-]{36}$/
const MSG_ID = /^-?\d{1,20}:\d{1,12}$/
const MAIL_ID = /^[A-Za-z0-9_-]{1,64}$/
const FILE_ID = /^(?:tg-\d{1,16}|drive:[\w-]{1,100})$/

const asText = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '')
/** The client's UTC offset in minutes (number or numeric string), for "today" and "tomorrow". */
const asTz = (v: unknown): number | undefined => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN
  return Number.isFinite(n) && Math.abs(n) <= 14 * 60 ? n : undefined
}

const parseContext = (
  profile: unknown,
  prefer: unknown,
  important: unknown,
  tz?: number,
  focus?: unknown,
): ContextOptions => {
  const id = contextProfiles.find(x => x === profile) ?? 'manager'
  const kind = (['meeting', 'reply', 'task', 'document', 'commitment'] as const).find(
    x => x === prefer,
  ) satisfies ContextKind | undefined
  return { profile: id, prefer: kind, important: asText(important, 240), tz, focus: focus === true }
}

export async function handle(req: Request, env: Env, deps: Deps = {}): Promise<Response> {
  if (req.method === 'OPTIONS') return preflight()
  const url = new URL(req.url)
  const route = `${req.method} ${url.pathname}`

  try {
    const cfg = loadConfig(env)
    if (route === 'GET /api/health') return json({ ok: true, demo: cfg.mock })

    const app = build(cfg, env, deps)
    if (cfg.mock) {
      await seedDemo(app.inbox, app.now())
      if (!(await app.store.get('demo:deck'))) {
        await app.store.put('demo:deck', 1)
        const [title, ...rest] = DEMO_DECK.split('\n')
        await app.desk.saveDeck(title, rest.join('\n'), 'demo')
      }
    }

    const spend = async () => {
      if (env.ACTIONS) {
        const r = await env.ACTIONS.getByName('owner').fetch('https://actions/budget', {
          method: 'POST',
          body: JSON.stringify({ max: cfg.rateLimitPerMin }),
        })
        if (!r.ok) throw new HttpError(r.status, await r.text())
      } else await rateLimit(app.store, app.now(), 'paid', cfg.rateLimitPerMin)
    }

    // Telegram authenticates with the secret token given to setWebhook, not the app token.
    if (route === 'POST /tg/webhook') {
      if (!cfg.telegram) throw new HttpError(404, 'Telegram is not configured')
      const secret = req.headers.get('x-telegram-bot-api-secret-token') ?? ''
      if (!safeEqual(secret, cfg.telegram.webhookSecret)) throw new HttpError(401, 'Unauthorized')
      await spend()
      await deliver(app.telegram, await app.bot.handle((await readJson(req)) as never))
      return json({ ok: true })
    }

    if (cfg.appToken && !safeEqual(req.headers.get('x-app-token') ?? '', cfg.appToken)) {
      throw new HttpError(401, 'Unauthorized')
    }
    const { desk, inbox } = app
    // Routes that spend AI or speech credits share one budget.
    // (The offline demo spends nothing, so it is not limited.)
    if (PAID_ROUTES.has(route) && !cfg.mock) await spend()

    switch (route) {
      case 'GET /api/actions':
        return json({ actions: await desk.drafts.history() })

      case 'POST /api/context/today': {
        const body = await readJson(req)
        const options = parseContext(body.profile, body.prefer, body.important, asTz(body.tz), body.focus)
        return json(await desk.today(options))
      }
      case 'GET /api/context/search': {
        const q = asText(url.searchParams.get('q'), 160)
        if (q.length < 2) throw new HttpError(400, 'Enter at least two characters')
        return json(await desk.searchContext(q, asTz(url.searchParams.get('tz'))))
      }
      case 'POST /api/context/prepare': {
        const body = await readJson(req)
        const id = asText(body.id, 160)
        if (
          typeof body.id !== 'string' ||
          body.id !== id ||
          !/^follow\/[\w/:-]{1,150}$/.test(id) ||
          Object.keys(body).some(k => k !== 'id' && k !== 'tz')
        )
          throw new HttpError(400, 'Select a follow-up from Today')
        return json({ draft: await desk.prepareContext(id, asTz(body.tz)) })
      }
      case 'GET /api/home':
        return json(await desk.home({ tz: asTz(url.searchParams.get('tz')) }))

      case 'GET /api/brief':
        return json(await desk.brief(url.searchParams.get('meeting') || undefined))

      case 'GET /api/digest':
        return json(await desk.digest())

      case 'GET /api/inbox':
        return json(await desk.inbox())

      case 'POST /api/inbox/read': {
        const body = await readJson(req)
        const ids = Array.isArray(body.ids)
          ? body.ids.filter((i): i is string => typeof i === 'string' && MSG_ID.test(i))
          : []
        await desk.markRead(ids.slice(0, 50))
        return json({ ok: true })
      }

      case 'GET /api/mail':
        return json(await desk.mail())

      case 'POST /api/mail/seen': {
        const body = await readJson(req)
        const ids = Array.isArray(body.ids)
          ? body.ids.filter((i): i is string => typeof i === 'string' && MAIL_ID.test(i))
          : []
        await desk.markMailSeen(ids.slice(0, 50))
        return json({ ok: true })
      }

      case 'POST /api/mail/reply': {
        const body = await readJson(req)
        const id = asText(body.id, 64)
        if (!MAIL_ID.test(id)) throw new HttpError(400, 'Invalid email id')
        return json({ draft: await desk.emailDraft(id, asText(body.instruction, 300) || undefined) })
      }

      case 'GET /api/contacts': {
        const team = await desk.teamChat()
        return json({ contacts: await desk.contacts(), team: team && { id: team.id, title: team.title } })
      }

      case 'POST /api/contacts': {
        const body = await readJson(req)
        const list = Array.isArray(body.contacts) ? body.contacts.slice(0, 10) : []
        return json({ contacts: await desk.saveContacts(list as never) })
      }

      case 'GET /api/tasks':
        return json({ tasks: await desk.tasks() })

      case 'POST /api/tasks/done': {
        const body = await readJson(req)
        const id = asText(body.id, 64)
        if (!/^[\w-]{1,64}$/.test(id)) throw new HttpError(400, 'Invalid task id')
        return json({ ok: true, message: await desk.setTask(id, body.done === true) })
      }

      case 'GET /api/files':
        return json({ files: await desk.files() })

      case 'GET /api/files/drive': {
        const q = url.searchParams
        const folder = asText(q.get('folder'), 100)
        if (folder && !/^[\w-]+$/.test(folder)) throw new HttpError(400, 'Invalid folder ID')
        return json(
          await desk.browseDrive({
            folder: folder || undefined,
            name: asText(q.get('name'), 200),
            content: asText(q.get('content'), 200),
            mime: asText(q.get('mime'), 100),
            from: asText(q.get('from'), 16),
            to: asText(q.get('to'), 16),
            cursor: asText(q.get('cursor'), 1800),
          }),
        )
      }
      case 'POST /api/files/share': {
        const body = await readJson(req)
        const id = asText(body.id, 120),
          to = asText(body.to, 300),
          comment = asText(body.comment, 2000)
        const { medium, mode } = body
        if (
          !FILE_ID.test(id) ||
          !to ||
          (medium !== 'gmail' && medium !== 'telegram') ||
          (mode !== 'link' && mode !== 'summary' && mode !== 'original')
        )
          throw new HttpError(400, 'Choose a file, delivery channel, format and recipient')
        return json({ draft: await desk.shareFile({ id, medium, mode, to, comment }) })
      }

      case 'POST /api/files/open': {
        const id = asText((await readJson(req)).id, 120)
        if (!FILE_ID.test(id)) throw new HttpError(400, 'Invalid file id')
        return json({ file: await desk.openFile(id) })
      }

      case 'POST /api/files/command': {
        const body = await readJson(req),
          id = asText(body.id, 120),
          text = asText(body.text, 300)
        if (!FILE_ID.test(id) || !text) throw new HttpError(400, 'Choose a file and enter an instruction')
        return json(await desk.fileCommand(id, text))
      }
      case 'POST /api/files/forward': {
        const body = await readJson(req)
        const id = asText(body.id, 120)
        if (!FILE_ID.test(id)) throw new HttpError(400, 'Invalid file id')
        return json({ draft: await desk.forwardDraft(id, asText(body.instruction, 300)) })
      }

      case 'GET /api/ai':
        return json(await desk.aiStatus())

      case 'POST /api/ai': {
        const engine = asText((await readJson(req)).engine, 20) as AiEngineId
        if (!ENGINE_IDS.includes(engine)) throw new HttpError(400, 'Unknown assistant')
        await desk.useEngine(engine)
        return json(await desk.aiStatus())
      }

      case 'POST /api/inbox/reply': {
        const body = await readJson(req)
        const id = asText(body.id, 40)
        if (!MSG_ID.test(id)) throw new HttpError(400, 'Invalid message id')
        return json({ draft: await desk.replyDraft(id, asText(body.instruction, 300) || undefined) })
      }

      case 'POST /api/stt': {
        const pcm = new Uint8Array(await req.arrayBuffer())
        // Demo mode: real speech when a voice arrived and a speech-to-text key is set; otherwise
        // (keyboard, simulator, silent microphone, no key, nothing understood) the next scripted phrase.
        const scripted = async () =>
          json({ text: await demoPhrase(app.store, url.searchParams.get('for')), scripted: true })
        const silent = pcm.byteLength < MIN_PCM_BYTES || isSilent(pcm)
        if (cfg.mock && (silent || !cfg.stt)) return scripted()
        if (!cfg.stt) throw new HttpError(503, 'Speech-to-text is not configured')
        if (pcm.byteLength > MAX_PCM_BYTES) throw new HttpError(413, 'Recording too long')
        if (silent) return json({ text: '' })
        const text = await transcribe(pcm, cfg.stt)
        if (cfg.mock && !text.trim()) return scripted()
        return json({ text })
      }

      case 'POST /api/command': {
        const body = await readJson(req)
        const text = asText(body.text, 240)
        if (!text) throw new HttpError(400, 'Nothing to do')
        return json(
          await desk.command(text, {
            tz: asTz(body.tz),
            context: parseContext(body.profile, body.prefer, body.important, undefined, body.focus),
          }),
        )
      }

      case 'GET /api/calendar':
        return json(
          await desk.calendar({
            from: url.searchParams.get('from') ?? undefined,
            days: Number(url.searchParams.get('days')) || undefined,
            tz: asTz(url.searchParams.get('tz')),
          }),
        )

      case 'GET /api/notes':
        return json(await desk.notes())

      case 'POST /api/notes': {
        const text = asText((await readJson(req)).text, 300)
        if (!text) throw new HttpError(400, 'Empty note')
        return json({ message: await desk.addNote(text), notes: await desk.notes() })
      }

      case 'POST /api/notes/share': {
        const target = asText((await readJson(req)).target, 60)
        return json({ draft: await desk.notesDraft(target || undefined) })
      }

      case 'POST /api/notes/clear':
        await desk.clearNotes()
        return json({ ok: true })

      case 'GET /api/deck':
        return json({ deck: (await desk.deck()) ?? null })

      case 'POST /api/deck': {
        const body = await readJson(req)
        const text = asText(body.text, 20_000)
        if (!text) throw new HttpError(400, 'Paste the notes first')
        return json({ deck: await desk.saveDeck(asText(body.title, 60), text, 'page') })
      }

      case 'POST /api/draft/review': {
        const id = asText((await readJson(req)).id, 40)
        if (!ID.test(id)) throw new HttpError(400, 'Invalid draft id')
        return json({ draft: (await desk.drafts.update(id, { op: 'review' }))!.draft })
      }
      case 'POST /api/draft/confirm': {
        const id = asText((await readJson(req)).id, 40)
        if (!ID.test(id)) throw new HttpError(400, 'Invalid draft id')
        return json((await desk.confirm(id)) satisfies ConfirmResponse)
      }

      case 'POST /api/draft/cancel': {
        const id = asText((await readJson(req)).id, 40)
        if (!ID.test(id)) throw new HttpError(400, 'Invalid draft id')
        await desk.cancel(id)
        return json({ ok: true })
      }

      case 'GET /api/telegram':
        return json(
          await inbox.status({
            enabled: !!cfg.telegram,
            demo: cfg.mock && !cfg.telegram,
            botUsername: cfg.telegram || cfg.mock ? await app.telegram.username() : undefined,
          }),
        )

      case 'POST /api/telegram/pair': {
        if (!cfg.telegram) throw new HttpError(503, 'Telegram bot is not configured (TG_BOT_TOKEN)')
        const pair = await inbox.createPairCode()
        return json({
          code: pair.code,
          expiresAt: pair.expiresAt,
          botUsername: await app.telegram.username(),
        })
      }

      case 'POST /api/telegram/chats': {
        const body = await readJson(req)
        if (typeof body.chatId !== 'number' || typeof body.watched !== 'boolean')
          throw new HttpError(400, 'Invalid body')
        const chat = await inbox.setWatched(body.chatId, body.watched)
        if (!chat) throw new HttpError(404, 'Unknown chat')
        return json({ chat })
      }

      // ---- offline simulator: lets the whole loop run without a bot ----
      case 'GET /api/dev/telegram':
      case 'POST /api/dev/telegram': {
        if (!cfg.devTools || cfg.telegram) throw new HttpError(404, 'Not found')
        if (req.method === 'GET')
          return json({ outbox: simulated.outbox, chats: Object.keys(DEMO_CHATS), ownerChatId: OWNER.id })
        return json(await simulateIncoming(inbox, await readJson(req), app.now()))
      }

      case 'POST /api/dev/telegram/owner': {
        if (!cfg.devTools || cfg.telegram) throw new HttpError(404, 'Not found')
        const update = simulateOwner(await readJson(req), app.now())
        if (!update) throw new HttpError(400, 'Nothing to send')
        await deliver(app.telegram, await app.bot.handle(update))
        return json({ outbox: simulated.outbox })
      }

      default:
        throw new HttpError(404, 'Not found')
    }
  } catch (err) {
    if (err instanceof RangeError && err.message.includes('clock change'))
      return json({ error: err.message }, 400)
    if (err instanceof HttpError) return json({ error: err.message }, err.status)
    if (err instanceof ServiceError) return json({ error: err.message }, err.status)
    if (err instanceof ConfigError) return json({ error: err.message }, 500)
    console.error(err)
    return json({ error: 'Internal error' }, 500)
  }
}

export default {
  fetch: (req: Request, env: Env): Promise<Response> => handle(req, env),
}
