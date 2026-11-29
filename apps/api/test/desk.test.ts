import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { HttpError } from '../src/http'
import { CHANNEL, GROUP, groupMsg, makeWorld, pairAndWatch } from './helpers'

test('home shows the next meeting and the unread count', async () => {
  const w = makeWorld()
  await pairAndWatch(w)
  await groupMsg(w, 10, 'Can we move the review?')
  const home = await w.desk.home()
  assert.equal(home.meeting?.title, 'Design review')
  assert.equal(home.unread, 1)
  assert.deepEqual(home.problems, [])
  assert.deepEqual(home.services, {
    calendar: true,
    notes: true,
    telegram: true,
    ai: true,
    stt: false,
    gmail: true,
    drive: true,
  })
})

test('a broken calendar degrades the home screen instead of failing it', async () => {
  const w = makeWorld()
  w.calendar.upcoming = async () => {
    throw new Error('token expired')
  }
  const home = await w.desk.home()
  assert.equal(home.meeting, undefined)
  assert.deepEqual(home.problems, ['calendar: token expired'])
})

test('brief combines the calendar, matching notes and related chat messages, with sources', async () => {
  const w = makeWorld()
  await pairAndWatch(w)
  await groupMsg(w, 10, 'Can we move the design review to 3pm?')
  const brief = await w.desk.brief()
  assert.ok(brief.lines.length >= 1 && brief.lines.length <= 3)
  assert.deepEqual(brief.sources, ['Calendar', 'Notion', 'Drive', 'Gmail', 'Telegram'])
  assert.ok(brief.lines.every(l => l.length <= 70))
})

test('ask answers from notes with the source, and says not found instead of guessing', async () => {
  const w = makeWorld()
  const hit = await w.desk.ask('what is the launch date')
  assert.equal(hit.found, true)
  assert.match(hit.answer, /December 12/)
  assert.equal(hit.source, 'Notion · Q4 roadmap')

  const miss = await w.desk.ask('what is the torque for the wheel nuts')
  assert.equal(miss.found, false)
})

test('add task: draft first, nothing written until confirm', async () => {
  const w = makeWorld()
  const res = await w.desk.command('add task order the badges')
  assert.equal(res.kind, 'draft')
  if (res.kind !== 'draft') return
  assert.equal(res.draft.body, 'Order the badges')
  assert.equal(res.draft.target, 'Notion · Tasks')
  assert.deepEqual(w.notes.added, [])

  const done = await w.desk.confirm(res.draft.id)
  assert.deepEqual(done, { ok: true, message: 'Saved to Notion' })
  assert.deepEqual(w.notes.added, ['Order the badges'])
})

test('a draft can be confirmed once only', async () => {
  const w = makeWorld()
  const res = await w.desk.command('add task once')
  if (res.kind !== 'draft') throw new Error('expected draft')
  await w.desk.confirm(res.draft.id)
  await assert.rejects(
    () => w.desk.confirm(res.draft.id),
    (e: HttpError) => e.status === 410,
  )
  assert.equal(w.notes.added.length, 1)
})

test('cancelled and expired drafts write nothing', async () => {
  const w = makeWorld()
  const a = await w.desk.command('add task cancelled one')
  const b = await w.desk.command('add task expired one')
  if (a.kind !== 'draft' || b.kind !== 'draft') throw new Error('expected drafts')
  await w.desk.cancel(a.draft.id)
  await assert.rejects(
    () => w.desk.confirm(a.draft.id),
    (e: HttpError) => e.status === 410,
  )
  w.clock.t += 61_000
  await assert.rejects(
    () => w.desk.confirm(b.draft.id),
    (e: HttpError) => e.status === 410,
  )
  assert.deepEqual(w.notes.added, [])
})

test('move meeting: shows the new time, moves only on confirm, keeps the duration', async () => {
  const w = makeWorld()
  const res = await w.desk.command('move my next meeting by 30 minutes')
  if (res.kind !== 'draft') throw new Error('expected draft')
  const [m] = w.calendar.meetings
  const before = m.startIso
  assert.equal(m.title, 'Design review')
  assert.match(res.draft.body, /→ 10:44–11:14/)
  assert.equal(m.startIso, before)

  await w.desk.confirm(res.draft.id)
  assert.equal(Date.parse(m.startIso) - Date.parse(before), 30 * 60_000)
  assert.equal(Date.parse(m.endIso) - Date.parse(m.startIso), 30 * 60_000)
})

test('move by name picks the matching meeting, and an unknown name is an error', async () => {
  const w = makeWorld()
  const res = await w.desk.command('push the investor call to 4pm')
  if (res.kind !== 'draft') throw new Error('expected draft')
  assert.equal(res.draft.title, 'Move: Investor update call')
  await assert.rejects(
    () => w.desk.command('move the dentist by 30 minutes'),
    (e: HttpError) => e.status === 404,
  )
})

test('move by name tolerates a misheard name ("Donna" for "Dana")', async () => {
  const w = makeWorld()
  const res = await w.desk.command('move the weekly sync with Donna to 7pm')
  if (res.kind !== 'draft') throw new Error('expected draft')
  assert.equal(res.draft.title, 'Move: Weekly sync with Dana')
})

test('reply: AI draft, then Telegram send in place only after confirm', async () => {
  const w = makeWorld()
  await pairAndWatch(w)
  await groupMsg(w, 10, 'Can we move the design review to 3pm?')
  const [msg] = await w.inbox.unread()

  const draft = await w.desk.replyDraft(msg.id, 'yes 3pm works for me')
  assert.equal(draft.body, 'Yes 3pm works for me')
  assert.equal(draft.title, 'Reply to Anna Roy · Work Group')
  assert.equal(w.telegram.outbox.length, 0)

  const res = await w.desk.confirm(draft.id)
  assert.deepEqual(res, { ok: true, message: 'Sent to Work Group' })
  assert.equal(w.telegram.outbox.length, 1)
  assert.equal(w.telegram.outbox[0].chatId, GROUP.id)
  assert.equal(w.telegram.outbox[0].replyTo, 10)
  assert.equal(w.telegram.outbox[0].text, 'Yes 3pm works for me')
  assert.equal((await w.inbox.unread()).length, 0) // answered = read
})

test('reply with no instruction still drafts something sensible', async () => {
  const w = makeWorld()
  await pairAndWatch(w)
  await groupMsg(w, 10, 'Are you joining?')
  const [msg] = await w.inbox.unread()
  const draft = await w.desk.replyDraft(msg.id)
  assert.match(draft.body, /get back to you/)
})

test('channels are read-only, and unwatching blocks a pending reply', async () => {
  const w = makeWorld()
  await pairAndWatch(w)
  await w.update({ my_chat_member: { chat: CHANNEL, new_chat_member: { status: 'administrator' } } })
  await w.inbox.setWatched(CHANNEL.id, true)
  await w.update({
    channel_post: { message_id: 7, date: Math.floor(w.now() / 1000), chat: CHANNEL, text: 'news' },
  })
  const channelMsg = (await w.inbox.unread())[0]
  await assert.rejects(
    () => w.desk.replyDraft(channelMsg.id),
    (e: HttpError) => e.status === 400,
  )

  await groupMsg(w, 10, 'ping')
  const msg = (await w.inbox.unread()).find(m => m.chatKind === 'group')!
  const draft = await w.desk.replyDraft(msg.id, 'ok')
  await w.inbox.setWatched(GROUP.id, false)
  await assert.rejects(
    () => w.desk.confirm(draft.id),
    (e: HttpError) => e.status === 403,
  )
  assert.equal(w.telegram.outbox.length, 0)
})

test('digest groups unread chats; an empty inbox gives an empty digest', async () => {
  const w = makeWorld()
  w.mail.archived.push('m1', 'm2', 'm3', 'm4', 'm5')
  assert.deepEqual((await w.desk.digest()).lines, [])
  await pairAndWatch(w)
  await groupMsg(w, 10, 'Deploy moved to Friday')
  const d = await w.desk.digest()
  assert.equal(d.count, 1)
  assert.equal(d.lines[0], 'Work Group: Deploy moved to Friday')
})

test('simultaneous approvals claim once and an uncertain write stays consumed', async () => {
  const w = makeWorld()
  const task = await w.desk.command('add task race')
  if (task.kind !== 'draft') throw new Error('expected draft')
  let calls = 0
  w.notes.addTask = async () => {
    calls++
    throw new Error('connection lost after request')
  }
  const attempts = await Promise.allSettled(Array.from({ length: 12 }, () => w.desk.confirm(task.draft.id)))
  assert.equal(calls, 1)
  assert.ok(attempts.every(a => a.status === 'rejected'))
  assert.equal((await w.desk.drafts.history())[0].status, 'uncertain')
  await assert.rejects(w.desk.hold(task.draft.id, 60000))
  await assert.rejects(w.desk.confirm(task.draft.id))
  assert.equal(calls, 1)
})

test('cancellation racing confirmation has one winner', async () => {
  const w = makeWorld()
  const task = await w.desk.command('add task review')
  if (task.kind !== 'draft') throw new Error('expected draft')
  const [cancel, confirm] = await Promise.allSettled([
    w.desk.cancel(task.draft.id),
    w.desk.confirm(task.draft.id),
  ])
  assert.equal(cancel.status, 'fulfilled')
  assert.equal(confirm.status, 'rejected')
  assert.equal((await w.desk.drafts.history())[0].status, 'cancelled')
})
