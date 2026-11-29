// Google Calendar (Google Workspace) through the REST API, with a refresh token obtained once
// by `npm run google:auth` (Google sign-in does not work inside the WebView, so the login
// happens in a normal browser). Scope: calendar.events (read + move). The same sign-in serves Gmail and Drive.
import type { Meeting } from '@glance/shared'
import type { Store } from '../store'
import { ServiceError, type CalendarProvider } from './types'

type Fetch = typeof fetch
export type GoogleConfig = {
  clientId: string
  clientSecret: string
  refreshToken: string
  calendarId: string
}

const API = 'https://www.googleapis.com/calendar/v3'
const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const TOKEN_KEY = 'google:access-token'

type GEvent = {
  id: string
  etag?: string
  status?: string
  summary?: string
  description?: string
  location?: string
  htmlLink?: string
  start?: { dateTime?: string; date?: string }
  end?: { dateTime?: string; date?: string }
  attendees?: {
    email?: string
    displayName?: string
    self?: boolean
    responseStatus?: string
    resource?: boolean
  }[]
}

export function toMeeting(e: GEvent): Meeting | undefined {
  // All-day events have no dateTime: they are reminders, not meetings.
  if (!e.start?.dateTime || !e.end?.dateTime || e.status === 'cancelled') return undefined
  const me = e.attendees?.find(a => a.self)
  if (me?.responseStatus === 'declined') return undefined
  return {
    id: e.id,
    ...(e.etag && { etag: e.etag }),
    title: e.summary?.trim() || '(no title)',
    startIso: e.start.dateTime,
    endIso: e.end.dateTime,
    location: e.location?.trim() || undefined,
    attendees: (e.attendees ?? [])
      .filter(a => !a.self && !a.resource)
      .map(a => a.displayName || a.email || '')
      .filter(Boolean),
    ...(e.attendees?.length && { attendeeEmails: e.attendees.flatMap(a => (a.email ? [a.email] : [])) }),
    description: e.description ? e.description.slice(0, 800) : undefined,
    ...(e.htmlLink?.startsWith('https://') && { url: e.htmlLink }),
  }
}

export type GoogleAuth = {
  /** Authorised fetch against a Google API: refreshes the access token once on 401. */
  call<T>(url: string, init?: RequestInit, service?: string): Promise<T>
  /** Same, for endpoints that return a file (Drive export): the body as text. */
  text(url: string, service?: string): Promise<string>
  /** Same, raw bytes (a PDF or a Word file in Drive). */
  bytes?(url: string, service?: string, limit?: number): Promise<Uint8Array>
}

/** One OAuth client and refresh token for every Google Workspace app (Calendar, Gmail, Drive). */
export function createGoogleAuth(
  cfg: Pick<GoogleConfig, 'clientId' | 'clientSecret' | 'refreshToken'>,
  store: Store,
  fetchImpl: Fetch = fetch,
  now: () => number = Date.now,
): GoogleAuth {
  async function accessToken(force = false): Promise<string> {
    if (!force) {
      const cached = await store.get<{ token: string; expiresAt: number }>(TOKEN_KEY)
      if (cached && cached.expiresAt > now() + 60_000) return cached.token
    }
    const res = await fetchImpl(TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: cfg.clientId,
        client_secret: cfg.clientSecret,
        refresh_token: cfg.refreshToken,
        grant_type: 'refresh_token',
      }),
    })
    const body = (await res.json().catch(() => ({}))) as {
      access_token?: string
      expires_in?: number
      error?: string
    }
    if (!res.ok || !body.access_token) {
      throw new ServiceError(
        'google',
        `Google sign-in failed (${body.error ?? res.status}). Run npm run google:auth again.`,
        502,
      )
    }
    const expiresAt = now() + (body.expires_in ?? 3600) * 1000
    await store.put(TOKEN_KEY, { token: body.access_token, expiresAt }, body.expires_in ?? 3600)
    return body.access_token
  }

  async function send(url: string, init: RequestInit, service: string, retried = false): Promise<Response> {
    const token = await accessToken(retried)
    const res = await fetchImpl(url, {
      ...init,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', ...init.headers },
    })
    if (res.status === 401 && !retried) return send(url, init, service, true)
    if (res.status === 403)
      throw new ServiceError(
        service,
        `${service}: permission missing or the owner has restricted access.`,
        service === 'Google Drive' ? 403 : 502,
      )
    if (res.status === 404 && service === 'Google Drive')
      throw new ServiceError(service, 'File or folder not found, or access is missing', 404)
    if (!res.ok) throw new ServiceError(service, `${service} error (${res.status})`, 502)
    return res
  }
  return {
    call: async (url, init = {}, service = 'Google') => {
      const res = await send(url, init, service)
      const body = await res.text()
      return (body ? JSON.parse(body) : {}) as never
    },
    text: async (url, service = 'Google') => (await send(url, {}, service)).text(),
    bytes: async (url, service = 'Google', limit) => {
      const response = await send(url, {}, service)
      if (!limit || !response.body) return new Uint8Array(await response.arrayBuffer())
      const reader = response.body.getReader()
      const chunks: Uint8Array[] = []
      let length = 0
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        length += value.byteLength
        if (length > limit) {
          await reader.cancel()
          throw new ServiceError(service, 'Document exceeds the download limit', 413)
        }
        chunks.push(value)
      }
      const result = new Uint8Array(length)
      let offset = 0
      for (const chunk of chunks) {
        result.set(chunk, offset)
        offset += chunk.length
      }
      return result
    },
  }
}

export function createGoogleCalendar(
  cfg: GoogleConfig,
  store: Store,
  fetchImpl: Fetch = fetch,
  now: () => number = Date.now,
  auth: GoogleAuth = createGoogleAuth(cfg, store, fetchImpl, now),
): CalendarProvider {
  const call = <T>(path: string, init: RequestInit = {}) =>
    auth.call<T>(`${API}/calendars/${encodeURIComponent(cfg.calendarId)}${path}`, init, 'Google Calendar')

  async function between(from: number, to: number, max: number): Promise<Meeting[]> {
    const q = new URLSearchParams({
      timeMin: new Date(from).toISOString(),
      timeMax: new Date(to).toISOString(),
      singleEvents: 'true',
      orderBy: 'startTime',
      maxResults: String(max),
    })
    const result: Meeting[] = []
    let cursor: string | undefined
    do {
      const page = await call<{ items?: GEvent[]; nextPageToken?: string }>(`/events?${q}`)
      result.push(...(page.items ?? []).map(toMeeting).filter((m): m is Meeting => !!m))
      cursor = page.nextPageToken
      if (cursor) q.set('pageToken', cursor)
    } while (cursor)
    return result
  }

  async function list(from: number, limit: number): Promise<Meeting[]> {
    return (await between(from, from + 36 * 3_600_000, 15)).slice(0, limit)
  }

  return {
    async next(at) {
      return (await list(at, 1))[0]
    },
    upcoming: (at, limit) => list(at, limit),
    range: (from, to) => between(from, to, 250),
    async move(id, startIso, endIso, etag) {
      await call(`/events/${encodeURIComponent(id)}?sendUpdates=all`, {
        method: 'PATCH',
        ...(etag && { headers: { 'If-Match': etag } }),
        body: JSON.stringify({ start: { dateTime: startIso }, end: { dateTime: endIso } }),
      })
    },
    async create(e) {
      // sendUpdates=all: Google emails the invitation to every attendee.
      const created = await call<{ id: string }>(`/events?sendUpdates=all`, {
        method: 'POST',
        body: JSON.stringify({
          summary: e.title.slice(0, 200),
          description: e.description?.slice(0, 2000),
          start: { dateTime: e.startIso },
          end: { dateTime: e.endIso },
          attendees: e.attendees.map(email => ({ email })),
        }),
      })
      return { id: created.id }
    },
  }
}
