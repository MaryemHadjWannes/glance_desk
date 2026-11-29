import { DAY_MS, transition, visible, type Entry, type Update } from './drafts'
import { HttpError } from './http'
export { default } from './index'

/** One private SQLite database for this single-owner Worker. No public route to this object. */
export class ActionBook {
  private readonly sql: SqlStorage
  constructor(private readonly ctx: DurableObjectState) {
    this.sql = ctx.storage.sql
    this.sql.exec(
      'CREATE TABLE IF NOT EXISTS actions (id TEXT PRIMARY KEY, updated INTEGER NOT NULL, expires INTEGER NOT NULL, payload TEXT, receipt TEXT NOT NULL)',
    )
    this.sql.exec('CREATE TABLE IF NOT EXISTS followups (key TEXT PRIMARY KEY, expires INTEGER NOT NULL)')
    this.sql.exec('CREATE TABLE IF NOT EXISTS followup_claims (key TEXT PRIMARY KEY, claim TEXT NOT NULL)')
  }
  private takeBudget(max: number, now: number) {
    const slot = Math.floor(now / 60000)
    this.sql.exec('CREATE TABLE IF NOT EXISTS budget (id INTEGER PRIMARY KEY, slot INTEGER, used INTEGER)')
    return (
      this.sql
        .exec<{ used: number }>(
          'INSERT INTO budget VALUES(1,?,1) ON CONFLICT(id) DO UPDATE SET slot=excluded.slot, used=CASE WHEN slot=excluded.slot THEN used+1 ELSE 1 END RETURNING used',
          slot,
        )
        .one().used <= max
    )
  }
  private clean(now: number) {
    this.sql.exec('UPDATE actions SET payload=NULL WHERE expires<=? AND payload IS NOT NULL', now)
    this.sql.exec('DELETE FROM actions WHERE updated<=?', now - DAY_MS)
    this.sql.exec('DELETE FROM followups WHERE expires<=?', now)
    this.sql.exec('DELETE FROM followup_claims WHERE key NOT IN (SELECT key FROM followups)')
  }
  async alarm() {
    this.clean(Date.now())
    await this.schedule()
  }
  private async schedule() {
    const next = this.sql
      .exec<{ due: number | null }>(
        'SELECT MIN(due) AS due FROM (SELECT CASE WHEN payload IS NULL THEN updated+? ELSE expires END AS due FROM actions UNION ALL SELECT expires AS due FROM followups)',
        DAY_MS,
      )
      .one().due
    if (next !== null) await this.ctx.storage.setAlarm(next)
  }
  async fetch(req: Request) {
    const id = new URL(req.url).pathname.slice(1)
    const now = Date.now()
    if (id === 'budget') {
      const { max } = (await req.json()) as { max: number }
      return this.takeBudget(max, now)
        ? new Response(null, { status: 204 })
        : new Response('Rate limit reached. Try again next minute.', { status: 429 })
    }
    const reservation = /^reserve\/([a-f0-9]{64})\/([a-f0-9-]{36})$/.exec(id)
    if (req.method === 'DELETE' && reservation) {
      this.ctx.storage.transactionSync(() => {
        const [, key, claim] = reservation
        this.sql.exec(
          'DELETE FROM followups WHERE key = ? AND EXISTS (SELECT 1 FROM followup_claims WHERE key = ? AND claim = ?)',
          key,
          key,
          claim,
        )
        this.sql.exec('DELETE FROM followup_claims WHERE key = ? AND claim = ?', key, claim)
      })
      await this.schedule()
      return new Response(null, { status: 204 })
    }
    if (req.method === 'POST' && (reservation || /^reserve\/[a-f0-9]{64}$/.test(id))) {
      const reserved = this.ctx.storage.transactionSync(() => {
        this.sql.exec('DELETE FROM followups WHERE expires <= ?', now)
        const key = reservation?.[1] ?? id.slice(8)
        const inserted =
          this.sql
            .exec('INSERT OR IGNORE INTO followups VALUES (?, ?) RETURNING key', key, now + 7 * DAY_MS)
            .toArray().length === 1
        if (inserted) {
          this.sql.exec('DELETE FROM followup_claims WHERE key = ?', key)
          if (reservation) this.sql.exec('INSERT INTO followup_claims VALUES (?, ?)', key, reservation[2])
        }
        return inserted
      })
      await this.schedule()
      return Response.json(reserved)
    }
    if (id === 'history') {
      const rows = this.sql.exec<{ receipt: string }>(
        'SELECT receipt FROM actions WHERE updated>? ORDER BY updated DESC, rowid DESC LIMIT 50',
        now - DAY_MS,
      )
      return Response.json([...rows].map(row => visible({ receipt: JSON.parse(row.receipt) }, now)))
    }
    const cmd = (await req.json()) as Update
    try {
      const value = this.ctx.storage.transactionSync(() => {
        const row = this.sql
          .exec<{ receipt: string; payload: string | null }>(
            'SELECT receipt,payload FROM actions WHERE id=?',
            id,
          )
          .toArray()[0]
        const entry: Entry | undefined = row && {
          receipt: JSON.parse(row.receipt),
          value: row.payload && JSON.parse(row.payload),
        }
        const change = transition(entry, cmd, now)
        if (cmd.op !== 'review') {
          const { receipt, value } = change.entry
          this.sql.exec(
            'INSERT OR REPLACE INTO actions VALUES(?,?,?,?,?)',
            id,
            receipt.updatedAt,
            receipt.expiresAt,
            value ? JSON.stringify(value) : null,
            JSON.stringify(receipt),
          )
        }
        return change.value
      })
      await this.schedule()
      return Response.json(value ?? null)
    } catch (err) {
      if (err instanceof HttpError) return new Response(err.message, { status: err.status })
      throw err
    }
  }
}
