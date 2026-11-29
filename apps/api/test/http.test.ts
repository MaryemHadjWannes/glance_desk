// The Worker end to end through handle(): auth, webhook secret, demo mode flow.
import assert from 'node:assert/strict'
import { createHeuristicAssistant } from '../src/ai/heuristic'
import { test } from 'node:test'
import type { CommandResponse, ConfirmResponse, HomeResponse, InboxResponse } from '@glance/shared'
import { handle } from '../src/index'
import { memoryKv, Store } from '../src/store'
import { createSimulatedTelegram } from '../src/telegram/api'

// Built at runtime so the secrets scanner does not flag a test fixture.
const BOT = `123456789:${'A'.repeat(35)}`
const SECRET = 'webhook_secret_1234567890'

const call = (
  env: Parameters<typeof handle>[1],
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
  deps = {},
) =>
  handle(
    new Request(`http://x${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    env,
    deps,
  )

test('CORS preflight and health need no token', async () => {
  const env = { APP_TOKEN: 't' }
  const pre = await call(env, 'OPTIONS', '/api/home')
  assert.equal(pre.status, 204)
  assert.equal(pre.headers.get('access-control-allow-origin'), '*')
  assert.equal((await call(env, 'GET', '/api/health')).status, 200)
})

test('live mode refuses to run without an app token', async () => {
  const res = await call({}, 'GET', '/api/home')
  assert.equal(res.status, 500)
  assert.match(((await res.json()) as { error: string }).error, /APP_TOKEN/)
})

test('the app token is required and compared strictly', async () => {
  const env = { APP_TOKEN: 'secret-token' }
  assert.equal((await call(env, 'GET', '/api/home')).status, 401)
  assert.equal((await call(env, 'GET', '/api/home', undefined, { 'x-app-token': 'wrong' })).status, 401)
  // Authenticated, but nothing is configured: the home screen still answers, listing what is missing.
  const ok = await call(env, 'GET', '/api/home', undefined, { 'x-app-token': 'secret-token' })
  assert.equal(ok.status, 200)
  const home = (await ok.json()) as HomeResponse
  assert.deepEqual(home.services, {
    calendar: false,
    notes: false,
    telegram: false,
    ai: false,
    stt: false,
    gmail: false,
    drive: false,
  })
  // A write path for a service that is not connected is a clear 503, not a crash.
  const cmd = await call(
    env,
    'POST',
    '/api/command',
    { text: 'add task x' },
    { 'x-app-token': 'secret-token' },
  )
  assert.equal(cmd.status, 503)
})

test('webhook: wrong secret is rejected, right secret is ingested, unknown chats store nothing', async () => {
  const env = { APP_TOKEN: 't', TG_BOT_TOKEN: BOT, TG_WEBHOOK_SECRET: SECRET }
  const store = new Store(memoryKv())
  const telegram = createSimulatedTelegram()
  const deps = { store, telegram }
  const update = (id: number) => ({
    update_id: id,
    message: {
      message_id: 1,
      date: 1,
      chat: { id: -5, type: 'group', title: 'Random' },
      from: { id: 9, first_name: 'Eve' },
      text: 'hello',
    },
  })

  assert.equal((await call(env, 'POST', '/tg/webhook', update(1), {}, deps)).status, 401)
  assert.equal(
    (await call(env, 'POST', '/tg/webhook', update(1), { 'x-telegram-bot-api-secret-token': 'nope' }, deps))
      .status,
    401,
  )
  const good = await call(
    env,
    'POST',
    '/tg/webhook',
    update(2),
    { 'x-telegram-bot-api-secret-token': SECRET },
    deps,
  )
  assert.equal(good.status, 200)

  const inbox = await call(env, 'GET', '/api/inbox', undefined, { 'x-app-token': 't' }, deps)
  assert.deepEqual(await inbox.json(), { messages: [], unread: 0 })
  const status = (await (
    await call(env, 'GET', '/api/telegram', undefined, { 'x-app-token': 't' }, deps)
  ).json()) as { chats: { title: string; watched: boolean }[]; linked: boolean }
  assert.deepEqual(
    status.chats.map(c => [c.title, c.watched]),
    [['Random', false]],
  )
  assert.equal(status.linked, false)
})

test('webhook: pairing through the API and the bot answers the owner', async () => {
  const env = { APP_TOKEN: 't', TG_BOT_TOKEN: BOT, TG_WEBHOOK_SECRET: SECRET }
  const deps = { store: new Store(memoryKv()), telegram: createSimulatedTelegram() }
  const auth = { 'x-app-token': 't' }
  const pair = (await (await call(env, 'POST', '/api/telegram/pair', {}, auth, deps)).json()) as {
    code: string
  }
  await call(
    env,
    'POST',
    '/tg/webhook',
    {
      update_id: 1,
      message: {
        message_id: 1,
        date: 1,
        chat: { id: 7, type: 'private', first_name: 'Maya' },
        from: { id: 7, first_name: 'Maya' },
        text: `/start ${pair.code}`,
      },
    },
    { 'x-telegram-bot-api-secret-token': SECRET },
    deps,
  )
  assert.match(deps.telegram.outbox[0].text, /Linked/)
  assert.equal(deps.telegram.outbox[0].chatId, 7)
  const status = (await (await call(env, 'GET', '/api/telegram', undefined, auth, deps)).json()) as {
    linked: boolean
    ownerName: string
  }
  assert.deepEqual([status.linked, status.ownerName], [true, 'Maya'])
})

test('the demo is hermetic: a real bot token in .dev.vars does not leave demo mode', async () => {
  const env = { MOCK: '1', TG_BOT_TOKEN: BOT, TG_WEBHOOK_SECRET: SECRET }
  const deps = { store: new Store(memoryKv()) }
  const res = await call(env, 'GET', '/api/dev/telegram', undefined, {}, deps)
  assert.equal(res.status, 200, 'the simulated bot stays on')
})

test('config errors are reported, not thrown', async () => {
  const res = await call({ APP_TOKEN: 't', TG_BOT_TOKEN: 'nope' }, 'GET', '/api/home', undefined, {
    'x-app-token': 't',
  })
  assert.equal(res.status, 500)
  assert.match(((await res.json()) as { error: string }).error, /TG_BOT_TOKEN/)
})

test('demo mode: seeded data, simulator, reply with confirm, task, move', async () => {
  const env = { MOCK: '1' }
  const deps = { store: new Store(memoryKv()) }
  const get = async <T>(path: string) =>
    (await (await call(env, 'GET', path, undefined, {}, deps)).json()) as T
  const post = async <T>(path: string, body: unknown) => {
    const res = await call(env, 'POST', path, body, {}, deps)
    return { status: res.status, body: (await res.json()) as T }
  }

  const home = await get<HomeResponse>('/api/home')
  assert.equal(home.demo, true)
  assert.equal(home.meeting?.title, 'Design review')
  // Work chat x3 (one transcribed voice note), two channels; Family is unwatched and was dropped.
  assert.equal(home.unread, 5)
  assert.equal(home.mail, 5)

  assert.equal((await post<{ text: string }>('/api/stt', {})).body.text, 'Which day is busiest next week')

  // Reply to Anna: AI draft → nothing sent yet → YES → sent in the group.
  const { messages } = await get<InboxResponse>('/api/inbox')
  const anna = messages.find(m => m.from === 'Anna Roy')!
  const draft = (
    await post<{ draft: { id: string; body: string } }>('/api/inbox/reply', {
      id: anna.id,
      instruction: 'yes 3pm works',
    })
  ).body.draft
  assert.equal(draft.body, 'Yes 3pm works')
  assert.equal((await get<{ outbox: unknown[] }>('/api/dev/telegram')).outbox.length, 0)
  const sent = await post<ConfirmResponse>('/api/draft/confirm', { id: draft.id })
  assert.deepEqual(sent.body, { ok: true, message: 'Sent to Northwind · Product' })
  // The reply in the group, and a receipt in the owner's private chat with the bot.
  const outbox = (await get<{ outbox: { chatId: number; text: string }[] }>('/api/dev/telegram')).outbox
  assert.equal(outbox.length, 2)
  assert.match(outbox[1].text, /Sent to Northwind · Product · from your glasses/)
  assert.equal((await post('/api/draft/confirm', { id: draft.id })).status, 410) // single use

  // Channel posts cannot be replied to.
  const post1 = messages.find(m => m.chatKind === 'channel')!
  assert.equal((await post('/api/inbox/reply', { id: post1.id })).status, 400)

  // Incoming message through the simulator shows up unread.
  const sim = await post<{ stored: boolean }>('/api/dev/telegram', {
    chat: 'work',
    from: 'Dana Lee',
    text: 'Lunch?',
  })
  assert.equal(sim.body.stored, true)
  assert.equal(
    (await post<{ stored: boolean }>('/api/dev/telegram', { chat: 'family', text: 'ignored' })).body.stored,
    false,
  )

  // Task and move go through drafts too.
  const task = await post<CommandResponse>('/api/command', { text: 'add task order badges' })
  assert.equal(task.body.kind, 'draft')
  const move = await post<CommandResponse>('/api/command', { text: 'move my next meeting by 30 minutes' })
  assert.equal(move.body.kind, 'draft')
  const answer = await post<CommandResponse>('/api/command', { text: 'when is the beta feedback deadline' })
  assert.equal(answer.body.kind, 'answer')
  if (answer.body.kind === 'answer') assert.equal(answer.body.answer.source, 'Notion · Q4 roadmap')

  assert.equal((await post('/api/command', { text: '  ' })).status, 400)
  assert.equal((await post('/api/draft/confirm', { id: 'not-a-uuid' })).status, 400)
  assert.equal((await post('/api/inbox/reply', { id: '../etc' })).status, 400)
})

test('demo simulator is off when a real bot is configured', async () => {
  const env = { APP_TOKEN: 't', DEV_TOOLS: '1', TG_BOT_TOKEN: BOT, TG_WEBHOOK_SECRET: SECRET }
  const res = await call(
    env,
    'GET',
    '/api/dev/telegram',
    undefined,
    { 'x-app-token': 't' },
    { store: new Store(memoryKv()) },
  )
  assert.equal(res.status, 404)
})

test('paid routes are rate limited per minute, other routes are not; the free demo is not', async () => {
  const env = { APP_TOKEN: 'tok', RATE_LIMIT_PER_MIN: '3' }
  const auth = { 'x-app-token': 'tok' }
  const deps = { store: new Store(memoryKv()), now: () => 1_000_000, assistant: createHeuristicAssistant() }
  const hit = (path: string) => call(env, 'GET', path, undefined, auth, deps)
  for (let i = 0; i < 3; i++) assert.equal((await hit('/api/digest')).status, 200)
  const blocked = await hit('/api/digest')
  assert.equal(blocked.status, 429)
  assert.equal((await hit('/api/home')).status, 200)
  const later = { ...deps, now: () => 1_000_000 + 61_000 }
  assert.equal((await call(env, 'GET', '/api/digest', undefined, auth, later)).status, 200)

  const demo = { MOCK: '1', RATE_LIMIT_PER_MIN: '1' }
  const demoDeps = { store: new Store(memoryKv()) }
  for (let i = 0; i < 3; i++)
    assert.equal((await call(demo, 'GET', '/api/digest', undefined, {}, demoDeps)).status, 200)
})

test('demo: the owner sends the sample PDF; the bot replies with a summary and Files lists it', async () => {
  const env = { MOCK: '1' }
  const deps = { store: new Store(memoryKv()) }
  const res = await call(env, 'POST', '/api/dev/telegram/owner', { file: 'report' }, {}, deps)
  const { outbox } = (await res.json()) as { outbox: { text: string }[] }
  const reply = outbox.at(-1)!.text
  assert.match(reply, /📄 Q4-board-report\.pdf · summary by/)
  assert.match(reply, /38%/)
  const { files } = (await (await call(env, 'GET', '/api/files', undefined, {}, deps)).json()) as {
    files: { name: string; source: string }[]
  }
  assert.ok(files.some(f => f.source === 'telegram' && f.name === 'Q4-board-report.pdf'))
  assert.ok(files.some(f => f.source === 'drive'))
})

test('demo mode without a microphone replays a scripted sequence per context', async () => {
  const env = { MOCK: '1' }
  const deps = { store: new Store(memoryKv()) }
  const hear = async (kind: string) =>
    ((await (await call(env, 'POST', `/api/stt?for=${kind}`, {}, {}, deps)).json()) as { text: string }).text
  assert.equal(await hear('command'), 'Which day is busiest next week')
  assert.equal(await hear('reply'), 'Yes, 3pm works for me')
  assert.equal(await hear('email'), 'Yes, lead with annual. Tom can update the mockups')
  assert.equal(await hear('command'), 'When am I free tomorrow')
})
