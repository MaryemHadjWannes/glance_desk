# Keys and secrets

**Golden rule:** keys live only on the backend (a git-ignored file locally, Cloudflare secrets in production). Never in the app, in git, in `app.json` or in the `.ehpk`. Never paste them in chats or screenshots.

| Variable                                                                                                                                                     | Where to get it                                                                                                                                                                                                                                                                                                                                                                                                                                | Cost        |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| `RATE_LIMIT_PER_MIN`                                                                                                                                         | optional, default 30 AI/speech calls per minute                                                                                                                                                                                                                                                                                                                                                                                                | n/a         |
| `APP_TOKEN` (Worker secret)                                                                                                                                  | you generate it: `openssl rand -hex 24`. Required unless `MOCK=1`                                                                                                                                                                                                                                                                                                                                                                              | free        |
| `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `OPENROUTER_API_KEY` (one or more), `AI_DEFAULT`, `CLAUDE_MODEL`, `CHATGPT_MODEL`, `GEMINI_MODEL`, `OPENROUTER_MODEL` | **Anthropic** (console.anthropic.com) for Claude, **OpenAI** (platform.openai.com) for ChatGPT, **OpenRouter** (openrouter.ai → Keys) for Gemini and any other model. One OpenRouter key alone unlocks all four engines. `AI_FREE=1` uses only OpenRouter's free models (`openrouter/free`, about 50 requests a day, no card); with no AI key at all, the built-in rules write everything. The legacy `AI_PROVIDER` + `AI_API_KEY` still works | pay per use |
| `STT_API_KEY`, `STT_BASE_URL`, `STT_MODEL`, `STT_LANGUAGE`                                                                                                   | Groq (console.groq.com → API Keys, free tier) or OpenAI. `STT_LANGUAGE=fr` to force French, empty to auto-detect                                                                                                                                                                                                                                                                                                                               | free tier   |
| `TG_BOT_TOKEN`, `TG_WEBHOOK_SECRET`, `TG_OWNER_ID`                                                                                                           | [docs/SETUP-TELEGRAM.md](SETUP-TELEGRAM.md)                                                                                                                                                                                                                                                                                                                                                                                                    | free        |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`, `GOOGLE_CALENDAR_ID`, `GOOGLE_SERVICES`                                                  | [docs/SETUP-GOOGLE.md](SETUP-GOOGLE.md) (one sign-in for Calendar, Gmail and Drive)                                                                                                                                                                                                                                                                                                                                                            | free        |
| `NOTION_TOKEN`, `NOTION_TASKS_DB`                                                                                                                            | [docs/SETUP-NOTION.md](SETUP-NOTION.md)                                                                                                                                                                                                                                                                                                                                                                                                        | free        |

Check them all at once with `npm run verify` (one real call per service, nothing sent or written). `STT_FAKE_TEXT` is no longer used: delete it from `.dev.vars` if it is there.

## Local files (git-ignored)

- `apps/api/.dev.vars` (copy `apps/api/.dev.vars.example`)
- `apps/glasses/.env.local`: `VITE_API_URL=` (empty locally). Enter the Worker token in the companion under **My workspace**.

The `.example` files are committed with **empty values** so reviewers know what to fill in.

## Production (Cloudflare)

```bash
cd apps/api
npx wrangler secret put APP_TOKEN        # repeat for each secret
npx wrangler deploy
```

Non-secret settings (`AI_DEFAULT`, `*_MODEL`, `GOOGLE_CLIENT_ID`, `GOOGLE_SERVICES`, `NOTION_TASKS_DB`, …) go in `apps/api/wrangler.toml` `[vars]`.

## Before every push

```bash
npm run secrets:scan     # tracked files and the built bundle: Telegram, Groq, OpenAI/OpenRouter/Anthropic, Notion, Google patterns
git status               # no .dev.vars or .env.local listed
```

## If a key leaks

Revoke it on the provider's site, create a new one, update `.dev.vars` and the Cloudflare secret. Deleting the commit is not enough: the key is already public.
