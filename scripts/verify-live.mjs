#!/usr/bin/env node
/* eslint-disable @typescript-eslint/no-unused-expressions -- `cond ? ok(...) : bad(...)` reads as a checklist */
// Live check with your real keys: one small real call per service, no secret printed.
//
//   npm run verify            every service + the running API
//   npm run verify -- --watch also waits 90 s for a Telegram message to reach the app
//   npm run verify -- --url https://<worker>.workers.dev   checks the deployed API instead of :8787
//
// Prints what works, what is missing or refused, and the exact command that fixes it.
// Costs: one 5-token completion per AI engine; nothing is sent, written or moved.
import { existsSync, readFileSync } from 'node:fs'

const root = new URL('..', import.meta.url)
const G = s => `\x1b[32m${s}\x1b[0m`
const Y = s => `\x1b[33m${s}\x1b[0m`
const R = s => `\x1b[31m${s}\x1b[0m`
const B = s => `\x1b[1m${s}\x1b[0m`
const D = s => `\x1b[2m${s}\x1b[0m`
const todo = []
const ok = (what, detail = '') => console.log(`  ${G('✔')} ${what}${detail ? D(`  ${detail}`) : ''}`)
const warn = (what, fix) => {
  console.log(`  ${Y('!')} ${what}`)
  if (fix) todo.push({ what, fix, level: 'warn' })
}
const bad = (what, fix) => {
  console.log(`  ${R('✘')} ${what}`)
  todo.push({ what, fix, level: 'bad' })
}
const section = t => console.log(`\n${B(t)}`)

function readEnv(path) {
  const file = new URL(path, root)
  if (!existsSync(file)) return undefined
  const vars = {}
  for (const raw of readFileSync(file, 'utf8').split('\n')) {
    const m = /^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/.exec(raw)
    if (m && m[2] !== '') vars[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
  return vars
}

/** fetch with a timeout; network failures become { error } with a readable cause. */
async function call(url, init = {}, ms = 12_000) {
  const t0 = Date.now()
  try {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(ms) })
    const text = await res.text()
    let body
    try {
      body = JSON.parse(text)
    } catch {
      body = text
    }
    return { status: res.status, ok: res.ok, body, ms: Date.now() - t0 }
  } catch (err) {
    const cause = err.cause?.code ?? err.name ?? 'error'
    return { error: cause, ms: Date.now() - t0 }
  }
}
const secs = ms => `${(ms / 1000).toFixed(1)}s`
const why = r => (r.error ? `network: ${r.error}` : `HTTP ${r.status}${errText(r.body)}`)
const errText = b => {
  const m =
    typeof b === 'object'
      ? (b?.error?.message ?? b?.error_description ?? b?.message ?? b?.description ?? b?.error)
      : ''
  return m ? ` · ${String(m).slice(0, 90)}` : ''
}

const api = readEnv('apps/api/.dev.vars')
if (!api) {
  console.log(R('apps/api/.dev.vars not found. Run: npm run setup'))
  process.exit(1)
}
const watch = process.argv.includes('--watch')

// ---------------------------------------------------------------- basics
section('Mode and tokens')
if (api.MOCK === '1')
  warn(
    'MOCK=1: the API runs on demo data',
    'Set MOCK=0 in apps/api/.dev.vars for live data (npm run demo always uses demo data)',
  )
else ok('MOCK=0: live data')
if (!api.APP_TOKEN) bad('APP_TOKEN missing', 'npm run setup -- tokens')
else
  ok(
    'Worker token set',
    'added automatically on this computer (npm run dev); paste it in My workspace on a phone',
  )
if (api.STT_FAKE_TEXT)
  warn('STT_FAKE_TEXT is set but no longer used', 'Delete the STT_FAKE_TEXT line from apps/api/.dev.vars')

// ---------------------------------------------------------------- AI
section('AI assistants (Track 04: Claude, ChatGPT, OpenRouter)')
const keys = {
  anthropic: api.ANTHROPIC_API_KEY ?? (api.AI_PROVIDER === 'anthropic' ? api.AI_API_KEY : undefined),
  openai: api.OPENAI_API_KEY ?? (api.AI_PROVIDER === 'openai' ? api.AI_API_KEY : undefined),
  openrouter:
    api.OPENROUTER_API_KEY ??
    ((api.AI_PROVIDER ?? 'openrouter') === 'openrouter' ? api.AI_API_KEY : undefined),
}
const ping = { messages: [{ role: 'user', content: 'Reply with the word ok.' }], max_tokens: 5 }
async function engine(name, provider, model, envVar) {
  let r
  if (provider === 'anthropic')
    r = await call('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': keys.anthropic,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ model, ...ping }),
    })
  else
    r = await call(
      provider === 'openai'
        ? 'https://api.openai.com/v1/chat/completions'
        : 'https://openrouter.ai/api/v1/chat/completions',
      {
        method: 'POST',
        headers: { authorization: `Bearer ${keys[provider]}`, 'content-type': 'application/json' },
        body: JSON.stringify({ model, ...ping }),
      },
    )
  const via = provider === 'openrouter' ? 'via OpenRouter' : provider === 'openai' ? 'OpenAI' : 'Anthropic'
  if (r.ok) return ok(`${name} answers`, `${via} · ${model} · ${secs(r.ms)}`)
  const fix =
    r.status === 401 || r.status === 403
      ? `The ${provider} key is refused: create a new one and run npm run setup -- ai`
      : r.status === 404 || r.status === 400
        ? `Model "${model}" not available: set ${envVar}=<a model id> in apps/api/.dev.vars`
        : r.status === 402
          ? `No credit on the ${provider} account`
          : r.error
            ? `Your network cannot reach ${provider} (${r.error}): try a VPN, or deploy the API (docs/DEPLOY.md)`
            : `Check the ${provider} account`
  bad(`${name} fails (${why(r)})`, fix)
}
const any = keys.anthropic || keys.openai || keys.openrouter
const free = api.AI_FREE === '1'
if (!any)
  warn(
    'No AI key: the rules write briefs and drafts ("rules · no AI key")',
    'For AI wording for free: npm run setup -- ai → Free (OpenRouter free models)',
  )
if (free && keys.openrouter) {
  await engine('OpenRouter (free)', 'openrouter', 'openrouter/free', 'AI_FREE')
  const k = await call('https://openrouter.ai/api/v1/key', {
    headers: { authorization: `Bearer ${keys.openrouter}` },
  })
  const find = (o, name) =>
    o && typeof o === 'object'
      ? name in o
        ? o[name]
        : Object.values(o).reduce((acc, v) => acc ?? find(v, name), undefined)
      : undefined
  const left = find(k.body, 'remaining')
  if (typeof left === 'number') ok(`Free requests left today: ${left}`, 'resets at 00:00 UTC')
  if (keys.anthropic)
    await engine('Claude', 'anthropic', api.CLAUDE_MODEL ?? 'claude-haiku-4-5', 'CLAUDE_MODEL')
  if (keys.openai) await engine('ChatGPT', 'openai', api.CHATGPT_MODEL ?? 'gpt-4.1-mini', 'CHATGPT_MODEL')
  console.log(
    D('  Free mode: Claude, ChatGPT and Gemini through OpenRouter are off (they would cost money).'),
  )
} else if (any) {
  if (keys.anthropic)
    await engine('Claude', 'anthropic', api.CLAUDE_MODEL ?? 'claude-haiku-4-5', 'CLAUDE_MODEL')
  else if (keys.openrouter)
    await engine('Claude', 'openrouter', api.CLAUDE_MODEL ?? 'anthropic/claude-haiku-4.5', 'CLAUDE_MODEL')
  else warn('Claude: no key', 'Add ANTHROPIC_API_KEY or OPENROUTER_API_KEY (npm run setup -- ai)')
  if (keys.openai) await engine('ChatGPT', 'openai', api.CHATGPT_MODEL ?? 'gpt-4.1-mini', 'CHATGPT_MODEL')
  else if (keys.openrouter)
    await engine('ChatGPT', 'openrouter', api.CHATGPT_MODEL ?? 'openai/gpt-4.1-mini', 'CHATGPT_MODEL')
  else warn('ChatGPT: no key', 'Add OPENAI_API_KEY or OPENROUTER_API_KEY (npm run setup -- ai)')
  if (keys.openrouter)
    await engine('Gemini', 'openrouter', api.GEMINI_MODEL ?? '~google/gemini-flash-latest', 'GEMINI_MODEL')
  else warn('Gemini: needs an OpenRouter key', 'Add OPENROUTER_API_KEY (npm run setup -- ai)')
}

// ---------------------------------------------------------------- speech
section('Voice (speech-to-text)')
if (!api.STT_API_KEY)
  bad('STT_API_KEY missing: voice commands cannot be transcribed', 'npm run setup -- stt  (Groq, free tier)')
else {
  const base = api.STT_BASE_URL ?? 'https://api.groq.com/openai/v1'
  const r = await call(`${base}/models`, { headers: { authorization: `Bearer ${api.STT_API_KEY}` } })
  const model = api.STT_MODEL ?? 'whisper-large-v3-turbo'
  if (!r.ok) bad(`Speech-to-text key refused (${why(r)})`, 'npm run setup -- stt')
  else if (Array.isArray(r.body?.data) && !r.body.data.some(m => m.id === model))
    bad(`Model ${model} not offered by ${new URL(base).host}`, 'Set STT_MODEL to one of the provider models')
  else
    ok(
      'Speech-to-text key works',
      `${new URL(base).host} · ${model}${api.STT_LANGUAGE ? ` · ${api.STT_LANGUAGE}` : ' · auto language'}`,
    )
}

// ---------------------------------------------------------------- telegram
section('Telegram')
const tg = method => call(`https://api.telegram.org/bot${api.TG_BOT_TOKEN}/${method}`)
if (!api.TG_BOT_TOKEN) bad('TG_BOT_TOKEN missing', 'npm run setup -- telegram')
else {
  const me = await tg('getMe')
  if (me.error)
    bad(
      `Cannot reach api.telegram.org (${me.error}). The Telegram app works because it uses another protocol.`,
      'Turn on a VPN or Cloudflare WARP, set DNS to 1.1.1.1, or deploy the API so Telegram reaches it directly (docs/DEPLOY.md)',
    )
  else if (!me.ok)
    bad(
      `Bot token refused (${why(me)})`,
      'Get the token again from @BotFather and run npm run setup -- telegram',
    )
  else {
    ok(`Bot @${me.body.result.username}`)
    if (me.body.result.can_read_all_group_messages) ok('Group privacy is off: the bot sees group messages')
    else
      bad(
        'Group privacy is on: the bot only sees commands in groups',
        '@BotFather → /mybots → your bot → Bot Settings → Group Privacy → Turn off, then remove and re-add the bot to each group',
      )
    if (api.TG_OWNER_ID) ok('Owner set (TG_OWNER_ID)', 'no pairing code needed')
    else warn('No TG_OWNER_ID: pair once with the code on the companion page', undefined)
    const hook = await tg('getWebhookInfo')
    const info = hook.body?.result ?? {}
    if (info.url) {
      ok(`Webhook mode: ${new URL(info.url).host}`, `${info.pending_update_count ?? 0} pending`)
      if (info.last_error_message)
        bad(
          `Telegram cannot deliver to the webhook: ${info.last_error_message}`,
          'Check the deployed URL, then npm run tg:webhook -- <url>',
        )
      else ok('Telegram reports no delivery error')
    } else {
      ok('Polling mode (local)', `${info.pending_update_count ?? 0} update(s) waiting`)
      warn(
        'Locally, Telegram messages arrive only while "npm run tg:poll" runs',
        'Keep a terminal with: npm run tg:poll',
      )
    }
    const cmds = await tg('getMyCommands')
    const n = cmds.body?.result?.length ?? 0
    if (n >= 10) ok(`Command menu registered (${n} commands)`)
    else
      warn(
        `Command menu has ${n} commands`,
        'Run npm run tg:poll once (or npm run tg:webhook) to register /calendar, /notes, /presentation…',
      )
  }
}

// ---------------------------------------------------------------- google
section('Google Workspace (Calendar, Gmail, Drive)')
const services = (api.GOOGLE_SERVICES ?? 'calendar,gmail,drive').split(',').map(s => s.trim())
const NEED = {
  calendar: 'https://www.googleapis.com/auth/calendar.events',
  gmail: 'https://www.googleapis.com/auth/gmail.modify',
  drive: 'https://www.googleapis.com/auth/drive.readonly',
}
if (!api.GOOGLE_CLIENT_ID || !api.GOOGLE_CLIENT_SECRET || !api.GOOGLE_REFRESH_TOKEN)
  bad('Google is not set up (client id, secret or refresh token missing)', 'npm run setup -- google')
else {
  const tok = await call('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: api.GOOGLE_CLIENT_ID,
      client_secret: api.GOOGLE_CLIENT_SECRET,
      refresh_token: api.GOOGLE_REFRESH_TOKEN,
      grant_type: 'refresh_token',
    }),
  })
  if (!tok.ok) bad(`Google sign-in refused (${why(tok)})`, 'npm run setup -- google  (sign in again)')
  else {
    ok('Google sign-in works')
    const granted = new Set(String(tok.body.scope ?? '').split(' '))
    const auth = { authorization: `Bearer ${tok.body.access_token}` }
    const missing = services.filter(s => NEED[s] && !granted.has(NEED[s]))
    if (missing.length)
      bad(
        `Permission not granted for: ${missing.join(', ')}`,
        `Enable the ${missing.map(m => ({ calendar: 'Calendar', gmail: 'Gmail', drive: 'Drive' })[m]).join(' and ')} API in Google Cloud, add the scope on the consent screen, then npm run setup -- google`,
      )
    if (services.includes('calendar') && granted.has(NEED.calendar)) {
      const id = encodeURIComponent(api.GOOGLE_CALENDAR_ID ?? 'primary')
      const r = await call(
        `https://www.googleapis.com/calendar/v3/calendars/${id}/events?maxResults=1&singleEvents=true&timeMin=${new Date().toISOString()}`,
        { headers: auth },
      )
      r.ok
        ? ok(
            'Calendar reachable',
            `${r.body.items?.length ? 'next event found' : 'no upcoming event'} · ${r.body.timeZone ?? ''}`,
          )
        : bad(`Calendar (${why(r)})`, 'Enable the Google Calendar API in your Cloud project')
    }
    if (services.includes('gmail') && granted.has(NEED.gmail)) {
      const r = await call('https://gmail.googleapis.com/gmail/v1/users/me/profile', { headers: auth })
      r.ok
        ? ok('Gmail reachable', `${r.body.messagesTotal ?? '?'} messages`)
        : bad(`Gmail (${why(r)})`, 'Enable the Gmail API in your Cloud project')
    }
    if (services.includes('drive') && granted.has(NEED.drive)) {
      const r = await call('https://www.googleapis.com/drive/v3/files?pageSize=1&fields=files(id)', {
        headers: auth,
      })
      r.ok
        ? ok('Drive reachable')
        : bad(`Drive (${why(r)})`, 'Enable the Google Drive API in your Cloud project')
    }
  }
}

// ---------------------------------------------------------------- notion
section('Notion')
if (!api.NOTION_TOKEN) bad('NOTION_TOKEN missing', 'npm run setup -- notion')
else {
  const h = { authorization: `Bearer ${api.NOTION_TOKEN}`, 'Notion-Version': '2022-06-28' }
  const me = await call('https://api.notion.com/v1/users/me', { headers: h })
  if (!me.ok) bad(`Notion token refused (${why(me)})`, 'npm run setup -- notion')
  else {
    ok(`Notion connection "${me.body.name ?? 'integration'}"`)
    const pages = await call('https://api.notion.com/v1/search', {
      method: 'POST',
      headers: { ...h, 'content-type': 'application/json' },
      body: JSON.stringify({ page_size: 5 }),
    })
    const n = pages.body?.results?.length ?? 0
    n
      ? ok(`${n}+ page(s) shared with the connection`)
      : warn(
          'No page shared with the connection: answers and briefs will be empty',
          'Notion → your connection → Edit access → tick your notes pages',
        )
    if (!api.NOTION_TASKS_DB) warn('NOTION_TASKS_DB missing: "add task" is off', 'npm run setup -- notion')
    else {
      const db = await call(`https://api.notion.com/v1/databases/${api.NOTION_TASKS_DB.replace(/-/g, '')}`, {
        headers: h,
      })
      const cols = Object.values(db.body?.properties ?? {})
      db.ok && !cols.some(c => c?.type === 'checkbox')
        ? warn(
            'Tasks database has no checkbox column: tasks cannot be ticked',
            'Notion → the database → + → Checkbox, name it Done',
          )
        : db.ok
          ? ok('Tasks database reachable (title + checkbox)')
          : bad(
              `Tasks database (${why(db)})`,
              'Share the Tasks database with the connection (Edit access), and check its id',
            )
    }
  }
}

// ---------------------------------------------------------------- running API
section('Running app (reception end to end)')
const urlArg = process.argv.find(a => a.startsWith('--url'))
const base = (
  urlArg?.includes('=')
    ? urlArg.split('=')[1]
    : urlArg
      ? process.argv[process.argv.indexOf(urlArg) + 1]
      : 'http://127.0.0.1:8787'
).replace(/\/+$/, '')
if (urlArg) console.log(D(`  checking ${base}`))
const health = await call(`${base}/api/health`, {}, 2_000)
if (health.error)
  warn(
    `The API is not reachable at ${base}`,
    urlArg
      ? 'Check the URL and `npx wrangler tail`'
      : 'Start it: npm run dev  (and npm run tg:poll in a second terminal)',
  )
else {
  const H = { 'x-app-token': api.APP_TOKEN ?? '' }
  if (health.body?.demo)
    warn('The running API is in demo mode (npm run demo): stop it and run npm run dev for live data')
  const home = await call(`${base}/api/home`, { headers: H })
  if (!home.ok)
    bad(`API refused the app token (${why(home)})`, 'npm run setup -- tokens, then restart npm run dev')
  else {
    const s = home.body.services
    ok(
      'API up',
      Object.entries(s)
        .filter(([, v]) => v)
        .map(([k]) => k)
        .join(' · '),
    )
    for (const p of home.body.problems ?? [])
      bad(`API reports: ${p}`, p.includes('google:auth') ? 'npm run setup -- google' : 'See the message')
    ok(`Assistant in use: ${home.body.engine ?? '—'}`, `voice: ${home.body.voice ?? '?'}`)
    const t = await call(`${base}/api/telegram`, { headers: H })
    const st = t.body ?? {}
    const watched = (st.chats ?? []).filter(c => c.watched)
    if (!st.linked)
      bad(
        'Telegram not linked to you yet',
        'Companion page → Get pairing code → send /start CODE to the bot (or set TG_OWNER_ID)',
      )
    else ok(`Telegram linked to ${st.ownerName ?? 'you'}`)
    if (!watched.length)
      bad(
        'No chat is watched: nothing will reach the glasses',
        'Add the bot to a group and send /watch there (or /chats then /watch N in the private chat)',
      )
    else ok(`Watching ${watched.length} chat(s)`, watched.map(c => c.title).join(', '))
    const inbox = await call(`${base}/api/inbox`, { headers: H })
    const before = inbox.body?.messages?.length ?? 0
    ok(`${before} unread message(s) stored for the glasses`)
    if (watch && watched.length) {
      console.log(D(`  … send a message from ANOTHER account in "${watched[0].title}" now (waiting 90 s)`))
      const until = Date.now() + 90_000
      let got
      while (!got && Date.now() < until) {
        await new Promise(r => setTimeout(r, 3_000))
        const now = await call(`${base}/api/inbox`, { headers: H })
        const msgs = now.body?.messages ?? []
        if (msgs.length > before) got = msgs.at(-1)
      }
      if (got)
        ok(
          `Reception works: "${String(got.text).slice(0, 50)}" from ${got.from ?? got.chatTitle} in ${got.chatTitle}`,
        )
      else
        bad(
          'No new message arrived in 90 s',
          urlArg
            ? 'Is the webhook set (npm run tg:webhook -- URL)? Was the message sent from another account, in a watched group, with group privacy off?'
            : 'Is npm run tg:poll running? Was the message sent from another account, in a watched group, with group privacy off?',
        )
    } else if (!watch)
      console.log(
        D('  Tip: npm run verify -- --watch waits for a real Telegram message and confirms it arrives.'),
      )
  }
}

// ---------------------------------------------------------------- summary
section('Summary')
const bads = todo.filter(t => t.level === 'bad')
const warns = todo.filter(t => t.level === 'warn')
if (!todo.length) console.log(G('  Everything is connected. Ready to record and to deploy.'))
for (const t of bads) console.log(`  ${R('✘')} ${t.what}\n      → ${t.fix}`)
for (const t of warns) console.log(`  ${Y('!')} ${t.what}\n      → ${t.fix}`)
process.exit(bads.length ? 1 : 0)
