// 24 × 24 minimalist icons, drawn with 2-px strokes on a pixel grid so they stay crisp on the
// G2 display (4-bit green) and on the companion page. Generic shapes on purpose: they name what a
// thing is (calendar, mail, chat, notes, AI…), not whose product it is.
/**
 * The app logo: a calendar page with a check ("your day, handled"), border to border. One 12 × 12 design drawn in
 * 2 × 2 blocks = 24 × 24 px, the Even Hub store icon rule. scripts/make-icon.mjs reads this array.
 */
export const LOGO_DESIGN = [
  '..##....##..',
  '############',
  '############',
  '##........##',
  '##......#.##',
  '##.....##.##',
  '##.#..##..##',
  '##.####...##',
  '##..##....##',
  '##........##',
  '############',
  '############',
]

export const ICONS = [
  'logo',
  'calendar',
  'mail',
  'chat',
  'notes',
  'ai',
  'slides',
  'mic',
  'doc',
  'clock',
  'check',
  'bell',
  'send',
] as const
export type IconName = (typeof ICONS)[number]

type Ctx = Pick<CanvasRenderingContext2D, 'fillRect' | 'clearRect' | 'fillStyle'>

/** Background colour for cut-outs (rounded corners, folded page): black on the glasses. */
let bg = '#000'
function cut(c: Ctx, x: number, y: number, w: number, h: number) {
  if (bg === 'transparent') return c.clearRect(x, y, w, h)
  const fg = c.fillStyle
  c.fillStyle = bg
  c.fillRect(x, y, w, h)
  c.fillStyle = fg
}

/** Rectangle outline with a 2-px stroke, inside [x, x+w) × [y, y+h). */
function frame(c: Ctx, x: number, y: number, w: number, h: number) {
  c.fillRect(x, y, w, 2)
  c.fillRect(x, y + h - 2, w, 2)
  c.fillRect(x, y, 2, h)
  c.fillRect(x + w - 2, y, 2, h)
}

/** A 2-px staircase from (x0,y0) to (x1,y1): pixel diagonals with no anti-aliasing. */
function stairs(c: Ctx, x0: number, y0: number, x1: number, y1: number) {
  const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))
  for (let i = 0; i <= n; i++) {
    c.fillRect(Math.round(x0 + ((x1 - x0) * i) / n), Math.round(y0 + ((y1 - y0) * i) / n), 2, 2)
  }
}

const DRAW: Record<IconName, (c: Ctx) => void> = {
  logo(c) {
    LOGO_DESIGN.forEach((row, y) => [...row].forEach((v, x) => v === '#' && c.fillRect(x * 2, y * 2, 2, 2)))
  },
  calendar(c) {
    frame(c, 2, 4, 20, 18)
    c.fillRect(2, 4, 20, 6)
    c.fillRect(6, 1, 2, 5)
    c.fillRect(16, 1, 2, 5)
    for (const [x, y] of [
      [6, 13],
      [11, 13],
      [16, 13],
      [6, 17],
      [11, 17],
    ])
      c.fillRect(x, y, 2, 2)
  },
  mail(c) {
    frame(c, 1, 5, 22, 15)
    stairs(c, 3, 7, 11, 13)
    stairs(c, 20, 7, 12, 13)
  },
  chat(c) {
    frame(c, 2, 3, 20, 14)
    cut(c, 2, 3, 2, 2)
    cut(c, 20, 3, 2, 2)
    cut(c, 2, 15, 2, 2)
    cut(c, 20, 15, 2, 2)
    c.fillRect(4, 3, 1, 2)
    stairs(c, 6, 16, 4, 21)
    stairs(c, 4, 21, 10, 16)
    for (const x of [7, 11, 15]) c.fillRect(x, 9, 2, 2)
  },
  notes(c) {
    frame(c, 4, 2, 16, 20)
    cut(c, 14, 2, 6, 6)
    c.fillRect(14, 2, 2, 6)
    c.fillRect(14, 6, 6, 2)
    stairs(c, 16, 2, 19, 5)
    for (const [y, w] of [
      [11, 10],
      [15, 10],
      [19, 6],
    ])
      c.fillRect(7, y - 1, w, 2)
  },
  ai(c) {
    // A four-point spark and a small one: "the assistant".
    c.fillRect(10, 2, 2, 18)
    c.fillRect(2, 10, 18, 2)
    c.fillRect(8, 6, 6, 10)
    c.fillRect(6, 8, 10, 6)
    c.fillRect(18, 2, 2, 6)
    c.fillRect(16, 4, 6, 2)
    c.fillRect(17, 18, 2, 4)
    c.fillRect(16, 19, 4, 2)
  },
  slides(c) {
    frame(c, 2, 3, 20, 14)
    c.fillRect(1, 3, 22, 2)
    c.fillRect(11, 17, 2, 4)
    stairs(c, 10, 18, 7, 21)
    stairs(c, 13, 18, 16, 21)
    c.fillRect(6, 11, 2, 3)
    c.fillRect(10, 9, 2, 5)
    c.fillRect(14, 7, 2, 7)
  },
  mic(c) {
    c.fillRect(9, 2, 6, 12)
    cut(c, 9, 2, 1, 1)
    cut(c, 14, 2, 1, 1)
    c.fillRect(5, 10, 2, 4)
    c.fillRect(17, 10, 2, 4)
    stairs(c, 6, 14, 9, 17)
    stairs(c, 17, 14, 14, 17)
    c.fillRect(9, 17, 6, 2)
    c.fillRect(11, 18, 2, 4)
    c.fillRect(7, 21, 10, 2)
  },
  doc(c) {
    frame(c, 2, 6, 20, 15)
    c.fillRect(2, 4, 8, 2)
    c.fillRect(8, 4, 2, 4)
    c.fillRect(2, 8, 20, 2)
  },
  clock(c) {
    frame(c, 3, 3, 18, 18)
    cut(c, 3, 3, 2, 2)
    cut(c, 19, 3, 2, 2)
    cut(c, 3, 19, 2, 2)
    cut(c, 19, 19, 2, 2)
    c.fillRect(11, 7, 2, 6)
    c.fillRect(11, 11, 5, 2)
  },
  check(c) {
    stairs(c, 3, 12, 8, 17)
    stairs(c, 8, 17, 20, 5)
  },
  bell(c) {
    c.fillRect(11, 2, 2, 2)
    frame(c, 7, 4, 10, 12)
    c.fillRect(5, 14, 14, 2)
    c.fillRect(3, 16, 18, 2)
    c.fillRect(10, 19, 4, 2)
  },
  send(c) {
    stairs(c, 2, 11, 21, 3)
    stairs(c, 21, 3, 15, 21)
    stairs(c, 15, 21, 10, 14)
    stairs(c, 10, 14, 2, 11)
    stairs(c, 10, 14, 21, 3)
  },
}

/** Draws one icon at (x, y), scaled by an integer factor, in the current fillStyle. */
export function drawIconGlyph(
  c: CanvasRenderingContext2D,
  name: IconName,
  x: number,
  y: number,
  opts: { scale?: number; background?: string } = {},
): void {
  bg = opts.background ?? '#000'
  c.save()
  c.translate(x, y)
  c.scale(opts.scale ?? 1, opts.scale ?? 1)
  DRAW[name](c)
  c.restore()
}

const masks = new Map<IconName, string>()

/** The icon as a transparent PNG data URL (white on transparent), for CSS masks on the page. */
export function iconMask(name: IconName): string {
  let url = masks.get(name)
  if (!url) {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 48
    const c = canvas.getContext('2d')!
    c.fillStyle = '#fff'
    drawIconGlyph(c, name, 0, 0, { scale: 2, background: 'transparent' })
    masks.set(name, (url = canvas.toDataURL('image/png')))
  }
  return url
}
