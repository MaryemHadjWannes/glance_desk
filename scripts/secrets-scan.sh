#!/usr/bin/env bash
# Fails if something that looks like a secret is tracked by git or sits in the built bundle.
# Run before every push to the public repo: npm run secrets:scan
set -uo pipefail
cd "$(dirname "$0")/.."

patterns=(
  'gsk_[A-Za-z0-9]{20,}'              # Groq API key
  'sk-[A-Za-z0-9_-]{20,}'             # OpenAI / OpenRouter / Anthropic API keys (sk-, sk-or-, sk-ant-)
  'ntn_[A-Za-z0-9]{20,}'              # Notion integration token
  'secret_[A-Za-z0-9]{30,}'           # Notion integration token (older format)
  '[0-9]{8,10}:[A-Za-z0-9_-]{35}'     # Telegram bot token
  'GOCSPX-[A-Za-z0-9_-]{20,}'         # Google OAuth client secret
  '1//[0-9A-Za-z_-]{40,}'             # Google OAuth refresh token
  'AIza[0-9A-Za-z_-]{35}'             # Google API key
)
found=0
for p in "${patterns[@]}"; do
  if git grep -lIE "$p" -- . ':!package-lock.json' ':!scripts/secrets-scan.sh'; then found=1; fi
  for bundle in apps/glasses/dist apps/glasses/dist-demo; do
    if [ -d "$bundle" ] && grep -rlIE "$p" "$bundle"; then found=1; fi
  done
done
for f in apps/api/.dev.vars apps/glasses/.env.local .env; do
  if git ls-files --error-unmatch "$f" >/dev/null 2>&1; then echo "Tracked secret file: $f"; found=1; fi
done
if [ "$found" -eq 1 ]; then echo "Possible secret found. Remove it and rotate the key."; exit 1; fi
echo "No secrets found."
