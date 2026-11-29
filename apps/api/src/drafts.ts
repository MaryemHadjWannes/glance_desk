import type { ActionRecord, ActionStep, ConfirmResponse } from '@glance/shared'
import type { StoredDraft } from './desk'
import { HttpError } from './http'
import type { Store } from './store'

export const DAY_MS = 86_400_000
export type Entry = { receipt: ActionRecord; value?: StoredDraft }
export type Update =
  | { op: 'create'; value: StoredDraft }
  | { op: 'hold'; expiresAt: number }
  | { op: 'claim' | 'cancel' | 'review' }
  | { op: 'checkpoint'; steps: ActionStep[] }
  | { op: 'finish'; result: ConfirmResponse; failed?: boolean }

type Change = { entry: Entry; value?: StoredDraft }
/** Run synchronously inside one storage transaction, before any provider call. */
export function transition(current: Entry | undefined, cmd: Update, now: number): Change {
  if (cmd.op === 'create') {
    if (current) throw new HttpError(409, 'Draft already exists')
    const { id, kind, expiresAt } = cmd.value.draft
    return {
      entry: { value: cmd.value, receipt: { id, kind, expiresAt, updatedAt: now, status: 'pending' } },
    }
  }
  if (!current) throw new HttpError(410, 'Draft expired or already handled. Check action history.')
  const { receipt, value } = current
  if (cmd.op === 'checkpoint' && receipt.status === 'started')
    return { entry: { receipt: { ...receipt, steps: structuredClone(cmd.steps), updatedAt: now } } }
  if (cmd.op === 'finish' && receipt.status === 'started') {
    return {
      entry: {
        receipt: {
          ...receipt,
          status: cmd.result.ok
            ? 'done'
            : cmd.failed || cmd.result.steps?.some(s => s.status === 'rejected')
              ? 'failed'
              : 'uncertain',
          message: cmd.result.message,
          steps: cmd.result.steps ?? receipt.steps,
          updatedAt: now,
        },
      },
    }
  }
  if (receipt.status !== 'pending' || !value || receipt.expiresAt <= now)
    throw new HttpError(410, 'Draft expired or already handled. Check action history.')
  if (cmd.op === 'review') return { entry: current, value }
  if (cmd.op === 'hold') {
    const held = { ...value, draft: { ...value.draft, expiresAt: cmd.expiresAt } }
    return { entry: { receipt: { ...receipt, expiresAt: cmd.expiresAt }, value: held }, value: held }
  }
  if (cmd.op !== 'claim' && cmd.op !== 'cancel') throw new HttpError(409, 'Unexpected action state')
  return {
    entry: { receipt: { ...receipt, updatedAt: now, status: cmd.op === 'claim' ? 'started' : 'cancelled' } },
    value: cmd.op === 'claim' ? value : undefined,
  }
}

export function visible(entry: Entry, now: number): ActionRecord {
  return entry.receipt.status === 'pending' && entry.receipt.expiresAt <= now
    ? { ...entry.receipt, status: 'expired' }
    : entry.receipt
}

export interface DraftBook {
  update(id: string, change: Update): Promise<StoredDraft | undefined>
  history(): Promise<ActionRecord[]>
  reserve?(key: string, claim: string): Promise<boolean>
  release?(key: string, claim: string): Promise<void>
}

const demos = new WeakMap<Store, DraftBook>()
export function memoryDrafts(store: Store, now: () => number): DraftBook {
  const existing = demos.get(store)
  if (existing) return existing
  const entries = new Map<string, Entry>()
  const prune = () => {
    for (const [id, entry] of entries) {
      if (entry.receipt.updatedAt <= now() - DAY_MS) entries.delete(id)
      else if (entry.value && entry.receipt.expiresAt <= now())
        entries.set(id, { receipt: visible(entry, now()) })
    }
  }
  const reservations = new Map<string, { expires: number; claim: string }>()
  const book: DraftBook = {
    async reserve(key, claim) {
      const t = now()
      for (const [id, reservation] of reservations) if (reservation.expires <= t) reservations.delete(id)
      if (reservations.has(key)) return false
      reservations.set(key, { expires: t + 7 * DAY_MS, claim })
      return true
    },
    async release(key, claim) {
      if (reservations.get(key)?.claim === claim) reservations.delete(key)
    },
    async update(id, cmd) {
      prune()
      const changed = transition(entries.get(id), cmd, now())
      entries.set(id, changed.entry)
      return changed.value
    },
    async history() {
      prune()
      return [...entries.values()]
        .map(e => visible(e, now()))
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, 50)
    },
  }
  demos.set(store, book)
  return book
}

export interface BookBinding {
  getByName(name: string): { fetch(url: string, init?: RequestInit): Promise<Response> }
}
export function durableDrafts(binding?: BookBinding, owner = 'owner'): DraftBook {
  const call = async <T>(path: string, change?: Update): Promise<T> => {
    if (!binding) throw new HttpError(503, 'Action storage is unavailable. Check the ACTIONS binding.')
    const response = await binding.getByName(owner).fetch('https://actions/' + path, {
      method: change ? 'POST' : 'GET',
      body: change && JSON.stringify(change),
    })
    if (!response.ok) throw new HttpError(response.status, await response.text())
    return (await response.json()) as T
  }
  return {
    update: (id, cmd) => call(id, cmd),
    history: () => call('history'),
    reserve: async (key, claim) => {
      if (!binding) throw new HttpError(503, 'Action storage is unavailable')
      const response = await binding
        .getByName(owner)
        .fetch('https://actions/reserve/' + key + '/' + claim, { method: 'POST' })
      if (!response.ok) throw new HttpError(response.status, 'Could not reserve follow-up')
      return (await response.json()) === true
    },
    release: async (key, claim) => {
      if (!binding) throw new HttpError(503, 'Action storage is unavailable')
      const response = await binding
        .getByName(owner)
        .fetch('https://actions/reserve/' + key + '/' + claim, { method: 'DELETE' })
      if (!response.ok) throw new HttpError(response.status, 'Could not release follow-up')
    },
  }
}
