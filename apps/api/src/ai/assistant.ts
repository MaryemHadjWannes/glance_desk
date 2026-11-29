// The AI tasks of the app, behind one interface: a real model, or a deterministic stand-in for the offline demo.
import type { AskAnswer, ChatMessage, Email, Meeting, NoteLine } from '@glance/shared'
import type { NotePage } from '../providers/types'

export type BriefInput = { meeting: Meeting; pages: NotePage[]; messages: ChatMessage[]; emails?: Email[] }
export type AskInput = { question: string; pages: NotePage[]; meetings: Meeting[] }
export type ReplyInput = { message: ChatMessage; thread: ChatMessage[]; instruction?: string }
export type EmailReplyInput = { email: Email; instruction?: string }
export type NotesInput = { title: string; when: string; attendees: string[]; lines: NoteLine[] }

export interface Assistant {
  /** At most 3 short bullets for the next meeting. */
  brief(input: BriefInput): Promise<string[]>
  /** At most 4 short lines, one per busy chat, channel or the inbox. */
  digest(messages: ChatMessage[], emails?: Email[]): Promise<string[]>
  /** One line per email (≤ 12 words): what the sender wants. Same order as the input. */
  gists(emails: Email[]): Promise<string[]>
  /** Answers only from the given sources; `found: false` when they do not contain it. */
  ask(input: AskInput): Promise<AskAnswer>
  /** A reply the user will read before it is sent. */
  reply(input: ReplyInput): Promise<string>
  /** An email reply body the user will read before it is sent. */
  emailReply(input: EmailReplyInput): Promise<string>
  /** A short general-knowledge answer (not from the user's data); '' when the model does not know. */
  general(question: string): Promise<string>
  /** Meeting notes cleaned up for sharing: summary bullets and next steps, plain text. */
  notes(input: NotesInput): Promise<string>
  /** A new email from a few spoken words: a subject and a short body in the user's voice. */
  composeEmail(input: {
    to: string[]
    instruction: string
    context?: string
  }): Promise<{ subject: string; body: string }>
  /** 3 to 5 short lines: what a document is, its key facts, what it asks for. */
  summarize(input: { title: string; text: string }): Promise<string[]>
}
