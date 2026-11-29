// Speech-to-text: G2 microphone PCM (s16le, 16 kHz, mono) → WAV → Whisper.
// Works with any OpenAI-compatible /audio/transcriptions endpoint (Groq, OpenAI, self-hosted).

export const SAMPLE_RATE = 16_000
/** 100 ms of 16-bit mono audio: shorter clips are treated as silence. */
export const MIN_PCM_BYTES = 3_200

/**
 * True when the recording has no voice in it: the loudest sample stays under ~2 % of full scale.
 * The simulator and a muted microphone send silence; Whisper tends to invent words on silence.
 */
export function isSilent(pcm: Uint8Array, threshold = 650): boolean {
  const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength - (pcm.byteLength % 2))
  for (let i = 0; i < view.byteLength; i += 2) {
    const v = view.getInt16(i, true)
    if (v > threshold || v < -threshold) return false
  }
  return true
}
/** 15 s cap: commands are short, this bounds cost and upload size. */
export const MAX_PCM_BYTES = SAMPLE_RATE * 2 * 15

export type SttConfig = { apiKey: string; baseUrl: string; model: string; language?: string }

/** Biases Whisper toward the command vocabulary. */
const VOCABULARY_PROMPT =
  'Short commands: reply yes, 3pm works. Add task order badges. Move my next meeting by 30 minutes. What is the launch date?'

export function pcmToWav(
  pcm: Uint8Array,
  sampleRate = SAMPLE_RATE,
  channels = 1,
  bitsPerSample = 16,
): Uint8Array<ArrayBuffer> {
  const header = new DataView(new ArrayBuffer(44))
  const writeAscii = (offset: number, s: string) =>
    [...s].forEach((c, i) => header.setUint8(offset + i, c.charCodeAt(0)))
  const blockAlign = (channels * bitsPerSample) / 8

  writeAscii(0, 'RIFF')
  header.setUint32(4, 36 + pcm.byteLength, true)
  writeAscii(8, 'WAVE')
  writeAscii(12, 'fmt ')
  header.setUint32(16, 16, true) // fmt chunk size
  header.setUint16(20, 1, true) // PCM
  header.setUint16(22, channels, true)
  header.setUint32(24, sampleRate, true)
  header.setUint32(28, sampleRate * blockAlign, true)
  header.setUint16(32, blockAlign, true)
  header.setUint16(34, bitsPerSample, true)
  writeAscii(36, 'data')
  header.setUint32(40, pcm.byteLength, true)

  const wav = new Uint8Array(new ArrayBuffer(44 + pcm.byteLength))
  wav.set(new Uint8Array(header.buffer), 0)
  wav.set(pcm, 44)
  return wav
}

export async function transcribe(
  pcm: Uint8Array,
  cfg: SttConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  return transcribeFile(pcmToWav(pcm), 'speech.wav', 'audio/wav', cfg, fetchImpl, VOCABULARY_PROMPT)
}

/** Any audio file Whisper accepts (Telegram voice notes are Opus in .ogg). */
export async function transcribeFile(
  bytes: Uint8Array,
  name: string,
  type: string,
  cfg: SttConfig,
  fetchImpl: typeof fetch = fetch,
  prompt?: string,
): Promise<string> {
  const form = new FormData()
  form.append('file', new Blob([bytes as Uint8Array<ArrayBuffer>], { type }), name)
  form.append('model', cfg.model)
  if (cfg.language) form.append('language', cfg.language)
  if (prompt) form.append('prompt', prompt)

  const res = await fetchImpl(`${cfg.baseUrl.replace(/\/$/, '')}/audio/transcriptions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.apiKey}` },
    body: form,
  })
  if (!res.ok) throw new Error(`Speech-to-text failed (${res.status})`)
  const body = (await res.json()) as { text?: string }
  return (body.text ?? '').trim()
}
