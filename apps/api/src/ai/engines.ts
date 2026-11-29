// The assistant behind the glasses is a choice, not a constant: Claude, ChatGPT, Gemini (through
// OpenRouter) or any OpenRouter model. Every engine with a key can be picked at runtime by voice
// ("use Gemini"), on the companion page or with /ai in Telegram. The choice is stored server-side.
import type { AiEngine, AiEngineId, AiStatus } from '@glance/shared'
import { ENGINE_IDS, ENGINE_LABELS, ENGINE_MODELS, type Config, type EngineId } from '../env'
import type { Store } from '../store'
import type { Assistant } from './assistant'
import { createHeuristicAssistant } from './heuristic'
import { createLlm } from './llm'
import { createLlmAssistant } from './llm-assistant'

const KEY = 'ai:engine'

export type Current = { assistant: Assistant; label: string; id: AiEngineId; model?: string }

export interface Engines {
  current(): Promise<Current>
  /** A given engine for one question, without changing the user's choice. */
  get(id: AiEngineId): Promise<Current>
  status(): Promise<AiStatus>
  use(id: AiEngineId): Promise<AiEngine>
}

/** "use gemini" / "switch to chat gpt" / "Claude please" → engine id. */
export function engineFromText(text: string): AiEngineId | undefined {
  const t = text.toLowerCase().replace(/[^a-z ]/g, ' ')
  if (/\bclaude\b|\banthropic\b/.test(t)) return 'claude'
  if (/\bchat ?gpt\b|\bopen ?ai\b|\bgpt\b/.test(t)) return 'chatgpt'
  if (/\bgemini\b|\bgoogle ai\b/.test(t)) return 'gemini'
  if (/\bopen ?router\b/.test(t)) return 'openrouter'
  return undefined
}

const demoModel = (id: EngineId): string =>
  id === 'claude'
    ? ENGINE_MODELS.claude.direct
    : id === 'chatgpt'
      ? ENGINE_MODELS.chatgpt.direct
      : id === 'gemini'
        ? ENGINE_MODELS.gemini.openrouter
        : ENGINE_MODELS.openrouter.openrouter

/**
 * Demo mode: every engine is listed and selectable, all answered by the offline stand-in
 * (`via: "demo"`), so the switch can be shown without keys and without pretending.
 */
export function createEngines(
  cfg: Config,
  store: Store,
  fetchImpl: typeof fetch = fetch,
): Engines | undefined {
  const demo = cfg.mock
  const ai = cfg.ai
  if (!demo && !ai) return undefined
  const heuristic = createHeuristicAssistant()
  const built = new Map<EngineId, Assistant>()

  const list = (): AiEngine[] =>
    ENGINE_IDS.map(id => {
      const e = ai?.engines[id]
      if (e && !demo) return { id, label: e.label, via: e.provider, model: e.model, available: true }
      return { id, label: ENGINE_LABELS[id], via: 'demo', model: demoModel(id), available: demo }
    })
  const fallback: EngineId = demo ? 'claude' : ai!.defaultEngine

  async function activeId(): Promise<EngineId> {
    const stored = await store.get<EngineId>(KEY)
    const ok = (id?: EngineId) => !!id && list().some(e => e.id === id && e.available)
    return stored && ok(stored) ? stored : fallback
  }

  function engine(id: EngineId): Current {
    const label = ENGINE_LABELS[id]
    if (demo) return { assistant: heuristic, label, id, model: 'offline demo' }
    const e = ai!.engines[id]
    if (!e) throw new Error(`${label} has no API key on this server`)
    let assistant = built.get(id)
    if (!assistant) built.set(id, (assistant = createLlmAssistant(createLlm(e, fetchImpl))))
    return { assistant, label, id, model: e.model }
  }

  return {
    async current() {
      return engine(await activeId())
    },
    async get(id) {
      return engine(id)
    },
    async status() {
      return { active: await activeId(), engines: list(), demo }
    },
    async use(id) {
      const e = list().find(x => x.id === id)
      if (!e?.available) throw new Error(`${ENGINE_LABELS[id] ?? id} has no API key on this server`)
      await store.put(KEY, id)
      return e
    },
  }
}
