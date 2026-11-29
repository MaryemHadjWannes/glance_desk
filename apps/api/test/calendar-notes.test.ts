// Calendar questions and views, meeting notes to Telegram, presenter notes, asking a named model.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { AnswerKind } from './types-helper'
import { createEngines } from '../src/ai/engines'
import { answerCalendar, freeSlots, groupByDay, parseDayOffset } from '../src/domain/agenda'
import { parseCommand } from '../src/domain/command'
import { parseDeck } from '../src/domain/deck'
import { Desk } from '../src/desk'
import { loadConfig } from '../src/env'
import { createSimulatedTelegram, deliver } from '../src/telegram/api'
import { Bot } from '../src/telegram/bot'
import { GROUP, OWNER, T0, makeWorld, pairAndWatch } from './helpers'

// T0 is Tuesday 24 Nov 2026, 10:00 UTC. The demo week: Wed is the busiest day,
// every other Friday is free (Fri 27 Nov is one of them).

const answer = async (w: ReturnType<typeof makeWorld>, text: string) => {
  const res = await w.desk.command(text, { tz: 0 })
  assert.equal(res.kind, 'answer', text)
  return (res as AnswerKind).answer
}

test('parser: calendar questions, notes, and one question to a named model', () => {
  assert.deepEqual(parseCommand('Which day is busiest next week?'), {
    type: 'calendar',
    ask: 'busiest',
    when: { kind: 'week', next: true },
  })
  assert.equal((parseCommand('which days are free this month') as { ask: string }).ask, 'free')
  assert.equal((parseCommand('when am I free tomorrow') as { ask: string }).ask, 'slots')
  assert.equal((parseCommand("what's on thursday") as { ask: string }).ask, 'agenda')
  assert.deepEqual(parseCommand('note: Tom owns pricing'), { type: 'note', text: 'Tom owns pricing' })
  assert.deepEqual(parseCommand('send the notes to Northwind'), { type: 'shareNotes', target: 'Northwind' })
  assert.deepEqual(parseCommand('share notes'), { type: 'shareNotes', target: undefined })
  assert.deepEqual(parseCommand('Share the notes with the team.'), { type: 'shareNotes', target: 'the team' })
  assert.deepEqual(parseCommand('send note to the team please'), { type: 'shareNotes', target: 'the team' })
  assert.deepEqual(parseCommand('ask Gemini how to say thank you in Japanese'), {
    type: 'askEngine',
    name: 'Gemini',
    question: 'how to say thank you in Japanese',
  })
  assert.equal(parseCommand('ask gemini').type, 'engine')
  assert.equal(parseCommand('when is the launch date').type, 'ask')
})

test('day words resolve against today (Tuesday)', () => {
  assert.equal(parseDayOffset('tomorrow', 2), 1)
  assert.equal(parseDayOffset('on thursday', 2), 2)
  assert.equal(parseDayOffset('monday', 2), 6)
  assert.equal(parseDayOffset('next thursday', 2), 9)
  assert.equal(parseDayOffset('tuesday', 2), 0)
  assert.equal(parseDayOffset('the launch', 2), undefined)
})

test('busiest day, free day, free slots and agenda are exact', async () => {
  const w = makeWorld()
  const busiest = await answer(w, 'which day is busiest next week')
  assert.equal(busiest.answer, 'Wed 2 Dec: 4 meetings, 3 h 30.')
  assert.equal(busiest.source, 'Calendar')
  assert.equal(busiest.day, '2026-12-02')

  assert.equal((await answer(w, 'which day is free this week')).answer, 'Fri 27 Nov is free.')
  assert.match(
    (await answer(w, 'which days are free next week')).answer,
    /^No free day next week\. Lightest: /,
  )

  const slots = await answer(w, 'when am I free tomorrow')
  assert.match(slots.answer, /^Tomorrow you are free 09:00–09:30, 11:30–15:00, 16:00–16:30\.$/)

  assert.equal(
    (await answer(w, "what's on thursday")).answer,
    'Thu 26 Nov: 09:00 Investor prep · 13:00 Lunch & learn',
  )
})

test('overlapping and overnight meetings contribute their union per day, including DST', () => {
  const rows = [
    {
      id: 'night',
      title: 'Night',
      attendees: [],
      startIso: '2026-03-28T22:00:00Z',
      endIso: '2026-03-29T04:00:00Z',
    },
    {
      id: 'overlap',
      title: 'Overlap',
      attendees: [],
      startIso: '2026-03-29T01:00:00Z',
      endIso: '2026-03-29T03:00:00Z',
    },
  ]
  const days = groupByDay(rows, '2026-03-28', 2, 60, 'Europe/Paris')
  assert.deepEqual(
    days.map(d => d.busyMin),
    [60, 300],
  )
  assert.deepEqual(
    days.map(d => d.meetings.length),
    [1, 2],
  )
})

test('a newly conflicting event invalidates an approved time before a move', async () => {
  const w = makeWorld()
  const r = await w.desk.command('move my next meeting by 30 minutes')
  if (r.kind !== 'draft') throw new Error('expected draft')
  const original = w.calendar.meetings[0]
  const start = original.startIso
  w.calendar.meetings.push({
    ...original,
    id: 'other',
    startIso: original.endIso,
    endIso: new Date(Date.parse(original.endIso) + 600000).toISOString(),
  })
  await assert.rejects(w.desk.confirm(r.draft.id), /conflicts changed/)
  assert.equal(original.startIso, start)
})

test('free slots start from now and skip gaps under 30 minutes', () => {
  const day = groupByDay(
    [
      {
        id: 'a',
        title: 'A',
        startIso: '2026-11-24T10:00:00Z',
        endIso: '2026-11-24T10:50:00Z',
        attendees: [],
      },
      {
        id: 'b',
        title: 'B',
        startIso: '2026-11-24T11:00:00Z',
        endIso: '2026-11-24T17:40:00Z',
        attendees: [],
      },
    ],
    '2026-11-24',
    1,
    0,
  )[0]
  assert.deepEqual(freeSlots(day, 0, T0 - 3_600_000), [
    [Date.parse('2026-11-24T09:00:00Z'), Date.parse('2026-11-24T10:00:00Z')],
  ])
  const empty = answerCalendar('busiest', { kind: 'week', next: false }, [], {
    today: '2026-11-24',
    offset: 0,
    now: T0,
  })
  assert.equal(empty.answer, 'No meetings this week.')
})

test('calendar view: a month of days with meetings and busy minutes', async () => {
  const w = makeWorld()
  const cal = await w.desk.calendar({ tz: 0 })
  assert.equal(cal.today, '2026-11-24')
  assert.equal(cal.days[0].date, '2026-11-01')
  assert.equal(cal.days.length, 42)
  const wed = cal.days.find(d => d.date === '2026-11-25')!
  assert.equal(wed.meetings.length, 4)
  assert.equal(wed.busyMin, 210)
  assert.deepEqual(
    (await w.desk.calendar({ from: '2026-12-01', days: 3, tz: 60 })).days.map(d => d.date),
    ['2026-12-01', '2026-12-02', '2026-12-03'],
  )
})

// ---------- meeting notes ----------

test('notes: dictated lines attach to the meeting; sharing is a draft, YES posts to the group', async () => {
  const w = makeWorld()
  await pairAndWatch(w)
  const first = await w.desk.command('note: Anna wants annual pricing first')
  assert.equal(first.kind, 'done')
  assert.equal((first as { message: string }).message, 'Note 1 · Design review')
  await w.desk.command('note todo: Tom updates the mockups')
  assert.equal((await w.desk.notes()).lines.length, 2)

  const res = await w.desk.command('send the notes to work group')
  assert.equal(res.kind, 'draft')
  const draft = (res as { draft: { id: string; body: string; target: string; kind: string } }).draft
  assert.equal(draft.kind, 'notes')
  assert.equal(draft.target, 'Telegram · Work Group')
  assert.match(draft.body, /^📝 Design review · /)
  assert.match(draft.body, /Next steps:\n• Tom updates the mockups/)
  assert.equal(w.telegram.outbox.length, 0)

  assert.deepEqual(await w.desk.confirm(draft.id), { ok: true, message: 'Notes sent to Work Group' })
  assert.equal(w.telegram.outbox[0].chatId, GROUP.id)
  assert.equal((await w.desk.notes()).lines.length, 0, 'shared notes are cleared')
  assert.equal(w.receipts.length, 1)
})

test('notes: shared to your own bot chat by default, without a duplicate receipt', async () => {
  const w = makeWorld()
  await pairAndWatch(w)
  await w.desk.addNote('Budget approved')
  const draft = await w.desk.notesDraft()
  assert.equal(draft.target, 'Telegram · your bot chat')
  await w.desk.confirm(draft.id)
  assert.equal(w.telegram.outbox[0].chatId, OWNER.id)
  assert.equal(w.receipts.length, 0)
  await assert.rejects(w.desk.notesDraft(), /No notes yet/)
  await w.desk.addNote('x')
  await assert.rejects(w.desk.notesDraft('Atlantis'), /No watched chat matches/)
})

// ---------- presenter notes ----------

test('deck parser: Slide / Diapo / # / --- headers, or paragraphs', () => {
  const a = parseDeck('', 'Q4 review\nSlide 1: Welcome\nHello all\nSlide 2 - Numbers\n+38%\n', 'telegram', T0)
  assert.equal(a.title, 'Q4 review')
  assert.deepEqual(a.slides, [
    { title: 'Welcome', notes: 'Hello all' },
    { title: 'Numbers', notes: '+38%' },
  ])
  const b = parseDeck('Revue', 'Diapo 1 : Bienvenue\nMerci\nDiapo 2\nChiffres', 'telegram', T0)
  assert.deepEqual(
    b.slides.map(s => s.title),
    ['Bienvenue', 'Slide 2'],
  )
  const c = parseDeck('T', '# Intro\nhi\n---\nno title here\n# End\nbye', 'page', T0)
  assert.deepEqual(
    c.slides.map(s => s.title),
    ['Intro', 'Slide 2', 'End'],
  )
  const d = parseDeck(
    'T',
    'Intro\nfirst idea\n\nSecond part is a long paragraph without a short title line',
    'page',
    T0,
  )
  assert.deepEqual(
    d.slides.map(s => s.title),
    ['Intro', 'Slide 2'],
  )
})

async function botWorld() {
  const w = makeWorld()
  await pairAndWatch(w)
  const telegram = {
    ...createSimulatedTelegram(w.now),
    download: async () => new TextEncoder().encode('Slide 1: A\nnotes a\nSlide 2: B\nnotes b'),
  }
  const bot = new Bot({ inbox: w.inbox, desk: w.desk, telegram, now: w.now })
  let uid = 5_000
  const chat = { id: OWNER.id, type: 'private' as const, first_name: 'Maya' }
  const send = async (msg: Record<string, unknown>) =>
    deliver(
      telegram,
      await bot.handle({
        update_id: uid++,
        message: { message_id: uid, date: 0, chat, from: OWNER, ...msg },
      }),
    )
  return { ...w, outbox: () => w.telegram.outbox, telegram, bot, send }
}

test('bot: /presentation saves the deck for the glasses; /slides lists it; a .md file works too', async () => {
  const b = await botWorld()
  await b.send({ text: '/presentation' })
  assert.match(b.telegram.outbox.at(-1)!.text, /Send your speaker notes like this/)
  await b.send({ text: '/presentation Q4 review\nSlide 1: Welcome\nThanks all\nSlide 2: Numbers\n+38%' })
  assert.match(b.telegram.outbox.at(-1)!.text, /🎤 Q4 review · 2 slides saved\n1\. Welcome\n2\. Numbers/)
  assert.equal((await b.desk.deck())?.slides[1].notes, '+38%')

  await b.send({
    document: { file_id: 'f', file_name: 'talk.md', file_size: 100 },
    caption: '/presentation Board talk',
  })
  assert.equal((await b.desk.deck())?.title, 'Board talk')
  await b.send({ text: '/slides' })
  assert.match(b.telegram.outbox.at(-1)!.text, /🎤 Board talk · 2 slides\n/)
  await b.send({
    document: { file_id: 'g', file_name: 'photo.jpg', file_size: 100 },
    caption: '/presentation',
  })
  assert.match(b.telegram.outbox.at(-1)!.text, /\.txt or \.md/)
})

test('bot: a file sent without /presentation is summarised and listed in Files on the glasses', async () => {
  const b = await botWorld()
  const report = [
    '# Q4 pricing review',
    'Revenue grew 38% in Q4, driven by annual plans.',
    'Churn fell to 2.1% after the onboarding redesign shipped in October.',
    'Please decide by Friday whether annual pricing is shown first on the pricing page.',
    'The team also discussed office snacks at length.',
  ].join('\n')
  b.telegram.download = async () => new TextEncoder().encode(report)
  await b.send({ document: { file_id: 'r', file_name: 'q4-review.md', file_size: report.length } })
  const reply = b.telegram.outbox.at(-1)!.text
  assert.match(reply, /📄 q4-review\.md · summary by \w+/)
  assert.match(reply, /38%/)
  assert.match(reply, /decide by Friday/)
  assert.match(reply, /menu → Files/)
  const file = (await b.desk.files()).find(f => f.source === 'telegram')
  assert.ok(file)
  assert.equal(file.name, 'q4-review.md')
  assert.equal(file.opened, false)
  assert.ok(file.summary?.some(l => /38%/.test(l)))

  await b.send({ document: { file_id: 'x', file_name: 'photo.jpg', file_size: 100 } })
  assert.match(b.telegram.outbox.at(-1)!.text, /I can summarise PDF, Word/)
  b.telegram.download = async () => new Uint8Array([0, 1, 2, 3, 4, 5])
  await b.send({ document: { file_id: 'y', file_name: 'scan.pdf', file_size: 6 } })
  assert.match(b.telegram.outbox.at(-1)!.text, /no readable text/)
})

test('files: text comes out of PDF streams (plain and compressed) and Word documents', async () => {
  const { extractText, readable } = await import('../src/domain/extract')
  const content =
    'BT /F1 12 Tf 72 712 Td (Revenue grew 38% in Q4.) Tj T* [(Annual ) -250 (plans first.)] TJ ET'
  const zipped = new Uint8Array(
    await new Response(
      new Blob([content]).stream().pipeThrough(new CompressionStream('deflate')),
    ).arrayBuffer(),
  )
  const enc = (s: string) => new TextEncoder().encode(s)
  const pdf = new Uint8Array([
    ...enc('%PDF-1.4\n1 0 obj\n<< /Length 99 >>\nstream\n' + content + '\nendstream\nendobj\n'),
    ...enc('2 0 obj\n<< /Length 99 /Filter /FlateDecode >>\nstream\n'),
    ...zipped,
    ...enc('\nendstream\nendobj\n%%EOF'),
  ])
  const out = await extractText(pdf, 'report.pdf')
  assert.match(out.text, /Revenue grew 38% in Q4\./)
  assert.match(out.text, /Annual plans first\./)
  assert.equal(out.text.match(/Revenue grew/g)?.length, 2) // once per stream
  assert.equal(readable(out.text), true)

  // Many PDF writers chain filters: [ /ASCII85Decode /FlateDecode ].
  const a85 = (b: Uint8Array) => {
    let out = ''
    for (let i = 0; i < b.length; i += 4) {
      const chunk = [...b.subarray(i, i + 4)]
      const n = chunk.length
      while (chunk.length < 4) chunk.push(0)
      let v = ((chunk[0] << 24) | (chunk[1] << 16) | (chunk[2] << 8) | chunk[3]) >>> 0
      const g: string[] = []
      for (let k = 0; k < 5; k++) {
        g.unshift(String.fromCharCode((v % 85) + 33))
        v = Math.floor(v / 85)
      }
      out += g.slice(0, n + 1).join('')
    }
    return out + '~>'
  }
  const chained = enc(
    `%PDF-1.4\n1 0 obj\n<< /Filter [ /ASCII85Decode /FlateDecode ] /Length 9 >>\nstream\n${a85(zipped)}\nendstream\nendobj\n`,
  )
  assert.match((await extractText(chained, 'board.pdf')).text, /Revenue grew 38% in Q4\./)

  // A .docx is a zip with word/document.xml inside.
  const xml =
    '<w:document><w:body><w:p><w:r><w:t>Launch moves to</w:t></w:r><w:r><w:t xml:space="preserve"> 3 March.</w:t></w:r></w:p><w:p><w:r><w:t>Anna &amp; Tom own it.</w:t></w:r></w:p></w:body></w:document>'
  const docx = await zip('word/document.xml', enc(xml))
  const word = await extractText(docx, 'plan.docx')
  assert.equal(word.text, 'Launch moves to 3 March.\nAnna & Tom own it.')
})

/** A one-file zip (deflate), enough for the extractor's reader. */
async function zip(name: string, data: Uint8Array): Promise<Uint8Array> {
  const packed = new Uint8Array(
    await new Response(
      new Blob([new Uint8Array(data)]).stream().pipeThrough(new CompressionStream('deflate-raw')),
    ).arrayBuffer(),
  )
  const n = new TextEncoder().encode(name)
  const local = new Uint8Array(30 + n.length)
  const lv = new DataView(local.buffer)
  lv.setUint32(0, 0x04034b50, true)
  lv.setUint16(8, 8, true)
  lv.setUint32(18, packed.length, true)
  lv.setUint32(22, data.length, true)
  lv.setUint16(26, n.length, true)
  local.set(n, 30)
  const central = new Uint8Array(46 + n.length)
  const cv = new DataView(central.buffer)
  cv.setUint32(0, 0x02014b50, true)
  cv.setUint16(10, 8, true)
  cv.setUint32(20, packed.length, true)
  cv.setUint32(24, data.length, true)
  cv.setUint16(28, n.length, true)
  cv.setUint32(42, 0, true)
  central.set(n, 46)
  const end = new Uint8Array(22)
  const ev = new DataView(end.buffer)
  ev.setUint32(0, 0x06054b50, true)
  ev.setUint16(8, 1, true)
  ev.setUint16(10, 1, true)
  ev.setUint32(12, central.length, true)
  ev.setUint32(16, local.length + packed.length, true)
  return new Uint8Array([...local, ...packed, ...central, ...end])
}

test('bot: /notes lists the notes with share buttons; a button drafts, ✅ sends to the group', async () => {
  const b = await botWorld()
  await b.send({ text: 'note: Legal copy approved' })
  assert.match(b.telegram.outbox.at(-1)!.text, /✓ Note 1 · Design review/)
  await b.send({ text: '/notes' })
  const list = b.telegram.outbox.at(-1)!
  const toGroup = list.buttons!.flat().find(x => x.data === `ns:${GROUP.id}`)!
  await deliver(
    b.telegram,
    await b.bot.handle({
      update_id: 9_000,
      callback_query: {
        id: 'q',
        from: OWNER,
        data: toGroup.data,
        message: { message_id: list.id, chat: { id: OWNER.id } },
      },
    }),
  )
  const draft = b.telegram.outbox.at(-1)!
  assert.match(draft.text, /→ Telegram · Work Group/)
  await deliver(
    b.telegram,
    await b.bot.handle({
      update_id: 9_001,
      callback_query: {
        id: 'q2',
        from: OWNER,
        data: draft.buttons![0][0].data,
        message: { message_id: draft.id, chat: { id: OWNER.id } },
      },
    }),
  )
  assert.match(b.telegram.outbox.at(-1)!.text, /✅ Notes sent to Work Group/)
  // The desk sends with the world's Telegram client.
  assert.ok(b.outbox().some(m => m.chatId === GROUP.id && /Legal copy approved/.test(m.text)))
})

// ---------- asking the models ----------

test('ask: notes first with the source; otherwise a general answer, labelled as such', async () => {
  const w = makeWorld()
  const notes = await answer(w, 'when is the launch date')
  assert.equal(notes.general, undefined)
  assert.match(notes.source!, /^Notion · /)
  const general = await answer(w, 'how do I say thank you in Japanese')
  assert.equal(general.general, true)
  assert.match(general.answer, /Arigatō/)
  const none = await answer(w, 'what is the torque for the wheel nuts')
  assert.equal(none.found, false)
})

test('ask a named model without switching: "ask Gemini …"', async () => {
  const w = makeWorld()
  const engines = createEngines(loadConfig({ MOCK: '1' }), w.store)!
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
  const res = await desk.command('ask Gemini how to say thank you in French')
  assert.equal(res.kind, 'answer')
  const a = (res as AnswerKind).answer
  assert.equal(a.engine, 'Gemini · offline demo') // an instant offline answer shows no time
  assert.equal(a.source, 'Gemini · general knowledge')
  assert.equal((await engines.status()).active, 'claude', 'the chosen assistant did not change')
})

test('provenance: the label names the model and its time; a failing model falls back to rules', async () => {
  const { track } = await import('../src/ai/provenance')
  const { createHeuristicAssistant } = await import('../src/ai/heuristic')
  const rules = createHeuristicAssistant()
  let t = 0
  const ok = track(rules, rules, 'Claude', 'claude-haiku-4-5', () => (t += 800))
  await ok.assistant.digest([])
  assert.equal(ok.via(), 'Claude · claude-haiku-4-5 · 0.8s')

  const broken = { ...rules, brief: async () => Promise.reject(new Error('Claude error (401): invalid key')) }
  const tr = track(broken, rules, 'Claude', 'claude-haiku-4-5')
  const lines = await tr.assistant.brief({
    meeting: {
      id: 'm',
      title: 'Sync',
      startIso: '2026-11-24T10:00:00Z',
      endIso: '2026-11-24T11:00:00Z',
      attendees: [],
      description: 'Decide pricing.',
    },
    pages: [],
    messages: [],
  })
  assert.ok(lines.length > 0, 'a brief always renders')
  assert.equal(tr.via(), 'rules · Claude: HTTP 401')
})

test('deck: a plain list without headers gives one slide per line', () => {
  const deck = parseDeck(
    'Q4 board update',
    'Revenue up 38% to 412k EUR\nAnnual plans now 61% of sign-ups\n- Decision: annual pricing first, 20% off\n4. Q1: two support hires, partner programme',
    'telegram',
    0,
  )
  assert.deepEqual(
    deck.slides.map(s => s.title),
    [
      'Revenue up 38% to 412k EUR',
      'Annual plans now 61% of sign-ups',
      'Decision: annual pricing first, 20% off',
      'Q1: two support hires, partner programme',
    ],
  )
})
