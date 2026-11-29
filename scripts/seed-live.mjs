#!/usr/bin/env node
// Test data in YOUR accounts, so every feature and every profile can be tried on real services.
//
//   npm run seed:live            adds the data (asks first)
//   npm run seed:live -- --clean removes everything this script added
//
// What it adds (all marked "Glance demo", listed in apps/api/.seed-live.json for --clean):
//   Google Calendar  9 meetings over the next 5 working days (no invitation is sent)
//   Gmail            5 unread emails in your inbox, from your contacts (label "Glance demo")
//   Notion           a page "Glance Desk · test data" with 5 sub-pages, and 5 tasks in your Tasks database
// What you add by hand (Drive access is read-only):
//   Google Drive     the 3 files of docs/samples/test-data into the folder of GOOGLE_DRIVE_FOLDER
//   Telegram         the messages printed at the end, in your watched group
import { existsSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs'
import { createInterface } from 'node:readline/promises'

const root = new URL('../', import.meta.url)
const STATE = new URL('apps/api/.seed-live.json', root)
const LABEL = 'Glance demo'
const G = s => `\x1b[32m${s}\x1b[0m`
const R = s => `\x1b[31m${s}\x1b[0m`
const D = s => `\x1b[2m${s}\x1b[0m`
const B = s => `\x1b[1m${s}\x1b[0m`
const ok = (what, detail = '') => console.log(`  ${G('✔')} ${what}${detail ? D(`  ${detail}`) : ''}`)
const bad = (what, detail = '') => console.log(`  ${R('✘')} ${what}${detail ? D(`  ${detail}`) : ''}`)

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

async function call(url, init = {}) {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(20_000) })
  const text = await res.text()
  let body
  try {
    body = JSON.parse(text)
  } catch {
    body = text
  }
  if (!res.ok) {
    const msg = body?.error?.message ?? body?.message ?? String(text).slice(0, 200)
    throw new Error(`${res.status} ${msg}`)
  }
  return body
}

const env = readEnv('apps/api/.dev.vars')
if (!env) {
  console.log(R('apps/api/.dev.vars not found. Run: npm run setup'))
  process.exit(1)
}
const clean = process.argv.includes('--clean')
const assumeYes = process.argv.includes('--yes')

// ---------- Google ----------
let google
async function googleAuth() {
  if (google !== undefined) return google
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.GOOGLE_REFRESH_TOKEN) return (google = null)
  const tok = await call('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      refresh_token: env.GOOGLE_REFRESH_TOKEN,
      grant_type: 'refresh_token',
    }),
  })
  return (google = { authorization: `Bearer ${tok.access_token}`, 'content-type': 'application/json' })
}
const CAL = 'https://www.googleapis.com/calendar/v3/calendars/primary/events'
const GMAIL = 'https://gmail.googleapis.com/gmail/v1/users/me'

// ---------- Notion ----------
const NOTION = 'https://api.notion.com/v1'
const nh = () => ({
  authorization: `Bearer ${env.NOTION_TOKEN}`,
  'Notion-Version': '2022-06-28',
  'content-type': 'application/json',
})
const dbId = () => (env.NOTION_TASKS_DB ?? '').replace(/-/g, '')

// ---------- clean ----------
if (clean) {
  if (!existsSync(STATE)) {
    console.log('Nothing to remove: apps/api/.seed-live.json not found.')
    process.exit(0)
  }
  const s = JSON.parse(readFileSync(STATE, 'utf8'))
  console.log(B('\nRemoving the test data'))
  const g = await googleAuth().catch(() => null)
  let n = 0
  for (const id of s.events ?? [])
    await call(`${CAL}/${id}?sendUpdates=none`, { method: 'DELETE', headers: g }).then(
      () => n++,
      () => {},
    )
  ok(`Calendar: ${n} meeting(s) deleted`)
  n = 0
  for (const id of s.emails ?? [])
    await call(`${GMAIL}/messages/${id}/trash`, { method: 'POST', headers: g }).then(
      () => n++,
      () => {},
    )
  ok(`Gmail: ${n} email(s) moved to the bin`)
  n = 0
  for (const id of [...(s.tasks ?? []), ...(s.pages ?? [])])
    await call(`${NOTION}/pages/${id}`, {
      method: 'PATCH',
      headers: nh(),
      body: JSON.stringify({ archived: true }),
    }).then(
      () => n++,
      () => {},
    )
  ok(`Notion: ${n} page(s) and task(s) archived`)
  unlinkSync(STATE)
  console.log(
    D('\nDrive files and Telegram messages you added by hand stay; remove them yourself if you want.\n'),
  )
  process.exit(0)
}

// ---------- contacts ----------
function parseContacts(text = '') {
  return text
    .split(/[;\n]/)
    .map(part => {
      const email = /<([^>\s]+@[^>\s]+)>|([^\s<>,]+@[^\s<>,]+\.[^\s<>,]+)/.exec(part)
      if (!email) return undefined
      const tg = /(?:^|\s)@(\w{3,32})\b/.exec(part.replace(email[0], ''))
      const name = part.replace(email[0], '').replace(/@\w+/, '').replace(/[<>]/g, '').trim()
      const address = (email[1] ?? email[2]).toLowerCase()
      return { name: name || address.split('@')[0], email: address, telegram: tg?.[1] }
    })
    .filter(Boolean)
}
let people = parseContacts(env.CONTACTS)
if (people.length < 3) {
  // Contacts saved with /contacts or on the phone page live in the running API.
  try {
    const r = await call('http://127.0.0.1:8787/api/contacts', {
      headers: { 'x-app-token': env.APP_TOKEN ?? '' },
    })
    if (r.contacts?.length > people.length) people = r.contacts
  } catch {
    // API not running: fall back below
  }
}
const placeholder = [
  { name: 'Anna Roy', email: 'anna@example.com', telegram: 'annaroy' },
  { name: 'Tom Becker', email: 'tom@example.com', telegram: 'tombecker' },
  { name: 'Dana Lee', email: 'dana@example.com', telegram: 'danalee' },
]
// With 1 or 2 real contacts, they take the three roles in turn: no email goes to an example address.
const usingPlaceholders = people.length === 0
const [p1, p2, p3] = [0, 1, 2].map(i => (people.length ? people[i % people.length] : placeholder[i]))
const first = p => p.name.split(/\s+/)[0]

// ---------- plan ----------
console.log(B('\nGlance Desk · test data for your real accounts\n'))
console.log(`Contacts used: ${[...new Set([p1, p2, p3])].map(p => `${p.name} <${p.email}>`).join(', ')}`)
if (usingPlaceholders)
  console.log(
    R('  No contact saved: example addresses are used, so replies to them will bounce.') +
      D('\n  Set CONTACTS in apps/api/.dev.vars (or /contacts add … in Telegram) and run again.'),
  )
console.log(`
This adds, marked "${LABEL}":
  • Google Calendar: 9 meetings over the next 5 working days (no invitation is sent)
  • Gmail: 5 unread emails in your inbox, as if sent by your contacts (label "${LABEL}")
  • Notion: a page "Glance Desk · test data" with 5 sub-pages, and 5 tasks in your Tasks database
Remove it all later with: npm run seed:live -- --clean
`)
if (existsSync(STATE)) {
  console.log(R('Test data was already added. Run "npm run seed:live -- --clean" first.\n'))
  process.exit(1)
}
if (!assumeYes) {
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  const a = (await rl.question('Go ahead? [y/N] ')).trim().toLowerCase()
  rl.close()
  if (!/^(y|yes|o|oui)$/.test(a)) process.exit(0)
}

const state = { at: new Date().toISOString(), events: [], emails: [], pages: [], tasks: [] }
const save = () => writeFileSync(STATE, JSON.stringify(state, null, 2))

// ---------- Calendar ----------
/** The next working days from today (today included if it is a weekday). */
function workdays(count) {
  const out = []
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  while (out.length < count) {
    if (d.getDay() !== 0 && d.getDay() !== 6) out.push(new Date(d))
    d.setDate(d.getDate() + 1)
  }
  return out
}
function at(day, h, m = 0) {
  const d = new Date(day)
  d.setHours(h, m, 0, 0)
  return d
}
/** Today: the first meeting starts at the next half hour, so "next meeting" works now. */
function soon(minutes) {
  const d = new Date(Date.now() + minutes * 60_000)
  d.setMinutes(d.getMinutes() < 30 ? 30 : 60, 0, 0)
  return d
}

async function seedCalendar() {
  console.log(B('\nGoogle Calendar'))
  const g = await googleAuth()
  if (!g) return bad('Google is not set up', 'npm run setup -- google')
  const [, d1, d2, d3] = workdays(5)
  // The design review always starts ~15 minutes from now (even on a weekend), so "next meeting" is ready to film.
  const start0 = soon(15)
  const events = [
    {
      t: 'Design review',
      s: start0,
      min: 30,
      who: [p1, p2],
      loc: 'Room 2',
      desc: 'Walk through the onboarding flow mockups. Decide on the pricing page layout (annual or monthly first).',
    },
    {
      t: `Weekly sync with ${first(p3)}`,
      s: new Date(start0.getTime() + 150 * 60_000),
      min: 30,
      who: [p3],
      desc: 'Launch checklist v2: legal copy and press embargo date.',
    },
    { t: 'Team stand-up', s: at(d1, 9, 30), min: 15, who: [p1, p2, p3] },
    {
      t: 'Investor update call',
      s: at(d1, 11),
      min: 45,
      who: [p2],
      loc: 'Google Meet',
      desc: 'Bring the retention chart and the new burn estimate. Runway: 14 months.',
    },
    {
      t: 'Customer call · Acme',
      s: at(d1, 15),
      min: 45,
      who: [p1],
      desc: 'Quotation for 40 seats on the annual plan.',
    },
    { t: 'Sprint planning', s: at(d2, 10), min: 90, who: [p1, p2, p3] },
    { t: 'Design sync', s: at(d2, 15), min: 60, who: [p1] },
    { t: 'Hiring interview', s: at(d2, 16, 30), min: 45, who: [] },
    {
      t: 'Launch review',
      s: at(d3, 14),
      min: 60,
      who: [p1, p2, p3],
      desc: 'Launch date: 12 December. Go / no-go.',
    },
  ]
  for (const e of events) {
    const body = {
      summary: e.t,
      start: { dateTime: e.s.toISOString() },
      end: { dateTime: new Date(e.s.getTime() + e.min * 60_000).toISOString() },
      ...(e.loc && { location: e.loc }),
      description: `${e.desc ? `${e.desc}\n\n` : ''}(${LABEL} · added by npm run seed:live)`,
      attendees: e.who.map(p => ({ email: p.email, displayName: p.name })),
      extendedProperties: { private: { glanceSeed: '1' } },
    }
    try {
      const r = await call(`${CAL}?sendUpdates=none`, {
        method: 'POST',
        headers: g,
        body: JSON.stringify(body),
      })
      state.events.push(r.id)
      save()
    } catch (err) {
      return bad(`Calendar refused "${e.t}"`, err.message)
    }
  }
  const day = d => d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
  ok(`${events.length} meetings`, `today to ${day(d3)} · free day: ${day(workdays(5)[4])}`)
}

// ---------- Gmail ----------
const b64url = s =>
  Buffer.from(s, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const enc = s => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s, 'utf8').toString('base64')}?=`)

async function seedGmail() {
  console.log(B('\nGmail'))
  const g = await googleAuth()
  if (!g) return bad('Google is not set up', 'npm run setup -- google')
  let me, label
  try {
    me = (await call(`${GMAIL}/profile`, { headers: g })).emailAddress
    const labels = (await call(`${GMAIL}/labels`, { headers: g })).labels ?? []
    label =
      labels.find(l => l.name === LABEL)?.id ??
      (
        await call(`${GMAIL}/labels`, {
          method: 'POST',
          headers: g,
          body: JSON.stringify({
            name: LABEL,
            labelListVisibility: 'labelShow',
            messageListVisibility: 'show',
          }),
        })
      ).id
  } catch (err) {
    return bad('Gmail refused', err.message)
  }
  const mails = [
    {
      from: p1,
      age: 20,
      important: true,
      subject: 'Pricing page: annual or monthly first?',
      text: `Hi,\n\nBefore the design review: I would lead with the annual plan (20% off). Can you confirm by 3pm so ${first(p2)} can update the mockups?\n\nThanks,\n${first(p1)}`,
    },
    {
      from: p2,
      age: 55,
      important: true,
      subject: 'Investor call: retention chart',
      text: `Hello,\n\nCould you send the retention chart and the new burn estimate before the investor call? A one-pager is enough.\n\nBest,\n${first(p2)}`,
    },
    {
      from: p3,
      age: 140,
      subject: 'Launch checklist v2',
      text: `Hi,\n\nI updated the launch checklist. Two items need your sign-off: the legal copy and the press embargo date (proposal: 10 December).\n\n${first(p3)}`,
    },
    {
      from: p1,
      age: 300,
      subject: 'Acme quotation: any news?',
      text: `Hi,\n\nAcme has not answered the quotation for 40 seats (3,840 EUR per year). Should we follow up on Monday?\n\n${first(p1)}`,
    },
    {
      from: { name: 'Workspace reports', email: 'no-reply@reports.example' },
      age: 400,
      subject: 'Your weekly usage report',
      text: 'Your team used 38 seats this week. View the full report in the admin console.',
    },
  ]
  for (const m of mails) {
    const date = new Date(Date.now() - m.age * 60_000)
    const raw = [
      `From: ${enc(m.from.name)} <${m.from.email}>`,
      `To: ${me}`,
      `Subject: ${enc(m.subject)}`,
      `Date: ${date.toUTCString().replace('GMT', '+0000')}`,
      `Message-ID: <glance-seed-${date.getTime()}-${Math.random().toString(36).slice(2)}@glance.local>`,
      'X-Glance-Seed: 1',
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=UTF-8',
      'Content-Transfer-Encoding: 8bit',
      '',
      m.text,
    ].join('\r\n')
    try {
      const r = await call(`${GMAIL}/messages?internalDateSource=dateHeader`, {
        method: 'POST',
        headers: g,
        body: JSON.stringify({
          raw: b64url(raw),
          labelIds: ['INBOX', 'UNREAD', label, ...(m.important ? ['IMPORTANT'] : [])],
        }),
      })
      state.emails.push(r.id)
      save()
    } catch (err) {
      return bad(`Gmail refused "${m.subject}"`, err.message)
    }
  }
  ok(`${mails.length} unread emails`, `label "${LABEL}" · from ${[p1, p2, p3].map(first).join(', ')}`)
}

// ---------- Notion ----------
const para = t => ({
  object: 'block',
  type: 'paragraph',
  paragraph: { rich_text: [{ type: 'text', text: { content: t } }] },
})
const h2 = t => ({
  object: 'block',
  type: 'heading_2',
  heading_2: { rich_text: [{ type: 'text', text: { content: t } }] },
})
const todo = (t, done = false) => ({
  object: 'block',
  type: 'to_do',
  to_do: { rich_text: [{ type: 'text', text: { content: t } }], checked: done },
})

async function seedNotion() {
  console.log(B('\nNotion'))
  if (!env.NOTION_TOKEN) return bad('Notion is not set up', 'npm run setup -- notion')
  let db
  if (dbId())
    try {
      db = await call(`${NOTION}/databases/${dbId()}`, { headers: nh() })
    } catch (err) {
      bad('Tasks database not reachable', err.message)
    }
  // Where to put the pages: next to the Tasks database, or in the first page shared with the connection.
  let parent = db?.parent?.type === 'page_id' ? db.parent.page_id : undefined
  if (!parent) {
    const found = await call(`${NOTION}/search`, {
      method: 'POST',
      headers: nh(),
      body: JSON.stringify({ filter: { property: 'object', value: 'page' }, page_size: 20 }),
    }).catch(() => ({ results: [] }))
    parent = found.results.find(p => p.parent?.type !== 'database_id')?.id
  }
  if (!parent)
    bad(
      'No page to put the test pages in',
      'share one page with the connection: ••• → Connections → Glance Desk',
    )
  else {
    try {
      const box = await call(`${NOTION}/pages`, {
        method: 'POST',
        headers: nh(),
        body: JSON.stringify({
          parent: { page_id: parent },
          properties: { title: { title: [{ text: { content: 'Glance Desk · test data' } }] } },
          children: [
            para(`Added by npm run seed:live (${LABEL}). Remove with npm run seed:live -- --clean.`),
          ],
        }),
      })
      state.pages.push(box.id)
      save()
      const pages = [
        [
          'Design review notes',
          [
            para('Goal: pick the onboarding flow for the Q1 release.'),
            para(
              `Open question: does the pricing page show annual or monthly first? ${first(p1)} prefers annual.`,
            ),
            para(`${first(p2)} brings the usability test results: 7 of 9 users finished sign-up.`),
            todo('Decide on the empty-state illustration'),
            todo(`${first(p1)} to send the pricing mockups by Friday`),
          ],
        ],
        [
          'Q4 roadmap',
          [
            para('Launch date: December 12.'),
            para('Beta feedback deadline: November 30.'),
            para(`Owner of the launch checklist: ${first(p3)}.`),
            para('Budget for ads: 4,000 EUR.'),
          ],
        ],
        [
          'Investor call prep',
          [
            para(`${first(p2)} asked for the retention chart and the new burn estimate.`),
            para('Runway: 14 months at current spend.'),
            para('Retention after 8 weeks: 41% (up from 33%).'),
          ],
        ],
        [
          'Pricing proposal v3',
          [
            h2('Plans'),
            para('Monthly plan: 10 EUR per seat per month.'),
            para('Annual plan: 96 EUR per seat per year (20% off monthly).'),
            para('Team plan starts at 5 seats.'),
            h2('Quotation for Acme'),
            para('40 seats on the annual plan: 3,840 EUR per year. Follow up if no answer by 1 December.'),
          ],
        ],
        [
          'Onboarding spec – Q1',
          [
            para('Sign-up in 3 steps: email, workspace name, invite teammates.'),
            para('Target: 80% of new users finish sign-up.'),
            para('The empty state shows a 30-second tour.'),
            para(`Copy must be reviewed by ${first(p3)} before 10 December.`),
          ],
        ],
      ]
      for (const [title, children] of pages) {
        const p = await call(`${NOTION}/pages`, {
          method: 'POST',
          headers: nh(),
          body: JSON.stringify({
            parent: { page_id: box.id },
            properties: { title: { title: [{ text: { content: title } }] } },
            children,
          }),
        })
        state.pages.push(p.id)
        save()
      }
      ok(`${pages.length} pages`, `in "Glance Desk · test data"${box.url ? ` · ${box.url}` : ''}`)
    } catch (err) {
      bad('Notion refused the pages', err.message)
    }
  }
  if (!db) return bad('No Tasks database: tasks skipped', 'set NOTION_TASKS_DB (npm run setup -- notion)')
  const props = Object.entries(db.properties ?? {})
  const titleCol = props.find(([, v]) => v.type === 'title')?.[0]
  const boxes = props.filter(([, v]) => v.type === 'checkbox').map(([k]) => k)
  const doneCol = boxes.find(k => /done|fait|complete|termin/i.test(k)) ?? boxes[0]
  if (!doneCol)
    bad('No checkbox column in the Tasks database', 'Notion → the database → + → Checkbox, name it Done')
  const tasks = [
    [`Send the pricing mockups to ${first(p1)}`, false],
    ['Book the room for the launch review', false],
    ['Review the partner contract', false],
    ['Follow up on the Acme quotation', false],
    ['Update the onboarding copy', true],
  ]
  try {
    for (const [title, done] of tasks) {
      const p = await call(`${NOTION}/pages`, {
        method: 'POST',
        headers: nh(),
        body: JSON.stringify({
          parent: { database_id: dbId() },
          properties: {
            [titleCol]: { title: [{ text: { content: title } }] },
            ...(doneCol && { [doneCol]: { checkbox: done } }),
          },
        }),
      })
      state.tasks.push(p.id)
      save()
    }
    ok(
      `${tasks.length} tasks`,
      doneCol ? `one already ticked (column "${doneCol}")` : 'none ticked: no checkbox column',
    )
  } catch (err) {
    bad('Notion refused the tasks', err.message)
  }
}

await seedCalendar()
await seedGmail()
await seedNotion()

const tg = p => (p.telegram ? `@${String(p.telegram).replace(/^@/, '')}` : first(p))
console.log(`
${B('Google Drive (by hand: the connection can only read Drive)')}
  1. In Drive, create a folder "Glance Desk test" and drop the 3 files of docs/samples/test-data into it:
     Onboarding spec - Q1.docx · Pricing proposal v3.docx · Partner programme - draft.pdf
  2. Copy the folder link into apps/api/.dev.vars:  GOOGLE_DRIVE_FOLDER=<the link>
  3. Restart npm run dev:sim:linux

${B('Telegram (by hand, in your watched group; ask a teammate to send some)')}
  • Can someone confirm the launch review is still on Thursday 14:00?
  • ${tg(p1)} the pricing mockups are ready, please check before the design review
  • Reminder: beta feedback closes on 30 November
  • Send docs/samples/Northwind-Q4-board-report.pdf to the bot → summary, then Files on the glasses

Saved what was added in apps/api/.seed-live.json. Remove it all: ${B('npm run seed:live -- --clean')}
`)
