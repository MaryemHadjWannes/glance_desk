// Minimal chat-completion clients. OpenRouter and OpenAI share the OpenAI wire format;
// Anthropic has its own Messages API. The app never talks to them: only this Worker does.
import type { AiProvider } from '../env'
import { ServiceError } from '../providers/types'

type Fetch = typeof fetch

export type LlmConfig = { provider: AiProvider; apiKey: string; model: string; baseUrl?: string }

export interface Llm {
  complete(req: { system: string; user: string; maxTokens: number }): Promise<string>
}

export class LlmError extends ServiceError {
  constructor(message: string) {
    super('AI', message, 502)
  }
}

const BASES: Record<Exclude<AiProvider, 'anthropic'>, string> = {
  openrouter: 'https://openrouter.ai/api/v1',
  openai: 'https://api.openai.com/v1',
}
const TIMEOUT_MS = 20_000

export function createLlm(cfg: LlmConfig, fetchImpl: Fetch = fetch): Llm {
  return {
    async complete({ system, user, maxTokens }) {
      const anthropic = cfg.provider === 'anthropic'
      const base = (
        cfg.baseUrl ?? (cfg.provider === 'anthropic' ? 'https://api.anthropic.com' : BASES[cfg.provider])
      ).replace(/\/$/, '')
      const url = anthropic ? `${base}/v1/messages` : `${base}/chat/completions`
      const headers: Record<string, string> = anthropic
        ? { 'x-api-key': cfg.apiKey, 'anthropic-version': '2023-06-01' }
        : {
            authorization: `Bearer ${cfg.apiKey}`,
            // OpenRouter app attribution.
            ...(cfg.provider === 'openrouter' && { 'x-title': 'Glance Desk' }),
          }
      const body = anthropic
        ? { model: cfg.model, max_tokens: maxTokens, system, messages: [{ role: 'user', content: user }] }
        : {
            model: cfg.model,
            max_tokens: maxTokens,
            temperature: 0.2,
            messages: [
              { role: 'system', content: system },
              { role: 'user', content: user },
            ],
          }

      let res: Response
      try {
        res = await fetchImpl(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...headers },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        })
      } catch {
        throw new LlmError('The AI did not answer in time')
      }
      if (!res.ok) throw new LlmError(`AI request failed (${res.status})`)
      const data = (await res.json()) as {
        content?: { type: string; text?: string }[]
        choices?: { message?: { content?: string } }[]
      }
      const text = anthropic
        ? data.content?.find(c => c.type === 'text')?.text
        : data.choices?.[0]?.message?.content
      if (!text?.trim()) throw new LlmError('The AI returned an empty answer')
      return text.trim()
    },
  }
}
