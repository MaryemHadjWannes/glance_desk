#!/usr/bin/env node
// Guided setup: asks one question at a time, tells you where to get each key, checks it against
// the real service, and writes apps/api/.dev.vars and apps/glasses/.env.local (mode 600, git-ignored).
// Secrets are typed here, hidden, on your machine. They are never printed and never leave it,
// except to the service they belong to (for the check).
//
//   npm run setup                 everything
//   npm run setup -- telegram     one section: demo | tokens | ai | stt | telegram | google | notion
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { chmodSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createInterface } from 'node:readline'
import { setDefaultResultOrder } from 'node:dns'
import { setDefaultAutoSelectFamily } from 'node:net'

// Some home and mobile networks reset IPv6 or dual-stack connections to api.telegram.org.
// Prefer IPv4 and skip Node's happy-eyeballs race, which turns that into ECONNRESET.
setDefaultResultOrder('ipv4first')
setDefaultAutoSelectFamily(false)

const API_FILE = new URL('../apps/api/.dev.vars', import.meta.url)
const APP_FILE = new URL('../apps/glasses/.env.local', import.meta.url)
const B = s => `\x1b[1m${s}\x1b[0m`
const DIM = s => `\x1b[2m${s}\x1b[0m`
const OK = '\x1b[32m✔\x1b[0m'
const WARN = '\x1b[33m!\x1b[0m'
const BAD = '\x1b[31m✘\x1b[0m'

// ---------- env files ----------
function readVars(file) {
  const vars = {}
  if (!existsSync(file)) return vars
  for (const raw of readFileSync(file, 'utf8').split('\n')) {
    const m = /^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/.exec(raw)
    if (m) vars[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
  return vars
}
const api = readVars(API_FILE)
const app = readVars(APP_FILE)

function save() {
  const render = vars =>
    Object.entries(vars)
      .map(([k, v]) => `${k}=${v}`)
      .join('\n') + '\n'
  writeFileSync(
    API_FILE,
    '# Written by npm run setup. Git-ignored. Never commit or share this file.\n' + render(api),
  )
  writeFileSync(
    APP_FILE,
    '# Written by npm run setup. Public in the built bundle: no secrets here.\n' + render(app),
  )
  for (const f of [API_FILE, APP_FILE]) chmodSync(f, 0o600)
}

// ---------- prompts ----------
const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true })
let muted = false
const write = rl._writeToOutput.bind(rl)
rl._writeToOutput = s => (muted ? (s.includes('\n') ? write('\n') : undefined) : write(s))
const ask = (q, { secret = false } = {}) =>
  new Promise(resolve => {
    rl.question(q, answer => {
      muted = false
      resolve(answer.trim())
    })
    muted = secret
  })

async function yes(q, def = true) {
  const a = (await ask(`${q} ${DIM(def ? '[Y/n]' : '[y/N]')} `)).toLowerCase()
  return a === '' ? def : a.startsWith('y') || a.startsWith('o')
}
async function choose(q, options) {
  options.forEach((o, i) => console.log(`  ${i + 1}. ${o}`))
  for (;;) {
    const n = Number(await ask(`${q} `))
    if (n >= 1 && n <= options.length) return n - 1
  }
}

/** Asks for a value until it is valid (or the user keeps it anyway). Empty keeps the current value. */
async function value(
  name,
  { label, hint, secret = false, valid = () => true, format, store = api, optional = false, extract },
) {
  if (hint) console.log(DIM(`  ${hint}`))
  for (;;) {
    const cur = store[name]
    const shown = cur
      ? DIM(secret ? ' (set, Enter to keep)' : ` (${cur}, Enter to keep)`)
      : optional
        ? DIM(' (optional, Enter to skip)')
        : ''
    const input = await ask(`  ${label}${shown}: `, { secret })
    // Pasted a whole BotFather message or a line with extra text? Pull the key out of it.
    const v = (extract && input ? input.match(extract)?.[0] : input) || (input ? input : cur) || ''
    if (!v) {
      if (optional) return ''
      console.log(`  ${BAD} Required.`)
      continue
    }
    if (valid(v)) {
      store[name] = v
      return v
    }
    console.log(`  ${BAD} Does not look right. Expected ${format}.`)
  }
}

async function check(label, fn) {
  try {
    const detail = await fn()
    console.log(`  ${OK} ${label}${detail ? ` ${DIM(`(${detail})`)}` : ''}`)
    return true
  } catch (err) {
    console.log(`  ${BAD} ${label}: ${err.message}`)
    return false
  }
}
const get = async (url, headers = {}, init = {}) => {
  const res = await fetch(url, { ...init, headers, signal: AbortSignal.timeout(10_000) })
  if (!res.ok)
    throw new Error(res.status === 401 || res.status === 403 ? 'key rejected' : `HTTP ${res.status}`)
  return res.json()
}
const google = { token: '' }
const section = (n, title) => console.log(`\n${B(`${n}. ${title}`)}\n`)
const hex = () => randomBytes(24).toString('hex')

// ---------- sections ----------
const sections = {
  async demo() {
    api.MOCK = (await yes('Run in offline DEMO mode (seeded data, no keys needed)?', api.MOCK !== '0'))
      ? '1'
      : '0'
    // Old setups had a fixed fake phrase; the demo now replays its own script or uses real voice.
    delete api.STT_FAKE_TEXT
  },

  async tokens() {
    section(2, 'App token')
    console.log('  The glasses app proves it is yours with this token. I generate it for you.')
    if (!api.APP_TOKEN || (await yes('  Generate a new one?', false))) api.APP_TOKEN = hex()
    delete app.VITE_APP_TOKEN
    app.VITE_API_URL ??= ''
    console.log(`  ${OK} APP_TOKEN set on the server. Enter it under My workspace in the companion.`)
  },

  async ai() {
    section(3, 'AI assistants (brief, digest, answers, reply drafts)')
    console.log(
      '  Add one or more keys. Every engine with a key can be picked later by voice ("use Gemini"),',
    )
    console.log('  on the companion page or with /ai in Telegram. Gemini is reached through OpenRouter.')
    // Legacy single-provider setups keep working, but the per-provider keys are clearer.
    if (api.AI_API_KEY && api.AI_PROVIDER) {
      const target = {
        anthropic: 'ANTHROPIC_API_KEY',
        openai: 'OPENAI_API_KEY',
        openrouter: 'OPENROUTER_API_KEY',
      }[api.AI_PROVIDER]
      if (target && !api[target]) api[target] = api.AI_API_KEY
      if (api.AI_PROVIDER === 'openrouter' && api.AI_MODEL && !api.OPENROUTER_MODEL)
        api.OPENROUTER_MODEL = api.AI_MODEL
      delete api.AI_API_KEY
      delete api.AI_PROVIDER
      delete api.AI_MODEL
    }
    const mode = await choose('Which AI do you want?', [
      'Free: OpenRouter free models (no card, about 50 requests a day; the rules take over after that)',
      'Paid keys: Claude, ChatGPT and/or OpenRouter (Gemini and any model), pay per use',
      'None: the built-in rules write briefs and drafts (free, offline, simpler wording)',
    ])
    if (mode === 2) {
      for (const k of ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'OPENROUTER_API_KEY', 'AI_FREE', 'AI_DEFAULT'])
        delete api[k]
      return console.log(`  ${OK} No AI key: the rules answer, and the glasses say "rules · no AI key".`)
    }
    if (mode === 0) {
      console.log(
        `\n  ${B('OpenRouter')} ${DIM('https://openrouter.ai/keys (sign in, Create key, no card needed)')}`,
      )
      const key = await value('OPENROUTER_API_KEY', {
        label: 'API key',
        secret: true,
        valid: v => v.length >= 20,
        format: 'a key of at least 20 characters',
      })
      await check('Key accepted', () =>
        get('https://openrouter.ai/api/v1/auth/key', { authorization: `Bearer ${key}` }).then(() => ''),
      )
      api.AI_FREE = '1'
      api.AI_DEFAULT = 'openrouter'
      delete api.OPENROUTER_MODEL
      return console.log(
        `  ${OK} Free mode: model openrouter/free. Claude, ChatGPT and Gemini need paid keys; add them later with npm run setup -- ai.`,
      )
    }
    delete api.AI_FREE
    const keys = [
      [
        'ANTHROPIC_API_KEY',
        'Claude (Anthropic)',
        'https://console.anthropic.com/settings/keys',
        key =>
          get('https://api.anthropic.com/v1/models', { 'x-api-key': key, 'anthropic-version': '2023-06-01' }),
      ],
      [
        'OPENAI_API_KEY',
        'ChatGPT (OpenAI)',
        'https://platform.openai.com/api-keys',
        key => get('https://api.openai.com/v1/models', { authorization: `Bearer ${key}` }),
      ],
      [
        'OPENROUTER_API_KEY',
        'OpenRouter (Gemini, Claude, GPT and more with one key)',
        'https://openrouter.ai/keys',
        key => get('https://openrouter.ai/api/v1/auth/key', { authorization: `Bearer ${key}` }),
      ],
    ]
    for (const [name, label, url, test] of keys) {
      console.log(`\n  ${B(label)} ${DIM(url)}`)
      const key = await value(name, {
        label: 'API key',
        secret: true,
        optional: true,
        valid: v => v.length >= 20,
        format: 'a key of at least 20 characters',
      })
      if (key) await check('Key accepted', () => test(key).then(() => ''))
    }
    const engines = [
      (api.ANTHROPIC_API_KEY || api.OPENROUTER_API_KEY) && 'claude',
      (api.OPENAI_API_KEY || api.OPENROUTER_API_KEY) && 'chatgpt',
      api.OPENROUTER_API_KEY && 'gemini',
      api.OPENROUTER_API_KEY && 'openrouter',
    ].filter(Boolean)
    if (!engines.length) return console.log(`  ${BAD} No AI key: briefs, digests and drafts stay off.`)
    const i = await choose(`Default assistant ${DIM(`(now: ${api.AI_DEFAULT || engines[0]})`)}?`, engines)
    api.AI_DEFAULT = engines[i]
    console.log(`  ${OK} Assistants available: ${engines.join(', ')} · default ${api.AI_DEFAULT}`)
  },

  async stt() {
    section(4, 'Speech-to-text (your voice → text)')
    console.log(
      '  Groq runs Whisper with a free tier. Any OpenAI-compatible endpoint also works (edit STT_BASE_URL).',
    )
    const key = await value('STT_API_KEY', {
      label: 'Groq API key',
      secret: true,
      valid: v => /^(gsk_|sk-)[A-Za-z0-9_-]{20,}$/.test(v),
      format: 'gsk_… (Groq) or sk-… (OpenAI)',
      hint: 'https://console.groq.com/keys → Create API key',
    })
    api.STT_BASE_URL ||= key.startsWith('sk-')
      ? 'https://api.openai.com/v1'
      : 'https://api.groq.com/openai/v1'
    api.STT_MODEL ||= key.startsWith('sk-') ? 'whisper-1' : 'whisper-large-v3-turbo'
    api.STT_LANGUAGE = await ask(`  Language code, e.g. fr or en ${DIM('(Enter = auto-detect)')}: `)
    await check('Key accepted', async () => {
      await get(`${api.STT_BASE_URL}/models`, { authorization: `Bearer ${key}` })
      return api.STT_MODEL
    })
  },

  async telegram() {
    section(5, 'Telegram bot')
    console.log('  In Telegram open @BotFather:')
    console.log('   1. /newbot → choose a name and a username ending in "bot"')
    console.log('   2. Copy the token it gives you')
    console.log(
      '   3. /mybots → your bot → Bot Settings → Group Privacy → Turn off   (so it can read your work groups)',
    )
    const token = await value('TG_BOT_TOKEN', {
      label: 'Bot token',
      secret: true,
      extract: /\d{5,12}:[A-Za-z0-9_-]{30,}/,
      valid: v => /^\d{5,12}:[A-Za-z0-9_-]{30,}$/.test(v),
      format: '1234567890:AA… (from @BotFather)',
    })
    if (!api.TG_WEBHOOK_SECRET || (await yes('  Generate a new webhook secret?', !api.TG_WEBHOOK_SECRET)))
      api.TG_WEBHOOK_SECRET = hex()
    console.log(`  ${OK} TG_WEBHOOK_SECRET set`)
    await check('Bot reachable', async () => {
      const { result } = await get(`https://api.telegram.org/bot${token}/getMe`)
      if (!result.can_read_all_group_messages)
        console.log(
          `  ${WARN} Group Privacy is still ON: the bot will not see group messages. Fix it in @BotFather, then re-add the bot to the group.`,
        )
      return `@${result.username}`
    })
    console.log(
      DIM('\n  Your Telegram user id lets the bot recognise you without a pairing code (optional).'),
    )
    console.log(DIM('  Get it from @userinfobot. Leave empty to pair with /start CODE instead.'))
    const id = await ask(`  Your numeric Telegram id ${DIM('(Enter to skip)')}: `)
    if (/^\d+$/.test(id)) api.TG_OWNER_ID = id
  },

  async google() {
    section(6, 'Google Workspace (Calendar, Gmail, Drive)')
    console.log(
      '  1. https://console.cloud.google.com → your project → APIs & Services → Library → enable "Google Calendar API", "Gmail API" and "Google Drive API"',
    )
    console.log(
      '  2. OAuth consent screen → External → add YOUR Google account as a test user → scopes calendar.events, gmail.modify, drive.readonly',
    )
    console.log('  3. Credentials → Create credentials → OAuth client ID → type "Desktop app"')
    await value('GOOGLE_CLIENT_ID', {
      label: 'Client ID',
      valid: v => v.endsWith('.apps.googleusercontent.com'),
      format: '…apps.googleusercontent.com',
    })
    await value('GOOGLE_CLIENT_SECRET', {
      label: 'Client secret',
      secret: true,
      valid: v => v.length >= 10,
      format: 'the client secret (GOCSPX-…)',
    })
    api.GOOGLE_CALENDAR_ID ||= 'primary'
    api.GOOGLE_SERVICES ||= 'calendar,gmail,drive'
    save()
    if (!api.GOOGLE_REFRESH_TOKEN || (await yes('  Sign in again to get a new refresh token?', false))) {
      if (
        await yes(
          '  Sign in now? A link opens in your browser (you approve Calendar, Gmail and Drive access).',
        )
      ) {
        rl.pause()
        const out = join(tmpdir(), `glance-google-${process.pid}`)
        spawnSync(process.execPath, ['scripts/google-auth.mjs'], {
          stdio: 'inherit',
          env: { ...process.env, GOOGLE_TOKEN_OUT: out },
        })
        rl.resume()
        if (existsSync(out)) {
          api.GOOGLE_REFRESH_TOKEN = readFileSync(out, 'utf8').trim()
          rmSync(out, { force: true })
          save()
        }
      }
      if (!api.GOOGLE_REFRESH_TOKEN)
        await value('GOOGLE_REFRESH_TOKEN', {
          label: 'Refresh token printed above',
          secret: true,
          valid: v => v.length >= 20,
          format: 'the token printed by google-auth (1//…)',
        })
    }
    await check('Calendar reachable', async () => {
      const t = await get(
        'https://oauth2.googleapis.com/token',
        { 'content-type': 'application/x-www-form-urlencoded' },
        {
          method: 'POST',
          body: new URLSearchParams({
            client_id: api.GOOGLE_CLIENT_ID,
            client_secret: api.GOOGLE_CLIENT_SECRET,
            refresh_token: api.GOOGLE_REFRESH_TOKEN,
            grant_type: 'refresh_token',
          }),
        },
      )
      // calendars.get needs a wider scope than calendar.events; listing events is what the app really does.
      const ev = await get(
        `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(api.GOOGLE_CALENDAR_ID)}/events?maxResults=1&timeMin=${encodeURIComponent(new Date().toISOString())}`,
        { authorization: `Bearer ${t.access_token}` },
      )
      google.token = t.access_token
      return ev.summary || api.GOOGLE_CALENDAR_ID
    })
    const auth = { authorization: `Bearer ${google.token}` }
    if (google.token && api.GOOGLE_SERVICES.includes('gmail'))
      await check('Gmail reachable', async () => {
        const p = await get('https://gmail.googleapis.com/gmail/v1/users/me/profile', auth)
        return p.emailAddress
      })
    if (google.token && api.GOOGLE_SERVICES.includes('drive'))
      await check('Drive reachable', async () => {
        await get('https://www.googleapis.com/drive/v3/files?pageSize=1&fields=files(id)', auth)
        return ''
      })
    console.log(
      DIM('  "key rejected" on Gmail or Drive: run the sign-in again so the new permissions are granted.'),
    )
  },

  async notion() {
    section(7, 'Notion (notes + tasks)')
    console.log('  1. https://www.notion.so/my-integrations → New integration (internal) → copy the token')
    console.log('  2. On each page with notes you want used: ••• → Connections → add your integration')
    const token = await value('NOTION_TOKEN', {
      label: 'Integration token',
      secret: true,
      valid: v => /^(ntn_|secret_)[A-Za-z0-9]{20,}$/.test(v),
      format: 'ntn_…',
    })
    await check(
      'Token accepted',
      async () =>
        (
          await get('https://api.notion.com/v1/users/me', {
            authorization: `Bearer ${token}`,
            'notion-version': '2022-06-28',
          })
        ).name,
    )
    console.log(
      DIM('\n  Tasks database: create a database with a title column, share it with the integration.'),
    )
    console.log(DIM('  The id is the 32 characters in its URL, before "?v=".'))
    const db = await value('NOTION_TASKS_DB', {
      label: 'Tasks database id',
      optional: true,
      valid: v => /^[0-9a-f]{32}$|^[0-9a-f-]{36}$/i.test(v),
      format: '32 hex characters',
    })
    if (db)
      await check(
        'Database reachable',
        async () =>
          (
            await get(`https://api.notion.com/v1/databases/${db}`, {
              authorization: `Bearer ${token}`,
              'notion-version': '2022-06-28',
            })
          ).title?.[0]?.plain_text ?? 'ok',
      )
  },
}

// ---------- run ----------
const only = process.argv[2]
console.log(
  `\n${B('Glance Desk setup')}\n${DIM('One question at a time. Secrets are typed hidden and written only to git-ignored files.')}\n`,
)

if (only && !sections[only]) {
  console.error(`Unknown section "${only}". Use: ${Object.keys(sections).join(' | ')}`)
  process.exit(1)
}
if (only) await sections[only]()
else {
  section(1, 'Mode')
  await sections.demo()
  if (api.MOCK === '1') {
    if (await yes('Add real keys anyway (you can run demo and live later)?', false)) api.MOCK = '0'
  }
  if (api.MOCK === '0') {
    await sections.tokens()
    await sections.ai()
    await sections.stt()
    if (await yes('\nConnect Telegram?')) await sections.telegram()
    if (await yes('\nConnect Google Calendar?')) await sections.google()
    if (await yes('\nConnect Notion?')) await sections.notion()
  }
}
save()
rl.close()
console.log(`\n${OK} Saved apps/api/.dev.vars and apps/glasses/.env.local (permissions 600).`)
console.log('\nNext:')
console.log('  npm run doctor     check everything')
console.log('  npm run dev        start API + app, open http://localhost:5173')
if (api.TG_BOT_TOKEN)
  console.log(
    '  npm run tg:poll    (second terminal) forward Telegram to your local API, then pair: companion page → Get pairing code → /start CODE',
  )
console.log('  Production: docs/DEPLOY.md\n')
