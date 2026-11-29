// Presenter notes sent as plain text (a Telegram message or a .txt/.md file):
//
//   /presentation Q4 launch review
//   Slide 1: Welcome
//   Thank the team. Three numbers today.
//   Slide 2 - Results
//   ...
//
// Headers: "Slide N", "Diapo N" (French), "# Title", or a line of "---". Without any header,
// each blank-line-separated paragraph is a slide, and a plain list gives one slide per line.
import type { Deck, Slide } from '@glance/shared'

export const MAX_SLIDES = 40
const MAX_NOTES = 1_500
const HEADER = /^\s*(?:#{1,3}\s+(.+)|(?:slide|diapo(?:sitive)?)\s*(\d+)\s*(?:[:.)–—-]\s*)?(.*)|-{3,})\s*$/i

const tidy = (s: string) =>
  s
    .replace(/\r/g, '')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

export function parseDeck(rawTitle: string, rawBody: string, from: Deck['from'], now: number): Deck {
  let title = rawTitle.trim()
  let body = tidy(rawBody)
  // "/presentation" alone on the first line: the title is the next line unless it is a header.
  if (!title) {
    const [first, ...rest] = body.split('\n')
    if (first && !HEADER.test(first)) {
      title = first.trim()
      body = rest.join('\n').trim()
    }
  }
  const slides: Slide[] = []
  const lines = body.split('\n')
  if (lines.some(l => HEADER.test(l))) {
    let current: Slide | undefined
    for (const line of lines) {
      const m = HEADER.exec(line)
      if (m) {
        current = { title: (m[1] ?? m[3] ?? '').trim() || `Slide ${slides.length + 1}`, notes: '' }
        slides.push(current)
      } else if (current) current.notes += `${line}\n`
      else if (line.trim())
        slides.push((current = { title: `Slide ${slides.length + 1}`, notes: `${line}\n` }))
    }
  } else if (!/\n\s*\n/.test(body) && lines.filter(l => l.trim()).length > 1) {
    // A plain list, one line per slide: "Revenue up 38%" / "- Annual plans 61%" / "2. Q1 hires"
    for (const line of lines) {
      const text = line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim()
      if (text) slides.push({ title: text.length <= 50 ? text : `Slide ${slides.length + 1}`, notes: text })
    }
  } else {
    for (const para of body.split(/\n\s*\n/)) {
      const [head, ...rest] = para.trim().split('\n')
      if (!head) continue
      const short = head.length <= 40 && rest.length > 0
      slides.push({
        title: short ? head : `Slide ${slides.length + 1}`,
        notes: (short ? rest.join('\n') : para).trim(),
      })
    }
  }
  return {
    title: (title || 'Presentation').slice(0, 60),
    slides: slides
      .map(s => ({ title: s.title.slice(0, 50), notes: tidy(s.notes).slice(0, MAX_NOTES) }))
      .filter(s => s.title || s.notes)
      .slice(0, MAX_SLIDES),
    updatedAt: now,
    from,
  }
}

export const DECK_HELP = [
  'Send your speaker notes like this (one message, or a .txt / .md file):',
  '',
  '/presentation Q4 launch review',
  'Slide 1: Welcome',
  'Thank the team. Three numbers today.',
  'Slide 2: Results',
  'Sign-ups +38%. Churn down to 2.1%.',
  '',
  '"Diapo 1", "# Title" or "---" work too. Then open Slides on your glasses.',
].join('\n')
