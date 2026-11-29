// The Telegram bot as a second remote for the same desk. The glasses are for a glance; the bot is
// for when your phone is already in your hand, and it reuses every rule of the desk:
//
//   /next /brief /mail /digest /ask /task /ai, or plain text ("move my next meeting by 30 minutes")
//   Writes come back as a draft with ✅ / ✖ inline buttons: nothing is sent until you press ✅.
//   Receipts: what you confirm on the glasses is posted here, so every write leaves a trace.
//   Voice notes in watched chats are transcribed, so they can be read on the glasses.
//   A voice note sent to the bot is a spoken command.
//
// Only the owner (paired with a one-time code) gets answers. Inbox commands (/start, /chats,
// /watch, /forget) and group traffic go to the Inbox, which enforces the privacy rules.
import { MAX_FILE_BYTES, extractText, kindOf, readable } from '../domain/extract'
import { parseContacts } from '../env'
import type { AiStatus, Deck, Draft } from '@glance/shared'
import { DECK_HELP } from '../domain/deck'
import type { Desk } from '../desk'
import type { TelegramApi } from './api'
import { HELP, type Inbox, type Reply, type TgCallback, type TgMessage, type TgUpdate } from './inbox'

/** Commands the Inbox owns. Everything else the owner writes in private goes to the assistant. */
const INBOX_COMMANDS = /^\/(start|chats|watch|unwatch|forget)\b/i
/** Telegram drafts live longer than on the glasses: you are reading a phone, not glancing. */
export const BOT_DRAFT_TTL_MS = 10 * 60_000
const MAX_VOICE_PER_UPDATE = 3

export type Transcriber = (audio: Uint8Array, name: string) => Promise<string>

export type BotDeps = {
  inbox: Inbox
  desk: Desk
  telegram: TelegramApi
  /** Speech-to-text for voice notes; undefined = voice notes stay as "🎤 Voice message". */
  transcribe?: Transcriber
  now?: () => number
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s)
const hhmm = (iso: string) => {
  const m = /T(\d{2}):(\d{2})/.exec(iso)
  return m ? `${m[1]}:${m[2]}` : iso
}

const draftText = (d: Draft) =>
  [
    `📝 ${d.title}`,
    `→ ${d.target}${d.engine ? ` · drafted by ${d.engine}` : ''}`,
    '',
    d.body,
    '',
    'Nothing is sent until you press ✅.',
  ].join('\n')

const draftButtons = (d: Draft) => [
  [
    {
      text: d.kind === 'reply' || d.kind === 'email' || d.kind === 'notes' ? '✅ Send' : '✅ Confirm',
      data: `ok:${d.id}`,
    },
    { text: '✖ Cancel', data: `no:${d.id}` },
  ],
]

const deckSaved = (deck: Deck, fresh = true) =>
  [
    `🎤 ${deck.title} · ${deck.slides.length} slide${deck.slides.length === 1 ? '' : 's'}${fresh ? ' saved' : ''}`,
    ...deck.slides
      .slice(0, 12)
      .map((s, i) => `${i + 1}. ${clip(s.title, 40)}${s.notes ? '' : ' (no notes)'}`),
    ...(deck.slides.length > 12 ? [`… and ${deck.slides.length - 12} more`] : []),
    '',
    'On your glasses: menu → Slides. Tap = next, double-tap = back.',
  ].join('\n')

function reviewMessages(chatId: number, draft: Draft): Reply[] {
  const parts: string[] = []
  let part = ''
  for (const ch of draftText(draft)) {
    if (part.length + ch.length > 3500) {
      parts.push(part)
      part = ''
    }
    part += ch
  }
  parts.push(part)
  return parts.map((text, i) => ({
    chatId,
    text,
    ...(i === parts.length - 1 && { buttons: draftButtons(draft) }),
  }))
}

export class Bot {
  private readonly now: () => number

  constructor(private readonly d: BotDeps) {
    this.now = d.now ?? Date.now
  }

  /** One Telegram update → the bot's replies. Each update is processed once. */
  async handle(update: TgUpdate): Promise<Reply[]> {
    if (!(await this.d.inbox.fresh(update.update_id))) return []
    if (update.callback_query) return this.callback(update.callback_query)

    const m = update.message
    if (m && m.chat.type === 'private' && !m.business_connection_id && m.from) {
      const owner = await this.d.inbox.owner()
      const text = (m.text ?? '').trim()
      if (owner && owner.id === m.from.id) {
        if (m.voice) return this.voiceCommand(m)
        if (m.document)
          return /^\/(presentation|slides)\b/i.test((m.caption ?? '').trim())
            ? this.deckFile(m)
            : this.fileSummary(m)
        if (text && !INBOX_COMMANDS.test(text)) return this.command(m.chat.id, text)
        if (/^\/start(@\w+)?$/i.test(text)) return [{ chatId: m.chat.id, text: HELP }]
      }
    }
    // "/team" inside a group, from the owner: this group becomes the team group (and is watched).
    if (m && m.chat.type !== 'private' && m.from && /^\/team(@\w+)?\s*$/i.test((m.text ?? '').trim())) {
      if ((await this.d.inbox.owner())?.id === m.from.id) {
        await this.d.inbox.ingest({ ...update, message: { ...m, text: '/watch' } }, true)
        await this.d.desk.setTeamChat(m.chat.id)
        return [
          {
            chatId: m.chat.id,
            text: '👥 This is your team group. New meetings, moved meetings, reminders and shared files are posted here, after your YES on the glasses.',
          },
        ]
      }
      return []
    }
    const replies = await this.d.inbox.ingest(update, true)
    await this.transcribePending()
    return replies
  }

  // ---------- commands ----------

  private async command(chatId: number, raw: string): Promise<Reply[]> {
    const say = (text: string, buttons?: Reply['buttons']): Reply[] => [{ chatId, text, buttons }]
    const m = /^\/(\w+)(?:@\w+)?\s*([\s\S]*)$/.exec(raw)
    const cmd = m?.[1] ?? ''
    const arg = m?.[2] ?? ''
    try {
      switch (cmd.toLowerCase()) {
        case 'help':
          return say(HELP)
        case 'next':
          return say(await this.next())
        case 'brief': {
          const b = await this.d.desk.brief()
          return say(
            `🗒 Brief${b.engine ? ` · ${b.engine}` : ''}\n${b.lines.map(l => `• ${l}`).join('\n')}\n\nfrom ${b.sources.join(' · ')}`,
          )
        }
        case 'digest': {
          const g = await this.d.desk.digest()
          return say(
            g.lines.length
              ? `📰 Digest · ${g.count} unread${g.engine ? ` · ${g.engine}` : ''}\n${g.lines.map(l => `• ${l}`).join('\n')}`
              : 'Nothing new. 🎉',
          )
        }
        case 'mail':
          return this.mail(chatId)
        case 'calendar':
        case 'week':
          return this.free(chatId, arg.trim() || 'which day is busiest this week')
        case 'notes':
          return this.notes(chatId)
        case 'presentation':
        case 'present':
        case 'diapo': {
          const [title = '', ...rest] = arg.split('\n')
          if (!rest.join('').trim()) return say(DECK_HELP)
          return say(deckSaved(await this.d.desk.saveDeck(title, rest.join('\n'), 'telegram')))
        }
        case 'slides': {
          const deck = await this.d.desk.deck()
          return say(deck ? deckSaved(deck, false) : `No presentation yet.\n\n${DECK_HELP}`)
        }
        case 'ai':
          return arg.trim() ? this.free(chatId, `use ${arg}`) : this.aiPicker(chatId)
        case 'contacts':
        case 'contact':
          return this.contacts(chatId, arg)
        case 'team':
          return this.teamPicker(chatId)
        case 'tasks':
        case 'todo':
          return this.tasks(chatId)
        case 'actions': {
          const actions = (await this.d.desk.drafts.history()).slice(0, 10)
          return say(
            actions.map(a => `${a.kind} · ${a.status}${a.message ? ' · ' + a.message : ''}`).join('\n') ||
              'No recent actions.',
            actions
              .filter(a => a.status === 'pending')
              .map(a => [{ text: 'Review ' + a.kind, data: 'review:' + a.id }]),
          )
        }
        case 'files':
          return this.files(chatId)
        case 'ask':
          return arg.trim() ? this.free(chatId, arg) : say('Ask me something: /ask when is the launch?')
        case 'task':
          return arg.trim()
            ? this.free(chatId, `add task ${arg}`)
            : say('What should I add? /task order the badges')
        case '':
          return this.free(chatId, raw)
        default:
          return say(HELP)
      }
    } catch (err) {
      return say(`⚠️ ${(err as Error).message}`)
    }
  }

  /** Plain text: the same parser as the glasses (task, move, switch AI, or a question). */
  private async free(chatId: number, text: string): Promise<Reply[]> {
    try {
      const res = await this.d.desk.command(text)
      if (res.kind === 'done') return [{ chatId, text: `✓ ${res.message}` }]
      if (res.kind === 'answer') {
        const a = res.answer
        return [
          {
            chatId,
            text: a.found
              ? `💡 ${a.answer}\nfrom ${a.source}${a.engine ? ` · ${a.engine}` : ''}`
              : 'Not in your notes. Nothing was guessed.',
          },
        ]
      }
      const draft = await this.d.desk.hold(res.draft.id, BOT_DRAFT_TTL_MS)
      return reviewMessages(chatId, draft)
    } catch (err) {
      return [{ chatId, text: `⚠️ ${(err as Error).message}` }]
    }
  }

  /** /contacts · /contacts add Anna Roy anna@x.com @annaroy */
  private async contacts(chatId: number, arg: string, edit?: number): Promise<Reply[]> {
    const add = /^add\s+(.+)$/is.exec(arg.trim())
    if (add) {
      const more = parseContacts(add[1].replace(/\n/g, ';'))
      if (!more.length)
        return [{ chatId, text: 'Write it like this: /contacts add Anna Roy anna@example.com @annaroy' }]
      await this.d.desk.saveContacts([...(await this.d.desk.contacts()), ...more])
    }
    const list = await this.d.desk.contacts()
    const text = list.length
      ? [
          `👥 Saved contacts · ${list.length}`,
          ...list.map((c, i) => `${i + 1}. ${c.name} · ${c.email}${c.telegram ? ` · ${c.telegram}` : ''}`),
          '',
          'Say on the glasses: "email Anna: …", "remind the team about …", "add a meeting … with the team".',
          'Add one: /contacts add Name email@example.com @username',
        ].join('\n')
      : 'No saved contacts yet.\nAdd one: /contacts add Anna Roy anna@example.com @annaroy'
    const buttons = list
      .slice(0, 8)
      .map((c, i) => [{ text: `✖ Remove ${c.name.split(' ')[0]}`, data: `cr:${i}` }])
    return [{ chatId, text, buttons, editMessageId: edit }]
  }

  /** /team: which watched group gets reminders, invitations and "moved to" messages. */
  private async teamPicker(chatId: number, edit?: number, callbackId?: string): Promise<Reply[]> {
    const groups = (await this.d.inbox.chats()).filter(c => c.watched && c.kind === 'group')
    const team = await this.d.desk.teamChat()
    if (!groups.length)
      return [{ chatId, text: 'Watch a group first: add me to it, then send /watch there.', callbackId }]
    return [
      {
        chatId,
        text: `👥 Team group: ${team?.title ?? 'none'}\nReminders, new meetings and moved meetings are posted there.`,
        buttons: groups
          .slice(0, 8)
          .map(g => [{ text: `${g.id === team?.id ? '● ' : ''}${clip(g.title, 30)}`, data: `tm:${g.id}` }]),
        editMessageId: edit,
        callbackId,
      },
    ]
  }

  /** /tasks: the Notion Tasks database; a button ticks or unticks. */
  private async tasks(chatId: number, edit?: number, callbackId?: string, toast?: string): Promise<Reply[]> {
    const list = (await this.d.desk.tasks()).slice(0, 10)
    if (!list.length) return [{ chatId, text: '☑ No tasks (or NOTION_TASKS_DB is not set).', callbackId }]
    return [
      {
        chatId,
        text: [
          `☑ Tasks · ${list.filter(t => !t.done).length} open`,
          ...list.map(t => `${t.done ? '☑' : '☐'} ${t.title}`),
        ].join('\n'),
        buttons: list.map(t => [{ text: `${t.done ? '☑' : '☐'} ${clip(t.title, 34)}`, data: `tk:${t.id}` }]),
        editMessageId: edit,
        callbackId,
        toast,
      },
    ]
  }

  /** /files: files sent to the bot and the Drive folder; a button shows the summary. */
  private async files(chatId: number): Promise<Reply[]> {
    const list = (await this.d.desk.files()).slice(0, 8)
    if (!list.length) return [{ chatId, text: '📄 No files yet. Send me a PDF, Word or PowerPoint file.' }]
    return [
      {
        chatId,
        text: [
          `📄 Files · ${list.filter(f => !f.opened).length} new`,
          ...list.map(
            f => `${f.opened ? '○' : '●'} ${f.name} · ${f.source === 'drive' ? 'Drive' : 'Telegram'}`,
          ),
        ].join('\n'),
        buttons: list.map(f => [{ text: `${f.opened ? '' : '● '}${clip(f.name, 36)}`, data: `fo:${f.id}` }]),
      },
    ]
  }

  private async notes(chatId: number): Promise<Reply[]> {
    const notes = await this.d.desk.notes()
    if (!notes.lines.length)
      return [
        { chatId, text: `🗒 No notes for ${notes.title} yet.\nType or say "note: …" here or on the glasses.` },
      ]
    const groups = (await this.d.inbox.chats()).filter(c => c.watched && c.kind !== 'channel').slice(0, 2)
    return [
      {
        chatId,
        text: `🗒 ${notes.title} · ${notes.lines.length} note${notes.lines.length === 1 ? '' : 's'}\n${notes.lines.map(l => `• ${l.text}`).join('\n')}`,
        buttons: [
          [{ text: '📤 Share here', data: 'ns:me' }],
          ...groups.map(g => [{ text: `📤 Share to ${clip(g.title, 24)}`, data: `ns:${g.id}` }]),
        ],
      },
    ]
  }

  /**
   * Any other file sent to the bot: read it, summarise it, put the summary on the glasses.
   * PDF, Word (.docx), PowerPoint (.pptx), text, Markdown, CSV, JSON, HTML; up to 5 MB.
   */
  private async fileSummary(m: TgMessage): Promise<Reply[]> {
    const doc = m.document!
    const name = doc.file_name ?? 'file'
    const say = (text: string): Reply[] => [{ chatId: m.chat.id, text }]
    if (!kindOf(name, doc.mime_type))
      return say(
        `📄 I can summarise PDF, Word (.docx), PowerPoint (.pptx), text, Markdown, CSV and HTML files.\n“${clip(name, 60)}” is not one of them.`,
      )
    if ((doc.file_size ?? 0) > MAX_FILE_BYTES)
      return say('📄 That file is over 5 MB. Send a smaller one, or paste the part that matters.')
    const bytes = await this.d.telegram.download?.(doc.file_id, MAX_FILE_BYTES)
    if (!bytes) return say('📄 I could not download that file. Try again in a moment.')
    let text = ''
    try {
      text = (await extractText(bytes, name, doc.mime_type)).text
    } catch {
      return say(`📄 I could not open “${clip(name, 60)}”. Is it a valid file?`)
    }
    if (!readable(text))
      return say(
        `📄 “${clip(name, 60)}” has no readable text (a scanned PDF?). Send a text version and I will summarise it.`,
      )
    try {
      const { lines, engine } = await this.d.desk.summarizeFile(name, text, doc.file_id, {
        mime: doc.mime_type,
        size: doc.file_size,
      })
      return say(
        [
          `📄 ${name} · summary by ${engine}`,
          ...lines.map(l => `• ${l}`),
          '',
          '👓 On your glasses: menu → Files.',
          'Speaker notes instead? Send it again with the caption /presentation.',
        ].join('\n'),
      )
    } catch (err) {
      return say(`⚠️ ${(err as Error).message}`)
    }
  }

  /** A .txt or .md file sent with /presentation: presenter notes. The caption may hold the title. */
  private async deckFile(m: TgMessage): Promise<Reply[]> {
    const doc = m.document!
    const say = (text: string): Reply[] => [{ chatId: m.chat.id, text }]
    const name = doc.file_name ?? ''
    if (!/\.(txt|md|markdown)$/i.test(name) && !/^text\//.test(doc.mime_type ?? ''))
      return say(
        'Speaker notes: send a .txt or .md file with the caption /presentation, or a message starting with /presentation.',
      )
    if ((doc.file_size ?? 0) > 200_000) return say('That file is too big for speaker notes (200 KB max).')
    const bytes = await this.d.telegram.download?.(doc.file_id)
    if (!bytes) return say('I could not download that file. Try again, or paste the notes in a message.')
    const caption = (m.caption ?? '').replace(/^\/\w+(@\w+)?\s*/, '').trim()
    const title = caption || name.replace(/\.(txt|md|markdown)$/i, '')
    try {
      return say(deckSaved(await this.d.desk.saveDeck(title, new TextDecoder().decode(bytes), 'telegram')))
    } catch (err) {
      return say(`⚠️ ${(err as Error).message}`)
    }
  }

  private async next(): Promise<string> {
    const home = await this.d.desk.home()
    const m = home.meeting
    if (!m)
      return home.services.calendar
        ? 'No more meetings in the next 36 hours.'
        : 'Google Calendar is not connected.'
    const mins = Math.round((Date.parse(m.startIso) - this.now()) / 60_000)
    const when = mins <= 0 ? 'now' : mins < 90 ? `in ${mins} min` : `at ${hhmm(m.startIso)}`
    return [
      `📅 ${m.title}`,
      `${hhmm(m.startIso)}–${hhmm(m.endIso)} · ${when}`,
      ...(m.location ? [`📍 ${m.location}`] : []),
      ...(m.attendees.length ? [`👥 ${m.attendees.slice(0, 4).join(', ')}`] : []),
      '',
      '/brief for a 3-line brief',
    ].join('\n')
  }

  private async mail(chatId: number): Promise<Reply[]> {
    const { emails } = await this.d.desk.mail()
    if (!emails.length) return [{ chatId, text: '📭 Inbox clear: nothing to act on.' }]
    const lines = emails.map(
      (e, i) =>
        `${i + 1}. ${e.important ? '★ ' : ''}${e.from} · ${clip(e.subject, 50)}\n   ${clip(e.gist ?? e.snippet, 90)}`,
    )
    const buttons = emails.slice(0, 4).map((e, i) => [
      { text: `✍️ Reply ${i + 1}`, data: `mr:${e.id}` },
      { text: `🗄 Archive ${i + 1}`, data: `ma:${e.id}` },
    ])
    return [{ chatId, text: `📥 Gmail · ${emails.length} to act on\n\n${lines.join('\n')}`, buttons }]
  }

  private async aiPicker(
    chatId: number,
    edit?: number,
    callbackId?: string,
    toast?: string,
  ): Promise<Reply[]> {
    const s: AiStatus = await this.d.desk.aiStatus()
    const active = s.engines.find(e => e.id === s.active)
    const text = [
      `🤖 Assistant: ${active?.label ?? '—'}${active ? ` (${active.via === 'demo' ? 'demo' : active.model})` : ''}`,
      '',
      ...s.engines.map(
        e =>
          `${e.id === s.active ? '●' : e.available ? '○' : '·'} ${e.label}${e.available ? '' : ' (no key)'}`,
      ),
    ].join('\n')
    const buttons = [
      s.engines
        .filter(e => e.available)
        .map(e => ({ text: `${e.id === s.active ? '● ' : ''}${e.label}`, data: `ai:${e.id}` })),
    ]
    return [{ chatId, text, buttons, editMessageId: edit, callbackId, toast }]
  }

  // ---------- inline buttons ----------

  private async callback(q: TgCallback): Promise<Reply[]> {
    const chatId = q.message?.chat.id ?? q.from.id
    const messageId = q.message?.message_id
    const owner = await this.d.inbox.owner()
    if (!owner || owner.id !== q.from.id)
      return [{ chatId, text: '', callbackId: q.id, toast: 'This bot is private.' }]
    const [kind, id = ''] = (q.data ?? '').split(':')
    const rest = (q.data ?? '').slice(kind.length + 1)
    const done = (text: string, toast?: string): Reply[] => [
      { chatId, text, editMessageId: messageId, callbackId: q.id, toast },
    ]
    try {
      switch (kind) {
        case 'review': {
          const pending = await this.d.desk.drafts.update(id, { op: 'review' })
          return [{ chatId, text: '', callbackId: q.id }, ...reviewMessages(chatId, pending!.draft)]
        }
        case 'ok': {
          const res = await this.d.desk.confirm(id, { silent: true })
          return done(`${res.ok ? '✅' : '⚠️'} ${res.message}`, res.message)
        }
        case 'no':
          await this.d.desk.cancel(id)
          return done('✖ Cancelled. Nothing was sent.', 'Cancelled')
        case 'ai': {
          const message = await this.d.desk.useEngine(id)
          return this.aiPicker(chatId, messageId, q.id, message)
        }
        case 'tk': {
          const task = (await this.d.desk.tasks()).find(t => t.id === rest)
          if (!task) return done('That task is gone.')
          const message = await this.d.desk.setTask(task.id, !task.done)
          return this.tasks(chatId, messageId, q.id, message)
        }
        case 'fo': {
          const file = await this.d.desk.openFile(rest)
          return [
            { chatId, text: '', callbackId: q.id },
            {
              chatId,
              text: [
                `📄 ${file.name}${file.engine ? ` · summary by ${file.engine}` : ''}`,
                ...(file.summary ?? ['No summary yet.']).map(l => `• ${l}`),
                ...(file.url ? ['', file.url] : []),
              ].join('\n'),
            },
          ]
        }
        case 'tm': {
          await this.d.desk.setTeamChat(Number(id))
          return this.teamPicker(chatId, messageId, q.id)
        }
        case 'cr': {
          const list = await this.d.desk.contacts()
          await this.d.desk.saveContacts(list.filter((_, i) => i !== Number(id)))
          return [
            { chatId, text: '', callbackId: q.id, toast: 'Removed' },
            ...(await this.contacts(chatId, '', messageId)),
          ]
        }
        case 'ns': {
          const chat = id === 'me' ? undefined : (await this.d.inbox.chats()).find(c => String(c.id) === id)
          const draft = await this.d.desk.hold(
            (await this.d.desk.notesDraft(chat?.title ?? 'me')).id,
            BOT_DRAFT_TTL_MS,
          )
          return [{ chatId, text: '', callbackId: q.id }, ...reviewMessages(chatId, draft)]
        }
        case 'mr':
        case 'ma': {
          const draft = await this.d.desk.hold(
            (await this.d.desk.emailDraft(id, kind === 'ma' ? 'archive' : undefined)).id,
            BOT_DRAFT_TTL_MS,
          )
          return [{ chatId, text: '', callbackId: q.id }, ...reviewMessages(chatId, draft)]
        }
        default:
          return [{ chatId, text: '', callbackId: q.id }]
      }
    } catch (err) {
      const message = (err as Error).message
      return kind === 'ok'
        ? done(`⚠️ ${message}`, message)
        : [{ chatId, text: '', callbackId: q.id, toast: message }]
    }
  }

  // ---------- voice ----------

  private async listen(fileId: string): Promise<string | undefined> {
    if (!this.d.transcribe || !this.d.telegram.download) return undefined
    const audio = await this.d.telegram.download(fileId)
    if (!audio) return undefined
    return (await this.d.transcribe(audio, 'voice.ogg').catch(() => '')).trim() || undefined
  }

  /** A voice note to the bot is a spoken command. */
  private async voiceCommand(m: TgMessage): Promise<Reply[]> {
    const text = m.voice && (await this.listen(m.voice.file_id))
    if (!text)
      return [
        { chatId: m.chat.id, text: 'I could not transcribe that voice note (speech-to-text is not set up).' },
      ]
    const replies = await this.free(m.chat.id, text)
    return [{ ...replies[0], text: `🎤 “${clip(text, 120)}”\n\n${replies[0].text}` }, ...replies.slice(1)]
  }

  /** Voice notes in watched chats become text, so they can be read at a glance. */
  private async transcribePending(): Promise<void> {
    if (!this.d.transcribe) return
    const pending = (await this.d.inbox.unread()).filter(m => m.voiceFileId).slice(-MAX_VOICE_PER_UPDATE)
    for (const msg of pending) {
      const text = await this.listen(msg.voiceFileId!)
      if (text) await this.d.inbox.setText(msg.id, `🎤 ${text}`)
    }
  }
}
