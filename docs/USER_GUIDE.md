# Using Glance Desk 2.0

The demo speaks English and uses a fictional Northwind workspace. The phone, simulated glasses and Telegram bot share this workspace in a running session. The public demo uses scripted voice and an offline assistant. The release includes a [60-second film](../site/media/glance-desk-demo.mp4).

## Start a session

From the repository root, run `npm ci`, `npm run pack:demo`, then `npm run site -- serve`. Open http://localhost:8099/ and choose a profile. An exported copy of the assembled site can also be served with `python -m http.server 8099 --bind 127.0.0.1` from its extracted folder. Open the guided tour or try the gestures yourself. For the official simulator on Windows or macOS use `npm run demo:sim`. On Linux see the simulator system dependency and commands in the README.

Open **Set up workspace** on the companion. The three-step setup selects the role, starting space and priorities, then reviews editable quick commands before saving. **Advanced tools** reveals technical controls hidden in simple view. The browser retains preferences for this device. All six spaces and the Telegram view remain accessible. Use the gesture pad, a typed command or the matching profile shortcut.

## Everyday workflows

| Space                    | A useful first action                                                                                                                                                                |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Today                    | Open the next meeting and tap for its brief. Ask “when am I free tomorrow?” or “move my next meeting by 30 minutes”. Read the time, invitees, conflicts and group before confirming. |
| Smart Inbox              | Open an email, read its triage rule, then draft a reply. Read the entire message and destination. The Telegram view also shows the watched groups and bot.                           |
| Smart Workspace          | Search for “Onboarding”. Open the specification. Ask “what is the sign-up target”, select a revision task or prepare speaker notes. Existing URLs keep the source's access rules.    |
| Action Center            | Open recent actions. Reopen a pending draft to review it on the lens. Completed or uncertain actions have a receipt. The paired bot offers the same history with `/actions`.         |
| AI Assistant             | Pick Claude, ChatGPT, Gemini or an OpenRouter engine where configured. Inspect the source and engine on the answer. Ask “what is the annual price per seat” against the demo notes.  |
| Meetings & Presentations | Record private notes during a meeting. Draft a summary for a watched group. Use Slides for presenter notes and the timer.                                                            |

Try “find latest file Onboarding spec, share to the team and create a follow-up task for Friday”. Review both the Telegram destination and the Notion title. Friday is included in the title. An existing Drive link, an attached Telegram file and a summary-only message are labelled differently. To send a link by Gmail, open the file and enter “email the link to Anna: please review”. Drive upload and permission management are outside this edition.

Open a document in Smart Workspace and choose **Requirements checklist** to locate explicit English markers such as “must”, “required” and “deadline”. You can also say “extract the technical requirements from this document and prepare a checklist” while the file is open. Swipe between excerpts. The source names the Drive file or the saved Telegram summary.

Open **Browse or search Google Drive** for server-side filters and subfolders. **Next page** continues the Drive response. Use **Share** to choose an existing link, a summary or a downloadable original. Review the destination and all content on the lens. For source-backed document questions, use the file view. Prefix a question with `analyse:` to try optional AI passage selection. French commands include `lister les exigences`. See the [Smart Workspace release notes](audit/SMART_WORKSPACE.md).

## Daily brief, search and follow-ups

Open **Today** for three ranked items, their sources and reasons, upcoming meetings, open tasks and new documents. Select **Consult** to expand a source. In profile settings you can prioritize an information type or list important contacts. **Focus mode in Today** keeps the top priorities and one suggested follow-up. **Ignore** hides a suggestion locally for the selected profile; use the reset control to restore ignored items. **Show on glasses** or `daily brief` opens a paginated version of the selected profile's priorities.

For **Prepare action**, read the linked commitment, the Notion destination and its date status. Only an explicit ISO date is recognized for now. If Notion has no configured **Due**, **Deadline** or **Échéance** date field, the review says so before approval. A similar existing task is checked by title. After an uncertain delivery, consult the source and Action Center. Suggested follow-ups create tasks only after confirmation.

**Search your workspace** groups the results by provider. The Gmail, Calendar and Telegram sections use recent authorized records. Drive uses its index. For additional Drive pages use Smart Workspace. Selecting **Consult** does not send or modify anything.

Try any of the seven profile demo links on the site with the same fictional workspace. The daily-brief link opens Today and its G2 cards; the full demo link opens the selected role's configured starting space. Try `search my workspace for onboarding` or `cherche partout onboarding` for a bounded read-only voice search. With a file open, try `share this specification with the team and create a verification task` or `analyse ce support de cours et prépare une tâche de révision`. The meeting command `retrouve les engagements de cette réunion` scopes its list to the next or current meeting in the snapshot.

## On the lens

Tap to open. Swipe to browse. Hold to speak. Double-tap goes back or cancels an open draft. In review, tap through each page until YES appears. At the final choice, swipe to NO or double-tap to cancel. The action ID is single-use across the glasses, phone and bot. After an interrupted delivery, inspect Action Center and the destination. A new retry draft may be available for a definitively rejected Telegram notification.

Live integrations require the owner's server and credentials. Use [setup and deployment](DEPLOY.md) and [privacy](../PRIVACY.md). Physical gestures, real provider delivery and wearable readability still require the [device procedure](audit/SIMULATOR_VALIDATION.md).
