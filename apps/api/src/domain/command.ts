// Voice command → intent, by rules. Deterministic, instant and testable: the model is only
// used to write things (brief, digest, answers, reply drafts), never to decide what gets written.
export type Command =
  | { type: 'task'; title: string }
  | { type: 'move'; target?: string; shiftMin?: number; at?: { hour: number; minute: number } }
  | { type: 'ask'; question: string }
  /** Switch the assistant: "use Gemini", "switch to Claude", "change the AI to ChatGPT". */
  | { type: 'engine'; name: string }
  /** One question to a named model, without switching: "ask Gemini how to say thanks in Japanese". */
  | { type: 'askEngine'; name: string; question: string }
  /** Calendar arithmetic: busiest day, free days, free slots, a day's agenda. */
  | { type: 'calendar'; ask: CalendarAsk; when: When; dayWords?: string }
  /** Meeting notes: dictate one line, or share them (to Telegram). */
  | { type: 'note'; text: string }
  | { type: 'shareNotes'; target?: string }
  /** A new email to saved contacts: "email Anna: the deck is ready", "email the team that …". */
  | { type: 'email'; to: string; text: string }
  /** A Notion page emailed to people: "email the team the design review page". */
  | { type: 'emailPage'; to: string; page: string }
  /** A new calendar event: "add a meeting launch review tomorrow at 3pm with the team". */
  | {
      type: 'meeting'
      title: string
      dayWords: string
      at?: { hour: number; minute: number }
      durationMin: number
      with?: string
    }
  /** Telegram (team group) + email reminder: "remind the team about the design review". */
  | { type: 'remind'; who: string; about?: string }
  /** Tick or untick a Notion task: "tick send the mockups", "untick book the room". */
  | { type: 'taskDone'; query: string; done: boolean }
  /** Navigation: "open files", "show my tasks". */
  | { type: 'open'; screen: OpenScreen }

import type { OpenScreen } from '@glance/shared'
import type { CalendarAsk, When } from './agenda'

const clean = (s: string) =>
  s
    .replace(/\s+/g, ' ')
    .replace(/^[\s,.:;-]+|[\s,.:;!?-]+$/g, '')
    .trim()
const upperFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

const TASK_PATTERNS = [
  /^(?:please\s+)?(?:add|create|make|new|put)\s+(?:a\s+|an\s+)?(?:new\s+)?(?:task|todo|to-do|reminder)(?:\s+(?:to|for|called|named))?\s*[:,]?\s*(.+)$/i,
  /^(?:please\s+)?(?:remind me|remember)\s+(?:to\s+)?(.+)$/i,
  /^(?:task|todo|to-do)\s*[:,]?\s*(.+)$/i,
  /^(?:please\s+)?add\s+(.+?)\s+(?:to|on)\s+(?:my\s+)?(?:tasks?|to-?do(?:\s+list)?)$/i,
]

const NUMBER_WORDS: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  ten: 10,
  fifteen: 15,
  twenty: 20,
  thirty: 30,
  forty: 40,
  sixty: 60,
}

const NUMBER = `\\d+(?:\\.\\d+)?|${Object.keys(NUMBER_WORDS).join('|')}`
const DURATION = new RegExp(`\\b(${NUMBER})\\s*(minutes?|mins?|hours?|hrs?|h)\\b`, 'i')

/** "30 minutes", "an hour", "half an hour", "1.5 hours" → minutes. */
export function parseDuration(text: string): number | undefined {
  if (/half an? hour/i.test(text)) return 30
  if (/an? hour and a half/i.test(text)) return 90
  const m = DURATION.exec(text)
  if (!m) return undefined
  const n = /^\d/.test(m[1]) ? Number(m[1]) : NUMBER_WORDS[m[1].toLowerCase()]
  return Math.round(/^h/i.test(m[2]) ? n * 60 : n)
}

/** "4pm", "4:30", "16:00" → {hour, minute}. Bare hours 1–7 mean the afternoon (meetings, not 4 a.m.). */
const CLOCK_WORDS: Record<string, string> = {
  one: '1',
  two: '2',
  three: '3',
  four: '4',
  five: '5',
  six: '6',
  seven: '7',
  eight: '8',
  nine: '9',
  ten: '10',
  eleven: '11',
  twelve: '12',
}

export function parseClock(raw: string): { hour: number; minute: number } | undefined {
  // "to seven pm", "at 7pm", "until 19:00"
  const text = raw.replace(
    /\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/gi,
    w => CLOCK_WORDS[w.toLowerCase()],
  )
  const m = /\b(?:to|at|till|until)\s+(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?(?!\d)/i.exec(text)
  if (!m) return undefined
  let hour = Number(m[1])
  const minute = m[2] ? Number(m[2]) : 0
  const ap = m[3]?.toLowerCase().replace(/\./g, '')
  if (hour > 23 || minute > 59) return undefined
  if (ap === 'pm' && hour < 12) hour += 12
  else if (ap === 'am' && hour === 12) hour = 0
  else if (!ap && hour >= 1 && hour <= 7) hour += 12
  return { hour, minute }
}

const MOVE_VERB = /^(?:please\s+)?(move|push|postpone|delay|reschedule|shift|change|bring forward)\b\s*(.*)$/i
const FILLER = new Set([
  'my',
  'the',
  'next',
  'meeting',
  'meetings',
  'call',
  'one',
  'it',
  'this',
  'that',
  'back',
  'forward',
  'later',
  'earlier',
  'up',
])

const ENGINE_NAMES = /\b(claude|anthropic|chat ?gpt|open ?ai|gpt|gemini|open ?router)\b/i
const ENGINE_VERB =
  /^(?:please\s+)?(?:use|switch(?:\s+(?:the\s+)?(?:ai|assistant|model))?\s+to|change\s+(?:the\s+)?(?:ai|assistant|model)\s+to|talk\s+to|ask)\s+(.+)$/i

const ASK_ENGINE =
  /^(?:please\s+)?(?:ask|hey|ok)\s+(claude|anthropic|chat ?gpt|open ?ai|gpt|gemini|open ?router)\b[\s,:]*(.+)$/i
const NOTE =
  /^(?:please\s+)?(?:note|take (?:a )?note|add (?:a )?note|write down|meeting note)\b(?:\s+that)?\s*[:,]?\s*(.+)$/i
const SHARE_NOTES =
  /^(?:please\s+)?(?:send|share|post|forward)\s+(?:the\s+|my\s+|these\s+|our\s+)?(?:meeting\s+)?notes?\b(?:\s+(?:to|in|on|with)\s+(.+?))?(?:\s+please)?$/i

const EMAIL_PAGE = [
  /^(?:please\s+)?e-?mail\s+(.+?)\s+the\s+(.+?)\s+(?:notion\s+)?page$/i,
  /^(?:please\s+)?(?:send|e-?mail|share)\s+(?:the\s+|my\s+)?(.+?)\s+(?:notion\s+)?page\s+(?:by e-?mail\s+)?(?:to|with)\s+(.+?)(?:\s+by e-?mail)?$/i,
]
const EMAIL =
  /^(?:please\s+)?(?:send\s+(?:an?\s+)?)?e-?mail\s+(?:to\s+)?(.+?)(?:\s*[:,]\s*|\s+(?:saying|that|to say|asking|telling (?:them|him|her))\s+)(.+)$/i
const MEETING =
  /^(?:please\s+)?(?:add|create|schedule|book|set up|plan|new)\s+(?:a\s+|an\s+)?(?:new\s+)?(?:meeting|call|event|sync)\b\s*(.*)$/i
const REMIND = /^(?:please\s+)?remind\s+(?!me\b)(.+?)(?:\s+(?:about|of|for)\s+(.+))?$/i
const TICK = [
  { re: /^(?:please\s+)?(?:untick|uncheck|reopen|undo)\s+(?:the\s+)?(?:task\s+)?(.+)$/i, done: false },
  {
    re: /^(?:please\s+)?mark\s+(?:the\s+)?(?:task\s+)?(.+?)\s+as\s+(?:not done|open|to ?do|undone)$/i,
    done: false,
  },
  {
    re: /^(?:please\s+)?mark\s+(?:the\s+)?(?:task\s+)?(.+?)\s+(?:as\s+)?(?:done|complete|completed|finished)$/i,
    done: true,
  },
  {
    re: /^(?:please\s+)?(?:tick|check off|complete|finish)\s+(?:off\s+)?(?:the\s+)?(?:task\s+)?(.+)$/i,
    done: true,
  },
  { re: /^(?:done|finished)\s*[:,]?\s+(?:the\s+)?(?:task\s+)?(.+)$/i, done: true },
]
const OPEN =
  /^(?:please\s+)?(?:open|show(?:\s+me)?|go to|display|list)\s+(?:my\s+|the\s+|all\s+(?:my\s+)?)?(files?|documents?|docs|tasks?|to-?dos?|slides|presentation|speaker notes|calendar|mail|e-?mails?|inbox|chats?|messages|telegram|notes|meeting notes|digest|brief)$/i
const OPEN_MAP: Record<string, OpenScreen> = {
  file: 'files',
  files: 'files',
  document: 'files',
  documents: 'files',
  docs: 'files',
  task: 'tasks',
  tasks: 'tasks',
  todo: 'tasks',
  todos: 'tasks',
  'to-do': 'tasks',
  'to-dos': 'tasks',
  slides: 'slides',
  presentation: 'slides',
  'speaker notes': 'slides',
  calendar: 'calendar',
  mail: 'mail',
  email: 'mail',
  emails: 'mail',
  'e-mail': 'mail',
  'e-mails': 'mail',
  inbox: 'mail',
  chat: 'chats',
  chats: 'chats',
  messages: 'chats',
  telegram: 'chats',
  notes: 'notes',
  'meeting notes': 'notes',
  digest: 'digest',
  brief: 'brief',
}

/** "at 3pm", "at 15:30", "3pm" → {hour, minute}. Bare hours 1–7 mean the afternoon. */
export function parseAt(text: string): { hour: number; minute: number } | undefined {
  const m =
    /\b(?:at\s+)(\d{1,2})(?:[:h](\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?(?![\d:])/i.exec(text) ??
    /\b(\d{1,2})(?:[:h](\d{2}))?\s*(a\.?m\.?|p\.?m\.?)(?![a-z])/i.exec(text)
  if (!m) return undefined
  let hour = Number(m[1])
  const minute = m[2] ? Number(m[2]) : 0
  const ap = m[3]?.toLowerCase().replace(/\./g, '')
  if (hour > 23 || minute > 59) return undefined
  if (ap === 'pm' && hour < 12) hour += 12
  else if (ap === 'am' && hour === 12) hour = 0
  else if (!ap && hour >= 1 && hour <= 7) hour += 12
  return { hour, minute }
}

const DAY_WORDS =
  /\b(today|tonight|tomorrow|day after tomorrow|(?:next\s+)?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday))\b/i

/** "launch review tomorrow at 3pm for 45 minutes with the team" → its parts. */
function meetingCommand(rest: string): Command {
  const withM = /\bwith\s+(.+?)(?=\s+(?:at|on|tomorrow|today|next|for|about|called)\b|$)/i.exec(rest)
  const day = DAY_WORDS.exec(rest)?.[1] ?? 'today'
  const at = parseAt(rest)
  const durationMin = parseDuration(rest) ?? 30
  const title = clean(
    rest
      .replace(/\b(?:called|named|about|for)\s+(?=\D)/i, '')
      .replace(withM?.[0] ?? '\u0000', '')
      .replace(DAY_WORDS, '')
      .replace(/\b(?:at\s+)?\d{1,2}(?:[:h]\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)?(?=\s|$)/i, '')
      .replace(/\bat\b/gi, '')
      .replace(/\bfor\s+(?:\d+(?:\.\d+)?|an?|half an?|one|two)\s*(?:minutes?|mins?|hours?|hrs?|h)\b/i, '')
      .replace(/\b(?:on|for)\b\s*$/i, ''),
  )
  return {
    type: 'meeting',
    title: upperFirst(title || (withM ? `Meeting with ${clean(withM[1])}` : 'Meeting')),
    dayWords: day.toLowerCase(),
    at,
    durationMin,
    with: withM ? clean(withM[1]) : undefined,
  }
}

/** Calendar questions, decided by rules so the numbers are exact. */
function calendarCommand(text: string): Command | undefined {
  const t = text.toLowerCase()
  const scope: When = /\bnext week\b/.test(t)
    ? { kind: 'week', next: true }
    : /\b(this|the) month\b|\bmonth\b/.test(t)
      ? { kind: 'month' }
      : { kind: 'week', next: false }
  // The day is resolved later against the user's "today" (offset placeholder 0).
  const day: When = { kind: 'day', offset: 0 }
  if (/\b(busiest|most (?:meetings|busy)|heaviest|fullest)\b/.test(t))
    return { type: 'calendar', ask: 'busiest', when: scope }
  if (
    /\b(free|open|empty|quiet|lightest|clear)\s+(?:work\s*)?days?\b/.test(t) ||
    /\bwhich days?\b.*\b(free|open|empty|clear)\b/.test(t) ||
    /\bday off\b/.test(t)
  )
    return { type: 'calendar', ask: 'free', when: scope }
  if (/\b(when am i|am i|are we|do i have)\b.*\bfree\b|\bfree (?:time|slots?)\b|\bwhen can i\b/.test(t))
    return { type: 'calendar', ask: 'slots', when: day, dayWords: t }
  if (
    /^(?:what(?:'s| is| do i have)(?: on)?|what meetings|my (?:day|agenda|schedule)|agenda|schedule|show (?:me )?(?:my )?(?:agenda|calendar|day))\b/.test(
      t,
    ) &&
    /\b(today|tomorrow|day after tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday|agenda|schedule|day)\b/.test(
      t,
    )
  )
    return { type: 'calendar', ask: 'agenda', when: day, dayWords: t }
  return undefined
}

export function parseCommand(raw: string): Command {
  const text = clean(raw)

  const open = OPEN.exec(text)
  if (open) return { type: 'open', screen: OPEN_MAP[open[1].toLowerCase()] ?? 'files' }

  for (const re of EMAIL_PAGE) {
    const m = re.exec(text)
    if (m) {
      const [to, page] = re === EMAIL_PAGE[0] ? [m[1], m[2]] : [m[2], m[1]]
      return { type: 'emailPage', to: clean(to), page: clean(page) }
    }
  }
  const email = EMAIL.exec(text)
  if (email && clean(email[2]))
    return { type: 'email', to: clean(email[1]), text: upperFirst(clean(email[2])) }

  const meeting = MEETING.exec(text)
  if (meeting) return meetingCommand(meeting[1])

  const remind = REMIND.exec(text)
  if (remind)
    return { type: 'remind', who: clean(remind[1]), about: remind[2] ? clean(remind[2]) : undefined }

  for (const { re, done } of TICK) {
    const m = re.exec(text)
    if (m && clean(m[1])) return { type: 'taskDone', query: clean(m[1]), done }
  }

  const note = NOTE.exec(text)
  if (note && clean(note[1])) return { type: 'note', text: upperFirst(clean(note[1])) }
  const share = SHARE_NOTES.exec(text)
  if (share) return { type: 'shareNotes', target: share[1] ? clean(share[1]) : undefined }

  const asked = ASK_ENGINE.exec(text)
  if (asked && clean(asked[2]).split(' ').length >= 2)
    return { type: 'askEngine', name: asked[1], question: clean(asked[2]) }

  const engine = ENGINE_VERB.exec(text)
  // "ask Gemini" alone switches; "ask Dana about X" stays a question.
  if (engine && ENGINE_NAMES.test(engine[1]) && clean(engine[1]).split(' ').length <= 3)
    return { type: 'engine', name: clean(engine[1]) }

  for (const re of TASK_PATTERNS) {
    const m = re.exec(text)
    if (m && clean(m[1])) return { type: 'task', title: upperFirst(clean(m[1])) }
  }

  const mv = MOVE_VERB.exec(text)
  if (mv) {
    const rest = mv[2]
    const earlier = /\b(earlier|forward)\b/i.test(text) || mv[1].toLowerCase() === 'bring forward'
    const duration = parseDuration(rest)
    const at = duration === undefined ? parseClock(rest) : undefined
    if (duration !== undefined || at) {
      // Whatever is left before "by"/"to" names the meeting; empty means the next one.
      const target = clean(rest.split(/\b(?:by|to|for|at|till|until)\b/i)[0])
        .split(' ')
        .filter(w => !FILLER.has(w.toLowerCase()))
        .join(' ')
      return {
        type: 'move',
        target: target || undefined,
        ...(duration !== undefined ? { shiftMin: earlier ? -duration : duration } : { at }),
      }
    }
  }

  return calendarCommand(text) ?? { type: 'ask', question: text }
}

/**
 * What to do with a file, said on its card: "forward to Northwind, tag Anna: please check page 2",
 * "send it to the team tagging Tom and Dana, review before Friday".
 */
export function parseForward(raw: string): { to?: string; tags: string[]; message: string } {
  let t = clean(raw).replace(
    /^(?:please\s+)?(?:forward|send|share|post)\s+(?:it|this|that|the file|the document)?\s*/i,
    '',
  )
  let message = ''
  const colon = t.indexOf(':')
  if (colon >= 0) {
    message = clean(t.slice(colon + 1))
    t = t.slice(0, colon)
  } else {
    const saying = /\s+(?:saying|with the message|and say)\s+(.+)$/i.exec(t)
    if (saying) {
      message = clean(saying[1])
      t = t.slice(0, saying.index)
    }
  }
  const to =
    /^(?:to|in|into|on|with)\s+(.+?)(?=\s*,|\s+(?:and\s+)?(?:tag|tagging|mention|mentioning|cc)\b|$)/i.exec(t)
  // Names after "tag": comma or "and" separated, one or two words each; a longer part is the message.
  const tagM = /\b(?:tag|tagging|mention|mentioning|cc)\s+(.+)$/i.exec(t)
  const tags: string[] = []
  let rest = ''
  if (tagM) {
    const parts = tagM[1].split(',').map(clean).filter(Boolean)
    let i = 0
    for (; i < parts.length; i++) {
      const names = parts[i].split(/\s+(?:and|&)\s+/i).map(clean)
      if (names.some(n => n.split(' ').length > 2)) break
      tags.push(...names.filter(Boolean))
    }
    rest = parts.slice(i).join(', ')
  } else {
    const parts = t.split(',').map(clean).filter(Boolean)
    rest = parts.length > 1 ? parts.slice(1).join(', ') : ''
  }
  if (!message && rest && !/^(?:to|in|tag|tagging|mention|cc)\b/i.test(rest)) message = rest
  return { to: to ? clean(to[1]) : undefined, tags, message: message ? upperFirst(message) : '' }
}
