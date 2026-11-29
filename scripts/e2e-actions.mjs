import assert from 'node:assert/strict'

const base = process.env.API || 'http://127.0.0.1:8787'
const call = (path, body) =>
  fetch(base + '/api/' + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', 'x-app-token': process.env.TOKEN || '' },
    body: body && JSON.stringify(body),
  })
assert.equal((await (await call('health')).json()).demo, true, 'requires isolated demo')
const r = await (await call('command', { text: 'add task test one concurrent claim' })).json()
const id = r.draft.id
const requests = await Promise.all(Array.from({ length: 12 }, () => call('draft/confirm', { id })))
assert.equal(requests.filter(r => r.status === 200).length, 1)
assert.equal(requests.filter(r => r.status === 410).length, 11)
const history = await (await call('actions')).json()
assert.equal(history.actions.find(a => a.id === id)?.status, 'done')
const next = await (await call('command', { text: 'add task cancel me' })).json()
assert.equal((await call('draft/cancel', { id: next.draft.id })).status, 200)
assert.equal((await call('draft/confirm', { id: next.draft.id })).status, 410)
console.log('✔ concurrent HTTP confirmation, persisted outcome and cancellation')

async function read(path, body) {
  const response = await call(path, body)
  const data = await response.json()
  assert.equal(response.ok, true, path + ': ' + JSON.stringify(data))
  return data
}
const command = text => read('command', { text })
const confirm = draft => read('draft/confirm', { id: draft.id })
const fileAction = (id, text) => read('files/command', { id, text })
const brief = await command('prepare my next meeting')
assert.equal(brief.kind, 'answer')
const move = (await command('move my next meeting by 30 minutes')).draft
assert.match(move.body + move.target, /Northwind/i)
const moved = await confirm(move)
assert.deepEqual(
  moved.steps.map(s => s.status),
  ['done', 'done'],
)
console.log('✔ manager: brief, reschedule, group notification')

const files = (await read('files')).files
const spec = files.find(f => f.name.includes('Onboarding spec'))
const price = files.find(f => f.name.includes('Pricing proposal'))
assert.ok(spec && price)
const summary = await command('find latest file Onboarding spec, summary')
assert.ok(summary.answer.found && summary.answer.source.includes(spec.name))
const revision = (await fileAction(spec.id, 'create a revision task')).draft
assert.equal((await confirm(revision)).ok, true)
assert.ok((await read('tasks')).tasks.some(t => t.title === revision.body))
console.log('✔ student: find, read, create one named revision task')

const forward = (await fileAction(spec.id, 'share to the team')).draft
assert.ok(forward.body.includes(spec.url) && forward.target.includes('Northwind'))
assert.equal((await confirm(forward)).ok, true)
assert.ok((await read('dev/telegram')).outbox.some(m => m.text === forward.body))
const requirements = await command('find file Partner programme, requirements checklist')
assert.equal(requirements.kind, 'answer')
assert.deepEqual(requirements.answer.checklist, [
  'Legal must approve the contract template before 15 January.',
])
assert.match(requirements.answer.source, /Drive · Partner programme/)
console.log('✔ engineer: sourced checklist, verified destination and exact shared specification link')

const email = (await fileAction(price.id, 'email the link to Anna: please review')).draft
assert.ok(email.body.includes(price.url) && email.target.includes('@'))
assert.equal((await confirm(email)).ok, true)
const follow = (await fileAction(price.id, 'create a follow-up task for Friday')).draft
assert.equal((await confirm(follow)).ok, true)
assert.ok((await read('tasks')).tasks.some(t => t.title === follow.body))
console.log('✔ sales: read pricing, approve an email and save the follow-up')

const answer = (await fileAction(spec.id, 'what is the sign-up target')).answer
assert.ok(answer.found && answer.source.includes(spec.name) && answer.engine)
const item = (await read('tasks')).tasks.find(t => !t.done)
assert.ok(item)
await read('tasks/done', { id: item.id, done: true })
assert.ok((await read('tasks')).tasks.find(t => t.id === item.id)?.done)
console.log('✔ developer: sourced document answer and persisted task status')

const incoming = (await read('mail')).emails[0]
assert.ok(incoming)
const reply = (await read('mail/reply', { id: incoming.id, instruction: 'thank you for the update' })).draft
assert.equal((await confirm(reply)).ok, true)
await read('dev/telegram/owner', { file: 'report' })
const report = (await read('files')).files.find(f => f.source === 'telegram' && f.name.endsWith('.pdf'))
assert.ok(report)
const transfer = (await fileAction(report.id, 'forward to the team')).draft
assert.match(transfer.title, /Transfer file/)
assert.equal((await confirm(transfer)).ok, true)
assert.ok((await read('dev/telegram')).outbox.some(m => m.text.includes('📎 ' + report.name)))
const meeting = (await command('add a meeting administration handover tomorrow at 4pm with the team')).draft
const created = await confirm(meeting)
assert.ok(created.ok && created.steps.length >= 2 && created.steps.every(step => step.status === 'done'))
console.log('✔ administration: reply, transfer the PDF and schedule a meeting with notification')

const uncapped = await read('files/drive?folder=samples')
assert.equal(uncapped.files.length, 25)
assert.ok(uncapped.cursor)
assert.equal(
  (await read('files/drive?folder=samples&cursor=' + encodeURIComponent(uncapped.cursor))).files.length,
  3,
)
const filtered = await read('files/drive?content=' + encodeURIComponent('tolérance') + '&mime=text/plain')
assert.deepEqual(
  filtered.files.map(file => file.id),
  ['drive:industrial'],
)
const list = await fileAction('drive:industrial', 'liste des exigences')
assert.ok(
  list.answer.evidence.some(item => item.category === 'Quality' && item.location.startsWith('Recette')),
)
const original = { id: 'drive:quote', mode: 'original', to: 'Anna', comment: 'Demo attachment review' }
const mailAttachment = (await read('files/share', { ...original, medium: 'gmail' })).draft
assert.match(mailAttachment.body, /text\/plain.*bytes/)
assert.match(mailAttachment.target, /anna@northwind.example/)
assert.equal((await confirm(mailAttachment)).steps[0].status, 'done')
const telegramAttachment = (await read('files/share', { ...original, medium: 'telegram', to: 'Northwind' }))
  .draft
assert.equal((await confirm(telegramAttachment)).steps[0].status, 'done')
const copies = (await read('dev/telegram')).outbox.filter(
  message => message.text === '📎 Devis atelier.txt\nDemo attachment review',
)
assert.equal(copies.length, 1)
assert.equal((await call('draft/confirm', { id: telegramAttachment.id })).status, 410)
console.log(
  '✔ Smart Workspace: folder paging, indexed content, section evidence, Gmail and Telegram original attachments',
)

await read('notes', { text: 'Action: Prepare fixture simulator handover by 2027-01-16.' })
const panels = await Promise.all(
  ['manager', 'student', 'engineer', 'sales', 'developer', 'admin', 'custom'].map(profile =>
    read('context/today', { profile, tz: 0 }),
  ),
)
assert.equal(new Set(panels.map(panel => panel.profile)).size, 7)
assert.ok(new Set(panels.map(panel => panel.priorities.map(row => row.id).join(','))).size > 1)
assert.ok(panels.every(panel => panel.priorities.every(row => row.source && row.why.length)))
const suggestion = panels[0].commitments.find(row => row.title === 'Prepare fixture simulator handover')
assert.equal(suggestion.due, '2027-01-16')
const duplicateDrafts = await Promise.all(
  Array.from({ length: 3 }, () => read('context/prepare', { id: suggestion.id, tz: 0 })),
)
const claims = await Promise.all(duplicateDrafts.map(({ draft }) => call('draft/confirm', { id: draft.id })))
assert.equal(claims.filter(res => res.ok).length, 1)
assert.equal(
  (await read('tasks')).tasks.filter(row => row.title === suggestion.title && row.due === suggestion.due)
    .length,
  1,
)
const found = await read('context/search?q=Onboarding&tz=0')
assert.ok(found.results.some(row => row.source === 'Drive'))
assert.equal((await command('daily brief')).answer.view, 'daily')
const plan = (
  await fileAction('drive:d2', 'share this specification with the team and create a verification task')
).draft
await read('draft/cancel', { id: plan.id })
assert.equal((await call('draft/confirm', { id: plan.id })).status, 410)
assert.ok(!(await read('tasks')).tasks.some(row => row.title === 'Verify · Onboarding spec – Q1'))
console.log(
  '✔ Context: seven profiles, sourced priorities, search, dated follow-up, atomic duplicate prevention and plan cancellation',
)
