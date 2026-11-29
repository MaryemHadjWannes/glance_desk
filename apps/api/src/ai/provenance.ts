// Where every word on the lens came from, and a screen that is never blank.
//
// Each call to the chosen model is timed. If the model fails (no key, HTTP 401/429/5xx, timeout),
// the deterministic stand-in answers instead, and the label says so:
//
//   model answers   → "Claude · claude-haiku-4-5 · 0.8s"
//   model fails     → "rules · Claude: HTTP 401"
//
// The label travels with briefs, digests, answers and drafts, and is printed on the glasses.
import type { Assistant } from './assistant'

export type Tracked = { assistant: Assistant; via: () => string }

const reason = (err: unknown) => {
  const msg = err instanceof Error ? err.message : String(err)
  const http = /\b([45]\d\d)\b/.exec(msg)
  if (http) return `HTTP ${http[1]}`
  if (/abort|timeout|timed out/i.test(msg)) return 'timeout'
  return msg.slice(0, 40)
}

export function track(
  primary: Assistant,
  fallback: Assistant,
  label: string,
  model: string | undefined,
  now: () => number = Date.now,
): Tracked {
  let ms: number | undefined
  let failed: string | undefined
  const assistant = new Proxy(primary, {
    get(target, key: keyof Assistant) {
      const fn = target[key]
      if (typeof fn !== 'function') return fn
      return async (...args: unknown[]) => {
        const t0 = now()
        try {
          const out = await (fn as (...a: unknown[]) => Promise<unknown>).apply(target, args)
          ms = now() - t0
          return out
        } catch (err) {
          failed = reason(err)
          return (fallback[key] as (...a: unknown[]) => Promise<unknown>).apply(fallback, args)
        }
      }
    },
  })
  return {
    assistant,
    via: () =>
      failed
        ? `rules · ${label}: ${failed}`
        : [label, model, ms === undefined || ms < 50 ? undefined : `${(ms / 1000).toFixed(1)}s`]
            .filter(Boolean)
            .join(' · '),
  }
}
