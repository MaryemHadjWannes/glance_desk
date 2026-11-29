# Deploy

Three things go online: the **API** (Cloudflare Worker), the **app** (an `.ehpk` for Even Hub, pointing at the API) and the **project site** (GitHub Pages: the project page at `/`, the browser demo at `/app/`).

## Checklist

- [ ] `npm run check` and `npm run secrets:scan` pass.
- [ ] Locally with real keys: `npm run verify` shows no ✘, and `npm run verify -- --watch` confirms a Telegram message arrives.
- [ ] GitHub → **Settings → Pages → Build and deployment → Source: GitHub Actions** (once). Then run **Actions → Demo site → Run workflow** manually.
- [ ] Cloudflare: KV namespace, `[vars]`, secrets, `wrangler deploy` (sections 1 to 4 below).
- [ ] `npm run tg:webhook -- https://<worker>`; stop `tg:poll`.
- [ ] `npm run verify -- --url https://<worker> --watch`: the deployed API receives Telegram.
- [ ] `apps/glasses/.env.local` and `app.json` point at the Worker; `npm run pack`; test with `evenhub qr` (section 5).
- [ ] Add the demo video link to the README and the submission text.

Do the local setup first (`npm run setup`, `npm run doctor`, `npm run verify`).

## 1. Cloudflare

```bash
cd apps/api
npx wrangler login
npx wrangler kv namespace create GLANCE_KV      # copy the id
```

Uncomment the `[[kv_namespaces]]` block in `apps/api/wrangler.toml` and paste the id. Without KV, workspace data such as chats and notes is lost on isolate recycling. Keep the ACTIONS SQLite binding and migration in this configuration. Live drafts, receipts and paid-route budgets require that binding. The public demo package has its own in-memory state.

## 2. Non-secret settings (`wrangler.toml` `[vars]`)

`MOCK="0"`, `AI_DEFAULT`, `GOOGLE_CLIENT_ID`, `GOOGLE_SERVICES`, `GOOGLE_CALENDAR_ID`, `NOTION_TASKS_DB`, `TG_OWNER_ID` (optional), `STT_LANGUAGE` (optional), `CALENDAR_TIME_ZONE` (IANA name), `WORK_START_HOUR` and `WORK_END_HOUR` (24-hour local hours).

## 3. Secrets (one command each, you paste the value when asked)

```bash
npx wrangler secret put APP_TOKEN
npx wrangler secret put ANTHROPIC_API_KEY      # any of these three, as many as you use
npx wrangler secret put OPENAI_API_KEY
npx wrangler secret put OPENROUTER_API_KEY
npx wrangler secret put STT_API_KEY
npx wrangler secret put TG_BOT_TOKEN
npx wrangler secret put TG_WEBHOOK_SECRET
npx wrangler secret put GOOGLE_CLIENT_SECRET
npx wrangler secret put GOOGLE_REFRESH_TOKEN
npx wrangler secret put NOTION_TOKEN
```

Use the same `APP_TOKEN` and `TG_WEBHOOK_SECRET` values as in `.dev.vars` (print them locally with `grep` if needed; do not paste them anywhere else).

## 4. Deploy and connect Telegram

```bash
npx wrangler deploy                              # prints https://glance-desk-api.<you>.workers.dev
cd ../.. && npm run tg:webhook -- https://glance-desk-api.<you>.workers.dev
node scripts/telegram.mjs info                   # webhook set, no last error, privacy mode off
curl https://glance-desk-api.<you>.workers.dev/api/health
npm run verify -- --url https://glance-desk-api.<you>.workers.dev --watch
```

Stop `npm run tg:poll` first; polling and webhooks cannot run together.

## 5. Package the app

1. `apps/glasses/.env.local`: `VITE_API_URL=https://glance-desk-api.<you>.workers.dev`. Enter the Worker token under **My workspace** on the phone after installation. Rotate tokens previously shipped in a bundle.
2. `apps/glasses/app.json`: put the same URL in `network.whitelist` (only your backend), set your own lowercase reverse-domain `package_id`, check `name` ≤ 20 characters.
3. `evenhub login`, then `npm run pack` → `apps/glasses/glance-desk.ehpk`.
4. Test on glasses: `evenhub qr --url <https URL of your build>` or upload through Even Hub.

## 6. Optional: deploy from GitHub

Add repository secrets `CLOUDFLARE_API_TOKEN` (template "Edit Cloudflare Workers") and `CLOUDFLARE_ACCOUNT_ID`, then run **Actions → Deploy API**. It runs the full check and the secret scan first.

## 7. Project site (GitHub Pages)

The **Demo site** workflow builds the demo (`npm run pack:demo`), assembles `_site/` with `npm run site` (project page from `site/`, screenshots from `docs/`, demo under `/app/`, the `.ehpk` under `/download/`) and publishes it when triggered manually. Preview locally with `npm run demo:site` → <http://localhost:8099>.

If the workflow fails with `404 Not Found` on deploy, Pages is not enabled yet: Settings → Pages → Source: **GitHub Actions**, then re-run.

## Operations

- Logs: `npx wrangler tail` (the Worker logs errors only, never message text or keys).
- Rotate a key: provider → new key → `wrangler secret put NAME` → revoke the old one.
- Wipe data: send `/forget` to the bot, or delete the KV namespace.
