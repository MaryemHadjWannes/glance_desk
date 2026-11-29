import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseClock, parseCommand, parseDuration } from '../src/domain/command'
import { clockOf, shiftMeeting } from '../src/domain/time'

test('task phrases', () => {
  for (const [said, title] of [
    ['add task order brake fluid', 'Order brake fluid'],
    ['Add a task to call the accountant.', 'Call the accountant'],
    ['create a new task: send the invoice', 'Send the invoice'],
    ['remind me to book the venue', 'Book the venue'],
    ['add pay rent to my tasks', 'Pay rent'],
  ] as const) {
    assert.deepEqual(parseCommand(said), { type: 'task', title }, said)
  }
})

test('durations', () => {
  assert.equal(parseDuration('by 30 minutes'), 30)
  assert.equal(parseDuration('by an hour'), 60)
  assert.equal(parseDuration('by half an hour'), 30)
  assert.equal(parseDuration('by 1.5 hours'), 90)
  assert.equal(parseDuration('by two hours'), 120)
  assert.equal(parseDuration('with Dana'), undefined) // "with" must not look like "wit h"
})

test('clock times', () => {
  assert.deepEqual(parseClock('to 4pm'), { hour: 16, minute: 0 })
  assert.deepEqual(parseClock('to 9:30 am'), { hour: 9, minute: 30 })
  assert.deepEqual(parseClock('to 16:45'), { hour: 16, minute: 45 })
  assert.deepEqual(parseClock('to 3'), { hour: 15, minute: 0 })
  assert.equal(parseClock('to 25:00'), undefined)
})

test('move phrases', () => {
  assert.deepEqual(parseCommand('move my next meeting by 30 minutes'), {
    type: 'move',
    target: undefined,
    shiftMin: 30,
  })
  assert.deepEqual(parseCommand('push the design review to 4pm'), {
    type: 'move',
    target: 'design review',
    at: { hour: 16, minute: 0 },
  })
  assert.deepEqual(parseCommand('move standup with Dana by an hour'), {
    type: 'move',
    target: 'standup with Dana',
    shiftMin: 60,
  })
  assert.deepEqual(parseCommand('bring forward the sync by 15 minutes'), {
    type: 'move',
    target: 'sync',
    shiftMin: -15,
  })
  assert.deepEqual(parseCommand('Change the weekly sync at seven pm.'), {
    type: 'move',
    target: 'weekly sync',
    at: { hour: 19, minute: 0 },
  })
  // A move verb without a time is a question, never a write.
  assert.equal(parseCommand('move on, what is next?').type, 'ask')
})

test('anything else is a question', () => {
  assert.deepEqual(parseCommand("What's the launch date?"), {
    type: 'ask',
    question: "What's the launch date",
  })
})

test('shiftMeeting keeps duration and the event offset', () => {
  const r = shiftMeeting('2026-11-24T14:30:00+04:00', '2026-11-24T15:00:00+04:00', { shiftMin: 45 })
  assert.deepEqual(r, { startIso: '2026-11-24T15:15:00+04:00', endIso: '2026-11-24T15:45:00+04:00' })
  const at = shiftMeeting('2026-11-24T14:30:00+04:00', '2026-11-24T15:30:00+04:00', {
    at: { hour: 16, minute: 0 },
  })
  assert.deepEqual(at, { startIso: '2026-11-24T16:00:00+04:00', endIso: '2026-11-24T17:00:00+04:00' })
  const utc = shiftMeeting('2026-11-24T23:30:00Z', '2026-11-25T00:00:00Z', { shiftMin: 60 })
  assert.equal(utc.startIso, '2026-11-25T00:30:00+00:00')
  const neg = shiftMeeting('2026-11-24T09:00:00-05:00', '2026-11-24T10:00:00-05:00', { shiftMin: -30 })
  assert.equal(neg.startIso, '2026-11-24T08:30:00-05:00')
  assert.equal(clockOf('2026-11-24T14:30:00+04:00'), '14:30')
})
