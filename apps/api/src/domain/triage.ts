// Email triage by named rules, not by a model: each email gets an action and the rule that chose
// it, printed on the glasses ("REPLY · question with a deadline"), so a ranking can always be
// explained. Rules are checked in order; the first match wins.
import type { Email, TriageAction } from '@glance/shared'

type Rule = { name: string; action: TriageAction; test: (e: Email, text: string) => boolean }

const NOISE = /\b(no-?reply|do-?not-?reply|newsletter|notifications?|mailer-daemon|digest|updates?@)\b/i
const DOCUMENT =
  /\b(sign|signature|sign-off|invoice|pay|payment|contract|approve|approval|receipt|purchase order|expense)\b/i
const ASK = /\?|\b(can you|could you|would you|please|are you|do you|will you|let me know)\b/i
const DEADLINE =
  /\b(by|before|until|due)\b|\b(today|tonight|tomorrow|eod|end of (the )?day|this week|monday|tuesday|wednesday|thursday|friday)\b|\b\d{1,2}(:\d\d)?\s?(am|pm)\b/i

export const RULES: Rule[] = [
  { name: 'automated sender', action: 'archive', test: e => NOISE.test(`${e.fromEmail} ${e.from}`) },
  { name: 'document to sign or pay', action: 'act', test: (_, t) => DOCUMENT.test(t) },
  { name: 'question with a deadline', action: 'reply', test: (_, t) => ASK.test(t) && DEADLINE.test(t) },
  { name: 'direct question', action: 'reply', test: (_, t) => ASK.test(t) },
  { name: 'for your information', action: 'read', test: () => true },
]

/** A question decays faster than a document: replies first, then actions, then reading, then noise. */
const RANK: Record<string, number> = {
  'question with a deadline': 0,
  'direct question': 1,
  'document to sign or pay': 2,
  'for your information': 3,
  'automated sender': 4,
}

export function triage(e: Email): NonNullable<Email['triage']> {
  const text = `${e.subject} ${e.snippet}`
  const rule = RULES.find(r => r.test(e, text))!
  return { action: rule.action, rule: rule.name }
}

export function byTriage(a: Email, b: Email): number {
  return (
    RANK[a.triage?.rule ?? ''] - RANK[b.triage?.rule ?? ''] ||
    Number(b.important) - Number(a.important) ||
    b.at - a.at
  )
}
