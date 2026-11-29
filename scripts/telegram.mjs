#!/usr/bin/env node
// Telegram bot helper. Reads TG_BOT_TOKEN and TG_WEBHOOK_SECRET from the environment
// or from apps/api/.dev.vars. Never prints the token.
//
//   node scripts/telegram.mjs webhook https://glance-desk-api.<you>.workers.dev
//        → setWebhook (with the secret token) + setMyCommands
//   node scripts/telegram.mjs poll [http://localhost:8787]
//        → local dev: long-polls Telegram and forwards updates to the local Worker (no tunnel needed)
//   node scripts/telegram.mjs info     → getMe + getWebhookInfo + privacy-mode hint
//   node scripts/telegram.mjs delete   → deleteWebhook (needed before "poll")
import { existsSync, readFileSync } from 'node:fs'
import { setDefaultResultOrder } from 'node:dns'
import { setDefaultAutoSelectFamily } from 'node:net'

// Some home and mobile networks reset IPv6 or dual-stack connections to api.telegram.org.
// Prefer IPv4 and skip Node's happy-eyeballs race, which turns that into ECONNRESET.
setDefaultResultOrder('ipv4first')
setDefaultAutoSelectFamily(false)

function loadVars() {
  const vars = { ...process.env }
  const file = new URL('../apps/api/.dev.vars', import.meta.url)
  if (existsSync(file)) {
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      const m = /^\s*([A-Z_]+)\s*=\s*(.*)\s*$/.exec(line)
      if (m && !(m[1] in process.env)) vars[m[1]] = m[2].replace(/^["']|["']$/g, '')
    }
  }
  return vars
}

const vars = loadVars()
const token = vars.TG_BOT_TOKEN
const secret = vars.TG_WEBHOOK_SECRET
const [cmd, arg] = process.argv.slice(2)

const NETWORK_HELP = `\nYour network cannot reach api.telegram.org (the Telegram app itself uses another route, so it still works).\nTry, in this order:\n  1. A VPN or Cloudflare WARP (1.1.1.1 app), then run this again\n  2. DNS 1.1.1.1 or 8.8.8.8 in your network settings\n  3. Skip your machine: deploy the Worker (docs/DEPLOY.md). Cloudflare reaches Telegram, and Telegram calls the Worker.\nTest from a shell: curl -4 -sS https://api.telegram.org\n`
process.on('unhandledRejection', err => {
  console.error(String(err.message ?? err))
  if (err.unreachable) console.error(NETWORK_HELP)
  process.exit(1)
})

if (!cmd) {
  console.log('Usage: node scripts/telegram.mjs <webhook URL | poll [URL] | info | delete>')
  process.exit(0)
}
if (!token) {
  console.error(
    'TG_BOT_TOKEN is missing (set it in apps/api/.dev.vars or the environment). See docs/SETUP-TELEGRAM.md.',
  )
  process.exit(1)
}

/** The updates the app reads: groups, channels, owner commands, and Telegram Business chats. */
const ALLOWED_UPDATES = [
  'message',
  'channel_post',
  'callback_query',
  'my_chat_member',
  'business_connection',
  'business_message',
]

async function tg(method, body = {}) {
  let res
  try {
    res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  } catch (err) {
    const code = err.cause?.code ?? err.cause?.message ?? err.message
    const e = new Error(`${method}: cannot reach api.telegram.org (${code})`)
    e.cause = err.cause
    e.unreachable = true
    throw e
  }
  const data = await res.json()
  if (!data.ok) throw new Error(`${method}: ${data.description}`)
  return data.result
}

const COMMANDS = [
  { command: 'next', description: 'Your next meeting' },
  { command: 'brief', description: 'A 3-line brief for the next meeting' },
  { command: 'mail', description: 'Gmail: the emails worth acting on' },
  { command: 'digest', description: 'Digest of watched chats, channels and Gmail' },
  { command: 'ask', description: 'Ask your Notion and Drive notes: /ask when is the launch?' },
  { command: 'task', description: 'Add a Notion task (with a confirm button)' },
  { command: 'ai', description: 'Pick the assistant: Claude, ChatGPT or Gemini' },
  { command: 'calendar', description: 'Busiest or free day: /calendar free days next week' },
  { command: 'notes', description: 'Your meeting notes, with buttons to share them' },
  { command: 'presentation', description: 'Send speaker notes for your glasses: Slide 1: …' },
  { command: 'slides', description: 'The presentation on your glasses' },
  { command: 'files', description: 'Files you sent me and the Drive folder, with summaries' },
  { command: 'tasks', description: 'Notion tasks: tap to tick or untick' },
  { command: 'contacts', description: 'Saved contacts: /contacts add Anna Roy anna@x.com @annaroy' },
  { command: 'team', description: 'Pick the group that gets reminders and invitations' },
  { command: 'start', description: 'Link this bot: /start CODE' },
  { command: 'chats', description: 'List chats and channels, and which are watched' },
  { command: 'watch', description: 'Watch a chat: /watch N (or /watch inside a group)' },
  { command: 'unwatch', description: 'Stop watching a chat: /unwatch N' },
  { command: 'forget', description: 'Delete all stored messages' },
]

if (cmd === 'webhook') {
  if (!arg?.startsWith('https://')) throw new Error('Usage: webhook https://<your-worker>.workers.dev')
  if (!secret) throw new Error('TG_WEBHOOK_SECRET is missing')
  await tg('setWebhook', {
    url: `${arg.replace(/\/$/, '')}/tg/webhook`,
    secret_token: secret,
    allowed_updates: ALLOWED_UPDATES,
    drop_pending_updates: true,
  })
  await tg('setMyCommands', { commands: COMMANDS })
  console.log(
    'Webhook and commands set. Check with: npm run tg:poll -- info (or node scripts/telegram.mjs info)',
  )
} else if (cmd === 'info') {
  const me = await tg('getMe')
  const hook = await tg('getWebhookInfo')
  console.log(`Bot: @${me.username}`)
  console.log(
    `Reads all group messages: ${me.can_read_all_group_messages ? 'yes' : 'NO (disable privacy mode in @BotFather: /setprivacy → Disable, then re-add the bot to the group)'}`,
  )
  console.log(`Webhook: ${hook.url || '(none)'}  pending: ${hook.pending_update_count}`)
  if (hook.last_error_message) console.log(`Last error: ${hook.last_error_message}`)
} else if (cmd === 'delete') {
  await tg('deleteWebhook')
  console.log('Webhook removed.')
} else if (cmd === 'poll') {
  const target = `${(arg ?? 'http://localhost:8787').replace(/\/$/, '')}/tg/webhook`
  await tg('setMyCommands', { commands: COMMANDS })
  console.log(`Forwarding Telegram updates to ${target} (Ctrl+C to stop)`)
  let offset = 0
  let backoff = 1
  for (;;) {
    let updates = []
    try {
      updates = await tg('getUpdates', { offset, timeout: 25, allowed_updates: ALLOWED_UPDATES })
      backoff = 1
    } catch (err) {
      if (String(err.message).includes('webhook')) {
        console.error('A webhook is set: run "node scripts/telegram.mjs delete" first.')
        process.exit(1)
      }
      // Network hiccup (Wi-Fi, sleep, Telegram timeout): wait and try again, never quit.
      const cause = err.cause?.code ?? err.cause?.message
      console.error(
        `Telegram unreachable (${err.message}${cause ? `: ${cause}` : ''}), retrying in ${backoff}s…`,
      )
      await new Promise(r => setTimeout(r, backoff * 1000))
      backoff = Math.min(backoff * 2, 30)
      continue
    }
    for (const u of updates) {
      offset = u.update_id + 1
      const res = await fetch(target, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': secret ?? '' },
        body: JSON.stringify(u),
      }).catch(err => ({ status: `API unreachable (${err.message}): is npm run dev running?` }))
      console.log(`update ${u.update_id} → ${res.status}`)
    }
  }
} else {
  console.log('Usage: node scripts/telegram.mjs <webhook URL | poll [URL] | info | delete>')
}
