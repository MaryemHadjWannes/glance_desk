// Pushes Layouts to the G2 with as few BLE writes as possible:
//  • same structure  → textContainerUpgrade for changed text, image only if its pixels changed
//  • new structure   → rebuildPageContainer (menu re-sent every time), then images
// Calls are serialized on one queue: image sends must never overlap.
import {
  CreateStartUpPageContainer,
  ImageContainerProperty,
  ImageRawDataUpdate,
  MenuContainerProperty,
  MenuItemProperty,
  RebuildPageContainer,
  TextContainerProperty,
  TextContainerUpgrade,
  type EvenAppBridge,
} from '@evenrealities/even_hub_sdk'
import { drawSpec } from './draw'
import { imageKey, structureOf, validate, type ImageBox, type Layout, type TextBox } from './layout'

/** Min interval between two pushes of the same image (BLE image transfer is slow). */
export const IMAGE_THROTTLE_MS = 3_000
const RENDER_DEBOUNCE_MS = 120

type ImageState = { key: string; throttleKey?: string; at: number }

export class GlassesRenderer {
  private started = false
  private suspended = false
  private structure = ''
  private texts = new Map<number, string>()
  private images = new Map<number, ImageState>()
  private pending: Layout | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private queue: Promise<void> = Promise.resolve()

  constructor(
    private readonly bridge: EvenAppBridge,
    private readonly onError: (message: string) => void,
  ) {}

  /** Debounced: only the latest layout within the window is sent. */
  render(layout: Layout): void {
    if (this.suspended) return
    this.pending = layout
    if (this.timer !== null) return
    this.timer = setTimeout(() => {
      this.timer = null
      const next = this.pending
      this.pending = null
      if (next) this.queue = this.queue.then(() => this.apply(next)).catch(err => this.onError(String(err)))
    }, RENDER_DEBOUNCE_MS)
  }

  /** Stop sending (app closing: the containers are about to disappear). */
  suspend(): void {
    this.suspended = true
  }

  /** Resume after an exit prompt the user declined; forces a full rebuild. */
  resume(): void {
    if (!this.suspended) return
    this.suspended = false
    this.structure = ''
  }

  private async apply(layout: Layout): Promise<void> {
    if (this.suspended) return
    const errors = validate(layout)
    if (errors.length) return this.onError(`Invalid layout "${layout.name}": ${errors.join('; ')}`)

    const texts = layout.boxes.filter((b): b is TextBox => b.kind === 'text')
    const images = layout.boxes.filter((b): b is ImageBox => b.kind === 'image')
    const structure = structureOf(layout)

    if (!this.started || structure !== this.structure) {
      if (!(await this.buildPage(layout, texts, images))) return
      this.structure = structure
      this.texts = new Map(texts.map(b => [b.id, textSignature(b)]))
      this.images.clear()
    } else {
      for (const b of texts) {
        const sig = textSignature(b)
        if (this.texts.get(b.id) === sig) continue
        this.texts.set(b.id, sig)
        await this.bridge.textContainerUpgrade(
          new TextContainerUpgrade({
            containerID: b.id,
            containerName: b.name,
            content: b.content || ' ',
            textColor: b.color ?? 4,
          }),
        )
      }
    }

    for (const b of images) await this.pushImage(b)
  }

  private async buildPage(layout: Layout, texts: TextBox[], images: ImageBox[]): Promise<boolean> {
    const page = {
      containerTotalNum: layout.boxes.length,
      textObject: texts.map(toTextProperty),
      imageObject: images.map(
        b =>
          new ImageContainerProperty({
            xPosition: b.x,
            yPosition: b.y,
            width: b.w,
            height: b.h,
            containerID: b.id,
            containerName: b.name,
          }),
      ),
      // Re-sent on every rebuild: omitting it clears the custom menu.
      ...(layout.menu.length
        ? {
            menuObject: new MenuContainerProperty({
              menuItems: layout.menu.map(m => new MenuItemProperty({ itemID: m.id, itemName: m.name })),
            }),
          }
        : {}),
    }

    if (!this.started) {
      const result = await this.bridge.createStartUpPageContainer(new CreateStartUpPageContainer(page))
      // A non-zero result after a WebView reload means the page already exists: rebuild instead.
      if (result !== 0 && !(await this.bridge.rebuildPageContainer(new RebuildPageContainer(page)))) {
        this.onError(`createStartUpPageContainer failed (${result})`)
        return false
      }
      this.started = true
      return true
    }
    if (!(await this.bridge.rebuildPageContainer(new RebuildPageContainer(page)))) {
      this.onError(`rebuildPageContainer failed (${layout.name})`)
      return false
    }
    return true
  }

  private async pushImage(b: ImageBox): Promise<void> {
    const key = imageKey(b.spec)
    const prev = this.images.get(b.id)
    if (prev?.key === key) return
    const now = Date.now()
    const throttled =
      prev && b.throttleKey && prev.throttleKey === b.throttleKey && now - prev.at < IMAGE_THROTTLE_MS
    if (throttled) return

    const { png } = await drawSpec(b.spec, b.w, b.h, key)
    const status = await this.bridge.updateImageRawData(
      new ImageRawDataUpdate({ containerID: b.id, containerName: b.name, imageData: png }),
    )
    if (String(status) !== 'success') this.onError(`Image "${b.name}" not sent: ${String(status)}`)
    this.images.set(b.id, { key, throttleKey: b.throttleKey, at: now })
  }
}

const textSignature = (b: TextBox) => `${b.color ?? 4}|${b.content}`

function toTextProperty(b: TextBox): TextContainerProperty {
  return new TextContainerProperty({
    xPosition: b.x,
    yPosition: b.y,
    width: b.w,
    height: b.h,
    borderWidth: b.border?.width ?? 0,
    borderColor: b.border?.color ?? 0,
    borderRadius: b.border?.radius ?? 0,
    paddingLength: b.padding ?? 0,
    containerID: b.id,
    containerName: b.name,
    content: b.content || ' ',
    textColor: b.color ?? 4,
    isEventCapture: b.capture ? 1 : 0,
  })
}
