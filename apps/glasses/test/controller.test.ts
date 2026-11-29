import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Controller, COMMAND_TIMEOUT_MS, REPLY_TIMEOUT_MS } from '../src/core/controller'
import { MENU, MenuAction } from '../src/core/screens'
import { validate, type Layout } from '../src/display/layout'
import { T0, draft, email, fakeApi, home, msg } from './fake-api'

const name = (c: Controller): string => c.screen.name
const flush = () => new Promise<void>(r => setImmediate(r))

function setup(opts: Parameters<typeof fakeApi>) {
  const clock = { t: T0 }
  const f = fakeApi(...opts)
  const layouts: Layout[] = []
  const mic: boolean[] = []
  const c = new Controller({
    api: f.api,
    render: l => layouts.push(l),
    mic: on => mic.push(on),
    now: () => clock.t,
  })
  const text = () =>
    c
      .layout()
      .boxes.flatMap(b => (b.kind === 'text' ? [b.content] : []))
      .join('\n')
  return { c, f, clock, layouts, mic, text }
}

const TWO = [
  msg('-100:1', { text: 'Can we move the review to 3pm?' }),
  msg('-100:2', { text: 'Also, lunch?' }),
]

test('first screen is readable before any data arrives, never black', () => {
  const { c, text } = setup([])
  assert.match(text(), /Connecting/)
  assert.deepEqual(validate(c.layout()), [])
})

test('home shows the meeting card with minutes to go, and every screen is a valid G2 layout', async () => {
  const { c, text } = setup([{}, TWO])
  await c.refresh()
  const l = c.layout()
  assert.equal(l.name, 'meeting')
  assert.match(text(), /Design review/)
  const strip = l.boxes.find(b => b.name === 'strip')
  assert.deepEqual(strip?.kind === 'image' && strip.spec, {
    type: 'strip',
    items: [{ icon: 'chat', text: '2' }, { text: '1/5' }],
  })
  const hero = l.boxes.find(b => b.name === 'hero')
  assert.deepEqual(hero?.kind === 'image' && hero.spec, {
    type: 'ring',
    value: '14',
    label: 'MIN TO GO',
    fraction: 14 / 60,
  })
  assert.match(
    text(),
    new RegExp(
      `at ${new Date(T0 + 14 * 60_000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })}`,
    ),
  )
  assert.deepEqual(validate(l), [])
})

test('a meeting in progress shows NOW; no meeting and a broken calendar are readable', async () => {
  const a = setup([
    {
      home: async () =>
        home({
          meeting: {
            ...(await Promise.resolve(home().meeting!)),
            startIso: new Date(T0 - 60_000).toISOString(),
          },
        }),
    },
  ])
  await a.c.refresh()
  const hero = a.c.layout().boxes.find(b => b.name === 'hero')
  assert.equal(hero?.kind === 'image' && hero.spec.type === 'ring' && hero.spec.value, 'NOW')

  const b = setup([{ home: async () => home({ meeting: undefined }) }])
  await b.c.refresh()
  assert.match(b.text(), /No more meetings today/)

  const broken = setup([
    { home: async () => home({ meeting: undefined, problems: ['calendar: Google sign-in failed'] }) },
  ])
  await broken.c.refresh()
  assert.match(broken.text(), /Google sign-in failed/)

  const offline = setup([
    {
      home: async () => {
        throw new Error('No connection')
      },
    },
  ])
  await offline.c.refresh()
  assert.match(offline.text(), /Can't reach the server · No connection/)
  assert.deepEqual(validate(offline.c.layout()), [])
})

test('tap on the meeting opens the brief, cached for the same meeting', async () => {
  const { c, f, text } = setup([{}, TWO])
  await c.refresh()
  c.onTap()
  assert.equal(name(c), 'brief')
  await flush()
  assert.match(text(), /Decide pricing layout/)
  assert.match(text(), /built from Calendar, Notion/)
  c.onTap() // back
  c.onTap() // again: no second AI call
  assert.equal(f.count('brief'), 1)
})

test('brief failure is shown, not a black screen', async () => {
  const { c, text } = setup([
    {
      brief: async () => {
        throw new Error('AI is not connected')
      },
    },
    TWO,
  ])
  await c.refresh()
  c.onTap()
  await flush()
  assert.match(text(), /AI is not connected/)
})

test('swipe walks meeting → calendar → messages → digest and wraps; leaving a message marks it read', async () => {
  const { c, f, text } = setup([{}, TWO])
  await c.refresh()
  c.onSwipe(1)
  assert.equal(c.layout().name, 'calendar-card')
  c.onSwipe(1)
  assert.match(text(), /Can we move the review to 3pm/)
  assert.match(text(), /3\/5/)
  c.onSwipe(1) // done with message 1: read, next card is message 2
  assert.deepEqual(f.calls.find(x => x.name === 'markRead')?.args, [['-100:1']])
  assert.match(text(), /Also, lunch/)
  c.onSwipe(1)
  assert.equal(name(c), 'carousel')
  assert.equal(c.layout().name, 'digest-wait')
  await flush()
  assert.equal(c.layout().name, 'digest')
  c.onSwipe(1) // wraps to the meeting
  assert.equal(c.layout().name, 'meeting')
  c.onSwipe(-1)
  assert.equal(c.layout().name, 'digest')
})

test('a poll does not resurrect a message already swiped past', async () => {
  const { c } = setup([{}, TWO])
  await c.refresh()
  c.onSwipe(1) // calendar card
  c.onSwipe(1)
  c.onSwipe(1)
  await c.refresh() // server still lists both until markRead lands
  assert.deepEqual(
    c.messages.map(m => m.id),
    ['-100:2'],
  )
})

test('tap on a message: AI draft, confirm card with YES preselected, send, message leaves the list', async () => {
  const { c, f, text } = setup([{}, TWO])
  await c.refresh()
  c.onSwipe(1) // calendar card
  c.onSwipe(1)
  c.onTap()
  assert.equal(name(c), 'thinking')
  assert.match(text(), /Drafting reply to Anna Roy/)
  await flush()
  assert.equal(name(c), 'confirm')
  assert.match(text(), /Yes, 3pm works/)
  assert.match(text(), /→ Telegram/)
  assert.deepEqual(validate(c.layout()), [])
  assert.deepEqual(f.calls.find(x => x.name === 'replyDraft')?.args, ['-100:1', undefined])
  assert.equal(f.count('confirm'), 0) // nothing sent yet

  c.onTap() // YES
  await flush()
  assert.equal(f.count('confirm'), 1)
  assert.equal(name(c), 'result')
  assert.match(text(), /Saved to Notion/)
  assert.deepEqual(
    c.messages.map(m => m.id),
    ['-100:2'],
  )
})

test('hold on a message dictates the instruction for the reply', async () => {
  const { c, f, mic } = setup([{ stt: async () => ({ text: 'yes, 3pm works' }) }, TWO])
  await c.refresh()
  c.onSwipe(1) // calendar card
  c.onSwipe(1)
  c.onLongPress()
  assert.equal(name(c), 'listening')
  assert.deepEqual(mic, [true])
  c.onPcm(new Uint8Array(3_200))
  c.onLongPressRelease()
  assert.deepEqual(mic, [true, false])
  await flush()
  await flush()
  assert.deepEqual(f.calls.find(x => x.name === 'replyDraft')?.args, ['-100:1', 'yes, 3pm works'])
  assert.equal(name(c), 'confirm')
})

test('hold on the meeting card is a general command: task draft → confirm', async () => {
  const { c, f } = setup([{}, TWO])
  await c.refresh()
  c.onLongPress()
  c.onPcm(new Uint8Array(3_200))
  await c.stopListening()
  assert.deepEqual(f.calls.find(x => x.name === 'command')?.args, ['add task order badges'])
  assert.equal(name(c), 'confirm')
  c.onTap()
  await flush()
  assert.equal(f.count('confirm'), 1)
})

test('questions show the answer with its source; not found says so', async () => {
  const found = setup([
    {
      command: async () => ({
        kind: 'answer' as const,
        heard: 'q',
        answer: { found: true, answer: 'December 12', source: 'Q4 roadmap' },
      }),
    },
  ])
  await found.c.refresh()
  await found.c.handleSpeech('when is the launch')
  assert.match(found.text(), /December 12/)
  assert.match(found.text(), /from: Q4 roadmap/)
  assert.deepEqual(validate(found.c.layout()), [])

  const none = setup([
    { command: async () => ({ kind: 'answer' as const, heard: 'q', answer: { found: false, answer: '' } }) },
  ])
  await none.c.refresh()
  await none.c.handleSpeech('torque?')
  assert.match(none.text(), /Not in your notes/)
  assert.match(none.text(), /Nothing was guessed/)
})

test('NO, double-tap and timeout cancel the draft and send nothing', async () => {
  for (const how of ['no', 'doubleTap', 'timeout'] as const) {
    const { c, f, clock, text } = setup([{}, TWO])
    await c.refresh()
    await c.handleSpeech('add task x')
    assert.equal(name(c), 'confirm', how)
    if (how === 'no') {
      c.onSwipe(1)
      c.onTap()
      assert.match(text(), /Cancelled/)
    } else if (how === 'doubleTap') {
      assert.equal(c.onDoubleTap(), 'back')
      assert.equal(name(c), 'carousel')
    } else {
      clock.t += COMMAND_TIMEOUT_MS + 1
      c.tick()
      assert.match(text(), /Timed out/)
    }
    assert.equal(f.count('confirm'), 0, how)
    assert.equal(f.count('cancel'), 1, how)
  }
})

test('reply drafts get a longer timeout than commands', async () => {
  const { c, clock } = setup([{}, TWO])
  await c.refresh()
  c.onSwipe(1) // calendar card
  c.onSwipe(1)
  c.onTap()
  await flush()
  clock.t += COMMAND_TIMEOUT_MS + 1_000
  c.tick()
  assert.equal(name(c), 'confirm')
  clock.t += REPLY_TIMEOUT_MS
  c.tick()
  assert.equal(name(c), 'result')
})

test('channels are read-only: tap says so and hold does not target the post', async () => {
  const post = msg('-200:5', {
    chatKind: 'channel',
    chatTitle: 'Crypto Alpha',
    from: undefined,
    text: 'ETH ETF inflow record',
  })
  const { c, f, text } = setup([{}, [post]])
  await c.refresh()
  c.onSwipe(1) // calendar card
  c.onSwipe(1)
  assert.match(text(), /read-only/)
  c.onTap()
  assert.match(text(), /Channels are read-only/)
  c.onTap()
  c.onSwipe(1)
  c.onLongPress()
  assert.equal(name(c), 'listening')
  assert.equal((c.screen as { reply?: unknown }).reply, undefined)
  assert.equal(f.count('replyDraft'), 0)
})

test('empty inbox and empty digest are readable', async () => {
  const { c, text } = setup([{}, []])
  await c.refresh()
  c.onSwipe(1) // calendar card
  c.onSwipe(1)
  assert.equal(c.layout().name, 'digest-wait')
  await flush()
  assert.match(text(), /Nothing new to summarise|Work Group/)
  assert.deepEqual(validate(c.layout()), [])
})

test('nothing heard, voice errors and server errors end on a clear result screen', async () => {
  const silent = setup([{ stt: async () => ({ text: '' }) }])
  await silent.c.refresh()
  silent.c.onLongPress()
  await silent.c.stopListening()
  assert.match(silent.text(), /Didn't hear anything/)

  const broken = setup([
    {
      command: async () => {
        throw new Error('Notion is not connected')
      },
    },
  ])
  await broken.c.refresh()
  await broken.c.handleSpeech('add task x')
  assert.match(broken.text(), /Notion is not connected/)
  assert.equal(name(broken.c), 'result')
})

test('listening stops by itself and releases the mic', async () => {
  const { c, clock, mic } = setup([{}, TWO])
  await c.refresh()
  c.onLongPress()
  clock.t += 16_000
  c.tick()
  await flush()
  assert.deepEqual(mic, [true, false])
  assert.notEqual(name(c), 'listening')
})

test('exit rules: on the root card double-tap asks first; a second one closes; tap stays', async () => {
  const { c, text } = setup([{}, TWO])
  await c.refresh()
  assert.equal(c.onDoubleTap(), 'back')
  assert.equal(name(c), 'closing')
  assert.match(text(), /Close Glance Desk\?/)
  assert.deepEqual(validate(c.layout()), [])
  c.onTap()
  assert.equal(name(c), 'carousel')
  c.onDoubleTap()
  assert.equal(c.onDoubleTap(), 'exit')
  c.onTap()
  c.onSwipe(1)
  assert.equal(c.onDoubleTap(), 'back')
  assert.equal(c.index, 0)
  c.onTap()
  assert.equal(name(c), 'brief')
  assert.equal(c.onDoubleTap(), 'back')
  assert.equal(name(c), 'carousel')
})

test('opening the OS menu right after a hold cancels the listening', async () => {
  const { c, clock, mic } = setup([{}, TWO])
  await c.refresh()
  c.onLongPress()
  clock.t += 300
  c.onMenuOpen()
  assert.equal(name(c), 'carousel')
  assert.deepEqual(mic, [true, false])
})

test('a stale AI result after the user backed out is dropped', async () => {
  let release!: () => void
  const gate = new Promise<void>(r => (release = r))
  const { c, text } = setup([
    {
      replyDraft: async () => {
        await gate
        return { draft: draft({ kind: 'reply', body: 'late' }) }
      },
    },
    TWO,
  ])
  await c.refresh()
  c.onSwipe(1)
  c.onTap()
  assert.equal(c.onDoubleTap(), 'back')
  release()
  await flush()
  assert.equal(name(c), 'carousel')
  assert.doesNotMatch(text(), /late/)
})

test('menu actions', async () => {
  const { c } = setup([{}, TWO])
  await c.refresh()
  c.onMenu(MenuAction.Chats)
  assert.equal(c.index, 2)
  c.onMenu(MenuAction.Digest)
  assert.equal(c.index, 4)
  await flush()
  c.onMenu(MenuAction.Brief)
  assert.equal(name(c), 'brief')
  c.onMenu(MenuAction.Cancel)
  assert.equal(name(c), 'carousel')
})

test('files: list → tap opens the summary → dbl goes back', async () => {
  const { c, f: api } = setup([{}, TWO])
  await c.refresh()
  c.onMenu(MenuAction.Files)
  await flush()
  assert.equal(name(c), 'files')
  assert.match(JSON.stringify(c.layout()), /Q4 notes\.pdf/)
  c.onTap()
  await flush()
  assert.equal(name(c), 'file')
  assert.match(JSON.stringify(c.layout()), /Revenue up 12%/)
  assert.equal(api.count('openFile'), 1)
  c.onDoubleTap()
  await flush()
  assert.equal(name(c), 'files')
})

test('tasks: tap ticks the selected task', async () => {
  const { c, f: api } = setup([{}, TWO])
  await c.refresh()
  c.onMenu(MenuAction.Tasks)
  await flush()
  assert.equal(name(c), 'tasks')
  c.onTap()
  await flush()
  assert.equal(api.count('setTask'), 1)
  assert.match(JSON.stringify(c.layout()), /☑ Send the pricing mockups/)
})

// ---------- Gmail ----------

const MAILS = [email('e1'), email('e2', { from: 'Dana Lee', subject: 'Launch checklist', important: false })]

test('carousel: meeting → messages → emails → digest; the meeting card counts both', async () => {
  const { c, text } = setup([{}, TWO, MAILS])
  await c.refresh()
  const strip = c.layout().boxes.find(b => b.name === 'strip')
  assert.deepEqual(
    strip?.kind === 'image' && strip.spec.type === 'strip' && strip.spec.items.map(i => i.icon),
    ['mail', 'chat', undefined],
  )
  c.onSwipe(1)
  c.onSwipe(1)
  assert.equal(c.layout().name, 'message')
  c.onSwipe(1)
  c.onSwipe(1)
  assert.equal(c.layout().name, 'email')
  assert.match(text(), /★ Sam Ortiz/)
  assert.match(text(), /→ Wants the retention chart/)
  assert.deepEqual(validate(c.layout()), [])
})

test('tap on an email: AI draft with its engine, YES sends, email leaves the list', async () => {
  const { c, f, text } = setup([{}, [], MAILS])
  await c.refresh()
  c.onMenu(MenuAction.Mail)
  c.onTap()
  await flush()
  assert.equal(name(c), 'confirm')
  assert.match(text(), /by Claude/)
  assert.match(text(), /Gmail → sam@x.example/)
  while (text().includes('Tap for next page')) {
    assert.equal(f.count('confirm'), 0)
    c.onTap()
  }
  c.onTap()
  await flush()
  assert.equal(f.count('confirm'), 1)
  assert.deepEqual(
    c.emails.map(e => e.id),
    ['e2'],
  )
})

test('hold on an email dictates the reply, or "archive"', async () => {
  const kinds: unknown[] = []
  const { c, f } = setup([
    {
      stt: async (_pcm, kind) => {
        kinds.push(kind)
        return { text: 'archive' }
      },
    },
    [],
    MAILS,
  ])
  await c.refresh()
  c.onMenu(MenuAction.Mail)
  c.onLongPress()
  c.onPcm(new Uint8Array(4000))
  await c.stopListening()
  await flush()
  const call = f.calls.find(x => x.name === 'emailDraft')!
  assert.deepEqual(call.args, ['e1', 'archive'])
  assert.deepEqual(kinds, ['email'])
})

test('swiping past an email hides it on the glasses only', async () => {
  const { c, f } = setup([{}, [], MAILS])
  await c.refresh()
  c.onMenu(MenuAction.Mail)
  c.onSwipe(1)
  assert.deepEqual(f.calls.find(x => x.name === 'markMailSeen')!.args, [['e1']])
  assert.equal(c.emails.length, 1)
})

test('"use Gemini" is done at once, with a result screen and no confirm', async () => {
  const { c, f, text } = setup([
    { command: async () => ({ kind: 'done', heard: 'use gemini', message: 'Assistant: Gemini' }) },
  ])
  await c.refresh()
  await c.handleSpeech('use gemini')
  assert.equal(name(c), 'result')
  assert.match(text(), /Assistant: Gemini/)
  assert.equal(f.count('confirm'), 0)
})

// ---------- calendar ----------

test('calendar card shows the month and today; tap opens the views, swipe moves the day', async () => {
  const { c, text } = setup([{}, []])
  await c.refresh()
  c.onSwipe(1)
  const card = c.layout()
  assert.equal(card.name, 'calendar-card')
  const month = card.boxes.find(b => b.name === 'month')
  assert.ok(month?.kind === 'image' && month.spec.type === 'month' && month.spec.today === '2026-11-24')
  assert.match(text(), /CALENDAR · TUE 24 NOV/)
  assert.deepEqual(validate(card), [])

  c.onTap()
  await flush()
  assert.equal(c.layout().name, 'calendar-agenda')
  c.onSwipe(1)
  assert.match(text(), /WED 25 NOV/)
  assert.match(text(), /09:00 {2}Stand-up/)
  assert.match(text(), /3 meetings · 3 h/)
  c.onTap()
  assert.equal(c.layout().name, 'calendar-week')
  assert.match(text(), /Busiest: WED 25 NOV/)
  assert.deepEqual(validate(c.layout()), [])
  c.onSwipe(1)
  assert.match(text(), /WEEK · 30 NOV – 6 DEC/)
  c.onTap()
  assert.equal(c.layout().name, 'calendar-months')
  assert.equal(c.layout().boxes.filter(b => b.kind === 'image' && b.spec.type === 'month').length, 2)
  assert.deepEqual(validate(c.layout()), [])
  assert.equal(c.onDoubleTap(), 'back')
  assert.equal(c.index, 1, 'back to the calendar card')
})

test('a calendar answer opens that day in the calendar with one tap', async () => {
  const { c, text } = setup([
    {
      command: async () => ({
        kind: 'answer' as const,
        heard: 'q',
        answer: {
          found: true,
          answer: 'Wed 2 Dec: 4 meetings, 3 h 30.',
          source: 'Calendar',
          day: '2026-12-02',
        },
      }),
    },
  ])
  await c.refresh()
  await c.handleSpeech('which day is busiest next week')
  assert.match(text(), /tap: open in calendar/)
  c.onTap()
  await flush()
  assert.match(text(), /DAY · WED 2 DEC/)
})

test('general answers are labelled as not from your notes', async () => {
  const { c, text } = setup([
    {
      command: async () => ({
        kind: 'answer' as const,
        heard: 'q',
        answer: {
          found: true,
          general: true,
          answer: 'Arigatō gozaimasu.',
          source: 'Gemini · general knowledge',
          engine: 'Gemini',
        },
      }),
    },
  ])
  await c.refresh()
  await c.handleSpeech('ask gemini how to say thank you in japanese')
  assert.match(text(), /ASK GEMINI/)
  assert.match(text(), /not from your notes/)
})

// ---------- notes ----------

test('notes: hold dictates a line, tap shares a cleaned-up draft to Telegram', async () => {
  const { c, f, text } = setup([{ stt: async () => ({ text: 'Tom owns pricing' }) }])
  await c.refresh()
  c.onMenu(MenuAction.Notes)
  await flush()
  assert.match(text(), /No notes yet/)
  c.onLongPress()
  assert.equal((c.screen as { note?: boolean }).note, true)
  c.onPcm(new Uint8Array(4_000))
  await c.stopListening()
  await flush()
  assert.equal(name(c), 'notes')
  assert.equal(f.count('addNote'), 1)
  assert.match(text(), /• added/)
  c.onTap()
  await flush()
  assert.equal(name(c), 'confirm')
  assert.match(text(), /Telegram · your bot chat/)
  assert.deepEqual(validate(c.layout()), [])
})

test('"note: …" from anywhere goes straight to the notes screen', async () => {
  const { c } = setup([
    {
      command: async () => ({ kind: 'done' as const, heard: 'n', message: 'Note 1', open: 'notes' as const }),
    },
  ])
  await c.refresh()
  await c.handleSpeech('note: budget approved')
  await flush()
  assert.equal(name(c), 'notes')
})

test('on the notes screen, "send notes to the team" is a command, not a note', async () => {
  const { c, f } = setup([{}])
  await c.refresh()
  c.onMenu(MenuAction.Notes)
  await flush()
  await c.handleSpeech('send notes to the team')
  await flush()
  assert.equal(f.count('addNote'), 0)
  assert.equal(f.count('command'), 0)
  await c.handleSpeech('Tom owns pricing')
  await flush()
})

test('on the notes screen, "share the notes with the team" opens the notes draft for that target', async () => {
  const { c, f } = setup([{}])
  await c.refresh()
  c.onMenu(MenuAction.Notes)
  await flush()
  await c.handleSpeech('Amine wants annual pricing first')
  await flush()
  await c.handleSpeech('Share the notes with the team.')
  await flush()
  assert.equal(f.count('command'), 0)
  const call = f.calls.find(x => x.name === 'shareNotes')!
  assert.deepEqual(call.args, ['the team'])
})

test('dictating "Send the note to the team." on the notes screen shares the notes', async () => {
  const said = ['Amine wants annual pricing first', 'Send the note to the team.']
  const { c, f } = setup([{ stt: async () => ({ text: said.shift()! }) }])
  await c.refresh()
  c.onMenu(MenuAction.Notes)
  await flush()
  for (let i = 0; i < 2; i++) {
    c.onLongPress()
    c.onPcm(new Uint8Array(4000))
    await c.stopListening()
    await flush()
  }
  assert.equal(f.count('addNote'), 1)
  assert.deepEqual(f.calls.find(x => x.name === 'shareNotes')!.args, ['the team'])
})

test('on an email card, "add a meeting …" is a command, not a reply', async () => {
  const { c, f } = setup([{}, [], MAILS])
  await c.refresh()
  c.onMenu(MenuAction.Mail)
  await flush()
  await c.handleSpeech('add a meeting launch review tomorrow at 3pm with the team')
  await flush()
  assert.equal(f.count('emailDraft'), 0)
  assert.equal(f.count('command'), 1)
  c.onMenu(MenuAction.Mail)
  await flush()
  await c.handleSpeech('I will send it tonight')
  await flush()
  assert.equal(f.count('emailDraft'), 1)
})

// ---------- presenter ----------

test('slides: list, then pages and slides on tap, back on double-tap, a running timer', async () => {
  const { c, clock, text } = setup([{}])
  await c.refresh()
  c.onMenu(MenuAction.Slides)
  await flush()
  assert.match(text(), /SLIDES · Q4 review/)
  c.onTap()
  assert.equal(c.layout().name, 'present')
  assert.match(text(), /00:00 {3}Welcome/)
  assert.match(text(), /1\/3/)
  clock.t += 65_000
  c.tick()
  assert.match(text(), /01:05/)
  c.onTap() // slide 2, page 1 of 2
  assert.match(text(), /Point 1 about/)
  assert.match(text(), /tap: more/)
  c.onTap() // page 2
  assert.match(text(), /Point 8 about/)
  assert.deepEqual(validate(c.layout()), [])
  c.onDoubleTap() // back a page
  assert.match(text(), /Point 1 about/)
  c.onSwipe(1) // next slide
  assert.match(text(), /Two reviewers/)
  c.onTap()
  assert.equal(c.layout().name, 'present-end')
  c.onDoubleTap()
  assert.equal(name(c), 'slides')
})

test('Today is directly accessible from the ten-entry G2 menu', async () => {
  const { c, text } = setup([
    {
      command: async said => {
        assert.equal(said, 'daily brief')
        return {
          kind: 'answer',
          heard: said,
          answer: {
            view: 'daily',
            found: true,
            answer: 'Review specification',
            checklist: ['Review specification'],
          },
        }
      },
    },
  ])
  await c.refresh()
  assert.equal(MENU.length, 10)
  assert.equal(MENU[0].id, MenuAction.Today)
  c.onMenu(MenuAction.Today)
  await flush()
  assert.equal(name(c), 'answer')
  assert.match(text(), /Review specification/)
  assert.deepEqual(validate(c.layout()), [])
})
