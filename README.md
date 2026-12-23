<p align="center"><img src="docs/logo.png" width="96" height="96" alt="Glance Desk logo: a 24 × 24 pixel calendar page with a check mark"></p>

<h1 align="center">Glance Desk</h1>

<p align="center"><b>The workday on Even Realities G2 glasses.<br>Read it in a glance, answer by voice, confirm with one tap.</b></p>

<p align="center">
  <a href="https://github.com/aminebenkhaled-meca/glance_desk/actions/workflows/ci.yml"><img src="https://github.com/aminebenkhaled-meca/glance_desk/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <img src="https://img.shields.io/badge/track-04%20AI%20Assistants%20%26%20Work-17223b" alt="Track 04 · AI Assistants & Work">
  <img src="https://img.shields.io/badge/special%20prize-Best%20Telegram%20integration-c0532a" alt="Best Telegram integration">
  <img src="https://img.shields.io/badge/license-MIT-lightgrey" alt="MIT">
</p>

<p align="center">
  <img src="docs/icons/cal.png" width="36" alt="Google Calendar">&nbsp;
  <img src="docs/icons/gmail.png" width="36" alt="Gmail">&nbsp;
  <img src="docs/icons/drive.png" width="36" alt="Google Drive">&nbsp;
  <img src="docs/icons/notion.png" width="36" alt="Notion">&nbsp;
  <img src="docs/icons/tg.png" width="36" alt="Telegram">&nbsp;
  <img src="docs/icons/ai.png" width="36" alt="Claude, ChatGPT, Gemini">&nbsp;
  <img src="docs/icons/voice.png" width="36" alt="Whisper">
</p>

<p align="center">
  <a href="https://glance-desk.pages.dev/#film"><b>Watch the demo video</b></a> ·
  <a href="https://glance-desk.pages.dev/"><b>Live project on Cloudflare</b></a> &middot; <a href="https://glance-desk.pages.dev/app/"><b>Browser demo</b></a> &middot; <a href="#install-and-run"><b>Run locally</b></a> ·
  <a href="docs/DEPLOY.md"><b>Deployment guide</b></a>
</p>

<p align="center"><a href="https://glance-desk.pages.dev/#film"><img src="docs/screens/real/film-poster.png" width="960" alt="Play the Glance Desk demo"></a></p>

> **What Even AI can't do on its own.** Even AI answers questions. Glance Desk works inside the real work tools: it reads Calendar, Gmail, Drive, Notion and Telegram, drafts the reply, the meeting or the post, and writes it back only after a **YES** on the glasses.

## Contents

[Tested on real accounts](#tested-on-real-accounts) · [Connect the accounts](#connect-the-accounts) · [Integrations](#integrations) · [How it works](#how-it-works) · [Install and run](#install-and-run) · [Commands](#commands) · [Telegram](#telegram) · [Voice and AI](#voice-and-ai) · [Configuration](#configuration) · [Security and privacy](#security-and-privacy) · [Docs](#docs)

## Tested on real accounts

The original test run took place on Saturday 28 November 2026, in the Even Hub simulator, on a Google, Notion and Telegram account set up for the test. Every image below is a capture of that run. Email addresses are shortened (`m*****@gmail.com`), Telegram usernames and profile photos are blurred.

Select any screenshot to open the full image. [Browse the full-width gallery](docs/LIVE-SCREENS.md).

| When                                                                                                        | On the glasses                                                                                                                                                                                                                                                                                                                            | Result in the tool                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ----------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **15:44 · Next meeting.** Design review in 16 minutes. The phone page ranks the emails that need an answer. | <a href="docs/screens/real/g2-next-meeting.png"><img src="docs/screens/real/g2-next-meeting.png" width="960" alt="Next meeting: Design review in 16 minutes, Maryem and IceZoners, Room 2"></a>                                                                                                                                           | <a href="docs/screens/real/phone-smart-inbox.png"><img src="docs/screens/real/phone-smart-inbox.png" width="960" alt="Smart Inbox on the phone page: real Gmail emails ranked REPLY"></a>                                                                                                                                                                                                                                                                                                                                                       |
| **15:59 · Ask.** _"What is the annual price per seat?"_                                                     | <a href="docs/screens/real/g2-answer-source.png"><img src="docs/screens/real/g2-answer-source.png" width="960" alt="Answer: 96 EUR per seat per year, from Notion · Pricing proposal v3"></a>                                                                                                                                             | Found in the Notion page _Pricing proposal v3_ (test data), named on the glasses with the model. No source, no answer.                                                                                                                                                                                                                                                                                                                                                                                                                          |
| **16:01 · Email.** Maryem asks _"annual or monthly first?"_ Hold, say the gist, read the draft, **YES**.    | <a href="docs/screens/real/g2-email.png"><img src="docs/screens/real/g2-email.png" width="960" alt="Email card: REPLY, question with a deadline"></a><br><a href="docs/screens/real/g2-email-review.png"><img src="docs/screens/real/g2-email-review.png" width="960" alt="Review: the reply on three pages, then YES"></a>               | <a href="docs/screens/real/gmail-reply-sent.png"><img src="docs/screens/real/gmail-reply-sent.png" width="960" alt="Gmail: the reply in the thread, sent from Amine's account"></a><br><a href="docs/screens/real/telegram-receipts.png"><img src="docs/screens/real/telegram-receipts.png" width="960" alt="Telegram bot receipts: email sent from the glasses"></a>                                                                                                                                                                           |
| **16:06 · Tasks.** Tap the first task.                                                                      | <a href="docs/screens/real/g2-tasks-open.png"><img src="docs/screens/real/g2-tasks-open.png" width="960" alt="Tasks: 4 open"></a><br><a href="docs/screens/real/g2-tasks-ticked.png"><img src="docs/screens/real/g2-tasks-ticked.png" width="960" alt="Tasks: 3 open after the tap"></a>                                                  | <a href="docs/screens/real/notion-before.png"><img src="docs/screens/real/notion-before.png" width="960" alt="Notion Tasks database before"></a><br><a href="docs/screens/real/notion-after.png"><img src="docs/screens/real/notion-after.png" width="960" alt="Notion Tasks database after: Update the onboarding copy is Done"></a>                                                                                                                                                                                                           |
| **16:09 · A PDF.** The board report is sent to the bot.                                                     | <a href="docs/screens/real/g2-files.png"><img src="docs/screens/real/g2-files.png" width="960" alt="Files: Northwind-Q4-board-report.pdf, new"></a><br><a href="docs/screens/real/g2-file-summary.png"><img src="docs/screens/real/g2-file-summary.png" width="960" alt="The summary on the glasses"></a>                                 | <a href="docs/screens/real/telegram-pdf-summary.png"><img src="docs/screens/real/telegram-pdf-summary.png" width="960" alt="Telegram: the PDF summed up by Claude in 1.7 s"></a>                                                                                                                                                                                                                                                                                                                                                                |
| **17:03 · New meeting.** _"Add a meeting launch review tomorrow at 3pm with the team"_, **YES**.            | <a href="docs/screens/real/g2-meeting-review.png"><img src="docs/screens/real/g2-meeting-review.png" width="960" alt="Review: event, guests, team post, then YES"></a><br><a href="docs/screens/real/g2-meeting-added.png"><img src="docs/screens/real/g2-meeting-added.png" width="960" alt="Added Launch review, invitations sent"></a> | <a href="docs/screens/real/calendar-new-meeting.png"><img src="docs/screens/real/calendar-new-meeting.png" width="960" alt="Google Calendar: Launch review with two guests"></a><br><a href="docs/screens/real/gmail-invitation-received.png"><img src="docs/screens/real/gmail-invitation-received.png" width="960" alt="The invitation received by a guest"></a><br><a href="docs/screens/real/telegram-meeting-post.png"><img src="docs/screens/real/telegram-meeting-post.png" width="960" alt="Telegram WORK Group: the meeting post"></a> |
| **21:03 · Move it.** _"Move the weekly sync to 7pm"_, **YES**.                                              | <a href="docs/screens/real/g2-move.png"><img src="docs/screens/real/g2-move.png" width="960" alt="Review, then Moved to 19:00, WORK Group told"></a>                                                                                                                                                                                      | <a href="docs/screens/real/calendar-moved.png"><img src="docs/screens/real/calendar-moved.png" width="960" alt="Google Calendar: Weekly sync at 19:00"></a><br><a href="docs/screens/real/telegram-move-post.png"><img src="docs/screens/real/telegram-move-post.png" width="960" alt="Telegram: Weekly sync moved to 19:00–19:30"></a>                                                                                                                                                                                                         |
| **21:05 · Notes.** _"Amine wants annual pricing first"_, then _"send the notes to the team"_, **YES**.      | <a href="docs/screens/real/g2-notes.png"><img src="docs/screens/real/g2-notes.png" width="960" alt="Notes review, then Notes sent to WORK Group"></a>                                                                                                                                                                                     | <a href="docs/screens/real/telegram-notes.png"><img src="docs/screens/real/telegram-notes.png" width="960" alt="Telegram WORK Group: the notes summary"></a>                                                                                                                                                                                                                                                                                                                                                                                    |
| **21:13 · Present.** Speaker notes sent with `/presentation`, one line per slide.                           | <a href="docs/screens/real/g2-slides.png"><img src="docs/screens/real/g2-slides.png" width="960" alt="Slides: Q4 board update, 4 slides"></a><br><a href="docs/screens/real/g2-slides-run.png"><img src="docs/screens/real/g2-slides-run.png" width="960" alt="Presenting: one slide at a time, with a timer"></a>                        | <a href="docs/screens/real/telegram-slides.png"><img src="docs/screens/real/telegram-slides.png" width="960" alt="Telegram bot: 4 slides saved"></a>                                                                                                                                                                                                                                                                                                                                                                                            |

**Nine actions in five tools from the glasses.** Nothing was sent, moved or ticked without YES, and every answer named its source.

## Connect the accounts

About 15 minutes, once. Each step checks itself against the real service.

| Step                                    | What to do                                                                                                                                                                                                                                                              | Result                                                                                                                                                                                                                                                                                                                               |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **1 · Google** · Calendar, Gmail, Drive | `npm run setup -- google`, then approve in the browser. One consent covers the three APIs; the refresh token is saved, never printed. [Guide](docs/SETUP-GOOGLE.md)                                                                                                     | <a href="docs/screens/real/google-consent.png"><img src="docs/screens/real/google-consent.png" width="960" alt="Google consent screen for Glance Desk"></a><br><a href="docs/screens/real/google-terminal.png"><img src="docs/screens/real/google-terminal.png" width="960" alt="Terminal: Calendar, Gmail and Drive reachable"></a> |
| **2 · Notion** · pages and Tasks        | A page with a Tasks table (title + a checkbox named _Done_), an internal connection with read, update and insert, shared with the page. Then `npm run setup -- notion`. [Guide](docs/SETUP-NOTION.md)                                                                   | <a href="docs/screens/real/notion-capabilities.png"><img src="docs/screens/real/notion-capabilities.png" width="960" alt="Notion connection capabilities: read, update, insert"></a>                                                                                                                                                 |
| **3 · Telegram** · the bot              | Create the bot with @BotFather, turn Group Privacy off, add it to the team group, send `/watch` and `/team` there. `npm run tg:poll` runs locally. [Guide](docs/SETUP-TELEGRAM.md)                                                                                      | <a href="docs/screens/real/telegram-team-group.png"><img src="docs/screens/real/telegram-team-group.png" width="960" alt="Telegram WORK Group: the bot confirms the team group"></a>                                                                                                                                                 |
| **4 · AI and voice**                    | `npm run setup -- ai` (OpenRouter free models need no card) and `npm run setup -- stt` (Groq, free). [Keys](docs/SECRETS.md)                                                                                                                                            |                                                                                                                                                                                                                                                                                                                                      |
| **5 · Check and test data**             | `npm run verify` calls each service once. `npm run seed:live` adds meetings, emails and tasks marked _Glance demo_; `-- --clean` removes them. The three files of [`docs/samples/test-data`](docs/samples/test-data) go in a Drive folder set as `GOOGLE_DRIVE_FOLDER`. | <a href="docs/screens/real/verify.png"><img src="docs/screens/real/verify.png" width="960" alt="Service checks for the connected test accounts"></a><br><a href="docs/screens/real/drive-folder.png"><img src="docs/screens/real/drive-folder.png" width="960" alt="Google Drive folder with the three test files"></a>              |

Then `npm run dev:sim:linux` (API, app and simulator) and, in a second terminal, `npm run tg:poll`. Step-by-step tests for each profile: [docs/TESTING.md](docs/TESTING.md).

## Integrations

|                                                                     | App                                        | Read                                                                                         | Write (after YES)                                                                                                          | Link it                                                       |
| ------------------------------------------------------------------- | ------------------------------------------ | -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| <img src="docs/icons/cal.png" width="36" alt="Calendar icon">       | **Google Calendar**                        | Next meeting, day, week, two months; _"which day is busiest?"_, _"when am I free?"_          | Add a meeting and invite people by email; move a meeting (guests are notified, the team group is told)                     | `npm run setup -- google` · [guide](docs/SETUP-GOOGLE.md)     |
| <img src="docs/icons/gmail.png" width="36" alt="Gmail icon">        | **Gmail**                                  | Unread mail of the last 3 days, ranked by named rules, one line on what the sender wants     | Reply in the thread (AI draft or your words), archive, a new email to a contact, a Notion page to the team, team reminders | same sign-in as Calendar                                      |
| <img src="docs/icons/drive.png" width="36" alt="Google Drive icon"> | **Google Drive**                           | Documents for answers and briefs; one folder listed in **Files** with a summary per file     | — (read-only)                                                                                                              | same sign-in · `GOOGLE_DRIVE_FOLDER` = a folder id or link    |
| <img src="docs/icons/notion.png" width="36" alt="Notion icon">      | **Notion**                                 | Pages for answers and briefs; the Tasks database in **Tasks**                                | Add a task; tick and untick; a page sent by email                                                                          | `npm run setup -- notion` · [guide](docs/SETUP-NOTION.md)     |
| <img src="docs/icons/tg.png" width="36" alt="Telegram icon">        | **Telegram**                               | Watched groups, topics, channels, Business chats; voice notes as text; files sent to the bot | Replies, notes to a group, meeting posts and reminders with @mentions, a file forwarded with a message                     | `npm run setup -- telegram` · [guide](docs/SETUP-TELEGRAM.md) |
| <img src="docs/icons/ai.png" width="36" alt="Assistant icon">       | **Claude · ChatGPT · Gemini** (OpenRouter) | Briefs, gists, file summaries, answers from your notes                                       | Drafts: replies, emails, meeting posts; the model is named on each                                                         | `npm run setup -- ai` (OpenRouter free models need no card)   |
| <img src="docs/icons/voice.png" width="36" alt="Voice icon">        | **Voice** (Whisper, Groq)                  | Your phrase → text; silence is skipped                                                       | —                                                                                                                          | `npm run setup -- stt` (free key)                             |

**Your team.** _"The team"_ means your saved contacts: up to 10 people with a name, an email and a Telegram username. Set them in `CONTACTS`, with `/contacts add Anna anna@company.com @annaroy` in Telegram, or on the phone page (**Files · Tasks** tab). Pick the Telegram group to post in with `/team`.

**Seven roles.** The phone page sets what comes first; every role keeps every feature.

| Role                       | What comes first                      | Apps it leans on                  | Try                                                     |
| -------------------------- | ------------------------------------- | --------------------------------- | ------------------------------------------------------- |
| **Manager**                | the next meeting, team follow-ups     | Calendar, Gmail, Notion, Telegram | `prepare my next meeting`                               |
| **Student & researcher**   | documents, deadlines, revision tasks  | Drive, Notion, Calendar           | `when is the beta feedback deadline`                    |
| **Engineer & technician**  | requirements in documents, follow-ups | Drive, Notion, Telegram           | `find file Partner programme, requirements checklist`   |
| **Sales & consultant**     | customer emails, prices, quotations   | Gmail, Drive, Notion              | `what is the annual price per seat`                     |
| **Developer & freelancer** | specifications, implementation tasks  | Drive, Notion, Telegram           | `find file Onboarding spec, what is the sign-up target` |
| **Administration**         | messages to process, free time        | Calendar, Gmail, Drive            | `when am I free tomorrow`                               |
| **Custom**                 | your own order and shortcuts          | all                               | `daily brief`                                           |

| Phone page                                                                                                                                                        | Website                                                                                                                                             |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| <a href="docs/screens/real/phone-page.png"><img src="docs/screens/real/phone-page.png" width="540" alt="Phone page: role, apps and their counts, priorities"></a> | <a href="docs/screens/real/website.png"><img src="docs/screens/real/website.png" width="960" alt="Website: Your work. Your world. One glance."></a> |

## How it works

Every box names the file that does it. More in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

![Architecture: G2 glasses, phone app, Cloudflare Worker, work apps, AI and Telegram](docs/diagrams/architecture.png)

![System: glasses, phone app, Cloudflare Worker, and the apps it calls](docs/diagrams/system.svg)

![Voice to action: rules decide what a phrase means, a model only writes words](docs/diagrams/voice.svg)

![Outbound action review, confirmation and receipt](docs/diagrams/write.svg)

![Every answer says where it came from: provenance and fallback to rules](docs/diagrams/ai.svg)

![Telegram in and out: only watched chats are kept, the bot uses the same drafts](docs/diagrams/telegram.svg)

## Install and run

Requirements: Node.js 22 and Git. On Ubuntu the simulator also needs `libwebkit2gtk-4.1-0`.

```bash
git clone https://github.com/aminebenkhaled-meca/glance_desk.git
cd glance_desk
npm ci
npm run demo              # demo data, nothing leaves the computer → http://localhost:5173/?tour=1
npm run demo:sim:linux    # the same in the Even Hub simulator (macOS/Windows: npm run demo:sim)
```

With real accounts, see [Connect the accounts](#connect-the-accounts). On G2 glasses: build `glance-desk-demo.ehpk` locally with `npm run pack:demo`, upload it as a build on [hub.evenrealities.com](https://hub.evenrealities.com), then Even Realities app → Even Hub → developer mode → Private builds → install. For live data on glasses, deploy the API ([docs/DEPLOY.md](docs/DEPLOY.md)) and use `npm run pack`.

In the simulator: **Click** = tap, **Up/Down** = swipe, **Double click** = back, **Long Press** = hold to speak, **Menu** = the glasses menu.

## Commands

### Voice

| Say                                                                                 | Result                                                                              |
| ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| _which day is busiest next week? · which days are free? · when am I free tomorrow?_ | Counted from Google Calendar; tap opens the day                                     |
| _what's on Thursday? · what's next?_                                                | The day's agenda · the next meeting                                                 |
| _move my next meeting by 30 minutes · move the design review to 3pm_                | New time on screen → YES moves it and tells attendees                               |
| _note: Tom owns pricing · note: todo Anna sends the deck_                           | A line in the meeting's notes                                                       |
| _send notes to Northwind · share my notes_                                          | Summary with next steps → YES posts it in Telegram                                  |
| _add task order the badges_                                                         | YES → a row in the Notion Tasks database                                            |
| _tick send the pricing mockups · untick book the room_                              | Ticks or unticks the Notion task at once (tap again to undo)                        |
| _email Anna: the deck is ready for Thursday_                                        | The assistant writes the email → YES sends it from Gmail                            |
| _email the team the design review page_                                             | The Notion page (or Drive doc), summed up, to every contact                         |
| _add a meeting launch review tomorrow at 3pm with the team_                         | YES → Calendar event, invitations by email, a post in the team group with @mentions |
| _remind the team about the design review_                                           | YES → a Telegram post with @mentions and an email to each                           |
| _open files · show my tasks · open calendar_                                        | Opens that screen                                                                   |
| On a file: _to the team, tag Anna: please check the numbers_                        | YES → the file forwarded in the team group with your message                        |
| _when is the launch? · what is the annual price per seat?_                          | Answer from Notion or Drive, with the source                                        |
| 📎 a file sent to the bot (PDF, Word, PowerPoint, text)                             | A summary in Telegram; the file in **Files** on the glasses                         |
| _ask Gemini … · ask ChatGPT …_                                                      | One model, once, labelled general knowledge                                         |
| _use Gemini · switch to Claude_                                                     | Changes the assistant (no confirm: private and reversible)                          |
| On an email: _yes, lead with annual · archive_                                      | Your reply in the thread, or archive → YES / NO                                     |
| On a message: _yes, 3pm works_                                                      | Reply to that message → YES / NO                                                    |

### Gestures

| Gesture        | Home cards                                                                        | Confirmation    | Elsewhere      |
| -------------- | --------------------------------------------------------------------------------- | --------------- | -------------- |
| **Tap**        | Open (brief, calendar, draft)                                                     | Choose YES / NO | Next, continue |
| **Swipe**      | Next card                                                                         | Switch YES / NO | Next item      |
| **Hold**       | Speak                                                                             | —               | Speak          |
| **Double-tap** | Close the app (root card)                                                         | Cancel          | Back           |
| **Menu**       | Brief · Calendar · Mail · Chats · Files · Tasks · Notes · Slides · Digest · Close |                 |                |

### Gestures

| Gesture        | Home cards                                                                        | Confirmation    | Elsewhere      |
| -------------- | --------------------------------------------------------------------------------- | --------------- | -------------- |
| **Tap**        | Open (brief, calendar, draft)                                                     | Choose YES / NO | Next, continue |
| **Swipe**      | Next card                                                                         | Switch YES / NO | Next item      |
| **Hold**       | Speak                                                                             | —               | Speak          |
| **Double-tap** | Close the app (root card)                                                         | Cancel          | Back           |
| **Menu**       | Brief · Calendar · Mail · Chats · Files · Tasks · Notes · Slides · Digest · Close |                 |                |

## Telegram

The bot is both an inbox for the glasses and an assistant on the phone. `/team` sent inside a group makes it the team group: new meetings, moves, reminders, notes and shared files go there after YES.

| Command                                              | What it does                                                                                                       |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `/start CODE`                                        | Links the bot to you with the code shown on the phone page                                                         |
| `/chats` · `/watch N` · `/unwatch N`                 | Pick which chats reach the glasses (or `/watch` inside a group)                                                    |
| `/next` · `/brief`                                   | Your next meeting · a 3-line brief                                                                                 |
| `/mail`                                              | The emails worth acting on, with ✍️ Reply / 🗄 Archive buttons                                                      |
| `/calendar free days next week`                      | Busiest or free day, counted                                                                                       |
| `/ask when is the launch?` · `/task …`               | Answer from your notes · a Notion task with ✅ / ✖                                                                 |
| `/notes`                                             | Your meeting notes, one 📤 button per destination                                                                  |
| `/presentation` + `Slide 1: …` lines                 | Speaker notes for the glasses (`Diapo 1`, `# Title`, `---`, or a .txt / .md file with the caption `/presentation`) |
| 📎 Any file (PDF, Word, PowerPoint, text, CSV, HTML) | A summary in the chat; the file joins **Files** on the glasses                                                     |
| `/files`                                             | Every file sent (and your Drive folder), ● new / ○ opened; one button per file shows its summary                   |
| `/tasks`                                             | Notion tasks with a ☐ / ☑ button each; the message is edited in place                                              |
| `/contacts` · `/contacts add Anna anna@co.com @anna` | Your team: email and Telegram username per person, a remove button each                                            |
| `/team`                                              | Picks the group where meeting posts, reminders and forwarded files go                                              |
| `/slides` · `/digest` · `/ai`                        | What is loaded · digest of watched chats · pick the assistant                                                      |
| `/forget`                                            | Deletes every stored message                                                                                       |
| A voice note to the bot                              | A spoken command                                                                                                   |

- **Groups, forum topics, channels and Business chats.** Replies go to the right message and topic. Channels are read-only.
- **Voice notes** in watched chats are transcribed, so they can be read on the glasses.
- **Every write has buttons**: ✅ Send / ✖ Cancel; the message is edited in place with the result.
- **Receipts**: a YES on the glasses posts what was sent, saved or moved in your bot chat.
- **Opt-in by chat**: new chats start ignored; unwatching deletes their messages. Webhook checked with Telegram's secret token; each update processed once.

- **Groups, forum topics, channels and Business chats.** Replies go to the right message and topic. Channels are read-only.
- **Voice notes** in watched chats are transcribed for the glasses.
- **Every write has buttons**: ✅ Send / ✖ Cancel; the message is edited in place with the result.
- **Receipts**: a YES on the glasses posts what was sent, saved or moved in the bot chat.
- **Opt-in by chat**: new chats start ignored; unwatching deletes their messages.

Every case, step by step: [docs/TELEGRAM.md](docs/TELEGRAM.md).

## Voice and AI

Two models help, each on a short leash. Neither can send or change anything: that always takes your tap.

**Voice.** Hold on the glasses → the G2 microphone streams 16 kHz PCM → the Worker wraps it in WAV → Groq `whisper-large-v3-turbo` → text → a rule-based parser decides (question, note, task, move, reply, engine switch). In a browser, the page records the computer's microphone the same way. Audio is not stored.

**The assistant.** Claude, ChatGPT, Gemini (through OpenRouter), any OpenRouter model, or OpenRouter's free models. Switch with _"use Gemini"_, a button or `/ai`.

- **Provenance on every answer**: the line names the engine, the model and the time: `Claude · claude-haiku-4-5 · 0.8s`.
- **Fallback that says why**: if the model fails (bad key, no credit, free quota used, timeout), the built-in rules answer and the line says `rules · Claude: HTTP 401`. The glasses never stay blank.
- **Computed, not generated**: busiest day, free days and free slots are counted from the calendar.
- **Sourced**: work questions are answered from Notion, Drive and the calendar with the source, or "Not in your notes".
- **Named email triage**: ordered rules, first match wins, shown on the card.

| Rule                     | Card    | Order |
| ------------------------ | ------- | ----- |
| question with a deadline | REPLY   | 1     |
| direct question          | REPLY   | 2     |
| document to sign or pay  | ACT     | 3     |
| for your information     | READ    | 4     |
| automated sender         | ARCHIVE | 5     |

## Run it for free

Every part has a free option.

| Part                     | Free option                                                       | Limit                                                      |
| ------------------------ | ----------------------------------------------------------------- | ---------------------------------------------------------- |
| AI                       | `AI_FREE=1` + an OpenRouter key: model `openrouter/free`, no card | about 50 requests a day; then the rules answer, and say so |
| AI, offline              | No AI key at all: the rules write briefs, gists and drafts        | none; plainer wording, labelled `rules · no AI key`        |
| Voice                    | Groq Whisper free tier, no card                                   | about 2,000 requests a day                                 |
| Backend                  | Cloudflare Workers free plan + KV                                 | 100,000 requests a day                                     |
| Telegram, Google, Notion | Free APIs                                                         | personal use                                               |
| Website and demo         | GitHub Pages                                                      | —                                                          |

`npm run setup -- ai` → **Free** sets it up; `npm run verify` shows how many free requests are left today. Claude, ChatGPT and Gemini through OpenRouter are turned off in free mode, so nothing can cost money. Add your own Anthropic or OpenAI key later if you want them.

## Configuration

Locally, everything goes in `apps/api/.dev.vars` (git-ignored; [`.dev.vars.example`](apps/api/.dev.vars.example) explains each line) and the app's two values in `apps/glasses/.env.local`. Online, private values go in with `npx wrangler secret put`, the rest in `wrangler.toml`.

| Value                                                                | What it is                                 | How to get it                                                                                                     | Private? |
| -------------------------------------------------------------------- | ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- | -------- |
| `MOCK`                                                               | `1` demo data, `0` live                    | —                                                                                                                 | No       |
| `APP_TOKEN`                                                          | Private Worker access token                | `npm run setup -- tokens`. Locally it is added for you; on a phone or a deployed Worker, paste it in My workspace | Low      |
| `VITE_API_URL`                                                       | Where the app finds the API                | Empty locally; the Worker URL when you pack for G2                                                                | No       |
| `OPENROUTER_API_KEY` · `AI_FREE`                                     | OpenRouter; `AI_FREE=1` = free models only | openrouter.ai → Keys (no card)                                                                                    | Yes      |
| `ANTHROPIC_API_KEY` · `OPENAI_API_KEY`                               | Claude · ChatGPT directly (paid)           | console.anthropic.com · platform.openai.com                                                                       | Yes      |
| `AI_DEFAULT` · `*_MODEL`                                             | Default assistant · model overrides        | Optional                                                                                                          | No       |
| `STT_API_KEY` (+ `STT_BASE_URL`, `STT_MODEL`, `STT_LANGUAGE`)        | Speech-to-text                             | console.groq.com → API Keys (free)                                                                                | Yes      |
| `TG_BOT_TOKEN` · `TG_WEBHOOK_SECRET` · `TG_OWNER_ID`                 | Telegram bot · webhook secret · owner      | @BotFather → `/newbot` · `openssl rand -hex 24` · optional                                                        | Yes      |
| `GOOGLE_CLIENT_ID` · `GOOGLE_CLIENT_SECRET` · `GOOGLE_REFRESH_TOKEN` | Calendar, Gmail, Drive                     | [docs/SETUP-GOOGLE.md](docs/SETUP-GOOGLE.md)                                                                      | Yes      |
| `GOOGLE_DRIVE_FOLDER`                                                | Drive folder listed in **Files**           | The folder link or the id at its end                                                                              | No       |
| `CONTACTS`                                                           | Your team: `Name <email> @telegram; …`     | Or `/contacts` in Telegram, or the phone page                                                                     | Low      |
| `NOTION_TOKEN` · `NOTION_TASKS_DB`                                   | Notion connection · Tasks database id      | [docs/SETUP-NOTION.md](docs/SETUP-NOTION.md)                                                                      | Yes · No |

`npm run doctor` lists what is set (never the values); `npm run verify` calls each service once. If a key leaks: [docs/SECRETS.md](docs/SECRETS.md).

## Deploy

| What           | Where              | How                                                                                          |
| -------------- | ------------------ | -------------------------------------------------------------------------------------------- |
| API            | Cloudflare Workers | `npx wrangler login`, KV namespace, `wrangler secret put` each secret, `npx wrangler deploy` |
| Telegram       | → the Worker       | `npm run tg:webhook -- https://<worker>.workers.dev`                                         |
| Check          | from your computer | `npm run verify -- --url https://<worker>.workers.dev --watch`                               |
| Glasses app    | Even Hub           | `VITE_API_URL` = the Worker, same URL in `app.json` whitelist, `npm run pack`, upload        |
| Website + demo | GitHub Pages       | Settings → Pages → Source: GitHub Actions; publishes on every push to `main`                 |

Every command and the checklist: [docs/DEPLOY.md](docs/DEPLOY.md).

## Project structure

```
apps/
  glasses/                 Even Hub app (Vite + TypeScript), phone WebView
    src/core/controller.ts   state machine: gesture → screen → layout
    src/core/screens.ts      every G2 screen
    src/core/calendar.ts     month, week and two-month views
    src/display/             renderer, G2 limits, canvas drawing, 24 × 24 icons and logo
    src/companion/           phone page: lens mirror, gesture pad, tabs, guided tour
    src/platform/            SDK events, browser microphone
  api/                     Cloudflare Worker
    src/index.ts             routes
    src/desk.ts              brief, digest, ask, notes, drafts, confirm
    src/domain/              command parser, calendar arithmetic, triage, slides parser
    src/ai/                  engines, prompts, provenance and fallback, rules
    src/providers/           Google Calendar, Gmail, Drive, Notion, demo data
    src/telegram/            inbox (privacy rules), bot, Bot API client
    src/stt/whisper.ts       speech-to-text
packages/shared/           API types
site/                      the website (GitHub Pages root; the demo is under /app/)
scripts/                   setup, verify, doctor, Telegram helper, Google sign-in, e2e, icon, site
docs/                      architecture (+ diagrams/), deploy, secrets, setup guides, demo script, screenshots
```

## Development

| Command                                  | What it does                                              |
| ---------------------------------------- | --------------------------------------------------------- |
| `npm run check`                          | Format, lint, type check, tests and build (same as CI)    |
| `npm test`                               | Unit and HTTP tests, both workspaces                      |
| `npm run e2e`                            | The whole loop against a running demo API                 |
| `npm run verify`                         | One real call per service with your keys                  |
| `npm run doctor`                         | Mode and keys, without printing secrets                   |
| `npm run tg:poll` · `npm run tg:webhook` | Telegram updates locally · set the production webhook     |
| `npm run pack` · `npm run pack:demo`     | Package the app for Even Hub · the standalone demo        |
| `npm run icon`                           | Regenerate the logo in every size from one 12 × 12 design |
| `python3 scripts/diagrams.py`            | Redraw the architecture sketches in `docs/diagrams/`      |
| `npm run secrets:scan`                   | Fails if a key is tracked by git or sits in the built app |

The controller is a pure state machine with injected dependencies, so tests drive every screen without glasses, and every layout is checked against the G2 limits with worst-case text.

## Troubleshooting

| Symptom                                           | Fix                                                                                                                                  |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `ECONNREFUSED 127.0.0.1:8787`                     | The API is not running or failed to start: look at the `api` lines in the terminal.                                                  |
| Voice does nothing                                | Demo: each hold replays the next phrase. Live: `STT_API_KEY` set, microphone allowed in the browser; in the simulator, type instead. |
| `rules · OpenRouter: HTTP 429`                    | Free quota used for today (resets 00:00 UTC). The rules keep answering.                                                              |
| `rules · Claude: HTTP 401` or `402`               | Key refused or no credit: `npm run setup -- ai` (or pick Free).                                                                      |
| Gmail or Drive: `insufficient permission`         | Enable the APIs in Google Cloud, then `npm run setup -- google` again.                                                               |
| Telegram `ECONNRESET`, nothing arrives            | Your network blocks Telegram: use a VPN, or deploy and set the webhook. Then `npm run verify -- --watch`.                            |
| Group messages do not appear                      | `/watch` in the group, Group Privacy off, message sent from another account.                                                         |
| Simulator closes with a GLib / antialiasing error | Use the `:linux` scripts.                                                                                                            |
| Anything else                                     | `npm run verify`                                                                                                                     |

## Security and privacy

- **Review before sending.** Every reply, archive, shared note, new task and calendar move waits for YES; NO, double-tap or the timer cancels. Drafts are single-use.
- **You choose the chats.** Everything else is dropped on arrival; only the paired owner can change what is watched or press the bot's buttons.
- **Notes stay private until shared**, 12 h at most. Messages expire after 24 h. `/forget` clears stored Telegram inbox messages.
- **Gmail changes only after YES**; nothing is deleted. Drive is read-only.
- **Untrusted text stays data.** Chat, email, calendar and note text is fenced in the prompts; a hostile message can at worst produce a bad draft that you read and refuse.
- **Keys stay in the Worker.** The app holds only the app token; `npm run secrets:scan` checks the repository and the built app.
- Details: [PRIVACY.md](PRIVACY.md) · [SECURITY.md](SECURITY.md).

## Limits

- A bot reads personal Telegram DMs only through Telegram Business (Premium); groups work for everyone.
- Channels feed the digest only if the bot is an admin there.
- Google sign-in needs a browser once.
- Notion search mostly matches page titles.
- The free AI tier is about 50 requests a day; one owner per deployment today.

## Credits

Project development and maintenance: **Amine Ben Khaled** ([GitHub](https://github.com/aminebenkhaled-meca)).

Built with the official Even Hub SDK, CLI and simulator. A few low-level helpers (render queue, canvas drawing, Worker plumbing, PCM → WAV speech client, CI setup) were adapted from the author's own earlier G2 code. The product, screens, integrations, AI, tests and docs were written for this project.

Libraries: `@evenrealities/even_hub_sdk` (MIT) · `@evenrealities/evenhub-cli` and `evenhub-simulator` (dev tools) · Vite (MIT) · Wrangler and workerd (Apache-2.0 / MIT) · TypeScript (Apache-2.0) · ESLint, Prettier, `tsx`, `concurrently` (MIT). The Worker has no runtime dependencies.

## Feature requests

1. **Telegram** · a consented, read-only "watch these chats" scope for bots on personal chats, without Business.
2. **Telegram** · a read-only follower role for channels, so a bot needs no admin rights.
3. **Google** · Calendar and Gmail scopes in the OAuth device flow, so glasses can be paired from the phone.
4. **Notion** · full-text search over page content in the public API.
5. **Even Hub** · text measurement for text containers, and an official YES/NO confirm component.

## Docs

| Doc                                                                                                                             | What is in it                                            |
| ------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| [ARCHITECTURE.md](docs/ARCHITECTURE.md)                                                                                         | Code map, design choices, failure behaviour              |
| [TESTING.md](docs/TESTING.md)                                                                                                   | Every step in the simulator, demo data and real accounts |
| [TELEGRAM.md](docs/TELEGRAM.md)                                                                                                 | Every Telegram case, step by step                        |
| [SCREENS.md](docs/SCREENS.md)                                                                                                   | Every glasses screen on demo data                        |
| [SETUP-GOOGLE.md](docs/SETUP-GOOGLE.md) · [SETUP-NOTION.md](docs/SETUP-NOTION.md) · [SETUP-TELEGRAM.md](docs/SETUP-TELEGRAM.md) | Linking each service                                     |
| [DEPLOY.md](docs/DEPLOY.md) · [SECRETS.md](docs/SECRETS.md)                                                                     | Cloudflare deploy, keys and what to do if one leaks      |
| [USER_GUIDE.md](docs/USER_GUIDE.md) · [DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md)                                                     | Using the phone page · the demo scenario                 |

## License

MIT
