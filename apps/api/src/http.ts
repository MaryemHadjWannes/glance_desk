// Small HTTP helpers: JSON responses, CORS and typed errors.

export const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  'Access-Control-Allow-Headers': 'content-type,x-app-token',
  'Access-Control-Max-Age': '86400',
}

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

export function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      ...CORS_HEADERS,
    },
  })
}

export function preflight(): Response {
  return new Response(null, { status: 204, headers: CORS_HEADERS })
}

export async function readJson(req: Request): Promise<Record<string, unknown>> {
  try {
    const body = await req.json()
    if (body && typeof body === 'object' && !Array.isArray(body)) return body as Record<string, unknown>
  } catch {
    /* fall through */
  }
  throw new HttpError(400, 'Body must be a JSON object')
}

/** Constant-time string comparison for the shared app token. */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

/**
 * Fixed-window counter: at most `max` calls per minute for one key. Guards the paid services
 * (AI, speech) against loops and leaked tokens. Counters live in the same store as everything else.
 */
export async function rateLimit(
  store: {
    get<T>(k: string): Promise<T | undefined>
    put(k: string, v: unknown, ttl?: number): Promise<void>
  },
  now: number,
  key: string,
  max: number,
): Promise<void> {
  const slot = `rl:${key}:${Math.floor(now / 60_000)}`
  const used = (await store.get<number>(slot)) ?? 0
  if (used >= max) throw new HttpError(429, 'Too many requests. Wait a minute and try again.')
  await store.put(slot, used + 1, 60)
}
