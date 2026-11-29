// Laptop microphone for the companion page and the hosted demo: the same 16 kHz mono s16le PCM the
// G2 microphone sends, so "Hold · speak" works in a browser. If the browser refuses the microphone,
// or nothing audible was said, no audio is sent: the demo then plays its next scripted phrase.

/** Peak level under which a recording counts as silence (0–1). */
const SILENCE = 0.02

export class BrowserMic {
  private ctx?: AudioContext
  private stream?: MediaStream
  private node?: ScriptProcessorNode
  private peak = 0

  constructor(
    private readonly onPcm: (chunk: Uint8Array) => void,
    private readonly log: (text: string) => void,
  ) {}

  get available(): boolean {
    return typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia
  }

  /** True when the last recording had a voice in it. */
  get heard(): boolean {
    return this.peak >= SILENCE
  }

  async start(): Promise<void> {
    this.peak = 0
    if (!this.available) return
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
      })
      this.ctx = new AudioContext({ sampleRate: 16_000 })
      const source = this.ctx.createMediaStreamSource(this.stream)
      this.node = this.ctx.createScriptProcessor(4096, 1, 1)
      this.node.onaudioprocess = e => {
        const input = e.inputBuffer.getChannelData(0)
        const out = new Int16Array(input.length)
        for (let i = 0; i < input.length; i++) {
          const v = Math.max(-1, Math.min(1, input[i]))
          this.peak = Math.max(this.peak, Math.abs(v))
          out[i] = v < 0 ? v * 0x8000 : v * 0x7fff
        }
        this.onPcm(new Uint8Array(out.buffer))
      }
      source.connect(this.node)
      this.node.connect(this.ctx.destination)
    } catch (err) {
      this.log(`Microphone unavailable (${(err as Error).name}): type the command instead`)
      this.stop()
    }
  }

  stop(): void {
    this.node?.disconnect()
    this.stream?.getTracks().forEach(t => t.stop())
    void this.ctx?.close().catch(() => {})
    this.node = undefined
    this.stream = undefined
    this.ctx = undefined
  }
}
