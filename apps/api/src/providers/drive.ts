// Google Drive (Google Workspace), read-only: Docs and text files that match a question feed the
// answers and the meeting brief next to Notion. Scope: drive.readonly. Nothing is ever written.
import type { DriveQuery } from '@glance/shared'
import { extractText, kindOf } from '../domain/extract'
import type { GoogleAuth } from './google'
import { ServiceError, type DocsProvider, type DriveEntry, type NotePage } from './types'

const API = 'https://www.googleapis.com/drive/v3'
const MAX_DOC_CHARS = 1_800
const DOC = 'application/vnd.google-apps.document'
/** Files a question can be answered from: Google Docs and Slides, and uploaded Word, PDF, PowerPoint, text. */
const SEARCHABLE = [
  DOC,
  'application/vnd.google-apps.presentation',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/pdf',
  'text/plain',
]
const STOP = new Set([
  'what',
  'when',
  'where',
  'which',
  'who',
  'the',
  'and',
  'for',
  'our',
  'with',
  'about',
  'how',
  'much',
  'many',
  'does',
  'that',
  'this',
  'from',
  'your',
  'have',
])

const FOLDER = 'application/vnd.google-apps.folder'
const SHORTCUT = 'application/vnd.google-apps.shortcut'
const fields = 'id,name,mimeType,webViewLink,modifiedTime,size,parents,trashed,capabilities(canDownload)'
type DriveFile = {
  id: string
  name: string
  mimeType: string
  webViewLink?: string
  modifiedTime?: string
  size?: string
  parents?: string[]
  trashed?: boolean
  capabilities?: { canDownload?: boolean }
}
const literal = (value: string) => "'" + value.replaceAll('\\', '\\\\').replaceAll("'", "\\'") + "'"
const entry = (f: DriveFile): DriveEntry => ({
  id: f.id,
  name: f.name,
  mime: f.mimeType,
  at: Date.parse(f.modifiedTime ?? '') || 0,
  url: f.webViewLink,
  size: f.size === undefined ? undefined : Number(f.size),
  canDownload: f.capabilities?.canDownload,
})
const MAX_FILE_BYTES = 5_000_000

export function workspaceDriveQuery(q: DriveQuery, browseParent?: string) {
  const terms = ['trashed = false', `mimeType != ${literal(SHORTCUT)}`]
  if (browseParent) terms.push(`${literal(browseParent)} in parents`)
  else terms.push(`mimeType != ${literal(FOLDER)}`)
  if (q.any) terms.push(`(name contains ${literal(q.any)} or fullText contains ${literal(q.any)})`)
  if (q.name) terms.push(`name contains ${literal(q.name)}`)
  if (q.content) terms.push(`fullText contains ${literal(q.content)}`)
  if (q.mime) terms.push(`mimeType = ${literal(q.mime)}`)
  for (const [date, operator] of [
    [q.from, '>='],
    [q.to, '<'],
  ] as const) {
    if (!date) continue
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date
    )
      throw new ServiceError('Google Drive', 'Use a valid date in YYYY-MM-DD format', 400)
    terms.push(`modifiedTime ${operator} ${literal(date + 'T00:00:00Z')}`)
  }
  if (q.from && q.to && q.from >= q.to)
    throw new ServiceError('Google Drive', 'The end date must be after the start date', 400)
  return terms.join(' and ')
}

/** Google's own formats are exported as text; other files are downloaded and read. */
const EXPORT: Record<string, string> = {
  'application/vnd.google-apps.document': 'text/plain',
  'application/vnd.google-apps.presentation':
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.google-apps.spreadsheet': 'text/csv',
}

/** Drive query: Docs or plain text whose content contains any of the key words. */
export function driveQuery(text: string): string | undefined {
  const words = [
    ...new Set((text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []).filter(w => !STOP.has(w))),
  ].slice(0, 4)
  if (!words.length) return undefined
  const esc = (w: string) => w.replace(/\\/g, '\\\\').replace(/'/g, "\\'")
  const types = SEARCHABLE.map(t => `mimeType = '${t}'`).join(' or ')
  return `trashed = false and (${types}) and (${words.map(w => `fullText contains '${esc(w)}'`).join(' or ')})`
}

/** `folder`: the id of one Drive folder to list as "files" (GOOGLE_DRIVE_FOLDER), optional. */
export function createDrive(auth: GoogleAuth, folder?: string): DocsProvider {
  const call = <T>(path: string) => auth.call<T>(`${API}${path}`, {}, 'Google Drive')
  const get = (id: string) =>
    call<DriveFile>(`/files/${encodeURIComponent(id)}?supportsAllDrives=true&fields=${fields}`)
  const inScope = async (f: DriveFile, lookup = get) => {
    let current = f
    const seen = new Set<string>()
    while (!current.trashed && current.mimeType !== SHORTCUT) {
      if (!folder || current.id === folder) return true
      const parent = current.parents?.[0]
      if (!parent || seen.has(parent) || seen.size >= 32) return false
      if (parent === folder) return true
      seen.add(parent)
      current = await lookup(parent)
    }
    return false
  }
  const scoped = async (id: string) => {
    const meta = await get(id)
    if (!(await inScope(meta)))
      throw new ServiceError('Google Drive', 'File is outside the configured Drive folder', 403)
    return meta
  }
  const bytesOf = async (f: DriveFile) => {
    if (f.capabilities?.canDownload === false)
      throw new ServiceError('Google Drive', 'Download permission is missing', 403)
    if (!auth.bytes || Number(f.size ?? 0) > MAX_FILE_BYTES)
      throw new ServiceError('Google Drive', 'File exceeds the 5 MB limit or cannot be downloaded', 413)
    const bytes = await auth.bytes(
      `${API}/files/${encodeURIComponent(f.id)}?supportsAllDrives=true&alt=media`,
      'Google Drive',
      MAX_FILE_BYTES,
    )
    if (bytes.byteLength > MAX_FILE_BYTES)
      throw new ServiceError('Google Drive', 'File exceeds the 5 MB limit', 413)
    return bytes
  }
  async function read(f: DriveFile): Promise<NotePage> {
    const path =
      f.mimeType === DOC
        ? `/files/${encodeURIComponent(f.id)}/export?mimeType=text/plain`
        : `/files/${encodeURIComponent(f.id)}?alt=media`
    const text = await auth.text(`${API}${path}`, 'Google Drive').catch(() => '')
    return {
      id: f.id,
      title: f.name,
      text: text
        .replace(/\r/g, '')
        .replace(/\n{2,}/g, '\n')
        .trim()
        .slice(0, MAX_DOC_CHARS),
      url: f.webViewLink,
      source: 'Drive',
    }
  }
  return {
    async browse(query) {
      const search = !!(query.any || query.name || query.content || query.mime || query.from || query.to)
      const requested = query.folder || folder || 'root'
      const current = (!search || query.folder) && requested !== 'root' ? await scoped(requested) : undefined
      if (current && current.mimeType !== FOLDER)
        throw new ServiceError('Google Drive', 'Choose a folder', 400)
      const params = new URLSearchParams({
        q: workspaceDriveQuery(query, !search || query.folder ? requested : undefined),
        pageSize: '25',
        orderBy: 'modifiedTime desc',
        spaces: 'drive',
        includesItemsFromAllDrives: 'true',
        supportsAllDrives: 'true',
        fields: `nextPageToken,incompleteSearch,files(${fields})`,
      })
      if (query.cursor) params.set('pageToken', query.cursor)
      const data = await call<{ files?: DriveFile[]; nextPageToken?: string; incompleteSearch?: boolean }>(
        `/files?${params}`,
      )
      const cache = new Map<string, Promise<DriveFile>>()
      const parent = (id: string) => {
        let value = cache.get(id)
        if (!value) {
          value = get(id)
          cache.set(id, value)
        }
        return value
      }
      const visible: DriveFile[] = []
      for (const f of data.files ?? []) {
        try {
          if (await inScope(f, parent)) visible.push(f)
        } catch (err) {
          if (!(err instanceof ServiceError) || ![403, 404].includes(err.status)) throw err
        }
      }
      return {
        files: visible.filter(f => f.mimeType !== FOLDER).map(entry),
        folders: visible.filter(f => f.mimeType === FOLDER).map(f => ({ id: f.id, name: f.name })),
        parent: current?.id === folder ? undefined : current?.parents?.[0],
        cursor: data.nextPageToken,
        incomplete: data.incompleteSearch,
      }
    },
    async metadata(id) {
      const f = await scoped(id)
      if (f.mimeType === FOLDER) throw new ServiceError('Google Drive', 'Choose a file', 400)
      return entry(f)
    },
    async download(id) {
      const f = await scoped(id)
      if (f.mimeType.startsWith('application/vnd.google-apps.'))
        throw new ServiceError(
          'Google Drive',
          'Google-native files have no downloadable original. Choose link or summary.',
          415,
        )
      return { name: f.name, mime: f.mimeType, bytes: await bytesOf(f) }
    },
    async search(query, limit) {
      const queryText = driveQuery(query)
      if (!queryText) return []
      const q = folder ? `(${queryText}) and '${folder.replace(/'/g, "\\'")}' in parents` : queryText
      const params = new URLSearchParams({
        q,
        pageSize: String(Math.max(1, Math.min(limit, 5))),
        fields: 'files(id,name,mimeType,webViewLink)',
      })
      const { files = [] } = await call<{ files?: DriveFile[] }>(`/files?${params}`)
      return Promise.all(files.slice(0, limit).map(read))
    },
    ...(folder && {
      async folder(limit: number) {
        const params = new URLSearchParams({
          q: `'${folder.replace(/'/g, "\\'")}' in parents and trashed = false and mimeType != 'application/vnd.google-apps.folder'`,
          orderBy: 'modifiedTime desc',
          pageSize: String(Math.min(limit, 30)),
          fields: 'files(id,name,mimeType,webViewLink,modifiedTime)',
        })
        const { files = [] } = await call<{ files?: DriveFile[] }>(`/files?${params}`)
        return files.map(f => ({
          id: f.id,
          name: f.name,
          mime: f.mimeType,
          at: Date.parse(f.modifiedTime ?? '') || 0,
          url: f.webViewLink,
        }))
      },
    }),
    async read(id: string) {
      const meta = await scoped(id)
      const exportAs = EXPORT[meta.mimeType]
      if (exportAs) {
        if (meta.capabilities?.canDownload === false)
          throw new ServiceError('Google Drive', 'Export permission is missing', 403)
        const path = `${API}/files/${encodeURIComponent(id)}/export?mimeType=${encodeURIComponent(exportAs)}`
        if (meta.mimeType === 'application/vnd.google-apps.presentation') {
          if (!auth.bytes) throw new ServiceError('Google Drive', 'Slide export is unavailable', 503)
          const extracted = await extractText(
            await auth.bytes(path, 'Google Drive', MAX_FILE_BYTES),
            meta.name + '.pptx',
            exportAs,
          )
          return { name: meta.name, ...extracted, url: meta.webViewLink }
        }
        const text = auth.bytes
          ? new TextDecoder().decode(await auth.bytes(path, 'Google Drive', MAX_FILE_BYTES))
          : await auth.text(path, 'Google Drive')
        return {
          name: meta.name,
          text,
          url: meta.webViewLink,
          ...(exportAs === 'text/csv' && { notice: 'Only the first sheet was available in this extract.' }),
        }
      }
      if (!kindOf(meta.name, meta.mimeType))
        throw new ServiceError('Google Drive', `“${meta.name}” is not a document I can read`, 415)
      const bytes = await bytesOf(meta)
      const document = await extractText(bytes, meta.name, meta.mimeType)
      return { name: meta.name, ...document, url: meta.webViewLink }
    },
  }
}
