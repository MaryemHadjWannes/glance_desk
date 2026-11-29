import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ANNA, CHANNEL, GROUP, OWNER, groupMsg, makeWorld, pairAndWatch } from './helpers'

test('pairing links the owner; wrong or expired codes do not', async () => {
  const w = makeWorld()
  const dm = (text: string, from = OWNER) =>
    w.update({
      message: {
        message_id: 1,
        date: 0,
        chat: { id: from.id, type: 'private', first_name: from.first_name },
        from,
        text,
      },
    })

  assert.equal(await w.inbox.owner(), undefined)
  const { code } = await w.inbox.createPairCode()
  const bad = await dm('/start WRONG1')
  assert.match(bad[0].text, /invalid or expired/)
  assert.equal(await w.inbox.owner(), undefined)

  w.clock.t += 11 * 60_000
  assert.match((await dm(`/start ${code}`))[0].text, /invalid or expired/)

  const fresh = await w.inbox.createPairCode()
  assert.match((await dm(`/start ${fresh.code}`))[0].text, /Linked/)
  assert.equal((await w.inbox.owner())?.id, OWNER.id)
  // A code works once.
  assert.match((await dm(`/start ${fresh.code}`, ANNA))[0].text, /invalid or expired/)
  assert.equal((await w.inbox.owner())?.id, OWNER.id)
})

test('strangers get nothing and cannot change what is watched', async () => {
  const w = makeWorld()
  await pairAndWatch(w)
  const reply = await w.update({
    message: {
      message_id: 5,
      date: 0,
      chat: { id: ANNA.id, type: 'private', first_name: 'Anna' },
      from: ANNA,
      text: '/chats',
    },
  })
  assert.equal(reply[0].text, 'This bot is private.')
  // Anna typing /unwatch in the group does nothing.
  await w.update({ message: { message_id: 6, date: 0, chat: GROUP, from: ANNA, text: '/unwatch' } })
  assert.equal((await w.inbox.chats())[0].watched, true)
})

test('only watched chats are stored; the rest is dropped on arrival', async () => {
  const w = makeWorld()
  await pairAndWatch(w)
  await groupMsg(w, 10, 'Can we move the review to 3pm?')
  await w.update({
    message: {
      message_id: 11,
      date: 0,
      chat: { id: -300, type: 'group', title: 'Family' },
      from: ANNA,
      text: 'Dinner Sunday?',
    },
  })

  const unread = await w.inbox.unread()
  assert.equal(unread.length, 1)
  assert.equal(unread[0].chatTitle, 'Work Group')
  assert.equal(unread[0].from, 'Anna Roy')
  // The family chat is known (so the owner can pick it) but unwatched.
  const family = (await w.inbox.chats()).find(c => c.title === 'Family')
  assert.equal(family?.watched, false)
})

test('channel posts are stored when watched, and the owner picks chats from a DM', async () => {
  const w = makeWorld()
  await pairAndWatch(w)
  await w.update({ my_chat_member: { chat: CHANNEL, new_chat_member: { status: 'administrator' } } })
  const dm = (text: string) =>
    w.update({
      message: {
        message_id: 20,
        date: 0,
        chat: { id: OWNER.id, type: 'private', first_name: 'Maya' },
        from: OWNER,
        text,
      },
    })

  const list = (await dm('/chats'))[0].text
  assert.match(list, /1\. ○ Crypto Alpha \(channel\)/)
  assert.match(list, /2\. ● Work Group \(group\)/)
  assert.match((await dm('/watch 1'))[0].text, /Watching Crypto Alpha/)

  await w.update({
    channel_post: {
      message_id: 30,
      date: Math.floor(w.now() / 1000),
      chat: CHANNEL,
      text: 'ETH ETF inflow record',
    },
  })
  const [post] = await w.inbox.unread()
  assert.equal(post.chatKind, 'channel')
  assert.equal(post.text, 'ETH ETF inflow record')
})

test("unwatching deletes that chat's stored messages; /forget deletes all", async () => {
  const w = makeWorld()
  await pairAndWatch(w)
  await groupMsg(w, 10, 'one')
  await groupMsg(w, 11, 'two')
  await w.inbox.setWatched(GROUP.id, false)
  assert.equal((await w.inbox.unread()).length, 0)

  await w.inbox.setWatched(GROUP.id, true)
  await groupMsg(w, 12, 'three')
  const dm = await w.update({
    message: {
      message_id: 21,
      date: 0,
      chat: { id: OWNER.id, type: 'private', first_name: 'Maya' },
      from: OWNER,
      text: '/forget',
    },
  })
  assert.match(dm[0].text, /Deleted 1/)
  assert.equal((await w.inbox.unread()).length, 0)
})

test("messages expire, are capped in length, and the owner's own messages are ignored", async () => {
  const w = makeWorld()
  await pairAndWatch(w)
  await groupMsg(w, 10, 'x'.repeat(5_000))
  await groupMsg(w, 11, 'my own message', OWNER)
  const [only] = await w.inbox.unread()
  assert.equal(only.text.length, 600)
  assert.equal((await w.inbox.unread()).length, 1)
  w.clock.t += 25 * 3_600_000
  assert.equal((await w.inbox.unread()).length, 0)
})

test('duplicate webhook deliveries are processed once', async () => {
  const w = makeWorld()
  await pairAndWatch(w)
  const upd = {
    update_id: 500,
    message: { message_id: 40, date: Math.floor(w.now() / 1000), chat: GROUP, from: ANNA, text: 'hello' },
  }
  await w.inbox.ingest(upd)
  await w.inbox.ingest(upd)
  assert.equal((await w.inbox.unread()).length, 1)
})

test('read messages leave the unread list', async () => {
  const w = makeWorld()
  await pairAndWatch(w)
  await groupMsg(w, 10, 'hello')
  const [m] = await w.inbox.unread()
  await w.inbox.markRead([m.id])
  assert.equal((await w.inbox.unread()).length, 0)
})
