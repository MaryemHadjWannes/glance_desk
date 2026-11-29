// Assembles the GitHub Pages site into _site/:
//   /            project page (site/)
//   /assets/     logo, screenshots and architecture sketches (docs/)
//   /app/        the browser demo (apps/glasses/dist-demo, built with `npm run build:demo`)
//   /download/   the demo .ehpk, if it was packed
// Usage: npm run site           (assemble only; run build:demo or pack:demo first)
//        npm run site -- serve  (assemble, then serve on http://localhost:8099)
import { cpSync, existsSync, mkdirSync, rmSync, createReadStream, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const out = join(root, '_site')
const demo = join(root, 'apps/glasses/dist-demo')
const ehpk = join(root, 'apps/glasses/glance-desk-demo.ehpk')

if (!existsSync(join(demo, 'index.html'))) {
  console.error(
    '✘ apps/glasses/dist-demo is missing. Run `npm run build:demo` (or `npm run pack:demo`) first.',
  )
  process.exit(1)
}

rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })
cpSync(join(root, 'site'), out, { recursive: true })
cpSync(join(root, 'docs/screens'), join(out, 'assets/screens'), { recursive: true })
cpSync(join(root, 'docs/screens/sim'), join(out, 'assets/validation'), { recursive: true })
cpSync(join(root, 'docs/logo.png'), join(out, 'assets/logo.png'))
cpSync(join(root, 'docs/icons'), join(out, 'assets/icons'), { recursive: true })
cpSync(join(root, 'docs/diagrams'), join(out, 'assets/diagrams'), { recursive: true })
cpSync(demo, join(out, 'app'), { recursive: true })
if (existsSync(ehpk)) {
  mkdirSync(join(out, 'download'), { recursive: true })
  cpSync(ehpk, join(out, 'download/glance-desk-demo.ehpk'))
} else {
  console.warn('! no .ehpk found: the download link will 404 (run `npm run pack:demo` to include it)')
}
console.log('✔ site assembled in _site/  (/ project page · /app/ demo)')

if (process.argv.includes('serve')) {
  const types = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css',
    '.js': 'text/javascript',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.json': 'application/json',
    '.mp4': 'video/mp4',
  }
  createServer((req, res) => {
    let p = join(out, decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname))
    if (!p.startsWith(out)) return res.writeHead(403).end()
    if (existsSync(p) && statSync(p).isDirectory()) p = join(p, 'index.html')
    if (!existsSync(p)) return res.writeHead(404).end('not found')
    res.writeHead(200, { 'content-type': types[extname(p)] ?? 'application/octet-stream' })
    createReadStream(p).pipe(res)
  }).listen(8099, '127.0.0.1', () => console.log('→ http://127.0.0.1:8099'))
}
