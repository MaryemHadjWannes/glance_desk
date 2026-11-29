// Draws image specs on a canvas. The same pixels go to the glasses (PNG bytes,
// converted to 4-bit greyscale by the SDK) and to the companion preview.
// Black = off on the glasses, so we draw light on black and use greys for hierarchy.
import { drawIconGlyph } from './icons'
import type { ImageSpec } from './layout'

const FONT = '"Inter", "Segoe UI", "Helvetica Neue", "DejaVu Sans", Arial, sans-serif'
const C = { hi: '#ffffff', mid: '#b0b0b0', lo: '#6a6a6a', faint: '#2c2c2c' }

export type Drawn = { png: Uint8Array; dataUrl: string; previewUrl: string }

const cache = new Map<string, Drawn>()

export async function drawSpec(spec: ImageSpec, w: number, h: number, key: string): Promise<Drawn> {
  const hit = cache.get(`${key}|${w}x${h}`)
  if (hit) return hit
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, w, h)
  ctx.textBaseline = 'alphabetic'

  if (spec.type === 'dots') drawDots(ctx, spec, w, h)
  else if (spec.type === 'ring') drawRing(ctx, spec, w, h)
  else if (spec.type === 'wave') drawWave(ctx, spec, w, h)
  else if (spec.type === 'pulse') drawPulse(ctx, spec, w, h)
  else if (spec.type === 'glyph') {
    ctx.fillStyle = C.mid
    drawIconGlyph(ctx, spec.icon, Math.floor((w - 24) / 2), Math.floor((h - 24) / 2))
  } else if (spec.type === 'strip') drawStrip(ctx, spec, w, h)
  else if (spec.type === 'month') drawMonth(ctx, spec, w, h)
  else if (spec.type === 'week') drawWeek(ctx, spec, w, h)
  else if (spec.type === 'progress') drawProgress(ctx, spec, w, h)
  else drawIcon(ctx, spec, w, h)

  const dataUrl = canvas.toDataURL('image/png')
  const bin = atob(dataUrl.split(',')[1])
  const png = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) png[i] = bin.charCodeAt(i)
  // Companion preview: same pixels tinted G2 green.
  const tint = document.createElement('canvas')
  tint.width = w
  tint.height = h
  const t = tint.getContext('2d')!
  t.drawImage(canvas, 0, 0)
  t.globalCompositeOperation = 'multiply'
  t.fillStyle = '#3CFA44'
  t.fillRect(0, 0, w, h)
  const out = { png, dataUrl, previewUrl: tint.toDataURL('image/png') }
  cache.set(`${key}|${w}x${h}`, out)
  if (cache.size > 40) cache.delete(cache.keys().next().value!)
  return out
}

function centerText(ctx: CanvasRenderingContext2D, text: string, cx: number, y: number) {
  ctx.fillText(text, cx - ctx.measureText(text).width / 2, y)
}

function drawIcon(
  ctx: CanvasRenderingContext2D,
  s: Extract<ImageSpec, { type: 'icon' }>,
  w: number,
  h: number,
) {
  const cx = w / 2
  const cy = 58
  ctx.strokeStyle = C.hi
  ctx.fillStyle = C.hi
  ctx.lineWidth = 4
  ctx.lineCap = 'round'

  // outer ring
  ctx.beginPath()
  ctx.arc(cx, cy, 40, 0, Math.PI * 2)
  ctx.strokeStyle = s.icon === 'wait' ? C.faint : C.lo
  ctx.lineWidth = 3
  ctx.stroke()
  ctx.strokeStyle = C.hi
  ctx.lineWidth = 4

  if (s.icon === 'mic') {
    // capsule
    ctx.beginPath()
    ctx.roundRect(cx - 9, cy - 24, 18, 32, 9)
    ctx.fill()
    ctx.beginPath()
    ctx.arc(cx, cy - 2, 17, 0.15 * Math.PI, 0.85 * Math.PI)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(cx, cy + 15)
    ctx.lineTo(cx, cy + 24)
    ctx.stroke()
    // level bars
    const bars = [8, 16, 24, 14, 6]
    bars.forEach((bh, i) => {
      ctx.fillRect(cx + 58 + i * 8, cy - bh / 2, 4, bh)
      ctx.fillRect(cx - 62 - i * 8, cy - bh / 2, 4, bh)
    })
  } else if (s.icon === 'wait') {
    ctx.beginPath()
    ctx.arc(cx, cy, 40, -Math.PI / 2, Math.PI * 0.35)
    ctx.lineWidth = 5
    ctx.stroke()
    ;[-16, 0, 16].forEach((dx, i) => {
      ctx.globalAlpha = 0.4 + i * 0.3
      ctx.beginPath()
      ctx.arc(cx + dx, cy, 4.5, 0, Math.PI * 2)
      ctx.fill()
    })
    ctx.globalAlpha = 1
  } else if (s.icon === 'ok') {
    ctx.lineWidth = 6
    ctx.beginPath()
    ctx.moveTo(cx - 18, cy + 1)
    ctx.lineTo(cx - 5, cy + 14)
    ctx.lineTo(cx + 20, cy - 14)
    ctx.stroke()
  } else {
    ctx.lineWidth = 6
    ctx.beginPath()
    ctx.moveTo(cx - 14, cy - 14)
    ctx.lineTo(cx + 14, cy + 14)
    ctx.moveTo(cx + 14, cy - 14)
    ctx.lineTo(cx - 14, cy + 14)
    ctx.stroke()
  }

  ctx.font = `700 15px ${FONT}`
  ctx.fillStyle = C.mid
  ctx.letterSpacing = '3px'
  centerText(ctx, s.label, cx, h - 14)
  ctx.letterSpacing = '0px'
}

// ---- dot-matrix digits ----

/** 5×7 glyphs (narrower for punctuation), one string per row, "1" = lit dot. */
const GLYPHS: Record<string, string[]> = {
  '0': ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  '+': ['00000', '00100', '00100', '11111', '00100', '00100', '00000'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  $: ['00100', '01111', '10100', '01110', '00101', '11110', '00100'],
  '%': ['11001', '11010', '00010', '00100', '01000', '01011', '10011'],
  '.': ['0', '0', '0', '0', '0', '0', '1'],
  ',': ['00', '00', '00', '00', '01', '01', '10'],
  ':': ['0', '0', '1', '0', '1', '0', '0'],
  ' ': ['000', '000', '000', '000', '000', '000', '000'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
}

/** Glyph columns for a string; unknown characters are skipped. */
function dotColumns(text: string): string[][] {
  return [...text.replace(/−/g, '-')].map(ch => GLYPHS[ch]).filter((g): g is string[] => !!g)
}

/** Draws text as dot-matrix digits centred in the box; returns the dot cell size used. */
export function drawDotText(
  ctx: CanvasRenderingContext2D,
  text: string,
  box: { x: number; y: number; w: number; h: number },
  maxCell = 9,
): number {
  const glyphs = dotColumns(text)
  if (!glyphs.length) return 0
  const cols = glyphs.reduce((n, g) => n + g[0].length, 0) + glyphs.length - 1
  const cell = Math.max(2, Math.min(maxCell, Math.floor(box.w / cols), Math.floor(box.h / 7)))
  const r = cell * 0.4
  let x = box.x + (box.w - cols * cell) / 2
  const y = box.y + (box.h - 7 * cell) / 2
  for (const g of glyphs) {
    g.forEach((row, ry) =>
      [...row].forEach((bit, rx) => {
        if (bit !== '1') return
        ctx.beginPath()
        ctx.arc(x + rx * cell + cell / 2, y + ry * cell + cell / 2, r, 0, Math.PI * 2)
        ctx.fill()
      }),
    )
    x += (g[0].length + 1) * cell
  }
  return cell
}

function drawDots(
  ctx: CanvasRenderingContext2D,
  s: Extract<ImageSpec, { type: 'dots' }>,
  w: number,
  h: number,
) {
  const cx = w / 2
  ctx.fillStyle = C.mid
  ctx.font = `600 13px ${FONT}`
  ctx.letterSpacing = '2px'
  centerText(ctx, s.label, cx, 16)
  ctx.letterSpacing = '0px'

  ctx.fillStyle = C.hi
  const bottom = s.sub ? h - 28 : h - 6
  drawDotText(ctx, s.value, { x: 6, y: 24, w: w - 12, h: bottom - 24 })

  if (!s.sub) return
  ctx.font = `600 16px ${FONT}`
  ctx.fillStyle = C.mid
  centerText(ctx, s.sub, cx, h - 8)
}

/** Listening bars, Even AI style. The seed varies the pattern between frames. */
function drawWave(
  ctx: CanvasRenderingContext2D,
  s: Extract<ImageSpec, { type: 'wave' }>,
  w: number,
  h: number,
) {
  const bars = Math.floor(w / 8)
  ctx.fillStyle = C.hi
  for (let i = 0; i < bars; i++) {
    const v = Math.abs(Math.sin(i * 1.7 + s.seed * 0.9) * Math.cos(i * 0.45 + s.seed))
    const bh = Math.max(4, Math.round(v * (h - 6)))
    ctx.beginPath()
    ctx.roundRect(i * 8 + 2, (h - bh) / 2, 4, bh, 2)
    ctx.fill()
  }
}

/** The meeting countdown: a ring that empties as the meeting gets closer, the minutes inside. */
function drawRing(
  ctx: CanvasRenderingContext2D,
  s: Extract<ImageSpec, { type: 'ring' }>,
  w: number,
  h: number,
) {
  const cx = w / 2
  const cy = h / 2
  const r = Math.min(h / 2 - 6, 56)
  // 60 ticks, like a watch bezel: lit ticks are the time left in the hour.
  const lit = Math.round(Math.max(0, Math.min(1, s.fraction)) * 60)
  for (let i = 0; i < 60; i++) {
    const a = -Math.PI / 2 + (i / 60) * Math.PI * 2
    const long = i % 5 === 0
    const inner = r - (long ? 9 : 5)
    ctx.strokeStyle = i < lit ? C.hi : C.faint
    ctx.lineWidth = long ? 3 : 2
    ctx.beginPath()
    ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner)
    ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r)
    ctx.stroke()
  }
  ctx.fillStyle = C.hi
  const size = s.value.length <= 2 ? 44 : s.value.length <= 3 ? 36 : 28
  ctx.font = `700 ${size}px ${FONT}`
  centerText(ctx, s.value, cx, cy + size * 0.28)
  ctx.font = `600 11px ${FONT}`
  ctx.fillStyle = C.mid
  ctx.letterSpacing = '2px'
  centerText(ctx, s.label, cx, cy + size * 0.28 + 16)
  ctx.letterSpacing = '0px'
}

/** Listening: a microphone with three pulses on each side that breathe with the seed. */
function drawPulse(
  ctx: CanvasRenderingContext2D,
  s: Extract<ImageSpec, { type: 'pulse' }>,
  w: number,
  h: number,
) {
  const cx = w / 2
  const cy = h / 2
  ctx.fillStyle = C.hi
  ctx.beginPath()
  ctx.roundRect(cx - 10, cy - 26, 20, 34, 10)
  ctx.fill()
  ctx.strokeStyle = C.hi
  ctx.lineWidth = 4
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.arc(cx, cy - 4, 18, 0.15 * Math.PI, 0.85 * Math.PI)
  ctx.stroke()
  ctx.beginPath()
  ctx.moveTo(cx, cy + 14)
  ctx.lineTo(cx, cy + 24)
  ctx.stroke()
  for (let i = 0; i < 3; i++) {
    const on = (s.seed + i) % 3 !== 2
    ctx.strokeStyle = on ? (i === 0 ? C.hi : C.mid) : C.faint
    ctx.lineWidth = 3
    const r = 34 + i * 14
    for (const side of [-1, 1]) {
      ctx.beginPath()
      const a0 = side < 0 ? Math.PI * 0.8 : -Math.PI * 0.2
      ctx.arc(cx, cy - 2, r, a0, a0 + Math.PI * 0.4)
      ctx.stroke()
    }
  }
}

/** Icons with counts, right-aligned like a status bar. */
function drawStrip(
  ctx: CanvasRenderingContext2D,
  s: Extract<ImageSpec, { type: 'strip' }>,
  w: number,
  h: number,
) {
  ctx.font = `600 15px ${FONT}`
  const widths = s.items.map(i => (i.icon ? 28 : 0) + Math.ceil(ctx.measureText(i.text).width))
  const gap = 12
  let x = w - widths.reduce((a, b) => a + b, 0) - gap * (s.items.length - 1)
  const y = Math.floor((h - 24) / 2)
  s.items.forEach((item, i) => {
    ctx.fillStyle = C.mid
    if (item.icon) drawIconGlyph(ctx, item.icon, x, y)
    ctx.fillStyle = item.icon ? C.hi : C.lo
    ctx.fillText(item.text, x + (item.icon ? 28 : 0), y + 18)
    x += widths[i] + gap
  })
}

const MONTH_NAMES = [
  'JANUARY',
  'FEBRUARY',
  'MARCH',
  'APRIL',
  'MAY',
  'JUNE',
  'JULY',
  'AUGUST',
  'SEPTEMBER',
  'OCTOBER',
  'NOVEMBER',
  'DECEMBER',
]

/** A wall-calendar month on 288 × 144: Monday first, faint days of the neighbouring months. */
function drawMonth(
  ctx: CanvasRenderingContext2D,
  s: Extract<ImageSpec, { type: 'month' }>,
  w: number,
  h: number,
) {
  const [y, m] = s.month.split('-').map(Number)
  const first = new Date(Date.UTC(y, m - 1, 1))
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const lead = (first.getUTCDay() + 6) % 7
  const prevDays = new Date(Date.UTC(y, m - 1, 0)).getUTCDate()
  const cellW = Math.floor(w / 7)
  const left = Math.floor((w - cellW * 7) / 2)
  const top = 30
  const rows = Math.ceil((lead + days) / 7)
  const rowH = Math.min(19, Math.floor((h - top) / rows))

  ctx.fillStyle = C.hi
  ctx.font = `700 13px ${FONT}`
  ctx.letterSpacing = '2px'
  centerText(ctx, `${MONTH_NAMES[m - 1]} ${y}`, w / 2, 13)
  ctx.letterSpacing = '0px'
  ctx.font = `600 10px ${FONT}`
  ;['M', 'T', 'W', 'T', 'F', 'S', 'S'].forEach((d, i) => {
    ctx.fillStyle = i >= 5 ? C.lo : C.mid
    centerText(ctx, d, left + cellW * i + cellW / 2, 26)
  })
  ctx.fillStyle = C.faint
  ctx.fillRect(left + 4, 28, cellW * 7 - 8, 1)

  for (let cell = 0; cell < rows * 7; cell++) {
    const col = cell % 7
    const row = Math.floor(cell / 7)
    const cx = left + col * cellW + cellW / 2
    const cy = top + row * rowH
    const day = cell - lead + 1
    const inMonth = day >= 1 && day <= days
    const label = inMonth ? day : day < 1 ? prevDays + day : day - days
    const date = inMonth ? `${s.month.slice(0, 8)}${String(day).padStart(2, '0')}` : ''
    const isToday = inMonth && date === s.today
    const isSel = inMonth && date === s.selected
    if (isToday) {
      ctx.fillStyle = C.hi
      ctx.beginPath()
      ctx.roundRect(cx - 13, cy + 1, 26, rowH - 3, 4)
      ctx.fill()
    } else if (isSel) {
      ctx.strokeStyle = C.hi
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.roundRect(cx - 13, cy + 1.5, 26, rowH - 4, 4)
      ctx.stroke()
    }
    ctx.font = `${inMonth ? 700 : 500} 11px ${FONT}`
    ctx.fillStyle = isToday ? '#000' : !inMonth ? C.faint : col >= 5 ? C.lo : C.hi
    centerText(ctx, String(label), cx, cy + 11)
    // Meeting marks: up to three dots under the number.
    const n = inMonth ? Math.min(3, s.marks[day - 1] ?? 0) : 0
    ctx.fillStyle = isToday ? '#000' : C.mid
    for (let i = 0; i < n; i++) ctx.fillRect(cx - (n * 4 - 2) / 2 + i * 4, cy + 14, 2, 2)
  }
}

/** Seven bars for the week: minutes in meetings; the busiest filled, free days written "free". */
function drawWeek(
  ctx: CanvasRenderingContext2D,
  s: Extract<ImageSpec, { type: 'week' }>,
  w: number,
  h: number,
) {
  const max = Math.max(60, ...s.days.map(d => d.min))
  const colW = Math.floor(w / 7)
  const base = h - 30
  s.days.forEach((d, i) => {
    const x = i * colW + 8
    const bw = colW - 16
    const bh = Math.round((d.min / max) * (base - 14))
    ctx.strokeStyle = i === s.busiest ? C.hi : C.mid
    ctx.fillStyle = i === s.busiest ? C.hi : C.lo
    if (d.free) {
      ctx.fillStyle = C.mid
      ctx.font = `600 10px ${FONT}`
      centerText(ctx, 'free', x + bw / 2, base - 4)
    } else if (i === s.busiest) ctx.fillRect(x, base - bh, bw, bh)
    else {
      ctx.lineWidth = 2
      ctx.strokeRect(x + 1, base - bh + 1, bw - 2, Math.max(1, bh - 2))
    }
    ctx.fillStyle = d.today ? C.hi : C.mid
    ctx.font = `${d.today ? 700 : 600} 11px ${FONT}`
    centerText(ctx, d.label, x + bw / 2, base + 13)
    ctx.font = `500 10px ${FONT}`
    ctx.fillStyle = C.lo
    centerText(ctx, String(d.date), x + bw / 2, base + 26)
    if (i === s.selected) {
      ctx.fillStyle = C.hi
      ctx.fillRect(x, h - 2, bw, 2)
    }
  })
  ctx.fillStyle = C.faint
  ctx.fillRect(0, base, w, 1)
}

/** Presenter: slides as segments; the current one shows its pages. */
function drawProgress(
  ctx: CanvasRenderingContext2D,
  s: Extract<ImageSpec, { type: 'progress' }>,
  w: number,
  h: number,
) {
  const gap = 4
  const seg = (w - gap * (s.total - 1)) / s.total
  const y = Math.floor(h / 2) - 2
  for (let i = 0; i < s.total; i++) {
    const x = i * (seg + gap)
    if (i < s.current) {
      ctx.fillStyle = C.lo
      ctx.fillRect(x, y, seg, 4)
    } else if (i === s.current) {
      ctx.fillStyle = C.faint
      ctx.fillRect(x, y, seg, 4)
      ctx.fillStyle = C.hi
      ctx.fillRect(x, y - 1, (seg * (s.page + 1)) / Math.max(1, s.pages), 6)
    } else {
      ctx.fillStyle = C.faint
      ctx.fillRect(x, y, seg, 4)
    }
  }
}
