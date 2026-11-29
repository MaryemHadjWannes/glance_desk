// Minimal Telegram Bot API client: the calls this app needs.
// Messages are plain text (no parse_mode) so user input never breaks formatting.

import type { Attachment } from '../providers/types'
import { DeliveryRejected } from '../domain/workflow'

export type SendOptions = {
  checked?: boolean
  chatId: number
  text: string
  /** Reply in place to this message. */
  replyTo?: number
  /** Forum topic. */
  threadId?: number
  /** Telegram Business: send as the connected personal account. */
  businessConnectionId?: string
  /** Inline keyboard rows: { text, data } → callback_data. */
  buttons?: Button[][]
}

export type Button = { text: string; data: string }

export interface TelegramApi {
  /** Returns the new message id, or undefined if sending failed. */
  send(opts: SendOptions): Promise<number | undefined>
  /** Bot username without the @. */
  username(): Promise<string | undefined>
  /** Replaces the text (and the buttons: none unless given) of a message the bot sent. */
  edit(chatId: number, messageId: number, text: string, buttons?: Button[][]): Promise<void>
  /** Stops the spinner on an inline button, with an optional toast. */
  answerCallback(id: string, text?: string): Promise<void>
  /** A file the bot received; undefined when it is larger than `maxBytes` (default 2 MB). */
  download?(fileId: string, maxBytes?: number): Promise<Uint8Array | undefined>
  /** Re-sends a file the bot already has (by its file_id) with a caption. Returns the message id. */
  sendDocument?(
    opts: {
      chatId: number
      caption: string
      name?: string
    } & ({ fileId: string; attachment?: never } | { attachment: Attachment; fileId?: never }),
  ): Promise<number | undefined>
}

const keyboard = (rows?: Button[][]) =>
  rows?.length
    ? {
        reply_markup: {
          inline_keyboard: rows.map(r => r.map(b => ({ text: b.text, callback_data: b.data.slice(0, 64) }))),
        },
      }
    : {}

type Fetch = typeof fetch

export function createTelegramApi(token: string, fetchImpl: Fetch = fetch): TelegramApi {
  const call = async <T>(
    method: string,
    body: Record<string, unknown> | FormData,
    checked = false,
  ): Promise<T | undefined> => {
    try {
      const res = await fetchImpl(`https://api.telegram.org/bot${token}/${method}`, {
        method: 'POST',
        headers: body instanceof FormData ? undefined : { 'content-type': 'application/json' },
        body: body instanceof FormData ? body : JSON.stringify(body),
        signal: AbortSignal.timeout(10_000),
      })
      const data = (await res.json()) as { ok: boolean; result?: T; description?: string }
      if (checked && data.ok === false && [400, 403, 429].includes(res.status))
        throw new DeliveryRejected(`Telegram rejected the request (${res.status})`)
      if (!data.ok) console.warn(`telegram ${method}: ${res.status}`)
      return data.ok ? data.result : undefined
    } catch (err) {
      if (err instanceof DeliveryRejected) throw err
      console.warn(`telegram ${method}: connection failed`)
      return undefined
    }
  }

  let cachedUsername: string | undefined
  return {
    async send({ chatId, text, replyTo, threadId, businessConnectionId, buttons, checked }) {
      const msg = await call<{ message_id: number }>(
        'sendMessage',
        {
          chat_id: chatId,
          text: text.slice(0, 4000),
          disable_web_page_preview: true,
          ...keyboard(buttons),
          ...(replyTo && { reply_parameters: { message_id: replyTo, allow_sending_without_reply: true } }),
          ...(threadId && { message_thread_id: threadId }),
          ...(businessConnectionId && { business_connection_id: businessConnectionId }),
        },
        checked,
      )
      return msg?.message_id
    },
    async username() {
      return (cachedUsername ??= (await call<{ username?: string }>('getMe', {}))?.username)
    },
    async sendDocument({ chatId, fileId, caption, attachment }) {
      if (attachment) {
        const form = new FormData()
        form.set('chat_id', String(chatId))
        form.set('caption', caption)
        form.set(
          'document',
          new Blob([new Uint8Array(attachment.bytes)], { type: attachment.mime }),
          attachment.name,
        )
        return (await call<{ message_id: number }>('sendDocument', form, true))?.message_id
      }
      const msg = await call<{ message_id: number }>('sendDocument', {
        chat_id: chatId,
        document: fileId,
        caption: caption.slice(0, 1000),
      })
      return msg?.message_id
    },
    async edit(chatId, messageId, text, buttons) {
      await call('editMessageText', {
        chat_id: chatId,
        message_id: messageId,
        text: text.slice(0, 4000),
        ...keyboard(buttons),
      })
    },
    async answerCallback(id, text) {
      await call('answerCallbackQuery', { callback_query_id: id, ...(text && { text: text.slice(0, 190) }) })
    },
    async download(fileId, maxBytes = 2_000_000) {
      const file = await call<{ file_path?: string; file_size?: number }>('getFile', { file_id: fileId })
      // Voice notes: 2 MB is about two minutes of Opus. Documents pass a larger limit.
      if (!file?.file_path || (file.file_size ?? 0) > maxBytes) return undefined
      try {
        const res = await fetchImpl(`https://api.telegram.org/file/bot${token}/${file.file_path}`, {
          signal: AbortSignal.timeout(10_000),
        })
        return res.ok ? new Uint8Array(await res.arrayBuffer()) : undefined
      } catch {
        return undefined
      }
    },
  }
}

/** Sends the bot's replies: answers button presses, edits in place, or posts new messages. */
export async function deliver(
  telegram: TelegramApi,
  replies: {
    chatId: number
    text: string
    buttons?: Button[][]
    editMessageId?: number
    callbackId?: string
    toast?: string
  }[],
): Promise<void> {
  for (const r of replies) {
    if (r.callbackId) await telegram.answerCallback(r.callbackId, r.toast)
    if (!r.text) continue
    if (r.editMessageId) await telegram.edit(r.chatId, r.editMessageId, r.text, r.buttons)
    else await telegram.send({ chatId: r.chatId, text: r.text, buttons: r.buttons })
  }
}

/** A message the bot sent, as recorded by the offline simulator. */
export type OutboxMessage = SendOptions & { id: number; at: number; edited?: boolean }

/** Offline stand-in used in demo mode: sent messages are kept in memory for the companion page. */
export function createSimulatedTelegram(
  now: () => number = Date.now,
  /** Demo files the owner can "send" (file id → content). */
  files: Record<string, Uint8Array> = {},
): TelegramApi & { outbox: OutboxMessage[] } {
  const outbox: OutboxMessage[] = []
  let nextId = 9_000
  return {
    outbox,
    async send(opts) {
      const id = nextId++
      outbox.push({ ...opts, id, at: now() })
      if (outbox.length > 50) outbox.shift()
      return id
    },
    async username() {
      return 'GlanceDeskBot'
    },
    async edit(chatId, messageId, text, buttons) {
      const m = outbox.find(x => x.id === messageId && x.chatId === chatId)
      if (m) Object.assign(m, { text, buttons, edited: true })
    },
    async answerCallback() {},
    async download(fileId) {
      return files[fileId]
    },
    async sendDocument({ chatId, caption, name }) {
      const id = nextId++
      outbox.push({ chatId, text: `📎 ${name ?? 'file'}\n${caption}`, id, at: now() })
      if (outbox.length > 50) outbox.shift()
      return id
    },
  }
}
