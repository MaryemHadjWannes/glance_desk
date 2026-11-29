// Which pages answer a question: keywords with a light stem, so "price" finds "Pricing" and
// "seats" finds "seat". English and French filler words are dropped.

const STOP = new Set(
  (
    'what when where which who whom whose why how the and for our with about much many does did that this ' +
    'from your have has had are was were will would can could should is it its of on in to at by an as be ' +
    'me my mine you we us they them their there here than then also any some all per into out up do ' +
    'tell show give find search open please quel quelle quels quelles quoi quand comment combien est sont ' +
    'les des une un le la du de et pour avec dans sur mon ma mes ton ta tes notre nos votre vos qui que'
  ).split(' '),
)

/** The stem a word is matched on: "pricing" and "price" both give "pric". */
export const stem = (word: string) => word.slice(0, Math.max(4, word.length - 3))

/** The question's keywords, stemmed, without filler words (at most 6). */
export function keywords(text: string): string[] {
  const words =
    text
      .toLowerCase()
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .match(/[\p{L}\p{N}]{3,}/gu) ?? []
  return [...new Set(words.filter(w => !STOP.has(w)).map(stem))].slice(0, 6)
}

/** The raw words to send to a search API (no stem: APIs match whole words). */
export function searchWords(text: string, max = 4): string[] {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []
  return [...new Set(words.filter(w => !STOP.has(w)))].slice(0, max)
}

/** How well a page matches: each keyword found counts, a title hit counts double. 0 = unrelated. */
export function score(page: { title: string; text: string }, terms: string[]): number {
  if (!terms.length) return 0
  const words = (s: string) =>
    new Set(
      (
        s
          .toLowerCase()
          .normalize('NFD')
          .replace(/\p{M}/gu, '')
          .match(/[\p{L}\p{N}]{3,}/gu) ?? []
      ).map(stem),
    )
  const title = words(page.title)
  const body = words(page.text)
  return terms.reduce((n, t) => n + (title.has(t) ? 2 : 0) + (body.has(t) ? 1 : 0), 0)
}

/** The best pages first; pages that match nothing are dropped. */
export function rank<T extends { title: string; text: string }>(
  pages: T[],
  question: string,
  limit: number,
): T[] {
  const terms = keywords(question)
  return pages
    .map((p, i) => ({ p, i, s: score(p, terms) }))
    .filter(x => x.s > 0)
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .slice(0, limit)
    .map(x => x.p)
}
