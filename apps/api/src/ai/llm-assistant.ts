import type { AskAnswer } from '@glance/shared'
import type { Assistant } from './assistant'
import type { Llm } from './llm'
import {
  SYSTEM,
  askPrompt,
  briefPrompt,
  cleanEmail,
  cleanNotes,
  cleanReply,
  digestPrompt,
  notesPrompt,
  emailReplyPrompt,
  gistsPrompt,
  numberedLines,
  parseJsonObject,
  replyPrompt,
  composePrompt,
  parseComposed,
  summaryPrompt,
  toLines,
} from './prompts'

export function createLlmAssistant(llm: Llm): Assistant {
  return {
    async brief({ meeting, pages, messages, emails }) {
      const text = await llm.complete({
        system: SYSTEM.brief,
        user: briefPrompt(meeting, pages, messages, emails),
        maxTokens: 160,
      })
      return toLines(text, 3)
    },

    async digest(messages, emails = []) {
      if (!messages.length && !emails.length) return []
      const text = await llm.complete({
        system: SYSTEM.digest,
        user: digestPrompt(messages, emails),
        maxTokens: 220,
      })
      return toLines(text, 4)
    },

    async gists(emails) {
      if (!emails.length) return []
      const text = await llm.complete({
        system: SYSTEM.gists,
        user: gistsPrompt(emails),
        maxTokens: 40 * emails.length,
      })
      return numberedLines(text, emails.length)
    },

    async emailReply({ email, instruction }) {
      const text = await llm.complete({
        system: SYSTEM.emailReply,
        user: emailReplyPrompt(email, instruction),
        maxTokens: 220,
      })
      return cleanEmail(text)
    },

    async ask({ question, pages, meetings }): Promise<AskAnswer> {
      if (!pages.length && !meetings.length) return { found: false, answer: '' }
      const text = await llm.complete({
        system: SYSTEM.ask,
        user: askPrompt(question, pages, meetings),
        maxTokens: 120,
      })
      const json = parseJsonObject(text)
      const answer = typeof json?.answer === 'string' ? json.answer.trim() : ''
      const source = typeof json?.source === 'string' ? json.source.trim() : ''
      // Never show an unsourced answer: a spec without its page is a guess.
      if (json?.found !== true || !answer || !source) return { found: false, answer: '' }
      return { found: true, answer: answer.slice(0, 160), source: source.slice(0, 80) }
    },

    async general(question) {
      const text = (
        await llm.complete({ system: SYSTEM.general, user: question.slice(0, 300), maxTokens: 90 })
      ).trim()
      return /^unknown\b/i.test(text) ? '' : text.replace(/\*\*|`/g, '').slice(0, 200)
    },

    async notes({ title, when, attendees, lines }) {
      const text = await llm.complete({
        system: SYSTEM.notes,
        user: notesPrompt(title, when, attendees, lines),
        maxTokens: 400,
      })
      return cleanNotes(text)
    },

    async composeEmail({ to, instruction, context }) {
      const out = await llm.complete({
        system: SYSTEM.compose,
        user: composePrompt(to, instruction, context),
        maxTokens: 260,
      })
      const parsed = parseComposed(out, instruction.split(/\s+/).slice(0, 7).join(' '))
      if (!parsed.body) throw new Error('empty email')
      return parsed
    },

    async summarize({ title, text }) {
      const out = await llm.complete({
        system: SYSTEM.summary,
        user: summaryPrompt(title, text),
        maxTokens: 260,
      })
      return toLines(out, 5)
    },

    async reply({ message, thread, instruction }) {
      const text = await llm.complete({
        system: SYSTEM.reply,
        user: replyPrompt(message, thread, instruction),
        maxTokens: 120,
      })
      return cleanReply(text)
    },
  }
}
