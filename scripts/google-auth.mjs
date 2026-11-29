#!/usr/bin/env node
// One-time Google sign-in for the Google Workspace integration: Calendar, Gmail and Drive (Google
// sign-in does not work inside the G2 WebView, so it happens here, in a normal browser).
//
//   1. Google Cloud Console → create an OAuth client of type "Desktop app", enable the Calendar,
//      Gmail and Drive APIs
//   2. GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in apps/api/.dev.vars (or the environment)
//   3. npm run google:auth  → open the printed URL, approve → prints GOOGLE_REFRESH_TOKEN
//
// The token is printed once for you to copy into apps/api/.dev.vars / `wrangler secret put`.
// Scopes, limited to GOOGLE_SERVICES (default calendar,gmail,drive):
//   calendar.events  read events, move them
//   gmail.modify     read unread mail, reply in a thread, archive (never delete)
//   drive.readonly   read Docs that answer a question (never write)
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'

const PORT = 53682
const REDIRECT = `http://127.0.0.1:${PORT}/callback`
const SCOPES = {
  calendar: 'https://www.googleapis.com/auth/calendar.events',
  gmail: 'https://www.googleapis.com/auth/gmail.modify',
  drive: 'https://www.googleapis.com/auth/drive.readonly',
}

const vars = { ...process.env }
const file = new URL('../apps/api/.dev.vars', import.meta.url)
if (existsSync(file)) {
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = /^\s*([A-Z_]+)\s*=\s*(.*)\s*$/.exec(line)
    if (m && !(m[1] in process.env)) vars[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
}
const { GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: clientSecret } = vars
if (!clientId || !clientSecret) {
  console.error('Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET first (docs/SETUP-GOOGLE.md).')
  process.exit(1)
}

const services = (vars.GOOGLE_SERVICES || 'calendar,gmail,drive').split(',').map(s => s.trim())
const SCOPE = services
  .map(s => SCOPES[s])
  .filter(Boolean)
  .join(' ')
console.log(`Asking for: ${services.join(', ')}`)

const state = randomBytes(16).toString('hex')
const url =
  'https://accounts.google.com/o/oauth2/v2/auth?' +
  new URLSearchParams({
    client_id: clientId,
    redirect_uri: REDIRECT,
    response_type: 'code',
    scope: SCOPE,
    access_type: 'offline',
    prompt: 'consent',
    state,
  })

const server = createServer(async (req, res) => {
  const u = new URL(req.url, REDIRECT)
  if (u.pathname !== '/callback') return void res.writeHead(404).end()
  const code = u.searchParams.get('code')
  if (u.searchParams.get('state') !== state || !code) {
    res.writeHead(400).end('Invalid response. Close this tab and try again.')
    return
  }
  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: REDIRECT,
      grant_type: 'authorization_code',
    }),
  })
  const tokens = await tokenRes.json()
  if (!tokens.refresh_token) {
    res
      .writeHead(500)
      .end(
        'Google did not return a refresh token. Remove the app at myaccount.google.com/permissions and retry.',
      )
    console.error('No refresh token:', tokens.error_description ?? tokens.error ?? tokenRes.status)
    server.close()
    return
  }
  res
    .writeHead(200, { 'content-type': 'text/plain' })
    .end('Done. You can close this tab and go back to the terminal.')
  // Called by `npm run setup`: hand the token over in a private file, never on screen.
  if (process.env.GOOGLE_TOKEN_OUT) {
    writeFileSync(process.env.GOOGLE_TOKEN_OUT, tokens.refresh_token, { mode: 0o600 })
    console.log('\n✔ Refresh token received (saved, not shown).\n')
  } else {
    console.log(
      '\nAdd this to apps/api/.dev.vars (and `npx wrangler secret put GOOGLE_REFRESH_TOKEN` for production):\n',
    )
    console.log(`GOOGLE_REFRESH_TOKEN=${tokens.refresh_token}\n`)
  }
  server.close()
})

server.listen(PORT, '127.0.0.1', () => {
  console.log('Open this URL in your browser and approve access to your calendar:\n')
  console.log(url + '\n')
})
