# Google Workspace setup: Calendar, Gmail, Drive (10 minutes)

Google sign-in does not work inside the G2 WebView, so you sign in once in a normal browser. The result is one refresh token, held only by your server, for the three apps.

1. [Google Cloud Console](https://console.cloud.google.com) → create a project → **APIs & Services → Library** → enable **Google Calendar API**, **Gmail API** and **Google Drive API**.
2. **OAuth consent screen**: user type _External_, add yourself as a **test user**. Scopes:
   - `https://www.googleapis.com/auth/calendar.events`
   - `https://www.googleapis.com/auth/gmail.modify`
   - `https://www.googleapis.com/auth/drive.readonly`

   Test mode is enough for the hackathon. Google shows an "unverified app" warning for Gmail and Drive scopes: that is expected for your own test project.

3. **Credentials → Create credentials → OAuth client ID → Desktop app**. Copy the client id and secret into `apps/api/.dev.vars` as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
4. Run:
   ```bash
   npm run google:auth          # or: npm run setup -- google (also checks Calendar, Gmail and Drive)
   ```
   Open the printed URL, approve, and copy `GOOGLE_REFRESH_TOKEN=…` into `.dev.vars`.
5. `GOOGLE_CALENDAR_ID` defaults to `primary`. `GOOGLE_SERVICES` defaults to `calendar,gmail,drive`; remove one to turn it off (and to stop asking for its permission).

**Already signed in for Calendar only?** Enable the Gmail and Drive APIs, add the two scopes, then run the sign-in again. Until then the page lists "gmail: permission missing" and everything else keeps working.

What the app does with it:

| App      | Reads                                                                                                   | Writes (only after YES)                                                   |
| -------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Calendar | upcoming events (next 36 h, all-day and declined skipped)                                               | moves an event (attendees notified)                                       |
| Gmail    | unread inbox mail from the last 3 days, without promotions, social and forums: sender, subject, snippet | replies in the thread; archives (removes INBOX and UNREAD). Never deletes |
| Drive    | Docs and text files whose content matches a question                                                    | nothing                                                                   |

Revoke at any time: <https://myaccount.google.com/permissions>.

Production: `npx wrangler secret put GOOGLE_CLIENT_SECRET` and `GOOGLE_REFRESH_TOKEN`; `GOOGLE_CLIENT_ID` and `GOOGLE_SERVICES` go in `[vars]`.
