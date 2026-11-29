// Gmail, Drive, the assistant switch and the Telegram bot remote.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createEngines, engineFromText } from '../src/ai/engines'
import { numberedLines } from '../src/ai/prompts'
import { loadConfig } from '../src/env'
import { createDrive, driveQuery } from '../src/providers/drive'
import { buildReply, createGmail, parseAddress, toEmail } from '../src/providers/gmail'
import { createGoogleAuth } from '../src/providers/google'
import { memoryKv, Store } from '../src/store'
import { createSimulatedTelegram, deliver } from '../src/telegram/api'
import { Bot } from '../src/telegram/bot'
import { GROUP, OWNER, makeWorld, pairAndWatch } from './helpers'

// ---------- Gmail ----------

test('gmail: an email card is a draft first; YES sends in the thread, with a Telegram receipt', async () => {
  const w = makeWorld()
  const { emails } = await w.desk.mail()
  assert.equal(emails[0].from, 'Anna Roy') // important first
  assert.ok(emails[0].gist, 'each email has a one-line gist')

  const draft = await w.desk.emailDraft(emails[0].id, 'yes lead with annual')
  assert.equal(draft.kind, 'email')
  assert.match(draft.body, /^Hi Anna,/)
  assert.equal(draft.target, 'Gmail → anna@northwind.example')
  assert.deepEqual(w.mail.sent, [])

  const res = await w.desk.confirm(draft.id)
  assert.deepEqual(res, { ok: true, message: 'Email sent to Anna Roy' })
  assert.equal(w.mail.sent.length, 1)
  assert.match(w.receipts[0], /Email sent to Anna Roy · from your glasses/)
  assert.ok(!(await w.desk.mail()).emails.some(e => e.id === emails[0].id), 'answered email leaves the list')
})

test('gmail: "archive" on an email card drafts an archive; swiping past only hides it', async () => {
  const w = makeWorld()
  const draft = await w.desk.emailDraft('m4', 'archive')
  assert.equal(draft.kind, 'archive')
  assert.deepEqual(w.mail.archived, [])
  await w.desk.confirm(draft.id)
  assert.deepEqual(w.mail.archived, ['m4'])

  await w.desk.markMailSeen(['m3'])
  assert.ok(!(await w.desk.mail()).emails.some(e => e.id === 'm3'))
  assert.ok(
    !(w.mail.archived as string[]).includes('m3'),
    'seen is local: Gmail is not changed without a YES',
  )
})

test('gmail client: parses metadata and builds a threaded reply without header injection', () => {
  assert.deepEqual(parseAddress('"Anna Roy" <anna@x.io>'), { name: 'Anna Roy', email: 'anna@x.io' })
  const e = toEmail({
    id: 'a1',
    threadId: 't1',
    snippet: 'Can you confirm &amp; send?',
    internalDate: '1700000000000',
    labelIds: ['UNREAD', 'IMPORTANT', 'CATEGORY_UPDATES'],
    payload: {
      headers: [
        { name: 'From', value: 'Anna <anna@x.io>' },
        { name: 'Subject', value: 'Pricing' },
      ],
    },
  })
  assert.equal(e.snippet, 'Can you confirm & send?')
  assert.equal(e.important, true)
  assert.equal(e.category, 'updates')

  const raw = buildReply({
    to: 'anna@x.io\r\nBcc: evil@x.io',
    subject: 'Pricing',
    inReplyTo: '<m1@x>',
    text: 'Yes',
  })
  assert.match(raw, /^To: anna@x.io Bcc: evil@x.io\r\n/)
  assert.match(raw, /Subject: Re: Pricing\r\n/)
  assert.match(raw, /In-Reply-To: <m1@x>\r\nReferences: <m1@x>\r\n/)
  assert.ok(!/\r\nBcc:/.test(raw))
})

test('gmail client: lists with the "act on it" query, replies in the thread, archives', async () => {
  const calls: { url: string; init: RequestInit }[] = []
  const auth = createGoogleAuth(
    { clientId: 'c', clientSecret: 's', refreshToken: 'r' },
    new Store(memoryKv()),
    (async (input: string | URL | Request, init: RequestInit = {}) => {
      const url = String(input)
      calls.push({ url, init })
      if (url.includes('oauth2')) return Response.json({ access_token: 'AT', expires_in: 3600 })
      if (url.includes('/messages?')) return Response.json({ messages: [{ id: 'x1' }] })
      if (url.includes('/messages/x1?'))
        return Response.json({
          id: 'x1',
          threadId: 't1',
          payload: {
            headers: [
              { name: 'From', value: 'Sam <s@x.io>' },
              { name: 'Subject', value: 'Call' },
              { name: 'Message-ID', value: '<id@x>' },
            ],
          },
        })
      return Response.json({})
    }) as typeof fetch,
  )
  const gmail = createGmail(auth)
  const [mail] = await gmail.unread(5)
  assert.match(decodeURIComponent(calls[1].url).replace(/\+/g, ' '), /is:unread in:inbox/)
  await gmail.reply(mail, 'On it')
  const send = calls.find(c => c.url.endsWith('/messages/send'))!
  const body = JSON.parse(String(send.init.body)) as { raw: string; threadId: string }
  assert.equal(body.threadId, 't1')
  const decoded = atob(body.raw.replace(/-/g, '+').replace(/_/g, '/'))
  assert.match(decoded, /In-Reply-To: <id@x>/)
  await gmail.archive('x1')
  const modify = calls.find(c => c.url.endsWith('/modify'))!
  assert.deepEqual(JSON.parse(String(modify.init.body)), { removeLabelIds: ['INBOX', 'UNREAD'] })
})

// ---------- Drive and answers ----------

test('configured Drive folder also scopes contextual document search', async () => {
  let url = ''
  const drive = createDrive(
    {
      call: async <T>(path: string) => {
        url = path
        return { files: [] } as T
      },
      text: async () => '',
    },
    'folderA',
  )
  await drive.search('pricing', 3)
  assert.match(new URL(url).searchParams.get('q') ?? '', /'folderA' in parents/)
})

test('drive: answers cite Drive documents next to Notion pages', async () => {
  const w = makeWorld()
  const a = await w.desk.ask('what is the annual price per seat')
  assert.equal(a.found, true)
  assert.match(a.answer, /96 EUR/)
  assert.equal(a.source, 'Drive · Pricing proposal v3')
  assert.match(
    driveQuery("what's the annual price?")!,
    /fullText contains 'annual' or fullText contains 'price'/,
  )
  assert.equal(driveQuery('what is the'), undefined)
  // Only letters and digits reach the query: user text can never close the quotes.
  assert.match(driveQuery("o'brien notes')")!, /\(fullText contains 'brien' or fullText contains 'notes'\)$/)
})

// ---------- assistant switch ----------

test('engines: one key per provider; Gemini only through OpenRouter; legacy config still works', () => {
  const both = loadConfig({ MOCK: '0', APP_TOKEN: 't', ANTHROPIC_API_KEY: 'a', OPENROUTER_API_KEY: 'o' })
  assert.equal(both.ai?.engines.claude?.provider, 'anthropic')
  assert.equal(both.ai?.engines.chatgpt?.provider, 'openrouter')
  assert.equal(both.ai?.engines.gemini?.provider, 'openrouter')
  assert.match(both.ai!.engines.gemini!.model, /gemini/)
  assert.equal(both.ai?.defaultEngine, 'claude')

  const onlyOpenAi = loadConfig({ APP_TOKEN: 't', OPENAI_API_KEY: 'k' })
  assert.deepEqual(Object.keys(onlyOpenAi.ai!.engines), ['chatgpt'])

  const legacy = loadConfig({ APP_TOKEN: 't', AI_PROVIDER: 'openrouter', AI_API_KEY: 'k', AI_MODEL: 'x/y' })
  assert.equal(legacy.ai?.defaultEngine, 'openrouter')
  assert.equal(legacy.ai?.engines.openrouter?.model, 'x/y')
  assert.throws(() => loadConfig({ APP_TOKEN: 't', OPENAI_API_KEY: 'k', AI_DEFAULT: 'bard' }))
})

test('free mode: only the free OpenRouter router, never a paid model through OpenRouter', () => {
  const free = loadConfig({ MOCK: '0', APP_TOKEN: 't', OPENROUTER_API_KEY: 'o', AI_FREE: '1' })
  assert.deepEqual(Object.keys(free.ai!.engines), ['openrouter'])
  assert.equal(free.ai!.engines.openrouter!.model, 'openrouter/free')
  assert.equal(free.ai!.defaultEngine, 'openrouter')
  // A paid key of your own still adds its engine.
  const mixed = loadConfig({ APP_TOKEN: 't', OPENROUTER_API_KEY: 'o', ANTHROPIC_API_KEY: 'a', AI_FREE: '1' })
  assert.deepEqual(Object.keys(mixed.ai!.engines).sort(), ['claude', 'openrouter'])
  assert.equal(mixed.ai!.engines.claude!.provider, 'anthropic')
})

test('no AI key at all: the rules write the brief and drafts, and the label says so', async () => {
  const w = makeWorld({ noAi: true })
  const brief = await w.desk.brief()
  assert.ok(brief.lines.length > 0)
  assert.equal(brief.engine, 'rules · no AI key')
})

test('engines: "use Gemini" by voice switches without a confirm; unavailable engines are refused', async () => {
  assert.equal(engineFromText('switch to chat gpt'), 'chatgpt')
  assert.equal(engineFromText('use Gemini please'), 'gemini')
  const w = makeWorld()
  const cfg = loadConfig({ APP_TOKEN: 't', OPENAI_API_KEY: 'k' })
  const engines = createEngines(cfg, w.store)!
  assert.equal((await engines.status()).active, 'chatgpt')
  await assert.rejects(engines.use('gemini'), /no API key/)

  const demo = createEngines(loadConfig({ MOCK: '1' }), w.store)!
  await demo.use('gemini')
  const s = await demo.status()
  assert.equal(s.active, 'gemini')
  assert.ok(
    s.engines.every(e => e.via === 'demo'),
    'demo never pretends to call a real model',
  )
})

test('command parser: engine switch vs. a question that mentions a person', async () => {
  const w = makeWorld()
  const res = await w.desk.command('ask Dana about the embargo date')
  assert.equal(res.kind, 'answer')
})

test('numbered model output is aligned to the emails, even with gaps', () => {
  assert.deepEqual(numberedLines('1. a\n3. c', 3), ['a', '', 'c'])
  assert.deepEqual(numberedLines('x\ny', 2), ['x', 'y'])
})

// ---------- Telegram bot ----------

async function botWorld() {
  const w = makeWorld()
  await pairAndWatch(w)
  const telegram = createSimulatedTelegram(w.now)
  const bot = new Bot({ inbox: w.inbox, desk: w.desk, telegram, now: w.now })
  let uid = 1_000
  const say = async (text: string, from = OWNER) =>
    deliver(
      telegram,
      await bot.handle({
        update_id: uid++,
        message: {
          message_id: uid,
          date: 0,
          chat: { id: from.id, type: 'private', first_name: from.first_name },
          from,
          text,
        },
      }),
    )
  const press = async (data: string, messageId: number, from = OWNER) =>
    deliver(
      telegram,
      await bot.handle({
        update_id: uid++,
        callback_query: {
          id: `q${uid}`,
          from,
          data,
          message: { message_id: messageId, chat: { id: from.id } },
        },
      }),
    )
  return { ...w, telegram, bot, say, press }
}

test('bot: /next, /mail and /ai answer the owner; strangers get nothing', async () => {
  const b = await botWorld()
  await b.say('/next')
  assert.match(b.telegram.outbox.at(-1)!.text, /📅 Design review/)
  await b.say('/mail')
  const mail = b.telegram.outbox.at(-1)!
  assert.match(mail.text, /Gmail · 5 to act on/)
  assert.equal(mail.buttons?.[0][0].data, 'mr:m1')

  const before = b.telegram.outbox.length
  await b.say('/next', { id: 77, first_name: 'Eve' })
  assert.equal(b.telegram.outbox.length, before + 1)
  assert.match(b.telegram.outbox.at(-1)!.text, /private/)
})

test('bot: a typed task becomes a draft with ✅/✖ buttons; ✅ writes it and edits the message', async () => {
  const b = await botWorld()
  await b.say('/task order the badges')
  const draft = b.telegram.outbox.at(-1)!
  assert.match(draft.text, /Nothing is sent until you press ✅/)
  assert.deepEqual(b.notes.added, [])
  const ok = draft.buttons![0][0].data
  assert.match(ok, /^ok:/)

  await b.press(ok, draft.id)
  assert.deepEqual(b.notes.added, ['Order the badges'])
  assert.match(b.telegram.outbox.find(m => m.id === draft.id)!.text, /✅ Saved to Notion/)
  assert.equal(b.receipts.length, 0, 'no duplicate receipt when the confirm came from Telegram')

  await b.press(ok, draft.id) // pressed twice: single use
  assert.deepEqual(b.notes.added, ['Order the badges'])
})

test('bot: a stranger pressing an owner button changes nothing', async () => {
  const b = await botWorld()
  await b.say('add task book the room')
  const draft = b.telegram.outbox.at(-1)!
  await b.press(draft.buttons![0][0].data, draft.id, { id: 77, first_name: 'Eve' })
  assert.deepEqual(b.notes.added, [])
})

test('bot: /ai lists engines and a button switches the assistant', async () => {
  const w = makeWorld()
  await pairAndWatch(w)
  const engines = createEngines(loadConfig({ MOCK: '1' }), w.store)!
  const { Desk } = await import('../src/desk')
  const desk = new Desk({
    store: w.store,
    inbox: w.inbox,
    telegram: w.telegram,
    telegramEnabled: true,
    engines,
    sttEnabled: false,
    demo: true,
    now: w.now,
  })
  const telegram = createSimulatedTelegram(w.now)
  const bot = new Bot({ inbox: w.inbox, desk, telegram, now: w.now })
  const chat = { id: OWNER.id, type: 'private' as const, first_name: 'Maya' }
  await deliver(
    telegram,
    await bot.handle({ update_id: 500, message: { message_id: 5, date: 0, chat, from: OWNER, text: '/ai' } }),
  )
  const picker = telegram.outbox.at(-1)!
  assert.match(picker.text, /Assistant: Claude/)
  const gemini = picker.buttons![0].find(b => b.data === 'ai:gemini')!
  await deliver(
    telegram,
    await bot.handle({
      update_id: 501,
      callback_query: {
        id: 'q',
        from: OWNER,
        data: gemini.data,
        message: { message_id: picker.id, chat: { id: OWNER.id } },
      },
    }),
  )
  assert.match(telegram.outbox.find(m => m.id === picker.id)!.text, /Assistant: Gemini/)
  assert.equal((await engines.status()).active, 'gemini')
})

test('bot: voice notes in watched chats are transcribed for the glasses', async () => {
  const w = makeWorld()
  await pairAndWatch(w)
  const telegram = { ...createSimulatedTelegram(w.now), download: async () => new Uint8Array([1, 2, 3]) }
  const bot = new Bot({
    inbox: w.inbox,
    desk: w.desk,
    telegram,
    transcribe: async () => 'Legal approved the copy',
    now: w.now,
  })
  await bot.handle({
    update_id: 900,
    message: {
      message_id: 50,
      date: Math.floor(w.now() / 1000),
      chat: GROUP,
      from: { id: 9, first_name: 'Dana' },
      voice: { file_id: 'f', duration: 7 },
    },
  })
  const [msg] = await w.inbox.unread()
  assert.equal(msg.text, '🎤 Legal approved the copy')
  assert.equal(msg.transcribed, true)
})

test('triage: named rules rank questions with a deadline first and noise last', async () => {
  const { triage } = await import('../src/domain/triage')
  const w = makeWorld()
  const { emails } = await w.desk.mail()
  assert.deepEqual(
    emails.map(e => `${e.id}:${e.triage?.rule}`),
    [
      'm1:question with a deadline',
      'm2:question with a deadline',
      'm3:question with a deadline',
      'm4:document to sign or pay',
      'm5:automated sender',
    ],
  )
  const base = { id: 'x', threadId: 't', from: 'A', fromEmail: 'a@x.io', at: 0, important: false }
  assert.equal(triage({ ...base, subject: 'Hello', snippet: 'Just sharing the slides.' }).action, 'read')
  assert.equal(
    triage({ ...base, subject: 'Quick one', snippet: 'Do you have the link?' }).rule,
    'direct question',
  )
  assert.equal(triage({ ...base, subject: 'Invoice 42', snippet: 'Can you pay it by Friday?' }).action, 'act')
})
