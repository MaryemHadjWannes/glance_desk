import { createHeuristicAssistant } from '../src/ai/heuristic'
import { Desk } from '../src/desk'
import { createMockCalendar, createMockDrive, createMockMail, createMockNotes } from '../src/providers/mock'
import { memoryKv, Store } from '../src/store'
import { createSimulatedTelegram } from '../src/telegram/api'
import { Inbox, type TgUpdate } from '../src/telegram/inbox'

export const T0 = Date.parse('2026-11-24T10:00:00Z')

export function makeWorld(opts: { clock?: { t: number }; ownerId?: number; noAi?: boolean } = {}) {
  const clock = opts.clock ?? { t: T0 }
  const now = () => clock.t
  const store = new Store(memoryKv(now))
  const inbox = new Inbox({ store, now, ttlMs: 24 * 3_600_000, ownerId: opts.ownerId })
  const telegram = createSimulatedTelegram(now)
  const calendar = createMockCalendar(now)
  const notes = createMockNotes()
  const mail = createMockMail(now)
  const docs = createMockDrive()
  const receipts: string[] = []
  const desk = new Desk({
    mail,
    docs,
    notifyOwner: async text => void receipts.push(text),
    store,
    inbox,
    telegram,
    telegramEnabled: true,
    calendar,
    notes,
    assistant: opts.noAi ? undefined : createHeuristicAssistant(),
    sttEnabled: false,
    demo: true,
    now,
  })
  let uid = 1
  const update = (u: Omit<TgUpdate, 'update_id'>) => inbox.ingest({ update_id: uid++, ...u } as TgUpdate)
  return { clock, now, store, inbox, telegram, calendar, notes, mail, docs, receipts, desk, update }
}

export const OWNER = { id: 1, first_name: 'Maya' }
export const ANNA: { id: number; first_name: string; last_name?: string } = {
  id: 2,
  first_name: 'Anna',
  last_name: 'Roy',
}
export const GROUP = { id: -100, type: 'supergroup' as const, title: 'Work Group' }
export const CHANNEL = { id: -200, type: 'channel' as const, title: 'Crypto Alpha' }

/** Pairs the owner and starts watching the Work Group. */
export async function pairAndWatch(w: ReturnType<typeof makeWorld>) {
  const { code } = await w.inbox.createPairCode()
  await w.update({
    message: {
      message_id: 1,
      date: 0,
      chat: { id: OWNER.id, type: 'private', first_name: 'Maya' },
      from: OWNER,
      text: `/start ${code}`,
    },
  })
  await w.update({ my_chat_member: { chat: GROUP, new_chat_member: { status: 'member' } } })
  await w.update({ message: { message_id: 2, date: 0, chat: GROUP, from: OWNER, text: '/watch' } })
}

export const groupMsg = (w: ReturnType<typeof makeWorld>, id: number, text: string, from = ANNA) =>
  w.update({ message: { message_id: id, date: Math.floor(w.now() / 1000), chat: GROUP, from, text } })
