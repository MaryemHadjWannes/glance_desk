// Gmail (Google Workspace) through the REST API, with the same refresh token as Calendar.
// Scope: gmail.modify (read, reply in thread, archive). Nothing is deleted, nothing is sent
// without the YES on the glasses: the desk only calls reply()/archive() from /confirm.
import type { Email } from '@glance/shared'
import type { Attachment } from './types'
import type { GoogleAuth } from './google'
import { ServiceError, type MailProvider } from './types'

const API = 'https://gmail.googleapis.com/gmail/v1/users/me'
/** "Inbox in 30 seconds": unread, in the inbox, recent, without newsletters and social. */
export const MAIL_QUERY =
  'is:unread in:inbox newer_than:3d -category:promotions -category:social -category:forums'

type Header = { name: string; value: string }
type GMessage = {
  id: string
  threadId: string
  snippet?: string
  internalDate?: string
  labelIds?: string[]
  payload?: { headers?: Header[] }
}

const header = (m: GMessage, name: string) =>
  m.payload?.headers?.find(h => h.name.toLowerCase() === name.toLowerCase())?.value ?? ''

/** `"Anna Roy" <anna@x.io>` → { name: "Anna Roy", email: "anna@x.io" }. */
export function parseAddress(raw: string): { name: string; email: string } {
  const m = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(raw)
  if (m) return { name: m[1].trim() || m[2].trim(), email: m[2].trim() }
  return { name: raw.trim(), email: raw.trim() }
}

/** HTML entities Gmail leaves in snippets. */
const decode = (s: string) =>
  s
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')

const CATEGORY: Record<string, string> = {
  CATEGORY_UPDATES: 'updates',
  CATEGORY_PERSONAL: 'personal',
}

export function toEmail(m: GMessage): Email {
  const from = parseAddress(header(m, 'From'))
  const labels = m.labelIds ?? []
  return {
    id: m.id,
    threadId: m.threadId,
    from: from.name,
    fromEmail: from.email,
    ...(header(m, 'Reply-To') && { replyTo: oneLine(header(m, 'Reply-To')) }),
    subject: header(m, 'Subject').trim() || '(no subject)',
    snippet: decode(m.snippet ?? '').slice(0, 400),
    at: Number(m.internalDate ?? 0),
    important: labels.includes('IMPORTANT'),
    category: labels.map(l => CATEGORY[l]).find(Boolean),
    ...(/^[\w-]+$/.test(m.threadId) && { url: `https://mail.google.com/mail/u/0/#all/${m.threadId}` }),
  }
}

const base64 = (bytes: Uint8Array) => {
  const chunks: string[] = []
  for (let i = 0; i < bytes.length; i += 24576)
    chunks.push(btoa(String.fromCharCode(...bytes.subarray(i, i + 24576))))
  return chunks.join('')
}
const b64url = (s: string) =>
  base64(new TextEncoder().encode(s)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
/** RFC 2047 encoded-word, so non-ASCII subjects survive. */
const encodeHeader = (s: string) =>
  /^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64url(s).replace(/-/g, '+').replace(/_/g, '/')}?=`
/** Header values never carry a line break (header injection). */
const oneLine = (s: string) => s.replace(/[\r\n]+/g, ' ').trim()

/** A new email to one or more people. Exported for tests. */
export function buildEmail(o: {
  to: string[]
  subject: string
  text: string
  attachment?: Attachment
}): string {
  const headers = [
    `To: ${o.to.map(oneLine).join(', ')}`,
    `Subject: ${encodeHeader(oneLine(o.subject))}`,
    'MIME-Version: 1.0',
  ]
  const plain = ['Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: 8bit', '', o.text]
  if (!o.attachment) return [...headers, ...plain].join('\r\n')
  const { name, mime, bytes } = o.attachment
  const boundary = 'glance_' + crypto.randomUUID()
  const encodedName = encodeURIComponent(new TextDecoder().decode(new TextEncoder().encode(name))).replace(
    /[!'()*]/g,
    c => '%' + c.charCodeAt(0).toString(16),
  )
  const contentType = /^[\w.+-]+\/[\w.+-]+$/.test(mime) ? mime : 'application/octet-stream'
  return [
    ...headers,
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    ...plain,
    `--${boundary}`,
    `Content-Type: ${contentType}`,
    `Content-Disposition: attachment; filename*=UTF-8''${encodedName}`,
    'Content-Transfer-Encoding: base64',
    '',
    ...(base64(bytes).match(/.{1,76}/g) ?? []),
    `--${boundary}--`,
    '',
  ].join('\r\n')
}

/** The raw RFC 822 reply Gmail sends. Exported for tests. */
export function buildReply(o: {
  to: string
  subject: string
  inReplyTo?: string
  references?: string
  text: string
}): string {
  const subject = /^re:/i.test(o.subject) ? o.subject : `Re: ${o.subject}`
  const lines = [
    `To: ${oneLine(o.to)}`,
    `Subject: ${encodeHeader(oneLine(subject))}`,
    ...(o.inReplyTo ? [`In-Reply-To: ${oneLine(o.inReplyTo)}`] : []),
    ...(o.inReplyTo || o.references
      ? [`References: ${oneLine([o.references, o.inReplyTo].filter(Boolean).join(' '))}`]
      : []),
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: 8bit',
    '',
    o.text,
  ]
  return lines.join('\r\n')
}

export function createGmail(auth: GoogleAuth): MailProvider {
  const call = <T>(path: string, init?: RequestInit) => auth.call<T>(`${API}${path}`, init, 'Gmail')
  const metadata = (id: string, extra: string[] = []) =>
    call<GMessage>(
      `/messages/${encodeURIComponent(id)}?format=metadata&${['From', 'Reply-To', 'Subject', ...extra].map(h => `metadataHeaders=${h}`).join('&')}`,
    )

  return {
    async unread(limit) {
      const q = new URLSearchParams({ q: MAIL_QUERY, maxResults: String(Math.min(limit, 20)) })
      const { messages = [] } = await call<{ messages?: { id: string }[] }>(`/messages?${q}`)
      const full = await Promise.all(messages.slice(0, limit).map(m => metadata(m.id)))
      return full.map(toEmail).sort((a, b) => b.at - a.at)
    },
    async get(id) {
      try {
        return toEmail(await metadata(id))
      } catch {
        return undefined
      }
    },
    async reply(email, text) {
      const m = await metadata(email.id, ['Message-ID', 'References'])
      const raw = buildReply({
        to: email.replyTo || email.fromEmail,
        subject: email.subject,
        inReplyTo: header(m, 'Message-ID') || undefined,
        references: header(m, 'References') || undefined,
        text,
      })
      await call('/messages/send', {
        method: 'POST',
        body: JSON.stringify({ raw: b64url(raw), threadId: email.threadId }),
      })
    },
    async archive(id) {
      await call(`/messages/${encodeURIComponent(id)}/modify`, {
        method: 'POST',
        body: JSON.stringify({ removeLabelIds: ['INBOX', 'UNREAD'] }),
      })
    },
    async send(to, subject, text, attachment) {
      const clean = to.filter(a => /^[^\s@<>,]+@[^\s@<>,]+\.[^\s@<>,]+$/.test(a))
      if (!clean.length) throw new ServiceError('Gmail', 'No valid email address', 400)
      await call('/messages/send', {
        method: 'POST',
        body: JSON.stringify({ raw: b64url(buildEmail({ to: clean, subject, text, attachment })) }),
      })
    },
  }
}
