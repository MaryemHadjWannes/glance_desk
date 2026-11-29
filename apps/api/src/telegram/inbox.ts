// Telegram side of the app: who the owner is, which chats are watched, and the unread messages.
//
// Privacy rules enforced here (and covered by tests):
//  • Only chats the owner explicitly watches are stored; everything else is dropped on arrival.
//  • Only the owner can change what is watched (pairing code, or TG_OWNER_ID).
//  • Messages expire (MESSAGE_TTL_HOURS), are capped in number and length, and /forget wipes them.
import type { ChatKind, ChatMessage, KnownChat, TelegramStatus } from '@glance/shared'
import type { Store } from '../store'

// ---- Telegram update shapes (only the fields we read) ----

export type TgUser = {
  id: number
  first_name?: string
  last_name?: string
  username?: string
  is_bot?: boolean
}
export type TgChat = {
  id: number
  type: 'private' | 'group' | 'supergroup' | 'channel'
  title?: string
} & TgUser
export type TgMessage = {
  message_id: number
  message_thread_id?: number
  date: number
  chat: TgChat
  from?: TgUser
  sender_chat?: { title?: string }
  text?: string
  caption?: string
  voice?: { file_id: string; duration?: number }
  /** A file (used for /presentation notes in .txt or .md). */
  document?: { file_id: string; file_name?: string; mime_type?: string; file_size?: number }
  business_connection_id?: string
}
export type TgCallback = {
  id: string
  from: TgUser
  data?: string
  message?: { message_id: number; chat: { id: number } }
}
export type TgUpdate = {
  update_id: number
  message?: TgMessage
  channel_post?: TgMessage
  business_message?: TgMessage
  my_chat_member?: { chat: TgChat; new_chat_member?: { status: string } }
  callback_query?: TgCallback
}

// ---- storage keys ----

const KEY = {
  owner: 'tg:owner',
  chats: 'tg:chats',
  messages: 'tg:messages',
  pair: 'tg:pair',
  lastUpdate: 'tg:last-update',
}
export const HELP = [
  'Glance Desk · your work assistant',
  '',
  '/next · /brief · /mail · /digest · /calendar',
  '/ask <question> · /task <title> · /ai · /actions (review and history)',
  '/notes · /presentation · /slides · /files · /tasks',
  '/contacts · /team: who to email, invite and remind',
  '📄 Send a file (PDF, Word, PowerPoint, text): I summarise it for your glasses.',
  'Or just type: "which day is busiest next week?", "note: Tom owns pricing", "move my next meeting by 30 minutes".',
  '',
  'Chats: /chats · /watch N · /unwatch N · /forget',
].join('\n')
/** Stored for a voice note until it is transcribed (or forever without speech-to-text). */
export const VOICE_PLACEHOLDER = (seconds = 0) =>
  `🎤 Voice message (${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')})`
const MAX_MESSAGES = 120
const MAX_TEXT = 600
const PAIR_TTL_S = 600

type Owner = { id: number; name: string }
type Pair = { code: string; expiresAt: number }

export type Reply = {
  chatId: number
  text: string
  buttons?: { text: string; data: string }[][]
  /** Edit this message of the bot instead of sending a new one. */
  editMessageId?: number
  /** Answer this inline-button press (toast text = `toast`). */
  callbackId?: string
  toast?: string
}

const displayName = (u?: TgUser): string | undefined =>
  u ? [u.first_name, u.last_name].filter(Boolean).join(' ') || u.username : undefined

const kindOf = (t: TgChat['type']): ChatKind =>
  t === 'private' ? 'private' : t === 'channel' ? 'channel' : 'group'

const chatTitle = (c: TgChat): string => c.title ?? displayName(c) ?? `Chat ${c.id}`

export type InboxOptions = { store: Store; now?: () => number; ttlMs: number; ownerId?: number }

export class Inbox {
  private readonly store: Store
  private readonly now: () => number
  private readonly ttlMs: number
  private readonly presetOwner?: number

  constructor(o: InboxOptions) {
    this.store = o.store
    this.now = o.now ?? Date.now
    this.ttlMs = o.ttlMs
    this.presetOwner = o.ownerId
  }

  // ---------- owner and pairing ----------

  async owner(): Promise<Owner | undefined> {
    return (
      (await this.store.get<Owner>(KEY.owner)) ??
      (this.presetOwner ? { id: this.presetOwner, name: 'Owner' } : undefined)
    )
  }

  async createPairCode(): Promise<Pair> {
    const bytes = crypto.getRandomValues(new Uint8Array(4))
    const code = [...bytes]
      .map(b => (b % 36).toString(36))
      .join('')
      .toUpperCase()
    const pair = { code, expiresAt: this.now() + PAIR_TTL_S * 1000 }
    await this.store.put(KEY.pair, pair, PAIR_TTL_S)
    return pair
  }

  private async claim(code: string, user: TgUser): Promise<boolean> {
    const pair = await this.store.get<Pair>(KEY.pair)
    if (!pair || pair.expiresAt < this.now() || pair.code !== code.trim().toUpperCase()) return false
    await this.store.put(KEY.owner, { id: user.id, name: displayName(user) ?? 'Owner' })
    await this.store.delete(KEY.pair)
    return true
  }

  // ---------- chats ----------

  async chats(): Promise<KnownChat[]> {
    const map = (await this.store.get<Record<string, KnownChat>>(KEY.chats)) ?? {}
    // Stable order: /chats numbers must not shift between /chats and /watch N.
    return Object.values(map).sort((a, b) => a.title.localeCompare(b.title) || a.id - b.id)
  }

  private async saveChat(chat: KnownChat): Promise<void> {
    const map = (await this.store.get<Record<string, KnownChat>>(KEY.chats)) ?? {}
    map[String(chat.id)] = chat
    await this.store.put(KEY.chats, map)
  }

  async setWatched(chatId: number, watched: boolean): Promise<KnownChat | undefined> {
    const chat = (await this.chats()).find(c => c.id === chatId)
    if (!chat) return undefined
    const next = { ...chat, watched }
    await this.saveChat(next)
    if (!watched) await this.dropMessages(m => m.chatId === chatId)
    return next
  }

  // ---------- messages ----------

  private async load(): Promise<ChatMessage[]> {
    const cutoff = this.now() - this.ttlMs
    return ((await this.store.get<ChatMessage[]>(KEY.messages)) ?? []).filter(m => m.at >= cutoff)
  }

  /** Unread messages, oldest first (the order people read a conversation). */
  async unread(): Promise<ChatMessage[]> {
    return (await this.load()).filter(m => !m.read).sort((a, b) => a.at - b.at)
  }

  async get(id: string): Promise<ChatMessage | undefined> {
    return (await this.load()).find(m => m.id === id)
  }

  /** The few messages before `message` in the same chat, for reply context. */
  async thread(message: ChatMessage, limit = 4): Promise<ChatMessage[]> {
    return (await this.load())
      .filter(m => m.chatId === message.chatId && m.at < message.at)
      .sort((a, b) => a.at - b.at)
      .slice(-limit)
  }

  async markRead(ids: string[]): Promise<void> {
    const set = new Set(ids)
    const all = await this.load()
    await this.store.put(
      KEY.messages,
      all.map(m => (set.has(m.id) ? { ...m, read: true } : m)),
    )
  }

  /** Recent messages (read or not) from watched chats, newest last. */
  async recent(sinceMs: number, limit: number): Promise<ChatMessage[]> {
    const cutoff = this.now() - sinceMs
    return (await this.load())
      .filter(m => m.at >= cutoff)
      .sort((a, b) => a.at - b.at)
      .slice(-limit)
  }

  private async dropMessages(pred: (m: ChatMessage) => boolean): Promise<number> {
    const all = await this.load()
    const keep = all.filter(m => !pred(m))
    await this.store.put(KEY.messages, keep)
    return all.length - keep.length
  }

  // ---------- webhook ----------

  /** Telegram retries webhooks that were slow to answer: true the first time an update is seen. */
  async fresh(updateId: number): Promise<boolean> {
    const last = await this.store.get<number>(KEY.lastUpdate)
    if (typeof last === 'number' && updateId <= last) return false
    await this.store.put(KEY.lastUpdate, updateId)
    return true
  }

  /** Handles one Telegram update. Returns messages the bot should send (command replies). */
  async ingest(update: TgUpdate, checked = false): Promise<Reply[]> {
    if (!checked && !(await this.fresh(update.update_id))) return []

    if (update.my_chat_member) {
      const { chat, new_chat_member } = update.my_chat_member
      if (
        chat.type !== 'private' &&
        new_chat_member?.status !== 'left' &&
        new_chat_member?.status !== 'kicked'
      ) {
        await this.remember(chat)
      }
      return []
    }

    const msg = update.message ?? update.channel_post ?? update.business_message
    if (!msg) return []

    if (msg.chat.type === 'private' && !msg.business_connection_id) return this.direct(msg)

    const known = await this.remember(msg.chat)
    // Owner command inside a group: "/watch" or "/unwatch" applies to that group.
    const text = msg.text ?? msg.caption ?? (msg.voice ? VOICE_PLACEHOLDER(msg.voice.duration) : '')
    if (msg.from && /^\/(un)?watch(@\w+)?\s*$/i.test(text)) {
      if ((await this.owner())?.id !== msg.from.id) return []
      const on = !/^\/unwatch/i.test(text)
      await this.setWatched(msg.chat.id, on)
      return [
        {
          chatId: msg.chat.id,
          text: on
            ? 'Watching this chat. Its messages can appear on your glasses.'
            : 'Stopped watching this chat.',
        },
      ]
    }
    if (!known.watched || !text.trim() || msg.from?.is_bot) return []
    // The owner's own messages (also echoed in Business chats) are not "new messages".
    if (msg.from && (await this.owner())?.id === msg.from.id) return []
    await this.append(msg, known)
    return []
  }

  /** Commands the owner sends the bot in a private chat. */
  private async direct(msg: TgMessage): Promise<Reply[]> {
    const chatId = msg.chat.id
    const user = msg.from
    const text = (msg.text ?? '').trim()
    if (!user) return []
    const say = (t: string): Reply[] => [{ chatId, text: t }]
    const owner = await this.owner()

    const start = /^\/start(?:@\w+)?\s+(\S+)/i.exec(text)
    if (start) {
      if (!(await this.claim(start[1], user)))
        return say('That pairing code is invalid or expired. Get a new one on the companion page.')
      return say(
        'Linked. Add me to your work groups and channels, then send /chats here to pick which ones to watch.',
      )
    }
    if (!owner || owner.id !== user.id) {
      // Never reveal anything to strangers.
      return say(
        owner
          ? 'This bot is private.'
          : 'Open the companion page, get a pairing code, then send /start CODE.',
      )
    }

    if (/^\/chats(@\w+)?$/i.test(text)) {
      const chats = await this.chats()
      if (!chats.length)
        return say(
          'No chats yet. Add me to a group (disable privacy mode in BotFather) or make me admin of a channel.',
        )
      return say(
        chats.map((c, i) => `${i + 1}. ${c.watched ? '● ' : '○ '}${c.title} (${c.kind})`).join('\n') +
          '\n\n/watch N · /unwatch N',
      )
    }
    const pick = /^\/(un)?watch(?:@\w+)?\s+(\d+)$/i.exec(text)
    if (pick) {
      const chat = (await this.chats())[Number(pick[2]) - 1]
      if (!chat) return say('No chat with that number. Send /chats.')
      const on = !pick[1]
      await this.setWatched(chat.id, on)
      return say(`${on ? 'Watching' : 'Stopped watching'} ${chat.title}.`)
    }
    if (/^\/forget(@\w+)?$/i.test(text)) {
      const n = await this.dropMessages(() => true)
      return say(`Deleted ${n} stored message(s).`)
    }
    return say(HELP)
  }

  private async remember(chat: TgChat): Promise<KnownChat> {
    const prev = (await this.chats()).find(c => c.id === chat.id)
    // New chats start unwatched, Business (personal) chats included: the owner opts in.
    const next: KnownChat = {
      id: chat.id,
      title: chatTitle(chat),
      kind: kindOf(chat.type),
      watched: prev?.watched ?? false,
      lastSeen: this.now(),
    }
    await this.saveChat(next)
    return next
  }

  private async append(msg: TgMessage, chat: KnownChat): Promise<void> {
    const entry: ChatMessage = {
      id: `${chat.id}:${msg.message_id}`,
      chatId: chat.id,
      chatTitle: chat.title,
      chatKind: chat.kind,
      from: displayName(msg.from) ?? msg.sender_chat?.title,
      text: (msg.text ?? msg.caption ?? (msg.voice ? VOICE_PLACEHOLDER(msg.voice.duration) : ''))
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, MAX_TEXT),
      ...(msg.voice && !msg.text && { voiceFileId: msg.voice.file_id }),
      at: msg.date * 1000,
      messageId: msg.message_id,
      threadId: msg.message_thread_id,
      businessConnectionId: msg.business_connection_id,
      read: false,
    }
    const all = await this.load()
    if (all.some(m => m.id === entry.id)) return
    await this.store.put(KEY.messages, [...all, entry].slice(-MAX_MESSAGES))
  }

  /** A card the bot made itself (a file summary): shown with the chats, read-only. */
  async post(entry: ChatMessage): Promise<void> {
    const all = await this.load()
    await this.store.put(
      KEY.messages,
      [...all, { ...entry, text: entry.text.slice(0, MAX_TEXT) }].slice(-MAX_MESSAGES),
    )
  }

  /** Replaces a stored message's text (voice note → its transcript). */
  async setText(id: string, text: string): Promise<void> {
    const all = await this.load()
    await this.store.put(
      KEY.messages,
      all.map(m =>
        m.id === id ? { ...m, text: text.slice(0, MAX_TEXT), voiceFileId: undefined, transcribed: true } : m,
      ),
    )
  }

  // ---------- status ----------

  async status(opts: { enabled: boolean; demo: boolean; botUsername?: string }): Promise<TelegramStatus> {
    const owner = await this.owner()
    return { ...opts, linked: !!owner, ownerName: owner?.name, chats: await this.chats() }
  }
}
