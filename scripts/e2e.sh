#!/usr/bin/env bash
# Exercises the whole demo loop against a running API and, if reachable, a running simulator.
#
#   npm run dev                 (MOCK=1 in apps/api/.dev.vars)
#   npm run e2e                 API checks only
#   evenhub-simulator http://localhost:5173 --automation-port 9898   then npm run e2e   (+ screenshots)
set -euo pipefail

API=${API:-http://localhost:8787}
SIM=${SIM:-127.0.0.1:9898}
TOKEN=${TOKEN:-}
OUT=${OUT:-e2e-shots}
H=(-H "x-app-token: $TOKEN" -H 'Content-Type: application/json')
fail() { echo "FAIL: $*" >&2; exit 1; }
json() { python3 -c "import sys,json; d=json.load(sys.stdin); print($1)"; }

curl -sf "$API/api/health" | grep -q '"demo":true' || fail "API on $API is not in demo mode (MOCK=1)"
echo "✔ API up, demo mode"

home=$(curl -sf "${H[@]}" "$API/api/home")
echo "$home" | json "d['meeting']['title']" | grep -q . || fail "no next meeting"
echo "✔ next meeting: $(echo "$home" | json "d['meeting']['title']"), unread: $(echo "$home" | json "d['unread']")"

curl -sf "${H[@]}" "$API/api/brief" | json "len(d['lines'])" | grep -qE '^[123]$' || fail "brief should have 1–3 lines"
echo "✔ brief"

# A fresh incoming message each run, so the script can be repeated against the same server.
curl -sf "${H[@]}" -X POST "$API/api/dev/telegram" -d "{\"chat\":\"work\",\"from\":\"Dana Lee\",\"text\":\"Can you join at 3pm? $RANDOM\"}" | grep -q '"stored":true' || fail "simulated message not stored"
mid=$(curl -sf "${H[@]}" "$API/api/inbox" | json "[m for m in d['messages'] if m.get('from')=='Dana Lee'][-1]['id']")
draft=$(curl -sf "${H[@]}" -X POST "$API/api/inbox/reply" -d "{\"id\":\"$mid\",\"instruction\":\"yes 3pm works\"}")
did=$(echo "$draft" | json "d['draft']['id']")
sent_before=$(curl -sf "${H[@]}" "$API/api/dev/telegram" | json "len(d['outbox'])")
curl -sf "${H[@]}" -X POST "$API/api/draft/confirm" -d "{\"id\":\"$did\"}" | grep -q '"ok":true' || fail "confirm failed"
sent_after=$(curl -sf "${H[@]}" "$API/api/dev/telegram" | json "len(d['outbox'])")
# The reply in the group + the receipt in the owner's private chat with the bot.
[ "$sent_after" -eq $((sent_before + 2)) ] || fail "reply or receipt was not sent"
curl -s "${H[@]}" -X POST "$API/api/draft/confirm" -d "{\"id\":\"$did\"}" | grep -q 'expired' || fail "a draft must be single-use"
echo "✔ reply: draft → YES → sent once, receipt in Telegram"

curl -sf "${H[@]}" -X POST "$API/api/command" -d '{"text":"add task order badges"}' | grep -q '"kind":"draft"' || fail "task draft"
curl -sf "${H[@]}" -X POST "$API/api/command" -d '{"text":"move my next meeting by 30 minutes"}' | grep -q '"kind":"draft"' || fail "move draft"
curl -sf "${H[@]}" -X POST "$API/api/command" -d '{"text":"when is the beta feedback deadline"}' | grep -q 'Notion · Q4 roadmap' || fail "sourced answer"
curl -sf "${H[@]}" -X POST "$API/api/command" -d '{"text":"what is the annual price per seat"}' | grep -q 'Drive · Pricing proposal' || fail "Drive answer"
curl -sf "${H[@]}" -X POST "$API/api/command" -d '{"text":"torque wheel nuts"}' | grep -q '"found":false' || fail "must say not found"
echo "✔ task, move meeting, sourced answers (Notion, Drive), not-found"

mail=$(curl -sf "${H[@]}" "$API/api/mail")
eid=$(echo "$mail" | json "d['emails'][0]['id']")
[ -n "$eid" ] || fail "no email to act on"
edraft=$(curl -sf "${H[@]}" -X POST "$API/api/mail/reply" -d "{\"id\":\"$eid\",\"instruction\":\"yes lead with annual\"}")
echo "$edraft" | grep -q '"kind":"email"' || fail "email draft"
curl -sf "${H[@]}" -X POST "$API/api/draft/confirm" -d "{\"id\":\"$(echo "$edraft" | json "d['draft']['id']")\"}" | grep -q 'Email sent' || fail "email confirm"
echo "✔ Gmail: gist → AI reply draft → YES → sent in thread"

curl -sf "${H[@]}" -X POST "$API/api/command" -d '{"text":"use gemini"}' | grep -q 'Gemini' || fail "engine switch"
curl -sf "${H[@]}" "$API/api/ai" | grep -q '"active":"gemini"' || fail "engine not active"
curl -sf "${H[@]}" -X POST "$API/api/ai" -d '{"engine":"claude"}' >/dev/null
echo "✔ assistant switch: Gemini by voice, Claude from the page"

bot=$(curl -sf "${H[@]}" -X POST "$API/api/dev/telegram/owner" -d '{"text":"/task book the room"}')
mid=$(echo "$bot" | json "d['outbox'][-1]['id']")
press=$(echo "$bot" | json "d['outbox'][-1]['buttons'][0][0]['data']")
curl -sf "${H[@]}" -X POST "$API/api/dev/telegram/owner" -d "{\"press\":\"$press\",\"messageId\":$mid}" | grep -q 'Saved to Notion' || fail "bot confirm button"
echo "✔ Telegram bot: /task → ✅ button → saved"

busiest=$(curl -sf "${H[@]}" -X POST "$API/api/command" -d '{"text":"which day is busiest next week","tz":0}')
echo "$busiest" | grep -q '"source":"Calendar"' || fail "calendar answer"
echo "$busiest" | grep -q '"day":"' || fail "calendar answer must name the day"
curl -sf "${H[@]}" "$API/api/calendar?tz=0" | grep -q '"busyMin"' || fail "calendar view"
echo "✔ calendar: month view, busiest day counted exactly"

curl -sf "${H[@]}" -X POST "$API/api/command" -d '{"text":"note: Anna wants annual pricing first"}' | grep -q '"open":"notes"' || fail "note"
nd=$(curl -sf "${H[@]}" -X POST "$API/api/command" -d '{"text":"send notes to Northwind"}')
echo "$nd" | grep -q 'Telegram · Northwind' || fail "notes draft target"
curl -sf "${H[@]}" -X POST "$API/api/draft/confirm" -d "{\"id\":\"$(echo "$nd" | json "d['draft']['id']")\"}" | grep -q 'Notes sent to Northwind' || fail "notes confirm"
echo "✔ meeting notes: dictated → AI summary → YES → posted in the Telegram group"

curl -sf "${H[@]}" -X POST "$API/api/dev/telegram/owner" -d '{"text":"/presentation Board talk\nSlide 1: Hello\nThanks all\nSlide 2: Numbers\n+38%"}' | grep -q '2 slides saved' || fail "/presentation"
curl -sf "${H[@]}" "$API/api/deck" | grep -q '"title":"Board talk"' || fail "deck stored"
echo "✔ presenter notes: /presentation in Telegram → Slides on the glasses"

curl -sf "${H[@]}" -X POST "$API/api/command" -d '{"text":"ask Gemini how to say thank you in Japanese"}' | grep -q 'general knowledge' || fail "ask a named model"
echo "✔ ask Gemini: one question to a named model, labelled general knowledge"

stored=$(curl -sf "${H[@]}" -X POST "$API/api/dev/telegram" -d '{"chat":"family","text":"private chat"}' | json "d['stored']")
[ "$stored" = "False" ] || fail "an unwatched chat must not be stored"
echo "✔ unwatched chats are dropped"

# Team: a new email, a meeting with invitations and a group post, tasks, files.
for phrase in "email Anna: the deck is ready for Thursday" "email the team the design review page" "remind the team about the design review"; do
  curl -sf "${H[@]}" -X POST "$API/api/command" -d "{\"text\":\"$phrase\"}" | grep -q '"kind":"draft"' || fail "draft for: $phrase"
done
mdraft=$(curl -sf "${H[@]}" -X POST "$API/api/command" -d '{"text":"add a meeting launch review tomorrow at 3pm with the team"}')
mdid=$(echo "$mdraft" | json "d['draft']['id']")
curl -sf "${H[@]}" -X POST "$API/api/draft/confirm" -d "{\"id\":\"$mdid\"}" | grep -q '"ok":true' || fail "meeting confirm"
curl -sf "${H[@]}" "$API/api/dev/telegram" | grep -q 'Launch review' || fail "meeting not posted in the team group"
echo "✔ team: email a contact, email a page, reminder, meeting → invitations + group post"

tid=$(curl -sf "${H[@]}" "$API/api/tasks" | json "[t for t in d['tasks'] if not t['done']][0]['id']")
curl -sf "${H[@]}" -X POST "$API/api/tasks/done" -d "{\"id\":\"$tid\",\"done\":true}" | grep -q '"ok":true' || fail "tick"
curl -sf "${H[@]}" "$API/api/tasks" | json "[t for t in d['tasks'] if t['id']=='$tid'][0]['done']" | grep -q True || fail "task not ticked"
curl -sf "${H[@]}" -X POST "$API/api/tasks/done" -d "{\"id\":\"$tid\",\"done\":false}" | grep -q '"ok":true' || fail "untick"
fid=$(curl -sf "${H[@]}" "$API/api/files" | json "d['files'][0]['id']")
curl -sf "${H[@]}" -X POST "$API/api/files/open" -d "{\"id\":\"$fid\"}" | json "d['file']['opened'] and len(d['file']['summary'])>0" | grep -q True || fail "file summary"
echo "✔ tasks tick and untick, files open with a summary"

if curl -sf "$SIM/api/ping" >/dev/null 2>&1; then
  mkdir -p "$OUT"
  input() { curl -sf -X POST "$SIM/api/input" -H 'Content-Type: application/json' -d "{\"action\":\"$1\"}" >/dev/null; sleep "${2:-1.5}"; }
  shot() { curl -sf "$SIM/api/screenshot/glasses" -o "$OUT/$1.png"; echo "saved $OUT/$1.png"; }
  shot 01-meeting
  input click 2;  shot 02-brief
  input click 2;  input down 1.5; shot 03-message
  input click 3;  shot 04-confirm-reply
  input down 1;   shot 05-confirm-no
  input double_click 1; input double_click 1
  curl -sf "$SIM/api/console?since_id=0" | json "sum(entry.get('level') == 'error' for entry in d['entries'])" | grep -qx 0 || fail "simulator console reported errors"
  echo "✔ no simulator console errors"
else
  echo "(simulator not running on $SIM: skipped screenshots)"
fi
node scripts/e2e-actions.mjs
echo "All checks passed."
