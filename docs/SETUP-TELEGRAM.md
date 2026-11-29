# Telegram setup (10 minutes)

## 1. Create the bot

1. In Telegram open **@BotFather** → `/newbot` → choose a name and a username.
2. Copy the token into `apps/api/.dev.vars` as `TG_BOT_TOKEN`.
3. Generate a webhook secret: `openssl rand -hex 24` → `TG_WEBHOOK_SECRET`.
4. **Let the bot read group messages**: BotFather → `/mybots` → your bot → _Bot Settings_ → _Group Privacy_ → **Turn off**. (Or make the bot an admin of the group.) Do this **before** adding the bot to groups; otherwise remove and re-add it.

## 2. Local development (no public URL)

```bash
npm run dev          # API :8787 + app :5173
npm run tg:poll      # forwards Telegram updates to http://localhost:8787/tg/webhook
```

`node scripts/telegram.mjs info` prints the bot name and whether privacy mode is off.

## 3. Link your account (pairing)

1. Open the companion page → **Telegram** → **Get pairing code**.
2. In a private chat with your bot send `/start CODE`. The bot answers _Linked._ Codes work once and expire after 10 minutes.
   Alternative: set `TG_OWNER_ID` (your numeric Telegram id) and skip pairing.

## 4. Pick the chats

- **Groups**: add the bot to the group, then, as the owner, send `/watch` in the group (`/unwatch` to stop).
- **Channels**: add the bot as **admin** (read-only permissions are enough), then in the private chat send `/chats` and `/watch N`.
- Or use the toggles on the companion page (**Watching** / **Ignored**).
- `/chats` lists everything the bot has seen: `●` watched, `○` ignored. New chats always start **ignored**.
- `/forget` deletes every stored message.

Only watched chats are stored. The bot answers strangers with _This bot is private._

## 5. Telegram Business (optional: your personal chats)

With Telegram Premium: _Settings → Business → Chatbots_ → add your bot. Personal chats then arrive as `business_message` updates, show up in `/chats` as ignored until you `/watch` them, and replies are sent as you (`business_connection_id`). This path follows the Bot API documentation and has not been tested against a Premium account.

## 6. Production (webhook)

```bash
npx wrangler kv namespace create GLANCE_KV     # paste the id into apps/api/wrangler.toml
npx wrangler secret put TG_BOT_TOKEN           # and TG_WEBHOOK_SECRET, APP_TOKEN, …
npm run deploy:api
npm run tg:webhook -- https://glance-desk-api.<you>.workers.dev
node scripts/telegram.mjs info                 # pending updates and last error
```

Stop `tg:poll` before setting the webhook, and run `node scripts/telegram.mjs delete` before polling again.

## Troubleshooting: nothing arrives, `fetch failed`, `ECONNRESET`

`npm run tg:poll` and `scripts/telegram.mjs` call `https://api.telegram.org` from your computer. Some networks (ISP filtering, some mobile or campus networks) cut that connection while the Telegram app itself keeps working, because the app uses a different protocol.

Test: `curl -4 -sS https://api.telegram.org` should print a short JSON error ("Not Found"), not hang or reset.

If it fails:

1. Turn on a **VPN** or Cloudflare **WARP** and retry.
2. Set DNS to `1.1.1.1` or `8.8.8.8`.
3. **Deploy the Worker** ([DEPLOY.md](DEPLOY.md)). Cloudflare talks to Telegram, so your own network no longer matters. You only need to register the webhook once: from a network that can reach Telegram (a phone hotspot with VPN works), or open in a browser tab
   `https://api.telegram.org/bot<TOKEN>/setWebhook?url=https://<your-worker>/tg/webhook&secret_token=<TG_WEBHOOK_SECRET>&allowed_updates=["message","channel_post","callback_query","my_chat_member","business_connection","business_message"]`
   (this puts the token in the browser history: clear it afterwards).

Other causes: the bot is not in the group, Group Privacy is on (`node scripts/telegram.mjs info`), you never sent `/watch`, or you tested with your own account (own messages are ignored).

## The bot as your assistant

Once paired, your private chat with the bot is a second remote for the same assistant:

| You send                                                                           | The bot answers                                                      |
| ---------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `/next`                                                                            | the next meeting: time, place, people                                |
| `/brief`                                                                           | 3 lines for the next meeting, with sources and the engine            |
| `/mail`                                                                            | the emails worth acting on, each with ✍️ Reply and 🗄 Archive buttons |
| `/digest`                                                                          | one line per watched chat, channel and the inbox                     |
| `/ask when is the launch?`                                                         | an answer from Notion or Drive, with its source                      |
| `/task order the badges` or plain text like _"move my next meeting by 30 minutes"_ | a draft with ✅ Confirm / ✖ Cancel                                   |
| `/ai`                                                                              | one button per assistant: Claude, ChatGPT, Gemini, OpenRouter        |
| a voice note                                                                       | transcribed, then handled like typed text                            |

Writes need ✅. Drafts made in Telegram stay valid for 10 minutes. When you confirm on the glasses, the bot posts a receipt here. Strangers get "This bot is private." and their button presses do nothing.

The command menu is registered by `npm run tg:poll` and `npm run tg:webhook` (`setMyCommands`). Voice notes in watched groups are transcribed when speech-to-text is configured.
