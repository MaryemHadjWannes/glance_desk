# Test Glance Desk in the simulator

In the simulator: **Click** = tap, **Up/Down** = swipe, **Double click** = back, **Long Press** = hold to speak, **Menu** = the glasses menu. Every screen's last line says what tap, swipe and hold do there. Voice: **Long Press** in the simulator, or **Hold · speak** on the phone page (or `V`). In demo mode, when no voice arrives (no key, a muted microphone, or a simulator that sends silence), each hold "hears" the next scripted phrase; silence is detected before anything is sent to Whisper. Real speech: open <http://localhost:5173> in Chrome and allow the microphone, or use the glasses.

## Demo data (`npm run demo:sim:linux`)

| #   | Do                                                                    | You see                                                                                                                                                                            |
| --- | --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Start                                                                 | **Next meeting**: Design review, minutes to go, icons counting mail, chats and the assistant                                                                                       |
| 2   | Click                                                                 | **Brief**: three lines for this meeting, combined from all your apps: _built from Calendar, Notion, Drive, Gmail, Telegram · by Claude_                                            |
| 3   | Double click, Down                                                    | **Calendar card**: today and the next meeting                                                                                                                                      |
| 4   | Click, Click, Click                                                   | **DAY** view (1/3) → **WEEK** (2/3: busiest day filled, free days marked) → **MONTHS** (3/3). Up/Down moves a day, a week or a month; the footer always says what tap and swipe do |
| 5   | Double click to the card, **Hold · speak**                            | _"Which day is busiest next week"_ → the day, meetings and hours. Click opens it in the calendar                                                                                   |
| 6   | Back, **Hold · speak**                                                | _"When am I free tomorrow"_ → the free slots                                                                                                                                       |
| 7   | Menu → **Mail**                                                       | Anna's email: what she wants, **REPLY · question with a deadline**                                                                                                                 |
| 8   | Click, then Click on **YES**                                          | The AI reply with its model → **Email sent**. The Bot tab shows the receipt                                                                                                        |
| 9   | On the next email, **Hold · speak**                                   | Your words become the reply: _"Yes, lead with annual…"_ → YES / NO                                                                                                                 |
| 10  | Menu → **Chats**, Click, **YES**                                      | A group message → AI draft → **Sent to Northwind · Product** (see the Telegram tab)                                                                                                |
| 11  | Click to continue, Down, Down                                         | Channel posts (read-only), then **Dana's voice note as text**                                                                                                                      |
| 12  | Phone page → Telegram tab → send a message from a demo chat           | It reaches the glasses. A message from a chat you did not pick is dropped                                                                                                          |
| 13  | Back to the meeting card, **Hold · speak**                            | _"Note: Anna wants annual pricing shown first"_ → the **Notes** screen                                                                                                             |
| 14  | **Hold · speak** twice more                                           | _"Todo: Tom updates the mockups by Friday"_, _"Legal copy is approved"_                                                                                                            |
| 15  | Double click to the card, **Hold · speak**                            | _"Send notes to Northwind"_ → summary with next steps → **YES** → posted in the group (Telegram tab)                                                                               |
| 16  | **Hold · speak**                                                      | _"Add task order the badges"_ → YES → **Notion** task                                                                                                                              |
| 17  | **Hold · speak**                                                      | _"Move my next meeting by 30 minutes"_ → new time → YES → **Calendar** moved                                                                                                       |
| 18  | **Hold · speak**                                                      | _"What is the annual price per seat"_ → answer **from Drive · Pricing proposal v3**                                                                                                |
| 19  | **Hold · speak**, then again                                          | _"Ask Gemini how to say thank you in Japanese"_ (labelled general knowledge) → _"Use Gemini"_ switches                                                                             |
| 20  | Menu → **Slides**, Click, Click                                       | The Q4 deck from `/presentation`: one slide, a timer, the next page                                                                                                                |
| 21  | Phone page → Bot tab: `/next`, `/mail`, `/ai`, or type _"add task …"_ | The real bot code: answers, ✍️ Reply / 🗄 Archive buttons, one button per engine, ✅ / ✖ on writes                                                                                  |
| 22  | Bot tab → **📎 Send Q4-board-report.pdf**                             | A summary in the bot chat; on the glasses Menu → **Files**: ● new. Click → the summary. Long Press: _"to the team, tag Anna: …"_ → YES → forwarded                                 |
| 22b | Menu → **Tasks**, Click                                               | The Notion task is ticked (☑); Click again unticks it                                                                                                                              |
| 22c | **Hold · speak**                                                      | _"Email Anna: the deck is ready for Thursday"_ → the email on screen → YES → sent from Gmail                                                                                       |
| 22d | **Hold · speak**                                                      | _"Add a meeting launch review tomorrow at 3pm with the team"_ → YES → event, invitations, a post in the team group                                                                 |
| 22e | **Hold · speak**                                                      | _"Remind the team about the design review"_ → YES → Telegram post and emails                                                                                                       |
| 23  | Double click until the meeting card, then double click                | **Close Glance Desk?** Tap stays. A second double click closes the app (in the simulator, start it again with the same command)                                                    |

The same phrases can be typed in **Say something** on the phone page.

## Your own accounts (`npm run dev:sim:linux` + `npm run tg:poll`)

**1 · Add test data to your accounts** (one command, removable):

```bash
npm run seed:live              # asks first, then adds the data below
npm run seed:live -- --clean   # removes everything it added
```

| App                | Added by `seed:live` (marked "Glance demo")                                                                                                           |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Google Calendar    | 9 meetings over the next 5 working days: a design review in ~15 min, an investor call, a busy day, a free day. No invitation is sent.                 |
| Gmail              | 5 unread emails from your first 3 contacts: a pricing question, an investor request, a checklist, a quotation follow-up, a report.                    |
| Notion             | A page "Glance Desk · test data" with 5 sub-pages (design review notes, Q4 roadmap, pricing, onboarding spec, investor prep) and 5 tasks, one ticked. |
| Drive (by hand)    | Drop the 3 files of [`docs/samples/test-data`](samples/test-data) into a folder, set `GOOGLE_DRIVE_FOLDER` to its link.                               |
| Telegram (by hand) | Post the messages the script prints in your watched group, and send [`Northwind-Q4-board-report.pdf`](samples) to the bot.                            |

Save 3 real contacts first (`CONTACTS` or `/contacts add …`), so emails and invitations reach people you can check with. The example commands then use your first contact's name instead of "Anna".

**2 · Try each profile.** Phone page → **My workspace** → pick the profile; its commands appear as buttons. Every meeting, email, file and task has a link (**Calendar ↗**, **Gmail ↗**, **Drive ↗**, **Notion ↗**) to check the result in the real app.

| Profile                | Try                                                                                        | Live result                                                           | Check in                  |
| ---------------------- | ------------------------------------------------------------------------------------------ | --------------------------------------------------------------------- | ------------------------- |
| Manager                | `prepare my next meeting` → `move my next meeting by 30 minutes` → YES                     | Brief of the design review; the meeting moves, the team group is told | Calendar, Telegram        |
| Student & researcher   | `when is the beta feedback deadline`                                                       | "30 November", from the Q4 roadmap page                               | Notion                    |
| Engineer & technician  | `find file Partner programme, requirements checklist`                                      | The 4 "must" lines of the PDF                                         | Drive                     |
| Sales & consultant     | `what is the annual price per seat` → `email <contact>: follow up on annual pricing` → YES | "96 EUR per seat per year"; the email is sent                         | Gmail (Sent)              |
| Developer & freelancer | `find file Onboarding spec, what is the sign-up target`                                    | "80% of new users finish sign-up"                                     | Drive                     |
| Administration         | `when am I free tomorrow` · `open mail`                                                    | Free slots between the seeded meetings; the emails to act on          | Calendar, Gmail           |
| Custom                 | `daily brief` · `open tasks` → tap                                                         | All sources in one brief; a Notion task ticked                        | Notion                    |
| Everyone               | `add a meeting launch review tomorrow at 3pm with the team` → YES                          | Event with invitations, a post with @mentions                         | Calendar, email, Telegram |

`npm run verify -- --watch` confirms each link before you record.
