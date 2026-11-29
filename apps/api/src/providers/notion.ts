// Notion: search the pages the user shared with the integration, read their text, add tasks.
// Notion search only returns pages shared with the integration, which scopes what the AI can see.
import { isoDate } from '../domain/context'
import { rank, searchWords } from '../domain/relevance'
import { DeliveryRejected } from '../domain/workflow'
import type { NotePage, NotesProvider } from './types'
import { ServiceError } from './types'

type Fetch = typeof fetch
export type NotionConfig = { token: string; tasksDb?: string; version: string }

const API = 'https://api.notion.com/v1'
const MAX_PAGE_CHARS = 1_800
const TEXT_BLOCKS = new Set([
  'paragraph',
  'heading_1',
  'heading_2',
  'heading_3',
  'bulleted_list_item',
  'numbered_list_item',
  'to_do',
  'quote',
  'callout',
  'toggle',
])

type RichText = { plain_text?: string }
type Block = { type: string; [k: string]: unknown }
type Page = {
  id: string
  url?: string
  object: string
  last_edited_time?: string
  properties?: Record<
    string,
    {
      type: string
      title?: RichText[]
      checkbox?: boolean
      status?: { name?: string }
      date?: { start: string }
    }
  >
}

const plain = (rt?: RichText[]) => (rt ?? []).map(t => t.plain_text ?? '').join('')

export const titleOf = (p: Page): string => {
  const prop = Object.values(p.properties ?? {}).find(v => v.type === 'title')
  return plain(prop?.title).trim() || '(untitled)'
}

export function blockText(b: Block): string {
  if (!TEXT_BLOCKS.has(b.type)) return ''
  const inner = b[b.type] as { rich_text?: RichText[]; checked?: boolean } | undefined
  const t = plain(inner?.rich_text).trim()
  if (!t) return ''
  return b.type === 'to_do' ? `${inner?.checked ? '[x]' : '[ ]'} ${t}` : t
}

export function createNotion(cfg: NotionConfig, fetchImpl: Fetch = fetch): NotesProvider {
  async function call<T>(path: string, init: RequestInit = {}, checkedWrite = false): Promise<T> {
    const res = await fetchImpl(`${API}${path}`, {
      ...init,
      headers: {
        authorization: `Bearer ${cfg.token}`,
        'notion-version': cfg.version,
        'content-type': 'application/json',
        ...init.headers,
      },
    })
    if (checkedWrite && !res.ok && [400, 401, 403, 404, 429].includes(res.status))
      throw new DeliveryRejected(`Notion rejected the request (${res.status})`)
    if (!res.ok) throw new ServiceError('notes', `Notion error (${res.status})`, 502)
    return (await res.json()) as T
  }

  // Page text by id and edit time: a page is read again only after it changed.
  const texts = new Map<string, string>()
  async function readPage(p: Page): Promise<NotePage> {
    const key = `${p.id}:${p.last_edited_time ?? ''}`
    let text = texts.get(key)
    if (text === undefined) {
      const { results = [] } = await call<{ results?: Block[] }>(`/blocks/${p.id}/children?page_size=60`)
      text = results.map(blockText).filter(Boolean).join('\n').slice(0, MAX_PAGE_CHARS)
      if (texts.size > 200) texts.clear()
      texts.set(key, text)
    }
    return { id: p.id, title: titleOf(p), text, url: p.url }
  }
  const find = async (query: string, size: number, recent = false) =>
    (
      await call<{ results?: Page[] }>('/search', {
        method: 'POST',
        body: JSON.stringify({
          ...(query && { query }),
          filter: { property: 'object', value: 'page' },
          ...(recent && { sort: { direction: 'descending', timestamp: 'last_edited_time' } }),
          page_size: size,
        }),
      })
    ).results ?? []

  let schema: { title: string; done?: string; due?: string } | undefined
  /** The Tasks database's title column and its checkbox column ("Done", or the first checkbox). */
  async function tasksSchema(db: string): Promise<{ title: string; done?: string; due?: string }> {
    if (schema) return schema
    const info = await call<{ properties?: Record<string, { type: string }> }>(`/databases/${db}`)
    const props = Object.entries(info.properties ?? {})
    const title = props.find(([, v]) => v.type === 'title')?.[0]
    if (!title) throw new ServiceError('notes', 'The Notion tasks database has no title column', 502)
    const boxes = props.filter(([, v]) => v.type === 'checkbox').map(([k]) => k)
    const done = boxes.find(k => /done|fait|complete|termin/i.test(k)) ?? boxes[0]
    const due = props.find(
      ([key, value]) =>
        value.type === 'date' && /^(?:due(?: date)?|deadline|échéance|date limite)$/i.test(key),
    )?.[0]
    return (schema = { title, done, due })
  }
  const tasksTitleProperty = async (db: string) => (await tasksSchema(db)).title

  return {
    canAddTask: !!cfg.tasksDb,
    // Notion's search matches titles only. So: title hits for the question and its keywords, plus the
    // recently edited pages, then their text ranked by keyword ("annual price" finds "Pricing proposal").
    async search(query, limit) {
      const lists = await Promise.all([
        find(query, Math.max(1, limit)),
        ...searchWords(query, 2).map(w => find(w, 3).catch(() => [] as Page[])),
        find('', 6, true).catch(() => [] as Page[]),
      ])
      const seen = new Set<string>()
      const candidates = lists
        .flat()
        .filter(p => p.object === 'page' && !seen.has(p.id) && seen.add(p.id))
        .slice(0, 8)
      const pages = await Promise.all(candidates.map(p => readPage(p).catch(() => undefined)))
      const read = pages.filter((p): p is NotePage => !!p)
      const ranked = rank(read, query, limit)
      return ranked.length ? ranked : read.filter(p => lists[0].some(r => r.id === p.id)).slice(0, limit)
    },
    async supportsDueDate() {
      return !!cfg.tasksDb && !!(await tasksSchema(cfg.tasksDb)).due
    },
    async findTask(title) {
      if (!cfg.tasksDb) return false
      const prop = await tasksTitleProperty(cfg.tasksDb)
      const result = await call<{ results?: Page[] }>(`/databases/${cfg.tasksDb}/query`, {
        method: 'POST',
        body: JSON.stringify({ page_size: 1, filter: { property: prop, title: { equals: title } } }),
      })
      return !!result.results?.length
    },
    async addTask(title, due) {
      if (!cfg.tasksDb) throw new ServiceError('notes', 'NOTION_TASKS_DB is not set', 503)
      const { title: prop, due: dueProperty } = await tasksSchema(cfg.tasksDb)
      if (due && (!isoDate(due) || !dueProperty))
        throw new DeliveryRejected('No compatible Notion Due Date property. Review a new draft.')
      const page = await call<{ url?: string }>(
        '/pages',
        {
          method: 'POST',
          body: JSON.stringify({
            parent: { database_id: cfg.tasksDb },
            properties: {
              [prop]: { title: [{ text: { content: title.slice(0, 200) } }] },
              ...(dueProperty && due && { [dueProperty]: { date: { start: due } } }),
            },
          }),
        },
        true,
      )
      return { url: page.url }
    },
    async tasks(limit) {
      if (!cfg.tasksDb) return []
      const { title, done, due } = await tasksSchema(cfg.tasksDb)
      const { results = [] } = await call<{ results?: Page[] }>(`/databases/${cfg.tasksDb}/query`, {
        method: 'POST',
        body: JSON.stringify({
          page_size: Math.min(limit, 50),
          sorts: [{ timestamp: 'created_time', direction: 'descending' }],
        }),
      })
      return results.map(p => ({
        id: p.id,
        title: plain(p.properties?.[title]?.title).trim() || '(untitled)',
        done: done ? !!p.properties?.[done]?.checkbox : false,
        url: p.url,
        ...(due &&
          isoDate(p.properties?.[due]?.date?.start?.slice(0, 10)) && {
            due: p.properties![due].date!.start.slice(0, 10),
          }),
      }))
    },
    async setDone(id, isDone) {
      if (!cfg.tasksDb) throw new ServiceError('notes', 'NOTION_TASKS_DB is not set', 503)
      const { done } = await tasksSchema(cfg.tasksDb)
      if (!done)
        throw new ServiceError(
          'notes',
          'Add a checkbox column (e.g. "Done") to the Notion Tasks database',
          400,
        )
      await call(`/pages/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ properties: { [done]: { checkbox: isDone } } }),
      })
    },
  }
}
