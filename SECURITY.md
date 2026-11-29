# Security

## Reporting

Found a vulnerability? Open a private security advisory on GitHub (Security → Report a vulnerability) rather than a public issue. Please include steps to reproduce. Never include real tokens or private messages.

## Model

| Threat                           | Defence                                                                                                                                 |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Someone calls the API            | `x-app-token` compared in constant time; the live API refuses to start without `APP_TOKEN`; paid routes limited to `RATE_LIMIT_PER_MIN` |
| Someone spoofs Telegram          | webhook requires Telegram's secret header; updates deduplicated by `update_id`                                                          |
| A stranger messages the bot      | only the paired owner can change what is watched; strangers get "This bot is private."                                                  |
| A message tries to hijack the AI | untrusted text is fenced, the model has no tools, output is only a draft shown on the glasses                                           |
| A write happens by accident      | every write is a single-use draft confirmed by id, expires (60 s), re-checks its target at confirm time                                 |
| Private chats leak into storage  | only watched chats are stored; 24 h expiry; `/forget`; unwatching deletes                                                               |
| Keys leak                        | keys exist only on the Worker; `.dev.vars`/`.env.local` are git-ignored; `npm run secrets:scan` in CI and before deploys                |

If a key leaks: revoke it at the provider, create a new one, update `.dev.vars` and `wrangler secret put`. Deleting a commit is not enough.
