#!/usr/bin/env node
// Generates the logo images from the one design in apps/glasses/src/display/icons.ts (LOGO_DESIGN):
//   apps/glasses/public/icon.png     24×24 Even Hub store icon: #F4F4F4 on transparent, 2×2 blocks
//   apps/glasses/public/favicon.png  48×48 browser tab icon (ink on transparent)
//   docs/logo.png                    the README logo: G2 green on black, as on the glasses
//   site/logo.png                    96×96 for the website (ink on transparent)
import { readFileSync, writeFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'

const source = readFileSync(new URL('../apps/glasses/src/display/icons.ts', import.meta.url), 'utf8')
const DESIGN = [...source.match(/LOGO_DESIGN = \[([\s\S]*?)\]/)[1].matchAll(/'([.#]{12})'/g)].map(m => m[1])
if (DESIGN.length !== 12) throw new Error('LOGO_DESIGN must have 12 rows of 12 cells')

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc32 = buf => {
  let c = 0xffffffff
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
const chunk = (type, data) => {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([len, body, crc])
}
/** PNG bytes for a size×size RGBA image. */
function encode(size, rgba) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // RGBA
  const raw = Buffer.concat(
    Array.from({ length: size }, (_, y) =>
      Buffer.concat([Buffer.from([0]), rgba.subarray(y * size * 4, (y + 1) * size * 4)]),
    ),
  )
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

/** The design at `cell` px per design cell, centred with `pad` px of background around it. */
function render(cell, pad, ink, background) {
  const size = 12 * cell + pad * 2
  const rgba = Buffer.alloc(size * size * 4)
  if (background) for (let i = 0; i < size * size; i++) rgba.set(background, i * 4)
  DESIGN.forEach((row, gy) =>
    [...row].forEach((c, gx) => {
      if (c !== '#') return
      for (let dy = 0; dy < cell; dy++)
        for (let dx = 0; dx < cell; dx++)
          rgba.set(ink, ((pad + gy * cell + dy) * size + pad + gx * cell + dx) * 4)
    }),
  )
  return encode(size, rgba)
}

const INK = [0x0a, 0x0a, 0x0a, 0xff]
const G2 = [0x3c, 0xfa, 0x44, 0xff]
const BLACK = [0x00, 0x00, 0x00, 0xff]
const outputs = [
  ['../apps/glasses/public/icon.png', render(2, 0, [0xf4, 0xf4, 0xf4, 0xff])],
  ['../apps/glasses/public/favicon.png', render(4, 0, INK)],
  ['../docs/logo.png', render(14, 24, G2, BLACK)],
  ['../site/logo.png', render(8, 0, INK)],
]
for (const [path, png] of outputs) {
  const out = new URL(path, import.meta.url)
  writeFileSync(out, png)
  console.log(`Wrote ${out.pathname} (${png.length} bytes)`)
}

// Vector copies for the website: crisp at any size, same 12 × 12 cells.
const svg = fill =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 12 12" shape-rendering="crispEdges" fill="${fill}">${DESIGN.flatMap(
    (row, y) => [...row].map((c, x) => (c === '#' ? `<rect x="${x}" y="${y}" width="1" height="1"/>` : '')),
  ).join('')}</svg>\n`
for (const [path, fill] of [
  ['../site/logo.svg', '#0a0a0a'],
  ['../site/logo-g2.svg', '#3cfa44'],
]) {
  writeFileSync(new URL(path, import.meta.url), svg(fill))
  console.log(`Wrote ${path.slice(3)}`)
}
