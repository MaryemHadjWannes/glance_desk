# Every screen (demo data)

| 1 · Read                                                                | 2 · Say it                                                                    | 3 · Tap YES                                                                                |
| ----------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| <img src="screens/g2-meeting.png" alt="Next meeting card">              | <img src="screens/g2-listening.png" alt="Listening">                          | <img src="screens/g2-confirm-email.png" alt="Confirm an email reply">                      |
| One card per screen: the next meeting, a calendar, an email, a message. | Hold and speak. A short phrase is enough; the card you are on is the context. | What will be sent is on the screen before the tap. A final YES submits the reviewed draft. |

## Read: one thing per screen

| Next meeting                                                                                                 | Brief                                                                                                              |
| ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| <img src="screens/g2-meeting.png" alt="Next meeting">                                                        | <img src="screens/g2-brief.png" alt="Brief">                                                                       |
| Minutes to go on a ring. The icons count the emails, chats and notes waiting, and name the assistant in use. | Tap: three lines from Calendar, Notion, Drive, Gmail and Telegram, with the sources and the model that wrote them. |
| **Month and agenda**                                                                                         | **Week load**                                                                                                      |
| <img src="screens/g2-calendar-day.png" alt="Month and agenda">                                               | <img src="screens/g2-calendar-week.png" alt="Week load">                                                           |
| Today filled, one mark per meeting, the selected day's agenda beside it. Swipe moves the day.                | Time in meetings per day: the busiest day filled, free days marked. Tap again for two months side by side.         |
| **Ask your calendar**                                                                                        | **Free time**                                                                                                      |
| <img src="screens/g2-answer-busiest.png" alt="Busiest day">                                                  | <img src="screens/g2-answer-free.png" alt="Free time">                                                             |
| _"Which day is busiest next week?"_ Counted from the events, not guessed by a model. Tap opens that day.     | _"When am I free tomorrow?"_ Free slots of 30 minutes or more, from now on.                                        |
| **Gmail**                                                                                                    | **Telegram**                                                                                                       |
| <img src="screens/g2-email.png" alt="An email with its triage rule">                                         | <img src="screens/g2-voice-note.png" alt="A voice note, transcribed">                                              |
| One email per glance: what the sender wants, and the rule that sorted it (REPLY · question with a deadline). | Only the chats you picked. Voice notes arrive as text.                                                             |
| **Slides**                                                                                                   | **Presenting**                                                                                                     |
| <img src="screens/g2-slides.png" alt="Slides">                                                               | <img src="screens/g2-present.png" alt="Presenter notes">                                                           |
| Speaker notes sent to the bot with `/presentation`.                                                          | One slide at a time, a timer, a progress bar. Tap for the next page.                                               |

## Write: say it, check it, tap

| Reply to an email                                                                                             | Meeting notes                                                                                  |
| ------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| <img src="screens/g2-confirm-email.png" alt="Email reply to confirm">                                         | <img src="screens/g2-notes.png" alt="Meeting notes">                                           |
| Tap for an AI reply, or hold and say the gist. YES sends it in the Gmail thread; a receipt lands in Telegram. | Hold: _"note: Anna wants annual pricing first"_. Notes attach to the meeting and stay private. |
| **Share the notes**                                                                                           | **Posted in Telegram**                                                                         |
| <img src="screens/g2-confirm-notes.png" alt="Notes summary to confirm">                                       | <img src="screens/sim/telegram-result.png" alt="Simulator demo illustration">                  |
| The assistant writes a summary with next steps. YES posts it.                                                 | In your bot chat, or in a team group: _"send notes to Northwind"_.                             |
| **Answer with its source**                                                                                    | **General knowledge, labelled**                                                                |
| <img src="screens/g2-answer-day-open.png" alt="Calendar answer opened">                                       | <img src="screens/g2-answer-general.png" alt="General answer, labelled">                       |
| Calendar answers open the day in one tap.                                                                     | _"Ask Gemini …"_: one model, once. Marked _general knowledge · not from your notes_.           |

## Files, tasks and the team

| Files                                                                                | A file                                                                                       |
| ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| <img src="screens/g2-files.png" alt="Files from Telegram and Drive">                 | <img src="screens/g2-file.png" alt="A file summary">                                         |
| Every file sent to the bot and your Drive folder. ● new, ○ opened. Swipe, tap.       | Its summary and the model that wrote it. Hold: _"to the team, tag Anna: …"_ forwards it.     |
| **Tasks**                                                                            | **Add a meeting**                                                                            |
| <img src="screens/g2-tasks-ticked.png" alt="Notion tasks, one ticked">               | <img src="screens/g2-confirm-meeting.png" alt="A new meeting to confirm">                    |
| Notion tasks. Tap ticks, tap again unticks.                                          | _"Add a meeting launch review tomorrow at 3pm with the team"_: invitations and a group post. |
| **Phone page**                                                                       | **The team group**                                                                           |
| <img src="screens/sim/workspace-requirements.png" alt="Simulator demo illustration"> | <img src="screens/sim/telegram-result.png" alt="Simulator demo illustration">                |
| Click a file to open it on the glasses; tick tasks; edit your contacts.              | Meeting posts, moves and reminders mention each person.                                      |
