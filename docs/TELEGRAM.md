# Telegram: every case, step by step

Set up once: the bot paired (`/start CODE`), added to a test group with Group Privacy off, `/watch` sent in that group, and a second Telegram account to write from. In the demo, the **Telegram** and **Bot** tabs of the phone page play the same cases without a bot.

| #   | You do                                                                        | In Telegram                                                               | On the glasses                                          |
| --- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------- |
| 1   | Someone writes in the watched group                                           | —                                                                         | **Chats**: the message, who sent it, how long ago       |
| 2   | Tap on it, then **YES**                                                       | Your reply, quoting their message (right topic)                           | AI draft on screen → _Sent_; a receipt in your bot chat |
| 3   | Hold on it and say _"yes, 3pm works"_, then **YES**                           | Your words, as a reply to that message                                    | _I heard …_ → YES / NO → _Sent_                         |
| 4   | Someone sends a voice note in the group                                       | —                                                                         | The voice note as text                                  |
| 5   | Someone writes in a chat you did not watch                                    | —                                                                         | Nothing: dropped on arrival                             |
| 6   | A post in a channel where the bot is admin                                    | —                                                                         | Read-only card; feeds the digest                        |
| 7   | Dictate notes, then _"send notes to Northwind"_ → **YES**                     | Summary with next steps, posted in the group                              | Done screen; a receipt in your bot chat                 |
| 8   | `/presentation` with `Slide 1: …` lines (or a .md file + caption)             | The slide list, saved                                                     | Menu → **Slides**: one slide, a timer; tap = next       |
| 9   | Send the bot a file: PDF, Word, PowerPoint, text                              | 3 to 5 lines: what it is, key numbers, what it asks                       | Menu → **Files**: ● new; tap shows the summary          |
| 9b  | On that file, hold: _"to the team, tag Anna: check the numbers"_ → **YES**    | The file in the team group, _@annaroy check the numbers_                  | _Sent_; a receipt in your bot chat                      |
| 9c  | `/files` → a file button                                                      | Its summary; marked opened                                                | ○ in **Files**                                          |
| 9d  | `/tasks` → ☐ a task                                                           | ☑, the message is edited; Notion ticked                                   | **Tasks** shows ☑                                       |
| 9e  | Hold: _"add a meeting launch review tomorrow at 3pm with the team"_ → **YES** | _📅 Launch review · Tomorrow 15:00 @annaroy @tombecker_ in the team group | Calendar event; invitations by email                    |
| 9f  | Hold: _"move the design review to 4pm"_ → **YES**                             | _📅 Design review moved to 16:00_ in the team group                       | Calendar moved; guests notified                         |
| 9g  | Hold: _"remind the team about the design review"_ → **YES**                   | A reminder with @mentions                                                 | An email to each contact too                            |
| 10  | `/mail` → ✍️ Reply → ✅ Send                                                  | The AI reply, then _Sent_ (the message is edited)                         | The email leaves the list                               |
| 11  | `/calendar which day is busiest next week`                                    | The day, meetings and hours, counted                                      | —                                                       |
| 12  | Type _"add task order the badges"_ → ✅                                       | The draft, then done (the message is edited); a Notion row                | —                                                       |
| 13  | `/ai` → **Gemini**                                                            | Gemini marked as the assistant                                            | The next answers say _Gemini_                           |
| 14  | Send the bot a voice note: _"what's next?"_                                   | Your next meeting                                                         | —                                                       |
| 15  | `/next` · `/brief` · `/digest` · `/notes` · `/slides`                         | The answer, with buttons where something can be written                   | —                                                       |
| 16  | `/forget`                                                                     | A confirmation                                                            | Chats empty                                             |
| 17  | A stranger writes to the bot                                                  | Nothing                                                                   | Nothing                                                 |

<table>
  <tr>
    <td width="33%"><img src="screens/sim/telegram-result.png" alt="Simulator demo illustration"></td>
    <td width="33%"><img src="screens/sim/telegram-review.png" alt="Simulator demo illustration"></td>
    <td width="33%"><img src="screens/sim/final-confirmation.png" alt="Simulator demo illustration"></td>
  </tr>
</table>
