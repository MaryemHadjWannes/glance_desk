// Small key/value store for server-side state (Telegram link, inbox, alerts, order ids).
//
// Production uses a Cloudflare KV namespace bound as HL_GLANCE. Without the binding
// (local dev, tests) an in-memory map is used; it lives as long as the isolate.
// One deployment serves one trader, so values are small JSON documents.

/** The subset of Cloudflare's KVNamespace this app uses. */
export interface KvLike {
  get(key: string): Promise<string | null>
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>
  delete(key: string): Promise<void>
}

/** KV rejects expirations shorter than 60 s. */
const MIN_TTL_S = 60

export class Store {
  constructor(private readonly kv: KvLike) {}

  async get<T>(key: string): Promise<T | undefined> {
    const raw = await this.kv.get(key)
    if (raw === null) return undefined
    try {
      return JSON.parse(raw) as T
    } catch {
      return undefined
    }
  }

  async put(key: string, value: unknown, ttlSeconds?: number): Promise<void> {
    const options = ttlSeconds ? { expirationTtl: Math.max(MIN_TTL_S, Math.ceil(ttlSeconds)) } : undefined
    await this.kv.put(key, JSON.stringify(value), options)
  }

  delete(key: string): Promise<void> {
    return this.kv.delete(key)
  }
}

export function memoryKv(now: () => number = Date.now): KvLike {
  const data = new Map<string, { value: string; expires?: number }>()
  return {
    async get(key) {
      const hit = data.get(key)
      if (!hit) return null
      if (hit.expires !== undefined && hit.expires <= now()) {
        data.delete(key)
        return null
      }
      return hit.value
    },
    async put(key, value, options) {
      const ttl = options?.expirationTtl
      data.set(key, { value, expires: ttl ? now() + ttl * 1000 : undefined })
    },
    async delete(key) {
      data.delete(key)
    },
  }
}
