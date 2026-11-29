#!/usr/bin/env node
// Checks the local setup without printing any secret value.   npm run doctor
// Reports: Node and Git, the mode, which keys are set (and well formed), whether the app token
// matches, running servers, simulator, and secrets tracked by git.
import { execSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { connect } from 'node:net'

const root = new URL('..', import.meta.url)
const OK = '\x1b[32m✔\x1b[0m'
const WARN = '\x1b[33m!\x1b[0m'
const BAD = '\x1b[31m✘\x1b[0m'
let problems = 0
const line = (icon, text) => {
  if (icon === BAD) problems++
  console.log(`  ${icon} ${text}`)
}
const section = title => console.log(`\n\x1b[1m${title}\x1b[0m`)
const run = (cmd, timeout = 8000) => {
  try {
    return execSync(cmd, { cwd: root, timeout, stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim()
  } catch {
    return undefined
  }
}

function readEnvFile(path) {
  const file = new URL(path, root)
  if (!existsSync(file)) return undefined
  const vars = {}
  for (const raw of readFileSync(file, 'utf8').split('\n')) {
    const m = /^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/.exec(raw)
    if (m) vars[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
  return vars
}

const portOpen = port =>
  new Promise(resolve => {
    const s = connect({ port, host: '127.0.0.1' })
    s.setTimeout(800)
    s.on('connect', () => (s.destroy(), resolve(true)))
    s.on('error', () => resolve(false))
    s.on('timeout', () => (s.destroy(), resolve(false)))
  })

section('Tools')
const node = process.versions.node
line(Number(node.split('.')[0]) >= 20 ? OK : BAD, `Node ${node} (needs 20+)`)
const head = run('git log --oneline -1')
line(head ? OK : WARN, `Git: ${head ?? 'no commits yet'}`)
const simList = run('npm ls -g --depth=0 @evenrealities/evenhub-simulator')
const sim = simList && /evenhub-simulator@([\d.]+)/.exec(simList)?.[1]
line(
  sim ? OK : WARN,
  sim
    ? `Simulator ${sim}`
    : 'Simulator not installed globally (npm i -g @evenrealities/evenhub-simulator); the browser demo still works',
)

section('apps/api/.dev.vars')
const api = readEnvFile('apps/api/.dev.vars')
if (!api) {
  line(BAD, 'Missing: cp apps/api/.dev.vars.example apps/api/.dev.vars')
} else {
  const demo = api.MOCK === '1'
  line(OK, `Mode: ${demo ? 'DEMO (offline seeded data)' : 'LIVE (real services)'}`)
  const checks = [
    ['APP_TOKEN', v => v.length >= 16, 'at least 16 characters (openssl rand -hex 24)', !demo],
    ['ANTHROPIC_API_KEY', v => v.length >= 20, 'Claude key (console.anthropic.com)', false],
    ['OPENAI_API_KEY', v => v.length >= 20, 'ChatGPT key (platform.openai.com)', false],
    ['OPENROUTER_API_KEY', v => v.length >= 20, 'OpenRouter key: Gemini and any model', false],
    ['STT_API_KEY', v => /^(gsk_|sk-)[A-Za-z0-9_-]{20,}$/.test(v), 'Groq gsk_… or OpenAI sk-…', !demo],
    ['TG_BOT_TOKEN', v => /^\d{5,12}:[A-Za-z0-9_-]{30,}$/.test(v), '1234567890:AA… from @BotFather', false],
    [
      'TG_WEBHOOK_SECRET',
      v => /^[A-Za-z0-9_-]{16,256}$/.test(v),
      '16–256 chars A-Z a-z 0-9 _ -',
      !!api.TG_BOT_TOKEN,
    ],
    [
      'GOOGLE_CLIENT_ID',
      v => v.endsWith('.apps.googleusercontent.com'),
      '…apps.googleusercontent.com',
      false,
    ],
    ['GOOGLE_CLIENT_SECRET', v => v.length >= 10, 'OAuth client secret', !!api.GOOGLE_CLIENT_ID],
    ['GOOGLE_REFRESH_TOKEN', v => v.length >= 20, 'from npm run google:auth', !!api.GOOGLE_CLIENT_ID],
    ['NOTION_TOKEN', v => /^(ntn_|secret_)/.test(v), 'ntn_… internal integration token', false],
    [
      'NOTION_TASKS_DB',
      v => /^[0-9a-f]{32}$|^[0-9a-f-]{36}$/i.test(v),
      '32-char database id',
      !!api.NOTION_TOKEN,
    ],
    ['GOOGLE_DRIVE_FOLDER', v => /^[\w-]{10,}$|drive\.google\.com/.test(v), 'a folder id or link', false],
    ['CONTACTS', v => /<[^>\s]+@[^>\s]+>/.test(v), 'Name <email> @telegram; …', false],
  ]
  for (const [name, valid, format, required] of checks) {
    const v = api[name]
    if (!v)
      line(required ? BAD : WARN, `${name}: not set${required ? ' (required in this mode)' : ' (optional)'}`)
    else if (valid(v)) line(OK, `${name}: set`)
    else line(BAD, `${name}: set but wrong format, expected ${format}`)
  }
  const ai = ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'OPENROUTER_API_KEY', 'AI_API_KEY'].filter(k => api[k])
  if (!demo && !ai.length)
    line(BAD, 'No AI key: set at least one of ANTHROPIC_API_KEY, OPENAI_API_KEY, OPENROUTER_API_KEY')
  else if (!demo) {
    const engines = [
      (api.ANTHROPIC_API_KEY || api.OPENROUTER_API_KEY || api.AI_PROVIDER === 'anthropic') && 'Claude',
      (api.OPENAI_API_KEY || api.OPENROUTER_API_KEY || api.AI_PROVIDER === 'openai') && 'ChatGPT',
      (api.OPENROUTER_API_KEY || api.AI_PROVIDER === 'openrouter') && 'Gemini',
    ].filter(Boolean)
    line(OK, `Assistants: ${engines.join(', ')}${api.AI_DEFAULT ? ` · default ${api.AI_DEFAULT}` : ''}`)
  }
  if (api.GOOGLE_REFRESH_TOKEN)
    line(
      OK,
      `Google apps: ${api.GOOGLE_SERVICES || 'calendar,gmail,drive'} (Gmail/Drive need the sign-in done after Nov 25: npm run setup -- google)`,
    )
  if (!demo && !api.TG_BOT_TOKEN) line(WARN, 'Telegram is off: no chats will appear')
  if (api.STT_FAKE_TEXT)
    line(WARN, 'STT_FAKE_TEXT is no longer used: delete that line from apps/api/.dev.vars')
}

section('apps/glasses/.env.local')
const app = readEnvFile('apps/glasses/.env.local')
if (!app)
  line(api?.MOCK === '1' ? WARN : BAD, 'Missing: cp apps/glasses/.env.example apps/glasses/.env.local')
else {
  if (app.VITE_APP_TOKEN)
    line(WARN, 'Remove the old VITE_APP_TOKEN and rotate the Worker token if that build was shared.')
  line(OK, `VITE_API_URL: ${app.VITE_API_URL || 'empty (local dev, proxied to :8787)'}`)
}

section('Servers')
const [apiUp, appUp] = await Promise.all([portOpen(8787), portOpen(5173)])
if (apiUp) {
  try {
    const res = await fetch('http://127.0.0.1:8787/api/health')
    const body = await res.json()
    line(
      res.ok ? OK : BAD,
      res.ok ? `API on :8787, ${body.demo ? 'demo' : 'live'} mode` : `API on :8787 answers: ${body.error}`,
    )
  } catch {
    line(BAD, 'Something on :8787 is not the API')
  }
} else line(WARN, 'API not running on :8787 (npm run dev)')
line(appUp ? OK : WARN, appUp ? 'App on :5173' : 'App not running on :5173 (npm run dev)')

section('Secrets in git')
const clean = run('bash scripts/secrets-scan.sh')
line(clean ? OK : BAD, clean ? 'No secret tracked by git' : 'Possible secret tracked: npm run secrets:scan')

console.log(problems ? `\n${problems} problem(s) to fix.\n` : '\nAll good.\n')
process.exitCode = problems ? 1 : 0
