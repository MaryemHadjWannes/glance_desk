// Ports: what the desk needs from each service. Real clients and the offline demo implement these.
import type { DriveQuery, Email, Meeting, TaskItem } from '@glance/shared'

export interface CalendarProvider {
  /** The meeting in progress or the next one that starts after `now`, skipping all-day and declined events. */
  next(now: number): Promise<Meeting | undefined>
  /** Meetings that have not ended yet today (for "what is my 3pm?"). */
  upcoming(now: number, limit: number): Promise<Meeting[]>
  /** Demo calendar only: re-creates its week in the viewer's zone (UTC offset, minutes). */
  useOffset?(offset: number): void
  /** Timed events that overlap [from, to): the month and week views, and calendar questions. */
  range(from: number, to: number): Promise<Meeting[]>
  move(id: string, startIso: string, endIso: string, etag?: string): Promise<void>
  /** A new event; Google emails the invitation to every attendee. */
  create?(e: {
    title: string
    startIso: string
    endIso: string
    attendees: string[]
    description?: string
  }): Promise<{
    id: string
  }>
}

export type NotePage = {
  id: string
  title: string
  text: string
  url?: string
  /** Where the page lives. Undefined = Notion (the default notes app). */
  source?: 'Notion' | 'Drive'
}

export interface NotesProvider {
  /** Pages the user shared with the integration whose title or content match the query. */
  search(query: string, limit: number): Promise<NotePage[]>
  addTask(title: string, due?: string): Promise<{ url?: string }>
  findTask?(title: string): Promise<boolean>
  supportsDueDate?(): Promise<boolean>
  readonly canAddTask: boolean
  /** Rows of the Tasks database, newest first. */
  tasks?(limit: number): Promise<TaskItem[]>
  /** Ticks or unticks a task (the database's checkbox column). */
  setDone?(id: string, done: boolean): Promise<void>
}

export type DriveEntry = {
  id: string
  name: string
  mime: string
  at: number
  url?: string
  size?: number
  canDownload?: boolean
}
export type Attachment = { name: string; mime: string; bytes: Uint8Array }
export type DocumentText = {
  name: string
  text: string
  url?: string
  sections?: { label: string; text: string }[]
  truncated?: boolean
  notice?: string
}

/** Read-only document search (Google Drive): feeds briefs and answers, never written to. */
export interface DocsProvider {
  search(query: string, limit: number): Promise<NotePage[]>
  /** Files of the chosen folder (GOOGLE_DRIVE_FOLDER), newest first. */
  folder?(limit: number): Promise<{ id: string; name: string; mime: string; at: number; url?: string }[]>
  /** The text of one file: Google Docs, Slides and Sheets exported, PDFs and text read. */
  read?(id: string): Promise<DocumentText>
  browse?(query: DriveQuery): Promise<{
    files: DriveEntry[]
    folders: { id: string; name: string }[]
    parent?: string
    cursor?: string
    incomplete?: boolean
  }>
  metadata?(id: string): Promise<DriveEntry>
  download?(id: string): Promise<Attachment>
}

/** Gmail: the few unread emails worth acting on, a reply in the thread, archive. */
export interface MailProvider {
  /** Unread inbox mail, newest first, without promotions or social. */
  unread(limit: number): Promise<Email[]>
  get(id: string): Promise<Email | undefined>
  /** Replies in the same thread (Re: subject, In-Reply-To set). */
  reply(email: Email, text: string): Promise<void>
  /** Removes INBOX and UNREAD: the message stays in All Mail. */
  archive(id: string): Promise<void>
  /** A new email (not a reply) to one or more people. */
  send?(to: string[], subject: string, text: string, attachment?: Attachment): Promise<void>
}

export class ServiceError extends Error {
  constructor(
    readonly service: string,
    message: string,
    readonly status = 502,
  ) {
    super(message)
  }
}
