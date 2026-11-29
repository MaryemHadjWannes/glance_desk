import type {
  ChatMessage,
  ContextItem,
  ContextKind,
  ContextOptions,
  ContextProfile,
  DailyBrief,
  Email,
  FileItem,
  Meeting,
  MeetingNotes,
  TaskItem,
} from '@glance/shared'
import { localDate } from './agenda'
import { zoneOffset } from './time'

type Fact = Omit<ContextItem, 'why'> & { contact?: string; important?: boolean }
export type Snapshot = {
  meetings: Meeting[]
  mail: Email[]
  chats: ChatMessage[]
  files: FileItem[]
  tasks: TaskItem[]
  notes?: MeetingNotes
  contacts: string[]
  unavailable: DailyBrief['unavailable']
}
const weights: Record<ContextProfile, Partial<Record<ContextKind, number>>> = {
  manager: { meeting: 7, commitment: 6, reply: 2 },
  student: { task: 7, document: 6, commitment: 3 },
  engineer: { document: 8, task: 5, commitment: 4 },
  sales: { reply: 8, commitment: 7, meeting: 4 },
  developer: { task: 7, reply: 4, document: 4 },
  admin: { reply: 7, document: 5, meeting: 4 },
  custom: {},
}
const themes: Record<ContextProfile, RegExp> = {
  manager: /decision|décision|team|équipe|review/i,
  student: /course|cours|exam|révis|revision|assignment/i,
  engineer: /spec|techni|quality|qualité|requirement|projet/i,
  sales: /client|customer|quote|devis|pricing|relance|follow.up/i,
  developer: /project|projet|code|documentation|release|bug/i,
  admin: /administr|document|coordination|dossier|planning/i,
  custom: /$^/,
}
export const normalized = (s: string) =>
  s
    .normalize('NFKC')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/[.!?]+$/, '')
    .toLowerCase()
const words = (s: string) =>
  (normalized(s).match(/[\p{L}\d]{3,}/gu) ?? []).filter(
    w => !/^(?:the|for|with|from|les|des|pour|avec|this|that)$/.test(w),
  )
export const isoDate = (s: string | undefined) => {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s) || !Number.isFinite(Date.parse(s))) return undefined
  return new Date(s).toISOString().slice(0, 10) === s ? s : undefined
}

export function contextFacts(snapshot: Snapshot, includeHandled = false): Fact[] {
  const { meetings, mail, chats, tasks, files, notes } = snapshot
  const base: Fact[] = [
    ...meetings.map(m => ({
      id: 'calendar/' + m.id,
      ref: m.id,
      title: m.title,
      excerpt: m.description ?? '',
      source: 'Calendar' as const,
      kind: 'meeting' as const,
      at: Date.parse(m.startIso),
      url: 'https://calendar.google.com/calendar/u/0/r',
    })),
    ...mail.map(m => ({
      id: 'gmail/' + m.id,
      ref: m.id,
      title: m.subject,
      excerpt: m.snippet,
      source: 'Gmail' as const,
      kind:
        m.triage?.action === 'read' || m.triage?.action === 'archive'
          ? ('update' as const)
          : ('reply' as const),
      at: m.at,
      contact: m.fromEmail + ' ' + m.from,
      important: m.important,
      url: 'https://mail.google.com/mail/u/0/#all/' + encodeURIComponent(m.threadId),
    })),
    ...chats
      .filter(m => !m.file)
      .map(m => ({
        id: 'telegram/' + m.id,
        ref: m.id,
        title: m.chatTitle,
        excerpt: m.text,
        source: 'Telegram' as const,
        kind: m.chatKind === 'channel' ? ('update' as const) : ('reply' as const),
        at: m.at,
        contact: m.from,
      })),
    ...tasks
      .filter(t => includeHandled || !t.done)
      .map(t => ({
        id: 'notion/' + t.id,
        ref: t.id,
        title: t.title,
        excerpt: t.title,
        source: 'Notion' as const,
        kind: 'task' as const,
        due: t.due,
        url: t.url,
      })),
    ...files
      .filter(f => includeHandled || !f.opened)
      .map(f => ({
        id: 'file/' + f.id,
        ref: f.id,
        title: f.name,
        excerpt:
          f.source === 'telegram'
            ? 'Saved summary · ' + (f.summary ?? []).join(' ')
            : (f.summary ?? []).join(' '),
        source: f.source === 'drive' ? ('Drive' as const) : ('Telegram' as const),
        kind: 'document' as const,
        at: f.at,
        url: f.url,
      })),
  ]
  const possible = [
    ...base.filter(f => f.kind === 'reply' || f.kind === 'meeting'),
    ...(notes?.lines ?? []).map((n, i): Fact => ({
      id: 'note/' + (notes?.meetingId ?? 'current') + '/' + n.at + '-' + i,
      ref: String(i),
      kind: 'commitment',
      source: 'Meeting notes',
      title: notes?.title ?? 'Notes',
      excerpt: n.text,
    })),
  ]
  const seen = new Set(tasks.map(t => normalized(t.title)))
  for (const fact of possible) {
    const match =
      /(?:^|(?<=[.!?])\s+)\s*(?:action\s*:\s*|todo\s*:\s*|i will\s+|je vais\s+|je m.engage [àa]\s+)((?:send|reply|answer|prepare|review|check|follow up|finish|complete|envoyer|répondre|preparer|préparer|vérifier|relancer|terminer|finaliser)\b[^\r\n]{3,220})/im.exec(
        fact.excerpt,
      )
    if (!match) continue
    const due = isoDate(
      /\b(?:by|due|avant|pour|au plus tard le)\s+(\d{4}-\d{2}-\d{2})\b/i.exec(match[1])?.[1],
    )
    const title = match[1]
      .replace(/\s+(?:by|due|avant|pour|au plus tard le)\s+\d{4}-\d{2}-\d{2}.*$/i, '')
      .trim()
      .slice(0, 180)
    if (!title || seen.has(normalized(title))) continue
    seen.add(normalized(title))
    const firstPerson = /^(?:i will|je vais|je m.engage)/i.test(match[0].trim())
    const external = firstPerson && (fact.source === 'Gmail' || fact.source === 'Telegram')
    const responsibility = external
      ? 'external'
      : firstPerson && fact.source === 'Meeting notes'
        ? 'self-reported'
        : 'unassigned'
    base.push({
      ...fact,
      id: 'follow/' + fact.id,
      kind: 'commitment',
      excerpt: match[0].trim(),
      title,
      due,
      responsibility,
      actor: fact.contact,
      ...(!external && { action: 'followup-task' as const }),
    })
  }
  return base
}

export function dailyBrief(
  snapshot: Snapshot,
  options: ContextOptions,
  now: number,
  zone: string | number,
  work: DailyBrief['workHours'],
): DailyBrief {
  const date = localDate(now, typeof zone === 'number' ? zone : zoneOffset(now, zone))
  const upcoming = snapshot.meetings
    .filter(m => Date.parse(m.endIso) > now)
    .sort((a, b) => Date.parse(a.startIso) - Date.parse(b.startIso))
  const related = new Set(upcoming.slice(0, 1).flatMap(m => words(m.title)))
  const localHour =
    typeof zone === 'number'
      ? new Date(now + zone * 60000).getUTCHours()
      : Number(
          new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', hourCycle: 'h23' }).format(now),
        )
  const important = options.important?.split(',').map(normalized).filter(Boolean) ?? []
  const rows = contextFacts({ ...snapshot, meetings: upcoming })
    .map(({ contact, important: flag, ...f }) => {
      const why: string[] = []
      let score = 0
      const add = (n: number, reason: string) => {
        score += n
        why.push(reason)
      }
      const role = weights[options.profile][f.kind] ?? 0
      if (role) add(role, `Matches ${options.profile} priorities`)
      if (themes[options.profile].test(f.title + ' ' + f.excerpt)) add(3, 'Profile topic')
      if (options.prefer === f.kind) add(9, 'Your preferred information type')
      if (contact && important.some(c => normalized(contact).includes(c))) add(7, 'Your important contact')
      if (flag) add(3, 'Marked important in Gmail')
      if (f.due && f.due <= date) add(9, f.due < date ? 'Explicit date has passed' : 'Explicit date today')
      if (f.due && f.due > date) add(3, 'Explicit dated item')
      if (f.kind === 'meeting' && f.at !== undefined && f.at - now <= 7200000)
        add(7, 'Meeting within two hours or in progress')
      if (f.kind === 'commitment') {
        add(4, 'Explicit commitment in the source')
        why.push(
          f.responsibility === 'external'
            ? 'External commitment, not your task'
            : f.responsibility === 'self-reported'
              ? 'First-person wording in your notes'
              : 'Owner not established; review before tracking',
        )
      }
      if (f.kind === 'task') add(3, 'Open Notion task')
      if (f.kind === 'reply' && /\?|\bplease\b|\bmerci de\b/i.test(f.excerpt))
        add(4, 'Question or request in source')
      if (f.kind === 'document') add(3, 'Document not opened yet')
      if (f.kind !== 'meeting' && words(f.title + ' ' + f.excerpt).some(w => related.has(w)))
        add(3, 'Related to the next meeting by a shared term')
      if (f.kind === 'reply' && (localHour < work.startHour || localHour >= work.endHour)) {
        score -= 2
        why.push('Lower outside working hours')
      }
      if (contact && snapshot.contacts.some(c => normalized(contact).includes(normalized(c))))
        add(2, 'Saved contact')
      return { item: { ...f, why: why.length ? why : ['Available in your workspace'] }, score }
    })
    .sort((a, b) => b.score - a.score || a.item.id.localeCompare(b.item.id))
    .map(v => v.item)
  const section = (kind: ContextKind, n: number) => rows.filter(i => i.kind === kind).slice(0, n)
  return {
    profile: options.profile,
    date,
    workHours: work,
    priorities: rows.slice(0, 3),
    meetings: section('meeting', 4).sort((a, b) => (a.at ?? 0) - (b.at ?? 0)),
    tasks: section('task', 4),
    documents: section('document', 4),
    commitments: section('commitment', 5),
    unavailable: snapshot.unavailable,
  }
}
