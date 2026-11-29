// Deterministic stand-in for the model, used only in offline demo mode (MOCK=1).
// It follows the same contract as the real assistant: short, sourced, "not found" instead of guessing.
import type { Assistant } from './assistant'

const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s)
/** The offline demo knows a few general facts, so "ask Gemini …" can be shown without keys. */
const GENERAL: [RegExp, string][] = [
  [/thank(?:s| you).*japanese/, 'Arigatō gozaimasu (ありがとうございます).'],
  [/thank(?:s| you).*french/, 'Merci beaucoup.'],
  [/thank(?:s| you).*arabic/, 'Shukran (شكرا).'],
  [/capital of australia/, 'Canberra.'],
  [/(?:how many|number of) (?:minutes|min) in (?:a|one) day/, '1,440 minutes.'],
  [/time zone.*dubai|dubai.*time zone/, 'Dubai is on Gulf Standard Time, UTC+4, no daylight saving.'],
]
const firstSentence = (s: string) => (/^(.+?[.?!])(\s|$)/.exec(s)?.[1] ?? s).trim()
const STOP = new Set([
  'what',
  'when',
  'where',
  'who',
  'the',
  'and',
  'for',
  'is',
  'are',
  'my',
  'next',
  'our',
  'about',
  'how',
  'much',
])

export function createHeuristicAssistant(): Assistant {
  return {
    async brief({ meeting, pages, messages, emails = [] }) {
      const lines: string[] = []
      const goal = meeting.description?.split(/[.!?]/)[0]?.trim()
      if (goal) lines.push(clip(goal, 60))
      const latest = messages.at(-1)
      const mail = emails[0]
      if (mail) lines.push(clip(`${mail.from} (email): ${firstSentence(mail.snippet)}`, 60))
      else if (latest) lines.push(clip(`${latest.from ?? latest.chatTitle}: ${latest.text}`, 60))
      const open = pages
        .flatMap(p => p.text.split('\n'))
        .find(l => l.startsWith('[ ]') || /open question/i.test(l))
      if (open) lines.push(clip(open.replace(/^\[ \]\s*/, ''), 60))
      return lines.slice(0, 3)
    },

    async digest(messages, emails = []) {
      const byChat = new Map<string, string>()
      if (emails.length) byChat.set('Gmail', clip(`${emails.length} to act on, ${emails[0].from} first`, 48))
      for (const m of messages) byChat.set(m.chatTitle, clip(m.text, 48))
      return [...byChat].slice(0, 4).map(([chat, last]) => `${clip(chat, 16)}: ${last}`)
    },

    async gists(emails) {
      return emails.map(e => clip(firstSentence(e.snippet), 70))
    },

    async emailReply({ email, instruction }) {
      const text = instruction?.trim()
      const name = email.from.split(' ')[0]
      if (text) return `Hi ${name},\n\n${clip(text.charAt(0).toUpperCase() + text.slice(1), 300)}\n\nBest`
      if (/\?/.test(email.snippet)) return `Hi ${name},\n\nThanks, I will get back to you today.\n\nBest`
      return `Hi ${name},\n\nThanks, noted.\n\nBest`
    },

    async ask({ question, pages, meetings }) {
      const q = new Set(words(question).filter(w => !STOP.has(w)))
      const hit = (line: string) => words(line).filter(w => q.has(w)).length
      const candidates = [
        ...pages.flatMap(p => p.text.split('\n').map(line => ({ line, source: p.title }))),
        ...meetings.map(m => ({
          line: `${m.title} at ${new Date(m.startIso).toISOString().slice(11, 16)} UTC${m.location ? `, ${m.location}` : ''}`,
          source: m.title,
        })),
      ]
        .map(c => ({ ...c, score: hit(c.line) }))
        .filter(c => c.score > 0)
        .sort((a, b) => b.score - a.score)
      const best = candidates[0]
      return best
        ? { found: true, answer: clip(best.line, 80), source: best.source }
        : { found: false, answer: '' }
    },

    async general(question) {
      const q = question.toLowerCase()
      const hit = GENERAL.find(([re]) => re.test(q))
      if (hit) return hit[1]
      const pct = /(\d+(?:\.\d+)?)\s*(?:%|percent) of (\d+(?:\.\d+)?)/.exec(q)
      if (pct) return `${+((Number(pct[1]) * Number(pct[2])) / 100).toFixed(2)}`
      return ''
    },

    async notes({ title, when, lines }) {
      const action = /^(?:todo|to do|action|next|follow up|\[ ?\])\s*[:,-]?\s*/i
      const said = lines.filter(l => !action.test(l.text)).slice(0, 5)
      const next = lines.filter(l => action.test(l.text))
      return [
        `📝 ${title} · ${when}`,
        ...said.map(l => `• ${clip(l.text, 110)}`),
        ...(next.length
          ? ['Next steps:', ...next.map(l => `• ${clip(l.text.replace(action, ''), 110)}`)]
          : []),
      ].join('\n')
    },

    async composeEmail({ to, instruction, context }) {
      const first = to.map(n => n.split(/[\s@]/)[0]).join(', ')
      const said = instruction.trim().replace(/[.!?]*$/, '.')
      const subject = clip(
        instruction
          .trim()
          .split(/\s+/)
          .slice(0, 7)
          .join(' ')
          .replace(/[.,:;]$/, ''),
        60,
      )
      return {
        subject: subject.charAt(0).toUpperCase() + subject.slice(1),
        body: [
          `Hi ${first},`,
          '',
          said.charAt(0).toUpperCase() + said.slice(1),
          ...(context ? ['', context] : []),
          '',
          'Best',
        ].join('\n'),
      }
    },

    /** Without a model: the title or first heading, then the first sentences that carry numbers or asks. */
    async summarize({ title, text }) {
      const lines = text
        .split(/\n+/)
        .map(l => l.replace(/^[#>*\-\s]+/, '').trim())
        .filter(l => l.length > 3)
      const sentences = lines
        .slice(1)
        .flatMap(l => l.split(/(?<=[.!?])\s+/))
        .filter(x => x.length > 20)
      const weight = (x: string) =>
        (/\d/.test(x) ? 2 : 0) +
        (/\b(must|should|deadline|due|please|decide|need|by \w+day)\b/i.test(x) ? 2 : 0)
      const picked = sentences
        .map((x, i) => ({ x, i, w: weight(x) }))
        .sort((a, b) => b.w - a.w || a.i - b.i)
        .slice(0, 3)
        .sort((a, b) => a.i - b.i)
        .map(p => clip(p.x, 110))
      return picked.length ? picked : [clip(lines[0] ?? title, 110)]
    },

    async reply({ message, instruction }) {
      const text = instruction?.trim()
      if (text) return clip(text.charAt(0).toUpperCase() + text.slice(1), 200)
      if (message.text.includes('?')) return "Good question, I'll get back to you shortly."
      return 'Got it, thanks!'
    },
  }
}
