import assert from 'node:assert/strict'
import test from 'node:test'
import { createDrive, workspaceDriveQuery } from '../src/providers/drive'
import { buildEmail } from '../src/providers/gmail'
import { createTelegramApi } from '../src/telegram/api'
import { makeWorld, pairAndWatch } from './helpers'
import { DeliveryRejected } from '../src/domain/workflow'
import { Desk } from '../src/desk'
import { createHeuristicAssistant } from '../src/ai/heuristic'

test('Drive uses server filters, opaque pagination and rechecks descendant membership before reading', async () => {
  const calls: URL[] = []
  const folder = 'application/vnd.google-apps.folder'
  const files = [
    { id: 'old', name: 'Old specification', mimeType: 'application/pdf', parents: ['sub'], size: '123' },
    { id: 'outside', name: 'Outside', mimeType: 'application/pdf', parents: ['other'] },
    { id: 'sub', name: 'Subfolder', mimeType: folder, parents: ['allowed'] },
    { id: 'other', name: 'Other', mimeType: folder, parents: [] },
  ]
  const provider = createDrive(
    {
      call: async <T>(path: string) => {
        const u = new URL(path)
        calls.push(u)
        if (u.pathname.endsWith('/files'))
          return (
            u.searchParams.get('pageToken') === 'opaque_2'
              ? { files: [] }
              : { files: [files[0], files[1]], nextPageToken: 'opaque_2' }
          ) as T
        return files.find(f => u.pathname.endsWith('/' + f.id)) as T
      },
      text: async () => '',
      bytes: async () => new Uint8Array([4, 8, 12]),
    },
    'allowed',
  )
  const filters = {
    name: "O'Reilly",
    content: 'shaft',
    mime: 'application/pdf',
    from: '2025-02-01',
    to: '2026-12-31',
  }
  const page = await provider.browse!(filters)
  assert.deepEqual(
    page.files.map(f => f.id),
    ['old'],
  )
  assert.equal(page.cursor, 'opaque_2')
  const query = calls[0].searchParams.get('q')!
  assert.ok(query.includes("O\\'Reilly") && query.includes("fullText contains 'shaft'"))
  assert.match(query, /modifiedTime >= '2025-02-01/)
  assert.equal((await provider.browse!({ ...filters, cursor: page.cursor })).files.length, 0)
  assert.ok(calls.some(u => u.searchParams.get('pageToken') === 'opaque_2'))
  assert.equal((await provider.browse!({ folder: 'sub' })).parent, 'allowed')
  await assert.rejects(provider.metadata!('outside'), /outside the configured/)
  assert.deepEqual((await provider.download!('old')).bytes, new Uint8Array([4, 8, 12]))
  assert.throws(() => workspaceDriveQuery({ from: '2025-02-29' }), /valid date/)
})

test('five document fixtures classify requirements and return a stable section reference', async () => {
  const { desk } = makeWorld()
  for (const [id, category, section] of [
    ['industrial', 'Quality', 'Recette'],
    ['course', 'Deadline', 'Évaluation'],
    ['quote', 'Budget', 'Offre'],
    ['minutes', 'Action', 'Décisions'],
    ['admin', 'Security', 'Accès'],
  ]) {
    const result = await desk.fileCommand('drive:' + id, 'lister les exigences')
    assert.equal(result.kind, 'answer')
    if (result.kind !== 'answer') continue
    assert.ok(
      result.answer.evidence?.some(e => e.category === category && e.location.startsWith(section)),
      id,
    )
  }
  const q = await desk.fileCommand('drive:industrial', 'Quelle tolérance est requise ?')
  assert.equal(q.kind, 'answer')
  if (q.kind === 'answer') assert.match(q.answer.answer, /0,2 mm/)
  const first = await desk.browseDrive({ folder: 'samples' })
  const second = await desk.browseDrive({ folder: 'samples', cursor: first.cursor })
  assert.equal(first.files.length, 25)
  assert.equal(second.files.length, 3)
  assert.equal((await desk.browseDrive({ name: 'Procédure', mime: 'text/plain' })).files[0].id, 'drive:admin')
})

test('ambiguous moves, ticks and document names require a concrete selection', async () => {
  const w = makeWorld()
  const meeting = (await w.calendar.upcoming(w.now(), 1))[0]
  w.calendar.meetings.push({
    ...meeting,
    id: 'other-event',
    startIso: new Date(Date.parse(meeting.startIso) + 300000).toISOString(),
  })
  await assert.rejects(w.desk.command('move design review by 30 minutes'), /Several meetings/)
  const result = await w.desk.command('move id:other-event by 30 minutes')
  assert.equal(result.kind, 'draft')
  await w.notes.addTask('Prepare worksheet A')
  await w.notes.addTask('Prepare worksheet B')
  await assert.rejects(w.desk.command('tick worksheet'), /Several tasks/)
  await assert.rejects(w.desk.command('find file Archive'), /Select a document/)
})

test('optional AI passage selection requires an exact quotation and source', async () => {
  const w = makeWorld()
  let modelCalls = 0
  let quotation = 'A fabricated deadline.'
  const desk = new Desk({
    store: w.store,
    inbox: w.inbox,
    telegram: w.telegram,
    telegramEnabled: true,
    sttEnabled: false,
    demo: true,
    docs: w.docs,
    now: w.now,
    assistant: {
      ...createHeuristicAssistant(),
      ask: async () => {
        modelCalls++
        return { found: true, source: 'Extract 1', answer: quotation }
      },
    },
  })
  const rules = await desk.fileCommand('drive:course', 'Quelle date avant le 15 mai ?')
  assert.equal(modelCalls, 0)
  assert.equal(rules.kind, 'answer')
  const rejected = await desk.fileCommand('drive:course', 'analyse: Quelle date avant le 15 mai ?')
  if (rejected.kind !== 'answer') throw new Error('answer expected')
  assert.equal(modelCalls, 1)
  assert.equal(rejected.answer.engine, 'rules')
  assert.match(rejected.answer.answer, /15 mai/)
  quotation = 'Le dossier doit être rendu avant le 15 mai.'
  const verified = await desk.fileCommand('drive:course', 'analyse: Quelle est la date du dossier ?')
  if (verified.kind !== 'answer') throw new Error('answer expected')
  assert.equal(modelCalls, 2)
  assert.equal(verified.answer.answer, quotation)
  assert.equal(verified.answer.evidence?.[0].location, 'Évaluation · line 2')
  w.docs.read = async () => ({ name: 'Unreadable', text: '' })
  const unreadable = await desk.fileCommand('drive:course', 'requirements checklist')
  if (unreadable.kind !== 'answer') throw new Error('answer expected')
  assert.match(unreadable.answer.notice ?? '', /No readable text/)
  w.docs.read = async () => ({ name: 'Long', text: 'The system must maintain uptime.\n' + 'x'.repeat(13000) })
  const long = await desk.fileCommand('drive:course', 'requirements checklist')
  if (long.kind !== 'answer') throw new Error('answer expected')
  assert.match(long.answer.notice ?? '', /truncated extract/i)
})

test('MIME and Telegram multipart carry the original bytes and exact comment', async () => {
  const bytes = new Uint8Array([5, 12, 240, 127])
  const attachment = { name: 'Devis été.txt', mime: 'text/plain', bytes }
  const mail = buildEmail({
    to: ['review@example.test'],
    subject: 'Devis',
    text: 'Approved comment',
    attachment,
  })
  assert.match(mail, /multipart\/mixed/)
  assert.match(mail, /filename\*=UTF-8''Devis%20%C3%A9t%C3%A9.txt/)
  assert.match(mail, /\r\nBQzwfw==\r\n/)
  const telegram = createTelegramApi('fixture', async (_url, init) => {
    const form = init?.body as FormData
    const file = form.get('document') as File
    assert.equal(file.name, attachment.name)
    assert.equal(form.get('caption'), 'Approved comment')
    assert.deepEqual(new Uint8Array(await file.arrayBuffer()), bytes)
    return Response.json({ ok: true, result: { message_id: 10 } })
  })
  assert.equal(await telegram.sendDocument!({ chatId: -100, caption: 'Approved comment', attachment }), 10)
})

test('original review pins content; ambiguous recipient, mutation and replay cannot send', async () => {
  const w = makeWorld()
  let sent = 0
  w.mail.send = async (_to, _subject, text, attachment) => {
    sent++
    assert.equal(text, 'Approved comment')
    assert.match(new TextDecoder().decode(attachment?.bytes), /4 800 EUR/)
  }
  await w.desk.saveContacts([
    { name: 'Alex One', email: 'one@example.test' },
    { name: 'Alex Two', email: 'two@example.test' },
  ])
  const share = {
    id: 'drive:quote',
    mode: 'original',
    medium: 'gmail',
    to: 'Alex',
    comment: 'Approved comment',
  } as const
  await assert.rejects(w.desk.shareFile(share), /Several contacts/)
  const draft = await w.desk.shareFile({ ...share, to: 'one@example.test' })
  assert.match(draft.target, /one@example.test/)
  assert.match(draft.body, /text\/plain · \d+ bytes/)
  assert.match(draft.body, /Approved comment/)
  const download = w.docs.download!
  w.docs.download = async id => ({ ...(await download(id)), bytes: new Uint8Array([1]) })
  await assert.rejects(w.desk.confirm(draft.id), /changed after review/)
  w.docs.download = download
  await assert.rejects(w.desk.confirm(draft.id), /expired or already handled/)
  assert.equal(sent, 0)
  const revoked = await w.desk.shareFile({ ...share, to: 'one@example.test' })
  w.docs.download = async () => {
    throw new Error('fixture permission revoked')
  }
  await assert.rejects(w.desk.confirm(revoked.id), /Check access/)
  assert.equal(sent, 0)
  w.docs.download = download
  const next = await w.desk.shareFile({ ...share, to: 'one@example.test' })
  const claims = await Promise.allSettled(Array.from({ length: 4 }, () => w.desk.confirm(next.id)))
  assert.equal(claims.filter(c => c.status === 'fulfilled').length, 1)
  assert.equal(sent, 1)
})

test('definitive Telegram rejection and uncertain Gmail delivery never replay a file', async () => {
  const w = makeWorld()
  await pairAndWatch(w)
  w.telegram.sendDocument = async () => {
    throw new DeliveryRejected('fixture rejection')
  }
  const draft = await w.desk.shareFile({
    id: 'drive:quote',
    mode: 'original',
    medium: 'telegram',
    to: 'Work Group',
    comment: 'Check the quote',
  })
  assert.equal((await w.desk.confirm(draft.id)).steps?.[0].status, 'rejected')
  await assert.rejects(w.desk.confirm(draft.id), /already handled/)
  w.mail.send = async () => {
    throw new Error('fixture timeout')
  }
  const email = await w.desk.shareFile({
    id: 'drive:quote',
    mode: 'original',
    medium: 'gmail',
    to: 'Anna',
    comment: 'Check the quote',
  })
  assert.equal((await w.desk.confirm(email.id)).steps?.[0].status, 'uncertain')
  await assert.rejects(w.desk.confirm(email.id), /already handled/)
})
