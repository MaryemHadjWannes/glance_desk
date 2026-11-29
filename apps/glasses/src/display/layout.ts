// Display model shared by the glasses renderer and the companion mirror.
import type { IconName } from './icons'

// A Layout is a set of absolutely positioned boxes on the 576 × 288 canvas,
// plus the contextual-menu items available on that screen.

export const CANVAS = { width: 576, height: 288 } as const

/** G2 limits per page (Display & UI System docs). */
export const LIMITS = {
  textContainers: 8,
  imageContainers: 4,
  containers: 12,
  imageMaxWidth: 288,
  imageMaxHeight: 144,
  imageMinSide: 20,
  textChars: 1000,
  nameChars: 16,
  menuItems: 10,
  menuLabelBytes: 32,
} as const

/** Text brightness level; 4 is the brightest. */
export type Brightness = 0 | 1 | 2 | 3 | 4

export type TextBox = {
  kind: 'text'
  id: number
  name: string
  x: number
  y: number
  w: number
  h: number
  content: string
  color?: Brightness
  /** Border colour is a 0–15 grey level. */
  border?: { width: number; color: number; radius: number }
  padding?: number
  /** Exactly one box per layout receives input events. */
  capture?: boolean
}

export type ImageSpec =
  /** Big number in dot-matrix digits (native G2 style, like the clock and Weather). */
  | { type: 'dots'; label: string; value: string; sub?: string }
  /** Countdown ring: `fraction` of the ring lit (time left out of the hour), the value inside. */
  | { type: 'ring'; value: string; label: string; fraction: number }
  /** Level bars for the listening bar. */
  | { type: 'wave'; seed: number }
  /** Listening: concentric pulses around a microphone. */
  | { type: 'pulse'; seed: number }
  | { type: 'icon'; icon: 'mic' | 'wait' | 'ok' | 'error'; label: string }
  /** One 24×24 icon (header glyph). */
  | { type: 'glyph'; icon: IconName }
  /** Status strip: icons with a count or a word, left to right (meeting card). */
  | { type: 'strip'; items: { icon?: IconName; text: string }[] }
  /** Month grid: today filled, selected day outlined, one dot per meeting (max 3). */
  | {
      type: 'month'
      /** First day of the month, YYYY-MM-DD. */
      month: string
      today?: string
      selected?: string
      /** Meetings per day of the month (index 0 = day 1). */
      marks: number[]
    }
  /** Week load: one bar per day (minutes in meetings), the busiest filled, free days marked. */
  | {
      type: 'week'
      days: { label: string; date: number; min: number; free: boolean; today: boolean }[]
      busiest: number
      selected: number
    }
  /** Presenter progress: one segment per slide, the current one lit, past ones dim. */
  | { type: 'progress'; total: number; current: number; page: number; pages: number }

export type ImageBox = {
  kind: 'image'
  id: number
  name: string
  x: number
  y: number
  w: number
  h: number
  spec: ImageSpec
  /** Boxes with the same key are redrawn at most every IMAGE_THROTTLE_MS. */
  throttleKey?: string
}

export type Box = TextBox | ImageBox
export type MenuItem = { id: number; name: string }
export type Layout = { name: string; boxes: Box[]; menu: MenuItem[] }

/**
 * Everything that requires a page rebuild when it changes: boxes (minus text and
 * pixels) and the menu. Same structure → cheap in-place updates only.
 */
export function structureOf(l: Layout): string {
  return JSON.stringify([
    l.menu,
    l.boxes.map(b =>
      b.kind === 'text'
        ? ['t', b.id, b.name, b.x, b.y, b.w, b.h, b.border ?? null, b.padding ?? 0, !!b.capture]
        : ['i', b.id, b.name, b.x, b.y, b.w, b.h],
    ),
  ])
}

/** Identity of an image's pixels: equal keys are never re-sent over Bluetooth. */
export function imageKey(spec: ImageSpec): string {
  return JSON.stringify(spec)
}

const utf8Bytes = (s: string) => new TextEncoder().encode(s).length

/** Returns the list of G2 rule violations (empty = valid). */
export function validate(l: Layout): string[] {
  const errors: string[] = []
  const texts = l.boxes.filter(b => b.kind === 'text')
  const images = l.boxes.filter(b => b.kind === 'image')

  if (l.boxes.length > LIMITS.containers) errors.push(`more than ${LIMITS.containers} containers`)
  if (texts.length > LIMITS.textContainers) errors.push(`more than ${LIMITS.textContainers} text containers`)
  if (images.length > LIMITS.imageContainers)
    errors.push(`more than ${LIMITS.imageContainers} image containers`)
  if (texts.filter(t => t.capture).length !== 1) errors.push('exactly one text box must capture input')

  const ids = new Set<number>()
  for (const b of l.boxes) {
    if (ids.has(b.id)) errors.push(`duplicate container id ${b.id}`)
    ids.add(b.id)
    if (b.name.length > LIMITS.nameChars) errors.push(`container name too long: ${b.name}`)
    if (b.x < 0 || b.y < 0 || b.x + b.w > CANVAS.width || b.y + b.h > CANVAS.height)
      errors.push(`${b.name} is off-canvas`)
    if (b.kind === 'image') {
      const tooBig = b.w > LIMITS.imageMaxWidth || b.h > LIMITS.imageMaxHeight
      const tooSmall = b.w < LIMITS.imageMinSide || b.h < LIMITS.imageMinSide
      if (tooBig || tooSmall) errors.push(`${b.name}: invalid image size ${b.w}×${b.h}`)
    } else if (b.content.length > LIMITS.textChars) {
      errors.push(`${b.name}: text longer than ${LIMITS.textChars} chars`)
    }
  }

  if (l.menu.length > LIMITS.menuItems) errors.push(`more than ${LIMITS.menuItems} menu items`)
  const menuIds = new Set<number>()
  for (const m of l.menu) {
    if (!Number.isInteger(m.id) || m.id <= 0) errors.push(`invalid menu id ${m.id}`)
    if (menuIds.has(m.id)) errors.push(`duplicate menu id ${m.id}`)
    menuIds.add(m.id)
    if (utf8Bytes(m.name) > LIMITS.menuLabelBytes) errors.push(`menu label too long: ${m.name}`)
  }
  return errors
}
