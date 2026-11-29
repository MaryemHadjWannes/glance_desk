// Every screen must obey the G2 container rules, with realistic worst-case text.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  answerLayout,
  briefLayout,
  center,
  confirmLayout,
  reviewPages,
  calendarLayout,
  deckStartLayout,
  digestLayout,
  emailLayout,
  notesLayout,
  paginate,
  presentEndLayout,
  presentLayout,
  emptyInboxLayout,
  listeningLayout,
  loadingLayout,
  meetingLayout,
  messageLayout,
  closingLayout,
  resultLayout,
  thinkingLayout,
} from '../src/core/screens'
import { CANVAS, imageKey, structureOf, validate } from '../src/display/layout'
import { DECK, T0, calendarFixture, draft, email, meeting, msg } from './fake-api'

const long = 'x'.repeat(900)
const longMeeting = { ...meeting, title: long, location: long, attendees: [long, long] }

const all = {
  loading: loadingLayout(),
  meeting: meetingLayout({ meeting, now: T0, unread: 3, position: '1/5', calendarConnected: true }),
  meetingLong: meetingLayout({
    meeting: longMeeting,
    now: T0,
    unread: 99,
    position: '1/105',
    calendarConnected: true,
  }),
  meetingLater: meetingLayout({
    meeting,
    now: T0 - 5 * 3_600_000,
    unread: 0,
    position: '1/2',
    calendarConnected: true,
  }),
  meetingNone: meetingLayout({ now: T0, unread: 0, position: '1/2', calendarConnected: false }),
  meetingFull: meetingLayout({
    meeting,
    now: T0,
    unread: 99,
    mail: 42,
    notes: 12,
    engine: 'OpenRouter',
    position: '1/105',
    calendarConnected: true,
  }),
  calAgenda: calendarLayout('agenda', calendarFixture(), '2026-11-25'),
  calEmpty: calendarLayout('agenda', undefined, '2026-11-25'),
  calWeek: calendarLayout('week', calendarFixture(), '2026-11-25'),
  calMonths: calendarLayout('months', calendarFixture(), '2026-12-31'),
  calCard: calendarLayout('agenda', calendarFixture(), '2026-11-24', '2/9'),
  notesEmpty: notesLayout({ meetingId: 'm', title: long, lines: [] }),
  notes: notesLayout({
    meetingId: 'm',
    title: long,
    lines: Array.from({ length: 9 }, () => ({ at: T0, text: long })),
  }),
  slides: deckStartLayout({
    ...DECK,
    title: long,
    slides: Array.from({ length: 9 }, () => ({ title: long, notes: long })),
  }),
  present: presentLayout(
    { ...DECK, slides: [{ title: long, notes: `${long} ${long} ${long}` }] },
    0,
    0,
    3_600_000,
  ),
  presentEnd: presentEndLayout(DECK, 125_000),
  slidesNone: presentEndLayout(undefined, 0),
  answerGeneral: answerLayout({ found: true, general: true, answer: long, source: 'x', engine: 'Gemini' }),
  answerCalendar: answerLayout({ found: true, answer: long, source: 'Calendar', day: '2026-12-02' }),
  briefWait: briefLayout(meeting, undefined),
  brief: briefLayout(longMeeting, {
    meetingId: 'm',
    lines: [long, long, long],
    sources: ['Calendar', 'Notion', 'Telegram'],
  }),
  message: messageLayout(msg('-1:1', { text: long, from: long }), '2/9', T0, 9),
  channel: messageLayout(msg('-1:1', { chatKind: 'channel' }), '2/9', T0, 1),
  file: messageLayout(
    msg('0:1', {
      chatKind: 'channel',
      file: true,
      chatTitle: `FILE · ${long}`,
      text: [long, long, long, long].map(l => `• ${l}`).join('\n'),
    }),
    '2/9',
    T0,
    1,
  ),
  empty: emptyInboxLayout('2/2'),
  email: emailLayout(email('e1', { subject: long, from: long, gist: long }), '3/9', T0, 9),
  emailNoGist: emailLayout(email('e2', { gist: undefined }), '3/9', T0, 1),
  digestWait: digestLayout(undefined, '3/3'),
  digestEmpty: digestLayout({ lines: [], sources: ['Telegram'], count: 0 }, '3/3'),
  digest: digestLayout({ lines: [long, long, long, long], sources: ['Telegram'], count: 40 }, '3/3'),
  listeningReply: listeningLayout('Say: "yes, 3pm works"  ·  or just tap', 3),
  thinking: thinkingLayout(long, 'Drafting reply to Anna'),
  confirmYes: confirmLayout(draft({ body: long, title: long }), true, 15),
  confirmNo: confirmLayout(draft(), false, 3),
  found: answerLayout({ found: true, answer: long, source: long }),
  notFound: answerLayout({ found: false, answer: '' }),
  requirement: answerLayout(
    { found: true, answer: long, checklist: ['Target: retain approved wording', long], source: long },
    1,
  ),
  noRequirement: answerLayout({ found: false, answer: '', checklist: [], source: long }),
  ok: resultLayout(true, long),
  fail: resultLayout(false, 'Telegram did not accept the message'),
  closing: closingLayout(),
}

for (const [name, layout] of Object.entries(all)) {
  test(`layout ${name} obeys the G2 limits`, () => {
    assert.deepEqual(validate(layout), [])
    for (const b of layout.boxes) assert.ok(b.x + b.w <= CANVAS.width && b.y + b.h <= CANVAS.height)
  })
}

test('menu is offered on the carousel screens and sent with every rebuild', () => {
  for (const l of [all.meeting, all.message, all.email, all.digest, all.brief])
    assert.equal(l.menu.length, 10)
  for (const l of [all.confirmYes, all.thinking, all.listeningReply]) assert.equal(l.menu.length, 0)
})

test('confirm: only the selected button is bright; text-only changes keep the page structure', () => {
  const reviewed = confirmLayout(draft(), true, 15)
  const yes = reviewed.boxes.find(b => b.kind === 'text' && b.name === 'yes')
  const no = reviewed.boxes.find(b => b.kind === 'text' && b.name === 'no')
  assert.equal(yes?.kind === 'text' && yes.color, 4)
  assert.equal(no?.kind === 'text' && no.color, 1)
  // Toggling YES/NO changes borders, so it rebuilds; changing only the countdown does not.
  assert.notEqual(
    structureOf(confirmLayout(draft(), true, 15)),
    structureOf(confirmLayout(draft(), false, 15)),
  )
  assert.equal(structureOf(confirmLayout(draft(), true, 15)), structureOf(confirmLayout(draft(), true, 14)))
})

test('long review preserves every recipient, blank line and Unicode character', () => {
  const d = draft({
    title: 'Approval',
    target: 'alice@example.test, '.repeat(12) + 'last@example.test',
    body: 'First\n\n' + '📄 detail '.repeat(80) + 'END',
  })
  const pages = reviewPages(d)
  assert.equal(pages.join(''), [d.title, '→ ' + d.target, d.body].join('\n'))
  for (let i = 0; i < pages.length; i++) {
    const layout = confirmLayout(d, true, 60, i, pages)
    assert.deepEqual(validate(layout), [])
    assert.equal(
      layout.boxes.some(b => b.name === 'yes'),
      i === pages.length - 1,
    )
  }
})

test('image identity is stable for equal specs', () => {
  assert.equal(imageKey({ type: 'wave', seed: 1 }), imageKey({ type: 'wave', seed: 1 }))
  assert.notEqual(imageKey({ type: 'wave', seed: 1 }), imageKey({ type: 'wave', seed: 2 }))
})

test('center never goes negative', () => {
  assert.equal(center('x'.repeat(200)), 'x'.repeat(200))
})

test('speaker notes are word-wrapped into pages of 7 lines', () => {
  const pages = paginate(Array.from({ length: 20 }, (_, i) => `line ${i}`).join('\n'))
  assert.equal(pages.length, 3)
  assert.equal(pages[0].split('\n').length, 7)
  assert.ok(paginate('word '.repeat(200)).every(p => p.split('\n').every(l => l.length <= 56)))
  assert.deepEqual(paginate(''), [''])
})

test('the writer fits one line; months move by a month', async () => {
  const { shortEngine, stepDate } = await import('../src/core/screens')
  assert.equal(shortEngine('Claude · claude-haiku-4-5 · 0.8s'), 'Claude 0.8s')
  assert.equal(shortEngine('rules · Claude: HTTP 429'), 'rules (Claude failed)')
  assert.equal(shortEngine('rules · no AI key'), 'rules')
  assert.equal(stepDate('months', '2026-01-31', 1), '2026-02-28')
  assert.equal(stepDate('week', '2026-12-04', -1), '2026-11-27')
  assert.equal(stepDate('agenda', '2026-12-31', 1), '2027-01-01')
})
