// Worker bindings and the typed configuration derived from them.
import type { Contact } from '@glance/shared'
import type { BookBinding } from './drafts'
import type { KvLike } from './store'

export interface Env {
  ACTIONS?: BookBinding
  /** 1 = offline demo: seeded calendar, notes and Telegram chats, heuristic assistant. */
  MOCK?: string
  CALENDAR_TIME_ZONE?: string
  WORK_START_HOUR?: string
  WORK_END_HOUR?: string
  APP_TOKEN?: string

  /** Legacy single-provider setup (still supported): openrouter | openai | anthropic + one key. */
  AI_PROVIDER?: string
  AI_API_KEY?: string
  AI_MODEL?: string
  AI_BASE_URL?: string
  /** One key per provider: every engine with a key can be picked at runtime (voice, page or Telegram). */
  ANTHROPIC_API_KEY?: string
  OPENAI_API_KEY?: string
  OPENROUTER_API_KEY?: string
  /** Optional model overrides per engine. */
  CLAUDE_MODEL?: string
  CHATGPT_MODEL?: string
  GEMINI_MODEL?: string
  OPENROUTER_MODEL?: string
  /** Engine used until the user picks another: claude | chatgpt | gemini | openrouter. */
  AI_DEFAULT?: string
  /** 1 = free models only: OpenRouter's free router, no paid model is ever called through OpenRouter. */
  AI_FREE?: string

  STT_API_KEY?: string
  STT_BASE_URL?: string
  STT_MODEL?: string
  /** ISO-639-1 hint (e.g. "fr"). Empty = Whisper auto-detects. */
  STT_LANGUAGE?: string
  /** Mock mode only: what /api/stt returns. */

  TG_BOT_TOKEN?: string
  TG_WEBHOOK_SECRET?: string
  /** Optional: Telegram user id of the owner, so pairing is not needed. */
  TG_OWNER_ID?: string

  GOOGLE_CLIENT_ID?: string
  GOOGLE_CLIENT_SECRET?: string
  GOOGLE_REFRESH_TOKEN?: string
  GOOGLE_CALENDAR_ID?: string
  /** Which Google Workspace apps to use with the refresh token. Default: calendar,gmail,drive. */
  GOOGLE_SERVICES?: string
  /** A Drive folder (its id or link) whose files show in "Files" on the glasses. */
  GOOGLE_DRIVE_FOLDER?: string
  /** Saved contacts: "Anna Roy <anna@x.com> @annaroy; Tom Becker <tom@x.com>". */
  CONTACTS?: string

  NOTION_TOKEN?: string
  NOTION_TASKS_DB?: string
  NOTION_VERSION?: string

  MESSAGE_TTL_HOURS?: string
  /** Max AI / speech calls per minute (cost and abuse guard). Default 30. */
  RATE_LIMIT_PER_MIN?: string
  /** 1 = enable /api/dev/* (Telegram simulator). Always on in mock mode. */
  DEV_TOOLS?: string
  /** Cloudflare KV namespace. Optional locally; required in production for Telegram. */
  GLANCE_KV?: KvLike
}

export type AiProvider = 'openrouter' | 'openai' | 'anthropic'
export type EngineId = 'claude' | 'chatgpt' | 'gemini' | 'openrouter'
export type EngineConfig = {
  id: EngineId
  label: string
  provider: AiProvider
  apiKey: string
  model: string
  baseUrl?: string
}
export type GoogleService = 'calendar' | 'gmail' | 'drive'

export type Config = {
  mock: boolean
  devTools: boolean
  appToken?: string
  /** Engines that have a key, and the one to use by default. Undefined = no AI configured. */
  ai?: { engines: Partial<Record<EngineId, EngineConfig>>; defaultEngine: EngineId }
  stt?: { apiKey: string; baseUrl: string; model: string; language?: string }
  telegram?: { botToken: string; webhookSecret: string; ownerId?: number }
  google?: {
    clientId: string
    clientSecret: string
    refreshToken: string
    calendarId: string
    services: Set<GoogleService>
    driveFolder?: string
  }
  contacts: Contact[]
  notion?: { token: string; tasksDb?: string; version: string }
  messageTtlMs: number
  rateLimitPerMin: number
}

export class ConfigError extends Error {}

const BOT_TOKEN = /^\d{5,12}:[A-Za-z0-9_-]{30,}$/
/** Telegram's rule for setWebhook secret_token. */
const WEBHOOK_SECRET = /^[A-Za-z0-9_-]{16,256}$/
const DEFAULT_MODELS: Record<AiProvider, string> = {
  openrouter: 'anthropic/claude-haiku-4.5',
  openai: 'gpt-4.1-mini',
  anthropic: 'claude-haiku-4-5',
}
/** Model ids per engine, direct API first, then through OpenRouter. Override with *_MODEL. */
export const ENGINE_MODELS = {
  claude: { direct: 'claude-haiku-4-5', openrouter: 'anthropic/claude-haiku-4.5' },
  chatgpt: { direct: 'gpt-4.1-mini', openrouter: 'openai/gpt-4.1-mini' },
  gemini: { openrouter: '~google/gemini-flash-latest' },
  openrouter: { openrouter: 'openrouter/auto' },
} as const
/** OpenRouter's router over its free models (no per-token cost, daily request cap). */
export const FREE_MODEL = 'openrouter/free'
export const ENGINE_LABELS: Record<EngineId, string> = {
  claude: 'Claude',
  chatgpt: 'ChatGPT',
  gemini: 'Gemini',
  openrouter: 'OpenRouter',
}
export const ENGINE_IDS: EngineId[] = ['claude', 'chatgpt', 'gemini', 'openrouter']

function aiEngines(env: Env): Config['ai'] {
  // Legacy AI_PROVIDER + AI_API_KEY maps onto the per-provider keys.
  let anthropic = env.ANTHROPIC_API_KEY
  let openai = env.OPENAI_API_KEY
  let openrouter = env.OPENROUTER_API_KEY
  let legacyModel: { provider: AiProvider; model: string } | undefined
  if (env.AI_API_KEY) {
    const provider = (env.AI_PROVIDER || 'openrouter') as AiProvider
    if (!(provider in DEFAULT_MODELS))
      throw new ConfigError('AI_PROVIDER must be openrouter, openai or anthropic')
    if (provider === 'anthropic') anthropic ||= env.AI_API_KEY
    if (provider === 'openai') openai ||= env.AI_API_KEY
    if (provider === 'openrouter') openrouter ||= env.AI_API_KEY
    if (env.AI_MODEL) legacyModel = { provider, model: env.AI_MODEL }
  }
  const base = env.AI_BASE_URL || undefined
  const engines: Partial<Record<EngineId, EngineConfig>> = {}
  const add = (id: EngineId, provider: AiProvider, apiKey: string, model: string) =>
    (engines[id] = { id, label: ENGINE_LABELS[id], provider, apiKey, model, baseUrl: base })
  const legacyFor = (provider: AiProvider, id: EngineId) =>
    legacyModel?.provider === provider &&
    (id === 'openrouter' ||
      (id === 'claude' && provider === 'anthropic') ||
      (id === 'chatgpt' && provider === 'openai'))
      ? legacyModel.model
      : undefined

  // Free mode: only the free router goes through OpenRouter; Claude, ChatGPT and Gemini need their
  // own paid keys (or stay off), so nothing on the OpenRouter account can cost money.
  const free = env.AI_FREE === '1'
  if (anthropic)
    add(
      'claude',
      'anthropic',
      anthropic,
      env.CLAUDE_MODEL || legacyFor('anthropic', 'claude') || ENGINE_MODELS.claude.direct,
    )
  else if (openrouter && !free)
    add('claude', 'openrouter', openrouter, env.CLAUDE_MODEL || ENGINE_MODELS.claude.openrouter)
  if (openai)
    add(
      'chatgpt',
      'openai',
      openai,
      env.CHATGPT_MODEL || legacyFor('openai', 'chatgpt') || ENGINE_MODELS.chatgpt.direct,
    )
  else if (openrouter && !free)
    add('chatgpt', 'openrouter', openrouter, env.CHATGPT_MODEL || ENGINE_MODELS.chatgpt.openrouter)
  if (openrouter && free) add('openrouter', 'openrouter', openrouter, FREE_MODEL)
  else if (openrouter) {
    add('gemini', 'openrouter', openrouter, env.GEMINI_MODEL || ENGINE_MODELS.gemini.openrouter)
    add(
      'openrouter',
      'openrouter',
      openrouter,
      env.OPENROUTER_MODEL || legacyFor('openrouter', 'openrouter') || ENGINE_MODELS.openrouter.openrouter,
    )
  }
  const available = ENGINE_IDS.filter(id => engines[id])
  if (!available.length) return undefined
  const wanted = env.AI_DEFAULT as EngineId | undefined
  if (wanted && !ENGINE_IDS.includes(wanted))
    throw new ConfigError('AI_DEFAULT must be claude, chatgpt, gemini or openrouter')
  // Legacy setups keep the engine they configured (an OpenRouter model stays the OpenRouter engine).
  const legacyDefault: EngineId | undefined =
    env.AI_PROVIDER === 'anthropic'
      ? 'claude'
      : env.AI_PROVIDER === 'openai'
        ? 'chatgpt'
        : legacyModel
          ? 'openrouter'
          : undefined
  const defaultEngine =
    (wanted && engines[wanted] ? wanted : undefined) ??
    (legacyDefault && engines[legacyDefault] ? legacyDefault : undefined) ??
    available[0]
  return { engines, defaultEngine }
}

const GOOGLE_SERVICES: GoogleService[] = ['calendar', 'gmail', 'drive']

/** "Anna Roy <anna@x.com> @annaroy; Tom <tom@x.com>" → contacts (invalid entries are skipped). */
export function parseContacts(text?: string): Contact[] {
  return (text ?? '')
    .split(/[;\n]/)
    .map(part => {
      const email = /<([^>\s]+@[^>\s]+)>|([^\s<>,]+@[^\s<>,]+\.[^\s<>,]+)/.exec(part)
      const tg = /(?:^|\s)(@\w{3,32})\b/.exec(part.replace(email?.[0] ?? '', ''))
      const name = part
        .replace(email?.[0] ?? '', '')
        .replace(tg?.[1] ?? '', '')
        .replace(/[<>]/g, '')
        .trim()
      const address = (email?.[1] ?? email?.[2] ?? '').toLowerCase()
      return address
        ? { name: name || address.split('@')[0], email: address, ...(tg && { telegram: tg[1] }) }
        : undefined
    })
    .filter((c): c is Contact => !!c)
    .slice(0, 10)
}

/** A Drive folder id, from the id itself or a "drive.google.com/drive/folders/<id>" link. */
const folderId = (v?: string) => (v ? (/folders\/([\w-]+)/.exec(v)?.[1] ?? v.trim()) || undefined : undefined)

export function loadConfig(env: Env): Config {
  const mock = env.MOCK === '1'
  const ttlHours = Number(env.MESSAGE_TTL_HOURS ?? 24)
  const cfg: Config = {
    mock,
    devTools: mock || env.DEV_TOOLS === '1',
    appToken: env.APP_TOKEN || undefined,
    rateLimitPerMin: Number(env.RATE_LIMIT_PER_MIN) > 0 ? Math.floor(Number(env.RATE_LIMIT_PER_MIN)) : 30,
    messageTtlMs: (Number.isFinite(ttlHours) && ttlHours > 0 ? ttlHours : 24) * 3_600_000,
    contacts: parseContacts(env.CONTACTS),
  }
  // Live mode reads private messages: never run it open to the internet.
  if (!mock && !cfg.appToken)
    throw new ConfigError('APP_TOKEN is required (or set MOCK=1 for the offline demo)')

  cfg.ai = aiEngines(env)
  if (env.STT_API_KEY) {
    cfg.stt = {
      apiKey: env.STT_API_KEY,
      baseUrl: env.STT_BASE_URL || 'https://api.groq.com/openai/v1',
      model: env.STT_MODEL || 'whisper-large-v3-turbo',
      language: env.STT_LANGUAGE || undefined,
    }
  }
  // The demo is hermetic: real Telegram, Google and Notion keys in .dev.vars are ignored with MOCK=1
  // (the simulated bot and the seeded data are used instead). Speech-to-text stays, for real voice.
  if (env.TG_BOT_TOKEN && !mock) {
    if (!BOT_TOKEN.test(env.TG_BOT_TOKEN))
      throw new ConfigError('TG_BOT_TOKEN does not look like a bot token')
    if (!env.TG_WEBHOOK_SECRET || !WEBHOOK_SECRET.test(env.TG_WEBHOOK_SECRET)) {
      throw new ConfigError('TG_WEBHOOK_SECRET must be 16–256 chars of A-Z a-z 0-9 _ -')
    }
    const ownerId = env.TG_OWNER_ID ? Number(env.TG_OWNER_ID) : undefined
    if (env.TG_OWNER_ID && !Number.isSafeInteger(ownerId))
      throw new ConfigError('TG_OWNER_ID must be a number')
    cfg.telegram = { botToken: env.TG_BOT_TOKEN, webhookSecret: env.TG_WEBHOOK_SECRET, ownerId }
  }
  if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.GOOGLE_REFRESH_TOKEN) {
    cfg.google = {
      clientId: env.GOOGLE_CLIENT_ID,
      clientSecret: env.GOOGLE_CLIENT_SECRET,
      refreshToken: env.GOOGLE_REFRESH_TOKEN,
      calendarId: env.GOOGLE_CALENDAR_ID || 'primary',
      services: new Set(
        (env.GOOGLE_SERVICES ?? GOOGLE_SERVICES.join(','))
          .split(',')
          .map(s => s.trim().toLowerCase())
          .filter((s): s is GoogleService => (GOOGLE_SERVICES as string[]).includes(s)),
      ),
      driveFolder: folderId(env.GOOGLE_DRIVE_FOLDER),
    }
  }
  if (env.NOTION_TOKEN) {
    cfg.notion = {
      token: env.NOTION_TOKEN,
      tasksDb: env.NOTION_TASKS_DB || undefined,
      version: env.NOTION_VERSION || '2022-06-28',
    }
  }
  return cfg
}
