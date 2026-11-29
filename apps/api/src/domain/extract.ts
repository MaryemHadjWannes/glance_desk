// Text out of a file someone sent the bot, with no dependencies (runs in a Worker):
//   .txt .md .csv .json .html  → as text
//   .docx · .pptx               → the zip is opened and the XML text is read
//   .pdf                        → text drawn by Tj / TJ operators, after inflating the streams
// Scanned PDFs (images only) and exotic encodings give little or no text: the caller says so.

export type Extracted = { text: string; kind: string; sections?: { label: string; text: string }[] }

export const MAX_FILE_BYTES = 5_000_000
const TEXT_EXT = /\.(txt|md|markdown|csv|tsv|json|log|html?|xml|ya?ml)$/i

export function kindOf(name: string, mime = ''): string | undefined {
  const n = name.toLowerCase()
  if (n.endsWith('.pdf') || mime === 'application/pdf') return 'pdf'
  if (n.endsWith('.docx')) return 'docx'
  if (n.endsWith('.pptx')) return 'pptx'
  if (TEXT_EXT.test(n) || mime.startsWith('text/') || mime === 'application/json') return 'text'
  return undefined
}

export async function extractText(bytes: Uint8Array, name: string, mime = ''): Promise<Extracted> {
  const kind = kindOf(name, mime)
  if (!kind) throw new Error('unsupported')
  if (kind === 'text') {
    const raw = new TextDecoder().decode(bytes)
    return { kind, text: /\.html?$/i.test(name) || mime === 'text/html' ? stripTags(raw) : raw }
  }
  if (kind === 'pdf') return { kind, text: await pdfText(bytes) }
  const zip = await unzip(bytes, kind === 'docx' ? /^word\/document\.xml$/ : /^ppt\/slides\/slide\d+\.xml$/)
  const sections = zip
    .sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }))
    .map(f => ({
      label: kind === 'pptx' ? 'Slide ' + f.name.match(/(\d+)\.xml$/)?.[1] : 'Document',
      text: officeText(f.text),
    }))
  return { kind, text: sections.map(s => s.text).join('\n'), ...(kind === 'pptx' && { sections }) }
}

// ---------- office files (zip of XML) ----------

type ZipFile = { name: string; text: string }

async function unzip(bytes: Uint8Array, want: RegExp): Promise<ZipFile[]> {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  // End of central directory: signature 0x06054b50, searched from the end.
  let eocd = -1
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 66_000); i--) {
    if (v.getUint32(i, true) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw new Error('not a zip')
  const count = v.getUint16(eocd + 10, true)
  let p = v.getUint32(eocd + 16, true)
  const out: ZipFile[] = []
  for (let n = 0; n < count && p + 46 <= bytes.length; n++) {
    if (v.getUint32(p, true) !== 0x02014b50) break
    const method = v.getUint16(p + 10, true)
    const size = v.getUint32(p + 20, true)
    const nameLen = v.getUint16(p + 28, true)
    const extraLen = v.getUint16(p + 30, true)
    const commentLen = v.getUint16(p + 32, true)
    const local = v.getUint32(p + 42, true)
    const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLen))
    p += 46 + nameLen + extraLen + commentLen
    if (!want.test(name)) continue
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true)
    const data = bytes.subarray(start, start + size)
    const raw = method === 0 ? data : method === 8 ? await inflate(data, 'deflate-raw') : undefined
    if (raw) out.push({ name, text: new TextDecoder().decode(raw) })
  }
  return out
}

/** Paragraphs and table cells become lines; the text runs (<w:t>, <a:t>) are kept. */
function officeText(xml: string): string {
  return decodeEntities(
    xml
      .replace(/<\/(w:p|a:p|w:tr)>/g, '\n')
      .replace(/<w:tab\/>|<\/w:tc>/g, ' ')
      .replace(/<(w|a):t(?: [^>]*)?>([^<]*)<\/\1:t>/g, '$2')
      .replace(/<[^>]+>/g, ''),
  )
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim()
}

// ---------- PDF ----------

async function pdfText(bytes: Uint8Array): Promise<string> {
  const src = latin1(bytes)
  const parts: string[] = []
  const re = /<<([\s\S]{0,600}?)>>\s*stream\r?\n/g
  let m: RegExpExecArray | null
  while ((m = re.exec(src))) {
    const start = m.index + m[0].length
    const end = src.indexOf('endstream', start)
    if (end < 0) break
    const dict = m[1]
    re.lastIndex = end
    if (/\/Subtype\s*\/Image|\/Type\s*\/XObject|\/Length1|\/FontFile/.test(dict)) continue
    let stop = end
    while (stop > start && (bytes[stop - 1] === 0x0a || bytes[stop - 1] === 0x0d)) stop--
    let data: Uint8Array | undefined = bytes.subarray(start, stop)
    // Filters apply in order, e.g. [ /ASCII85Decode /FlateDecode ] (what many PDF writers emit).
    const filters = /\/Filter\s*(\[[^\]]*\]|\/\w+)/.exec(dict)?.[1].match(/\/\w+/g) ?? []
    for (const f of filters) {
      if (!data) break
      if (f === '/FlateDecode') data = await inflate(data, 'deflate')
      else if (f === '/ASCII85Decode') data = ascii85(latin1(data))
      else if (f === '/ASCIIHexDecode') data = asciiHex(latin1(data))
      else data = undefined // images and other encodings carry no text
    }
    if (data) parts.push(contentText(latin1(data)))
  }
  return parts
    .join('\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim()
}

/** Text-showing operators of a content stream: (..) Tj, [(..) n (..)] TJ, ' and ". */
function contentText(content: string): string {
  if (!/\bBT\b/.test(content)) return ''
  let out = ''
  const re =
    /\[((?:\\.|[^\]\\])*)\]\s*TJ|(\((?:\\.|[^)\\])*\)|<[0-9A-Fa-f\s]*>)\s*(?:Tj|'|")|(T\*|Td|TD|ET)(?![A-Za-z])/g
  let m: RegExpExecArray | null
  while ((m = re.exec(content))) {
    if (m[1] !== undefined) {
      const items = m[1].match(/\((?:\\.|[^)\\])*\)|<[0-9A-Fa-f\s]*>|-?\d+(?:\.\d+)?/g) ?? []
      for (const it of items) {
        if (it.startsWith('(') || it.startsWith('<')) out += pdfString(it)
        else if (Number(it) < -180) out += ' ' // a wide kerning gap is a space between words
      }
    } else if (m[2] !== undefined) out += pdfString(m[2])
    else out += m[3] === 'ET' || m[3] === 'T*' ? '\n' : ' '
  }
  return out
}

function pdfString(s: string): string {
  if (s.startsWith('<')) {
    const hex = s.slice(1, -1).replace(/\s/g, '')
    let r = ''
    for (let i = 0; i + 1 < hex.length; i += 2) {
      const c = parseInt(hex.slice(i, i + 2), 16)
      if (c >= 32 && c < 127) r += String.fromCharCode(c)
    }
    return r
  }
  return s
    .slice(1, -1)
    .replace(/\\([nrtbf()\\]|[0-7]{1,3})/g, (_, e: string) =>
      /^[0-7]/.test(e)
        ? String.fromCharCode(parseInt(e, 8))
        : (({ n: '\n', r: '', t: ' ', b: '', f: '' } as Record<string, string>)[e] ?? e),
    )
}

// ---------- helpers ----------

/** PDF ASCII85: groups of 5 characters → 4 bytes, "z" for four zeros, "~>" ends. */
function ascii85(text: string): Uint8Array | undefined {
  const src = text
    .replace(/^\s*<~/, '')
    .split('~>')[0]
    .replace(/\s/g, '')
  const out: number[] = []
  let group: number[] = []
  const flush = (n: number) => {
    while (group.length < 5) group.push(84)
    let v = 0
    for (const c of group) v = v * 85 + c
    for (let i = 3; i >= 4 - n; i--) out.push((v >>> (8 * i)) & 0xff)
    group = []
  }
  for (const ch of src) {
    if (ch === 'z' && !group.length) {
      out.push(0, 0, 0, 0)
      continue
    }
    const c = ch.charCodeAt(0) - 33
    if (c < 0 || c > 84) return undefined
    group.push(c)
    if (group.length === 5) flush(4)
  }
  if (group.length) flush(group.length - 1)
  return new Uint8Array(out)
}

function asciiHex(text: string): Uint8Array {
  const hex = text.split('>')[0].replace(/[^0-9A-Fa-f]/g, '')
  const out = new Uint8Array(Math.ceil(hex.length / 2))
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(2 * i, 2 * i + 2).padEnd(2, '0'), 16)
  return out
}

async function inflate(data: Uint8Array, format: 'deflate' | 'deflate-raw'): Promise<Uint8Array | undefined> {
  try {
    const stream = new Blob([new Uint8Array(data)]).stream().pipeThrough(new DecompressionStream(format))
    return new Uint8Array(await new Response(stream).arrayBuffer())
  } catch {
    return undefined
  }
}

const latin1 = (b: Uint8Array) => {
  let s = ''
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192))
  return s
}

function stripTags(html: string): string {
  return decodeEntities(
    html
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
      .replace(/<\/(p|div|li|h\d|tr|br)>|<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, ''),
  )
}

function decodeEntities(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n)))
    .replace(/&amp;/g, '&')
}

/** Readable enough to summarise: mostly letters, not a scanned or encoded PDF. */
export function readable(text: string): boolean {
  const t = text.replace(/\s+/g, ' ').trim()
  if (t.length < 40) return false
  const letters = (t.match(/[\p{L}\p{N}]/gu) ?? []).length
  return letters / t.length > 0.6
}
