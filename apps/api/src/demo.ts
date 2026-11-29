// Offline demo (MOCK=1): a seeded Telegram inbox and a simulator for incoming messages and for the
// owner's private chat with the bot. Everything goes through the same paths as real webhook updates
// (Inbox.ingest, Bot.handle), so the privacy rules and the confirm buttons are exercised by the demo.
import type { Inbox, TgUpdate } from './telegram/inbox'

export const OWNER = { id: 1, first_name: 'You' }
type Person = { id: number; first_name: string; last_name?: string }
const ANNA: Person = { id: 2, first_name: 'Anna', last_name: 'Roy' }
const TOM: Person = { id: 3, first_name: 'Tom', last_name: 'Becker' }
const DANA: Person = { id: 4, first_name: 'Dana', last_name: 'Lee' }

export const DEMO_CHATS = {
  work: { id: -1001, type: 'supergroup', title: 'Northwind · Product' },
  product: { id: -1002, type: 'channel', title: 'Release Notes' },
  jobs: { id: -1004, type: 'channel', title: 'Lille Tech Jobs' },
  family: { id: -1003, type: 'group', title: 'Family' },
} as const

export type DemoChat = keyof typeof DEMO_CHATS

const msg = (
  chat: (typeof DEMO_CHATS)[DemoChat],
  from: Person | undefined,
  text: string,
  ageMin: number,
  n: number,
  now: number,
) => ({
  message_id: n,
  date: Math.floor((now - ageMin * 60_000) / 1000),
  chat,
  ...(from && { from }),
  text,
})

let updateId = 1

export async function seedDemo(inbox: Inbox, now: number): Promise<void> {
  if ((await inbox.owner()) || (await inbox.chats()).length) return
  const code = (await inbox.createPairCode()).code
  await inbox.ingest({
    update_id: updateId++,
    message: {
      ...msg(DEMO_CHATS.work, OWNER, `/start ${code}`, 0, 1, now),
      chat: { id: OWNER.id, type: 'private', first_name: OWNER.first_name },
      from: OWNER,
    },
  })
  // Register the chats the bot was "added to", then the owner picks which ones to watch.
  for (const [chat, status] of [
    [DEMO_CHATS.work, 'member'],
    [DEMO_CHATS.product, 'administrator'],
    [DEMO_CHATS.jobs, 'administrator'],
    [DEMO_CHATS.family, 'member'],
  ] as const) {
    await inbox.ingest({ update_id: updateId++, my_chat_member: { chat, new_chat_member: { status } } })
  }
  for (const chat of [DEMO_CHATS.work, DEMO_CHATS.product, DEMO_CHATS.jobs])
    await inbox.setWatched(chat.id, true)

  const feed: [DemoChat, Person | undefined, string, number][] = [
    [
      'work',
      TOM,
      'Usability results are in the Notion page: 7 of 9 finished sign-up.\nAction: Prepare fixture acceptance checklist by 2027-01-15.',
      42,
    ],
    ['product', undefined, 'Release 2.4 is live: SSO for teams and a new audit log.', 31],
    ['jobs', undefined, 'Hiring: senior TypeScript engineer, Lille (hybrid), Next.js + Node, 55–65k.', 26],
    ['work', ANNA, 'Can we move the design review to 3pm? I have a clash.', 9],
    ['family', ANNA, 'Dinner on Sunday at my place?', 5], // unwatched: dropped on arrival
  ]
  let n = 100
  for (const [chat, from, text, age] of feed) {
    const key = DEMO_CHATS[chat].type === 'channel' ? 'channel_post' : 'message'
    await inbox.ingest({
      update_id: updateId++,
      [key]: msg(DEMO_CHATS[chat], from, text, age, n++, now),
    } as TgUpdate)
  }
  // A voice note, as the bot stores it once speech-to-text has transcribed it.
  await inbox.ingest({
    update_id: updateId++,
    message: {
      message_id: n,
      date: Math.floor((now - 20 * 60_000) / 1000),
      chat: DEMO_CHATS.work,
      from: DANA,
      voice: { file_id: 'demo-voice', duration: 7 },
    },
  })
  await inbox.setText(
    `${DEMO_CHATS.work.id}:${n}`,
    '🎤 Legal approved the copy. I only need the embargo date from you.',
  )
}

/** Simulates one incoming message in a demo chat (companion page button / e2e script). */
export async function simulateIncoming(
  inbox: Inbox,
  body: Record<string, unknown>,
  now: number,
): Promise<{ stored: boolean }> {
  const chatKey = (typeof body.chat === 'string' && body.chat in DEMO_CHATS ? body.chat : 'work') as DemoChat
  const chat = DEMO_CHATS[chatKey]
  const name = typeof body.from === 'string' && body.from.trim() ? body.from.trim().slice(0, 30) : 'Anna Roy'
  const text = typeof body.text === 'string' ? body.text.slice(0, 500) : ''
  if (!text.trim()) return { stored: false }
  const before = (await inbox.unread()).length
  const key = chat.type === 'channel' ? 'channel_post' : 'message'
  const update = {
    // Telegram update ids only grow; Date.now() does too and stays above the seed ids.
    update_id: now,
    [key]: {
      message_id: now % 1_000_000_000,
      date: Math.floor(now / 1000),
      chat,
      ...(chat.type !== 'channel' && { from: { id: 99, first_name: name } }),
      text,
    },
  } as TgUpdate
  await inbox.ingest(update)
  return { stored: (await inbox.unread()).length > before }
}

/**
 * The owner's private chat with the bot, simulated: `{ text }` is a message the owner types,
 * `{ press, messageId }` is a tap on an inline button. Returns the update to hand to Bot.handle.
 */
/** A small real PDF the demo owner can send the bot, to try "send a file, get a summary". */
const REPORT_LINES = [
  'Northwind - Q4 board report',
  'Revenue grew 38% in Q4 to 412,000 EUR, driven by annual plans.',
  'Churn fell to 2.1% after the onboarding redesign shipped in October.',
  'Annual plans are now 61% of new sign-ups, up from 44% in Q3.',
  'Decision needed: show annual pricing first on the pricing page, by Friday 4 December.',
  'Risk: the EU data residency review is still open with Legal.',
  'Next quarter: hire two support engineers and launch the partner programme.',
]
function demoPdf(lines: string[]): Uint8Array {
  const esc = (t: string) => t.replace(/[\\()]/g, m => `\\${m}`)
  const content = `BT /F1 12 Tf 56 780 Td 18 TL ${lines.map(l => `(${esc(l)}) Tj T*`).join(' ')} ET`
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  let out = '%PDF-1.4\n'
  const offsets: number[] = []
  objs.forEach((o, i) => {
    offsets.push(out.length)
    out += `${i + 1} 0 obj\n${o}\nendobj\n`
  })
  const xref = out.length
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return new TextEncoder().encode(out)
}
export const DEMO_FILE = { id: 'demo:q4-report', name: 'Q4-board-report.pdf', mime: 'application/pdf' }
export const DEMO_FILES: Record<string, Uint8Array> = { [DEMO_FILE.id]: demoPdf(REPORT_LINES) }

export function simulateOwner(body: Record<string, unknown>, now: number): TgUpdate | undefined {
  const chat = { id: OWNER.id, type: 'private' as const, first_name: OWNER.first_name }
  if (body.file === 'report') {
    const bytes = DEMO_FILES[DEMO_FILE.id]
    return {
      update_id: now,
      message: {
        message_id: now % 1_000_000_000,
        date: Math.floor(now / 1000),
        chat,
        from: OWNER,
        document: {
          file_id: DEMO_FILE.id,
          file_name: DEMO_FILE.name,
          mime_type: DEMO_FILE.mime,
          file_size: bytes.length,
        },
      },
    }
  }
  if (typeof body.press === 'string' && typeof body.messageId === 'number') {
    return {
      update_id: now,
      callback_query: {
        id: `cb-${now}`,
        from: OWNER,
        data: body.press.slice(0, 64),
        message: { message_id: body.messageId, chat: { id: OWNER.id } },
      },
    }
  }
  const text = typeof body.text === 'string' ? body.text.trim().slice(0, 300) : ''
  if (!text) return undefined
  return {
    update_id: now,
    message: { message_id: now % 1_000_000_000, date: Math.floor(now / 1000), chat, from: OWNER, text },
  }
}

/** What the demo "hears" when there is no microphone (keyboard demo in a browser): a scripted sequence per context. */
const PHRASES = {
  reply: ['Yes, 3pm works for me', "Let me check and I'll come back to you", 'Thanks, I will join'],
  email: ['Yes, lead with annual. Tom can update the mockups', 'Archive', 'I will send it tomorrow morning'],
  // On the Notes screen. The first note comes from the meeting card ("Note: Anna …"), so this
  // list continues it instead of repeating it.
  note: ['Todo: Tom updates the mockups by Friday', 'Legal copy is approved', 'Next review on Monday'],
  forward: ['Forward to the team, tag Anna: please check the numbers before Friday'],
  command: [
    'Which day is busiest next week',
    'When am I free tomorrow',
    'Note: Anna wants annual pricing shown first',
    'Send notes to Northwind',
    'Add task order the badges',
    'Move my next meeting by 30 minutes',
    'What is the annual price per seat',
    'Ask Gemini how to say thank you in Japanese',
    'Use Gemini',
    'Email Anna: the deck is ready for Thursday',
    'Remind the team about the design review',
    'Add a meeting launch review tomorrow at 3pm with the team',
    'Tick send the pricing mockups',
    'What is the torque for the wheel nuts',
    'Use Claude',
  ],
} as const

export async function demoPhrase(
  store: {
    get<T>(k: string): Promise<T | undefined>
    put(k: string, v: unknown, ttl?: number): Promise<void>
  },
  kind: string | null,
): Promise<string> {
  const k = kind === 'reply' || kind === 'email' || kind === 'note' || kind === 'forward' ? kind : 'command'
  const list = PHRASES[k]
  const key = `demo:stt:${k}`
  const n = (await store.get<number>(key)) ?? 0
  await store.put(key, n + 1)
  return list[n % list.length]
}

/** The presentation the demo starts with, as it would arrive from Telegram. */
export const DEMO_DECK = `Q4 launch review
Slide 1: Welcome
Thank the team for the last sprint.
Today: three numbers, one decision, one ask.
Keep it under 10 minutes.
Slide 2: Results
Sign-ups +38% since the new onboarding.
7 of 9 test users finished sign-up (was 4 of 9).
Churn down to 2.1% (target 2.5%).
Pause here: ask Tom to add one sentence on the test.
Slide 3: Pricing decision
Option A: annual first, 96 EUR per seat (20% off).
Option B: monthly first, 10 EUR per seat.
Anna recommends A. Decision needed today.
If asked: the team plan starts at 5 seats.
Slide 4: Launch plan
Beta feedback deadline: November 30.
Launch: December 12. Ad budget: 4,000 EUR.
Dana owns the launch checklist.
Slide 5: The ask
Two reviewers for the legal copy by Friday.
Thank everyone, then open questions.`
