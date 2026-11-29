# Demo video (max 3:00)

Judging: usefulness 30 % · read and write 25 % · technical execution 20 % · UX 15 % · business and safety 10 %. Judges often watch muted, once, at speed: **captions on, one idea per shot, cut every wait.**

## The story in one sentence

_"A working day with the phone in the bag: I glance at the next meeting, ask for a price, answer an email, share my notes, forward a PDF, book a meeting with the team and tick a task, all from my glasses, and nothing leaves without my YES."_

It is the [working-day scenario](../README.md#a-working-day-with-glance-desk) of the README and the website: record the same steps, in the same order.

## Two ways to record

| Option                        | How                                                                                                                                                                                                | Best for                                 |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| **A · Demo data (safest)**    | `npm run demo:sim:linux`, or open <http://localhost:5173/?tour=1>. Record at 1280 × 800.                                                                                                           | A clean, repeatable take                 |
| **B · Your accounts (proof)** | `npm run seed:live` once (meetings, emails, Notion pages and tasks in your accounts), then `npm run dev:sim:linux` + `npm run tg:poll`, Telegram open next to the simulator, Gmail in another tab. | 3–4 shots that prove the writes are real |

Best result: the full flow on **A**, then cut in **B** shots where something leaves: the email in Gmail's _Sent_, the meeting in Google Calendar with its guests, the post in the Telegram group, the task ticked in Notion. Say "demo data" once over the A shots.

## Shot list (2:50)

| Time      | Shot                                                                                                                                                            | Proves            |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| 0:00–0:12 | Hands full, walking to a meeting. Caption: _"Between two meetings, the phone is the wrong tool."_                                                               | Usefulness        |
| 0:12–0:22 | Title, then the phone page: pick **Manager** on the role cards; the app tiles show today's numbers.                                                             | Pitch, UX         |
| 0:22–0:35 | Glasses: next meeting in 14 min. **Tap**: the brief from Calendar, Notion, Drive, Gmail, Telegram, with the model named.                                        | Read, AI          |
| 0:35–0:48 | **Hold**: _"What is the annual price per seat?"_ → 96 EUR, _from: Drive · Pricing proposal v3_.                                                                 | AI with sources   |
| 0:48–1:08 | **Mail** → Anna's email, _REPLY · question with a deadline_. **Hold**: _"annual first, with 20% off"_ → review → **YES**. **B:** the reply in Gmail _Sent_.     | Write             |
| 1:08–1:28 | **Notes**: _"note: Anna wants annual pricing first"_, _"Tom owns the pricing page"_. _"send notes to the team"_ → **YES**. **B:** the summary in the group.     | Write, Telegram   |
| 1:28–1:50 | Phone: send the PDF to the bot → the summary in Telegram. Glasses: **Files** → tap → summary. **Hold**: _"to the team, tag Anna: check the numbers"_ → **YES**. | Best Telegram, AI |
| 1:50–2:10 | **Hold**: _"Add a meeting launch review tomorrow at 3pm with the team"_ → **YES**. **B:** the event with guests in Calendar, the post with @mentions.           | Write in 3 apps   |
| 2:10–2:20 | **Tasks** → tap → ☑. **B:** ticked in Notion.                                                                                                                   | Write             |
| 2:20–2:30 | Switch role to **Sales** on the phone page: other shortcuts, same features.                                                                                     | Business          |
| 2:30–2:42 | **Slides** → tap: speaker notes, a timer.                                                                                                                       | UX                |
| 2:42–2:50 | Architecture picture. Three rules: you pick the chats, nothing leaves without YES, every answer names its source. End on the website and repository URLs.       | Technical, safety |

## Recording tips

- 1280 × 800 window, browser zoom 110 %, hide bookmarks and notifications. Dark room light is fine: the lens is black.
- Restart `npm run demo` before each take: the scripted phrases start again from the first one.
- Speak the phrase while you press `V`, so the voice-over matches the lens.
- Cut every wait longer than one second. Add a caption to every shot (what you did, what changed).
- Keep the cursor still on the lens; move it only to press a button.
- End on the website URL and the repository URL.

## Scripted phrases (no microphone)

In demo mode without a speech-to-text key, **V** (hold to speak) replays phrases in order (the voice chip says _Voice · scripted_). With `STT_API_KEY` set, the browser microphone is used (_Voice · Whisper_); a silent hold still falls back to the next phrase.

- on a card or in the calendar: "Which day is busiest next week" → "When am I free tomorrow" → "Note: Anna wants annual pricing shown first" → "Send notes to Northwind" → "Add task order the badges" → "Move my next meeting by 30 minutes" → "What is the annual price per seat" → "Ask Gemini how to say thank you in Japanese" → "Use Gemini" → "What is the torque for the wheel nuts" (not found) → "Use Claude"
- on the Notes screen: "Todo: Tom updates the mockups by Friday" → "Legal copy is approved" → "Next review on Monday"
- on a message: "Yes, 3pm works for me" → "Let me check and I'll come back to you"
- on an email: "Yes, lead with annual. Tom can update the mockups" → "Archive" → "I will send it tomorrow morning"

Any phrase can also be typed in the _Say something_ box. The step-by-step order is in the README, [Test it in the simulator](../README.md#test-it-in-the-simulator).

## Live recording checklist

- [ ] `npm run verify`: no ✘ (AI, Whisper, Telegram, Google Calendar/Gmail/Drive, Notion with a checkbox column)
- [ ] `CONTACTS` set with 2–3 people whose inbox you can check
- [ ] `npm run seed:live`: meetings, emails, Notion pages and tasks added (remove after with `npm run seed:live -- --clean`)
- [ ] The 3 files of `docs/samples/test-data` in your Drive folder, `GOOGLE_DRIVE_FOLDER` set
- [ ] Bot in the team group: `/watch`, then `/team` there; Group Privacy off
- [ ] `npm run verify -- --watch`: a message from a second account reaches the app
- [ ] Speaker notes sent with `/presentation` (see docs/SETUP-TELEGRAM.md)
- [ ] `npm run check` green, `npm run secrets:scan` clean
