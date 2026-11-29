import type { DocumentText } from '../providers/types'

const MAX_CHARS = 12000
const CATEGORIES = [
  [
    'Security',
    /\b(?:security|secure|s[ée]curit[ée]|encrypt\w*|chiffr\w*|password|mot de passe|confident\w*|access control|contr[oô]le d.acc[eè]s|authenticat\w*)\b/i,
  ],
  ['Quality', /\b(?:quality|qualit[ée]|acceptance|recette|toleran\w*|defect\w*|reliability|fiabilit[ée])\b/i],
  [
    'Deadline',
    /\b(?:deadline|due by|no later than|before|by \d|d[ée]lai|[ée]ch[ée]ance|avant|au plus tard|livraison le)\b/i,
  ],
  ['Budget', /\b(?:budget|cost|co[uû]t|price|prix|maximum payable|EUR|USD)\b|€/i],
  [
    'Technical',
    /\b(?:technical|technique|protocol\w*|API|format|compatible|vibration|alloy|alliage|pressure|pression|voltage|tension)\b/i,
  ],
] as const
const unaccent = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '')
const REQUIREMENT =
  /\b(?:must|shall|required|needs? to|no later than|due by|doit|doivent|devra|devront|obligatoire|exig[ée]e?s?|requis\w*|il faut|au plus tard)\b|^(?:requirements?|exigences?|deadline|[ée]ch[ée]ance|target|objectif|actions?|budget):/i

export function documentEvidence(doc: DocumentText, savedSummary: boolean) {
  let used = 0
  let truncated = !!doc.truncated
  const lines: { quote: string; location: string; category: string }[] = []
  for (const section of doc.sections ?? [
    { label: savedSummary ? 'Saved Telegram summary' : 'Extract', text: doc.text },
  ]) {
    let heading = section.label
    const available = Math.max(0, MAX_CHARS - used)
    if (section.text.length > available) truncated = true
    const excerpt = section.text.slice(0, available)
    used += excerpt.length
    for (const [index, raw] of excerpt.split(/\r?\n/).entries()) {
      const title = /^#{1,6}\s+(.+)/.exec(raw)?.[1]
      if (title) {
        heading = title.trim()
        continue
      }
      const quote = raw.replace(/^\s*(?:[-*•]|\[ \])?\s*/, '').trim()
      if (quote)
        lines.push({
          quote,
          location: `${heading} · line ${index + 1}`,
          category: CATEGORIES.find(([, pattern]) => pattern.test(unaccent(quote)))?.[0] ?? 'Action',
        })
    }
    if (available === 0) break
  }
  return { lines, truncated }
}

export function explicitRequirements(lines: ReturnType<typeof documentEvidence>['lines']) {
  const seen = new Set<string>()
  return lines
    .filter(({ quote }) => {
      if (!REQUIREMENT.test(unaccent(quote)) || seen.has(quote)) return false
      seen.add(quote)
      return true
    })
    .slice(0, 12)
}

const stop = new Set(
  'what when who where which the and for with how much does about this from que quel quelle quels quelles dans pour une les des est sur avec selon pourquoi document fichier'.split(
    ' ',
  ),
)
const words = (value: string) =>
  (
    value
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .match(/[\p{L}\d]{3,}/gu) ?? []
  ).filter(x => !stop.has(x))

export function answerFromEvidence(question: string, lines: ReturnType<typeof documentEvidence>['lines']) {
  const terms = new Set(words(question))
  return lines
    .map(line => ({ line, score: new Set(words(line.quote).filter(term => terms.has(term))).size }))
    .filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score)[0]?.line
}
