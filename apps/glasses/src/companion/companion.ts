// Companion page shown in the Even Realities app on the phone, and the demo console in a browser:
// a live mirror of the glasses with a gesture pad, the assistant switch (Claude · ChatGPT · Gemini ·
// OpenRouter), a calendar, Gmail, Telegram setup, the bot chat, meeting notes and presenter
// notes, an activity log, and a guided tour.
import type {
  ActionRecord,
  AiEngineId,
  AiStatus,
  CalendarResponse,
  ChatMessage,
  Contact,
  Deck,
  Email,
  FileItem,
  FileShare,
  DriveQuery,
  DrivePage,
  ContextOptions,
  ContextItem,
  ContextProfile,
  DailyBrief,
  HomeResponse,
  KnownChat,
  MeetingNotes,
  TaskItem,
  TelegramStatus,
} from '@glance/shared'
import type { SimOutbox } from '../api/client'
import { addDays, dayOf, duration, hhmm, monthOf, nextMonth, weekSummary } from '../core/calendar'
import type { LogKind } from '../core/controller'
import { ago, clock } from '../core/format'
import { drawSpec } from '../display/draw'
import { iconMask, type IconName } from '../display/icons'
import { CANVAS, imageKey, type Layout } from '../display/layout'
import { preferences, profiles, roleGuide, spaces, type Space, roleApps } from './profiles'
import { config, setSessionToken } from '../config'
import './companion.css'

export type LinkStatus = 'ok' | 'listening' | 'error' | 'wait'
export type Gesture = 'prev' | 'next' | 'tap' | 'hold' | 'back'
export type Tab = 'today' | 'mail' | 'tg' | 'bot' | 'work' | 'notes' | 'log'

export type CompanionHandlers = {
  /** Same path as a spoken command. */
  onReview: (id: string) => void
  onCommand: (text: string) => void
  onGesture: (g: Gesture) => void
  /** Contextual-menu entry on the glasses (Calendar, Notes, Slides…). */
  onMenu: (id: number) => void
  onEngine: (id: AiEngineId) => void
  /** A day clicked in the page calendar: show it on the glasses too. */
  onDay: (date: string) => void
  /** The page calendar moved outside the loaded range. */
  onMonth: (month: string) => void
  onAddNote: (text: string) => void
  onSaveDeck: (title: string, text: string) => void
  onTour: () => void
  onPair: () => void
  onWatch: (chatId: number, watched: boolean) => void
  /** Demo mode: inject a Telegram message from a person in one of the demo chats. */
  onSimulate: (body: { chat: string; from: string; text: string }) => void
  /** Demo mode: the owner writes to the bot, or presses one of its inline buttons. */
  onBot: (body: { text: string } | { press: string; messageId: number } | { file: 'report' }) => void
  /** A file clicked in the page: its summary opens on the glasses (and marks it opened). */
  onFileAction: (id: string, text: string) => void
  onDriveSearch: (query: DriveQuery) => Promise<DrivePage>
  onContext: (options: ContextOptions) => Promise<DailyBrief>
  onContextSearch: (
    query: string,
  ) => Promise<{ results: ContextItem[]; unavailable: DailyBrief['unavailable']; driveMore: boolean }>
  onPrepareContext: (id: string) => Promise<void>
  onShareFile: (share: FileShare) => Promise<void>
  onFile: (id: string) => void
  /** A task checkbox clicked: ticked or unticked in Notion. */
  onTask: (id: string, done: boolean) => void
  onContacts: (contacts: Contact[]) => void
}

/** Menu ids on the glasses (mirrors core/screens MenuAction). */
const APP_NAMES = {
  cal: 'Google Calendar',
  gmail: 'Gmail',
  drive: 'Google Drive',
  notion: 'Notion',
  tg: 'Telegram',
}
const APP_ICONS = { cal: 'calendar', gmail: 'mail', drive: 'doc', notion: 'notes', tg: 'send' } as const

/** A small "open in the real app" link; only https links are shown. */
const link = (url: string | undefined, app: string) =>
  url && /^https:\/\//i.test(url)
    ? `<a class="open-link" href="${esc(url)}" target="_blank" rel="noopener noreferrer" title="Open in ${app}">${app} ↗</a>`
    : ''

const MENU = { Calendar: 8, Notes: 9, Slides: 10, Mail: 7, Chats: 2, Files: 4, Tasks: 5, Today: 11 } as const

const QUICK_COMMANDS = [
  'which day is busiest next week',
  'when am I free tomorrow',
  'note: Anna wants annual pricing first',
  'send notes to Northwind',
  'ask Gemini how to say thank you in Japanese',
  'add task order the badges',
  'email Anna: the deck is ready for Thursday',
  'add a meeting launch review tomorrow at 3pm with the team',
]
/** Team actions: each one becomes a draft on the glasses, sent only after YES. */
const TEAM_COMMANDS = [
  'Email Anna: the deck is ready for Thursday',
  'Email the team the design review page',
  'Add a meeting launch review tomorrow at 3pm with the team',
  'Move the design review to 4pm',
  'Remind the team about the design review',
  'Tick send the pricing mockups',
]
const CALENDAR_QUESTIONS = [
  'Which day is busiest next week?',
  'Which days are free next week?',
  'When am I free tomorrow?',
  "What's on Thursday?",
]
const BOT_COMMANDS = ['/next', '/brief', '/mail', '/files', '/tasks', '/contacts', '/team', '/ai']
const SIM_MESSAGES = [
  {
    label: 'Anna · lunch tomorrow?',
    body: { chat: 'work', from: 'Anna Roy', text: 'Lunch tomorrow? I can do 12:30.' },
  },
  {
    label: 'Tom · build is red',
    body: {
      chat: 'work',
      from: 'Tom Becker',
      text: 'The build is red again, can you look before the review?',
    },
  },
  {
    label: 'Job post',
    body: {
      chat: 'jobs',
      from: '',
      text: 'Hiring: product engineer (React + Python), Roubaix, remote-friendly.',
    },
  },
  { label: 'Family (not watched)', body: { chat: 'family', from: 'Anna Roy', text: 'Dinner at 7?' } },
]
const DECK_EXAMPLE = `Q4 launch review
Slide 1: Welcome
Thank the team. Three numbers today.
Slide 2: Results
Sign-ups +38%. Churn down to 2.1%.`
const MAX_LOG_ENTRIES = 16
/** Glasses text brightness (0–4) → opacity in the mirror. */
const BRIGHTNESS_OPACITY = [0.3, 0.45, 0.62, 0.82, 1]
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

const ENGINE_NOTE: Record<AiEngineId, string> = {
  claude: 'Anthropic',
  chatgpt: 'OpenAI',
  gemini: 'Google, via OpenRouter',
  openrouter: 'any model',
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

/** A 24×24 icon from the glasses set, coloured by CSS (currentColor). */
export const ico = (name: IconName, cls = '') =>
  `<i class="ico ${cls}" style="--ico:url(${iconMask(name)})" aria-hidden="true"></i>`

const TEMPLATE = () => `
<div class="desk">
  <header class="masthead">
    <div class="brand">
      <span class="brand-mark">${ico('logo')}</span>
      <div>
        <h1>Glance Desk</h1>
        <p>Your work. Your world. One glance.</p>
      </div>
    </div>
    <div class="status">
      <button type="button" class="tour-btn" data-ref="setupBtn">Set up workspace</button>
      <button type="button" class="tour-btn" data-ref="tourBtn">▶ Guided tour</button>
      <span data-ref="mode" class="tag">—</span>
      <span data-ref="link" class="tag tag-wait"><i></i><b>Connecting</b></span>
    </div>
  </header>

  <section class="workspace-overview" aria-label="Personal workspace">
    <div class="workspace-heading"><div><span class="eyebrow">Your workspace</span><h2 data-ref="roleTitle">Manager</h2><p data-ref="roleGoal"></p></div><button type="button" class="chip" data-ref="viewMode" aria-pressed="false">Advanced tools</button></div>
    <div class="roles" role="radiogroup" aria-label="Your role" data-ref="roles">${Object.entries(profiles)
      .map(
        ([
          id,
          p,
        ]) => `<button type="button" class="role-card" role="radio" aria-checked="false" data-role="${id}">
          <b>${esc(p.label)}</b><small>${esc(roleGuide(id).goal)}</small>
          <span class="role-apps">${(roleApps[id] ?? []).map(a => `<i class="app-${a}" title="${APP_NAMES[a]}">${ico(APP_ICONS[a], 'ico-xs')}</i>`).join('')}</span>
        </button>`,
      )
      .join('')}</div>
    <div class="workspace-stats" data-ref="workspaceStats" aria-live="polite"><p class="note">Loading priorities…</p></div>
    <div class="workspace-shortcuts" data-ref="roleShortcuts"></div>
  </section>

  <section class="apps-card" aria-label="Connected apps">
    <div class="apps-head"><span class="eyebrow">Your apps · what Glance Desk does with each</span><small class="muted" data-ref="appsNote"></small></div>
    <nav class="services" data-ref="services"></nav>
  </section>
  <details class="apps-card profile-settings" data-ref="workspaceSettings">
    <summary>Personalize: start screen, priorities, shortcuts</summary>
    <p class="note" data-ref="setupHint">Choose your role and review your preferences.</p>
    <p class="note">Connected apps are optional. Demo mode needs no account. Live mode uses the configured Worker and its authorized services.</p>
    <form data-ref="profileForm">
      <div class="setup-stage" data-setup-stage="0"><label>Profile <select data-ref="profileSelect">${Object.entries(
        profiles,
      )
        .map(([id, p]) => `<option value="${id}">${esc(p.label)}</option>`)
        .join('')}</select></label>
      </div><div class="setup-stage" data-setup-stage="1"><label>Start in <select data-ref="spaceSelect">${Object.entries(
        spaces,
      )
        .map(([id, name]) => `<option value="${id}">${esc(name)}</option>`)
        .join('')}</select></label>
      <label>Prioritize <select data-ref="contextPrefer"><option value="">Profile defaults</option><option value="meeting">Meetings</option><option value="reply">Replies</option><option value="task">Tasks</option><option value="document">Documents</option><option value="commitment">Follow-ups</option></select></label>
      <label>Important contacts <input data-ref="contextImportant" maxlength="240" placeholder="Names or email addresses, comma-separated"></label>
      <label><input type="checkbox" data-ref="contextFocus"> Focus mode in Today</label>
      </div><div class="setup-stage" data-setup-stage="2"><label>Quick commands, one per line <textarea data-ref="profileCommands" rows="3" maxlength="1928"></textarea></label>
      </div><div class="setup-controls"><button type="button" class="chip" data-ref="setupBack">Back</button><button type="button" class="chip" data-ref="setupNext">Continue</button><button class="chip" data-ref="setupSave">Save preferences</button><output aria-live="polite" data-ref="profileSaved"></output></div>
    </form>
    ${config.localDemo ? '' : `<form data-ref="sessionForm"><label>Worker access token <input type="password" data-ref="sessionToken" autocomplete="off" /></label><button class="chip">Connect</button><button type="button" class="chip" data-ref="signOut">Disconnect</button></form>`}
  </details>

  <section class="engine advanced-tools" aria-label="Assistant">
    <div class="engine-head"><span class="eyebrow">${ico('ai', 'ico-sm')} Assistant</span><small data-ref="engineNote" class="muted"></small></div>
    <div class="engine-seg" data-ref="engines" role="radiogroup"></div>
  </section>

  <main class="columns">
    <section class="lens-col">
      <div class="tour" data-ref="tour" hidden>
        <div class="tour-top"><span class="eyebrow" data-ref="tourStep">Step 1</span>
          <span class="tour-ctl"><button type="button" data-tour="prev" aria-label="Previous step">‹</button><button type="button" data-tour="play" data-ref="tourPlay">Pause</button><button type="button" data-tour="next" aria-label="Next step">›</button><button type="button" data-tour="stop" aria-label="Close the tour">✕</button></span></div>
        <p data-ref="tourText"></p>
        <div class="tour-bar"><i data-ref="tourBar"></i></div>
      </div>
      <div class="lens">
        <div class="lens-bar"><span>On your glasses</span><span class="muted">576 × 288 · black is see-through</span></div>
        <div class="lens-screen" data-ref="previewWrap"><div class="preview" data-ref="preview"></div></div>
      </div>
      <div class="pad" aria-label="Glasses gestures">
        <button type="button" data-g="prev" title="Swipe back (←)">‹ Swipe</button>
        <button type="button" data-g="tap" class="pad-main" title="Tap (Enter)">Tap</button>
        <button type="button" data-g="hold" data-ref="hold" title="Hold to speak (V)">${ico('mic', 'ico-sm')} Hold · speak</button>
        <button type="button" data-g="next" title="Swipe forward (→)">Swipe ›</button>
        <button type="button" data-g="back" title="Double-tap (Esc)">Double-tap</button>
      </div>
      <div class="menu-row" aria-label="Glasses menu">
        <span class="muted">Menu</span>
        <button type="button" data-menu="${MENU.Today}">${ico('calendar', 'ico-sm')} Today</button>
        <button type="button" data-menu="${MENU.Calendar}">${ico('calendar', 'ico-sm')} Calendar</button>
        <button type="button" data-menu="${MENU.Mail}">${ico('mail', 'ico-sm')} Mail</button>
        <button type="button" data-menu="${MENU.Chats}">${ico('chat', 'ico-sm')} Chats</button>
        <button type="button" data-menu="${MENU.Files}">${ico('doc', 'ico-sm')} Files</button>
        <button type="button" data-menu="${MENU.Tasks}">${ico('check', 'ico-sm')} Tasks</button>
        <button type="button" data-menu="${MENU.Notes}">${ico('notes', 'ico-sm')} Notes</button>
        <button type="button" data-menu="${MENU.Slides}">${ico('slides', 'ico-sm')} Slides</button>
      </div>
      <form class="say" data-ref="form">
        <input data-ref="input" placeholder="Say something… e.g. “which day is busiest next week?”" autocomplete="off" aria-label="Command" />
        <button type="submit">Say</button>
      </form>
      <div class="chips" data-ref="profileChips"></div>
      <details class="advanced-tools"><summary>More commands</summary><div class="chips">
        ${QUICK_COMMANDS.map(q => `<button type="button" class="chip" data-command="${esc(q)}">${esc(q)}</button>`).join('')}
      </div>
      </details>
      <p class="problems" data-ref="problems"></p>
    </section>

    <section class="panel">
      <div class="tabs" role="tablist">
        <button type="button" role="tab" data-tab="today" class="on">${ico('calendar', 'ico-sm')} Today</button>
        <button type="button" role="tab" data-tab="mail">${ico('mail', 'ico-sm')} Smart Inbox <span data-ref="mailCount" class="count"></span></button>
        <button type="button" role="tab" data-tab="tg">${ico('chat', 'ico-sm')} Telegram <span data-ref="tgCount" class="count"></span></button>
        <button type="button" role="tab" data-tab="bot">${ico('send', 'ico-sm')} AI Assistant</button>
        <button type="button" role="tab" data-tab="work">${ico('doc', 'ico-sm')} Smart Workspace <span data-ref="filesCount" class="count"></span></button>
        <button type="button" role="tab" data-tab="notes">${ico('notes', 'ico-sm')} Meetings &amp; Presentations <span data-ref="notesCount" class="count"></span></button>
        <button type="button" role="tab" data-tab="log">${ico('clock', 'ico-sm')} Action Center</button>
      </div>

      <div class="tab" data-pane="today">
        <section class="block context-today">
          <div class="block-head"><h3>Daily brief</h3><button class="chip" type="button" data-menu="${MENU.Today}">Show on glasses</button></div>
          <p class="note" data-ref="contextStatus" role="status">Loading workspace…</p>
          <div data-ref="contextResults"></div>
          <p class="note" data-ref="contextAction" aria-live="polite"></p>
        </section>
        <section class="block context-search">
          <h3>Search your workspace</h3>
          <form data-ref="contextSearch"><label>Search <input type="search" name="q" minlength="2" maxlength="160" required></label><button class="chip">Search</button></form>
          <p class="note" data-ref="contextSearchStatus" role="status"></p>
          <div data-ref="contextMatches"></div>
        </section>
        <div class="cal-head">
          <button type="button" class="nav" data-cal="-1" aria-label="Previous month">‹</button>
          <h3 data-ref="calTitle">Calendar</h3>
          <button type="button" class="nav" data-cal="1" aria-label="Next month">›</button>
          <button type="button" class="chip" data-cal="today">Today</button>
        </div>
        <div class="cal" data-ref="cal"></div>
        <div class="day-head"><h3 data-ref="dayTitle"></h3><small data-ref="daySum" class="muted"></small></div>
        <ol class="agenda" data-ref="agenda"><li class="empty">Loading your calendar…</li></ol>
        <p class="week-sum" data-ref="weekSum"></p>
        <h3>Ask your calendar</h3>
        <div class="chips">${CALENDAR_QUESTIONS.map(q => `<button type="button" class="chip" data-command="${esc(q)}">${esc(q)}</button>`).join('')}</div>
        <p class="note">Counted exactly from your calendar (working hours 9–18), not guessed by a model. Click a day to show it on the glasses.</p>
      </div>

      <div class="tab" data-pane="mail" hidden>
        <ul class="mail" data-ref="mail"><li class="empty">Nothing to act on.</li></ul>
        <p class="note">Unread mail from the last 3 days, ranked by named rules: questions with a deadline, direct questions, documents to sign or pay, then the rest; automated senders last. The rule is printed on each card. Gmail changes only after a YES.</p>
      </div>

      <div class="tab" data-pane="tg" hidden>
        <div class="tg-head"><span data-ref="tgPill" class="tag tag-wait"><i></i><b>Checking</b></span>
          <button type="button" class="chip" data-ref="tgPair">Get pairing code</button><code data-ref="tgCode"></code></div>
        <p class="note">Only the chats you pick are read. Everything else is dropped on arrival.</p>
        <ul class="chats" data-ref="chats"></ul>
        <h3>Unread on your glasses</h3>
        <ul class="unread" data-ref="unread"><li class="empty">Nothing unread.</li></ul>
        <div class="sim" data-ref="tgSim" hidden>
          <h3>Simulate an incoming message <small class="muted">demo, no bot needed</small></h3>
          <div class="chips">${SIM_MESSAGES.map((c, i) => `<button type="button" class="chip" data-sim="${i}">${esc(c.label)}</button>`).join('')}</div>
          <h3>Sent from your glasses</h3>
          <ul class="sent" data-ref="sent"><li class="empty">Replies and notes you approve on the glasses appear here.</li></ul>
        </div>
      </div>

      <div class="tab" data-pane="bot" hidden>
        <div class="phone">
          <div class="phone-top"><span class="avatar">${ico('send', 'ico-sm')}</span><div><b data-ref="botName">Glance Desk bot</b><small>your private assistant chat</small></div></div>
          <ul class="bubbles" data-ref="bubbles"><li class="empty">Send /next, /mail or just type a task.</li></ul>
          <form class="phone-input" data-ref="botForm">
            <input data-ref="botInput" placeholder="Message the bot…" autocomplete="off" aria-label="Message the bot" />
            <button type="submit" aria-label="Send">➤</button>
          </form>
        </div>
        <div class="chips">${BOT_COMMANDS.map(c => `<button type="button" class="chip" data-bot="${esc(c)}">${esc(c)}</button>`).join('')}<button type="button" class="chip file" data-file="report">📎 Send Q4-board-report.pdf</button></div>
        <p class="note" data-ref="botNote">In the demo this chat runs through the real bot code. With a bot token, use Telegram itself.</p>
      </div>

      <div class="tab" data-pane="work" hidden>
        <section class="block">
          <div class="block-head"><h3>${ico('doc', 'ico-sm')} Files <small class="muted">Telegram + your Drive folder</small></h3>
            <button type="button" class="chip" data-menu="${MENU.Files}">Show on glasses</button></div>
          <details class="drive-search"><summary>Browse or search Google Drive</summary>
            <form data-ref="driveSearch"><label>Name <input name="name" type="search" maxlength="200"></label>
              <label>Indexed content <input name="content" type="search" maxlength="200"></label>
              <label>Format <select name="mime"><option value="">Any format</option><option value="application/pdf">PDF</option><option value="application/vnd.google-apps.document">Google Docs</option><option value="application/vnd.openxmlformats-officedocument.wordprocessingml.document">Word</option><option value="application/vnd.openxmlformats-officedocument.presentationml.presentation">PowerPoint</option><option value="text/plain">Plain text</option><option value="application/vnd.google-apps.spreadsheet">Google Sheets</option><option value="application/vnd.google-apps.presentation">Google Slides</option></select></label>
              <label>Modified from <input type="date" name="from"></label><label>Before <input type="date" name="to"></label>
              <button class="chip" type="submit">Search Drive</button><button class="chip" type="button" data-ref="driveRoot">Browse folders</button>
            </form>
            <div data-ref="driveFolders"></div>
            <ul class="files" data-ref="driveResults"></ul>
            <button class="chip" data-ref="driveMore" type="button" hidden>Next page</button>
            <p data-ref="driveStatus" role="status"></p>
          </details>
          <h4>Recent files</h4>
          <label>Filter recent files <input type="search" data-ref="fileSearch" placeholder="Name or summary" /></label>
          <ul class="files" data-ref="files"><li class="empty">Send a PDF, Word, PowerPoint or text file to the bot.</li></ul>
          <form data-ref="fileShare" hidden>
            <p data-ref="shareName"></p>
            <label>Delivery <select name="medium"><option value="gmail">Gmail</option><option value="telegram">Telegram</option></select></label>
            <label>Send as <select name="mode"><option value="link">Existing link</option><option value="summary">Summary</option><option value="original">Original attachment</option></select></label>
            <label>Recipient <input name="to" required maxlength="300" placeholder="Saved email contact or watched group"></label>
            <label>Comment <textarea name="comment" maxlength="2000" rows="2"></textarea></label>
            <button class="chip" type="submit">Review delivery on lens</button>
            <output data-ref="shareStatus" aria-live="polite"></output>
          </form>
          <p class="note">Open a file on the lens. Ask about it, or start a command with “analyse:” for optional AI passage selection. Use Share to review a link, summary or attachment.</p>
        </section>
        <section class="block">
          <div class="block-head"><h3>${ico('check', 'ico-sm')} Tasks <small class="muted">Notion</small></h3>
            <button type="button" class="chip" data-menu="${MENU.Tasks}">Show on glasses</button></div>
          <ul class="tasks" data-ref="tasks"><li class="empty">Loading tasks…</li></ul>
          <p class="note">Tick here, tap on the glasses, say “tick …”, or use /tasks in Telegram. Tick again to undo.</p>
        </section>
        <section class="block">
          <div class="block-head"><h3>${ico('send', 'ico-sm')} Team <small class="muted" data-ref="teamNote"></small></h3></div>
          <ul class="contacts" data-ref="contacts"><li class="empty">No contacts yet.</li></ul>
          <form class="contact-form" data-ref="contactForm">
            <input name="name" placeholder="Name" autocomplete="off" aria-label="Name" required />
            <input name="email" type="email" placeholder="email@company.com" autocomplete="off" aria-label="Email" required />
            <input name="telegram" placeholder="@telegram" autocomplete="off" aria-label="Telegram username" />
            <button type="submit">Add</button>
          </form>
          <div class="chips">${TEAM_COMMANDS.map(q => `<button type="button" class="chip" data-command="${esc(q)}">${esc(q)}</button>`).join('')}</div>
          <p class="note">“The team” means every contact here. Emails go out from your Gmail, meetings are invited from your Calendar, and the team group in Telegram is told (pick it with /team). Nothing leaves before a YES.</p>
        </section>
      </div>

      <div class="tab" data-pane="notes" hidden>
        <section class="block">
          <div class="block-head"><h3>${ico('notes', 'ico-sm')} <span data-ref="notesTitle">Meeting notes</span></h3>
            <button type="button" class="chip" data-menu="${MENU.Notes}">Show on glasses</button></div>
          <ul class="notes" data-ref="notes"><li class="empty">No notes yet. Hold on the glasses and say “note: …”.</li></ul>
          <form class="say" data-ref="noteForm">
            <input data-ref="noteInput" placeholder="Add a note… e.g. “Tom owns the pricing page”" autocomplete="off" aria-label="Add a note" />
            <button type="submit">Add</button>
          </form>
          <div class="actions">
            <button type="button" class="btn" data-command="send notes">${ico('send', 'ico-sm')} Share to my bot chat</button>
            <button type="button" class="btn ghost" data-command="send notes to Northwind">Share to Northwind · Product</button>
          </div>
          <p class="note">The assistant turns your lines into a summary with next steps. You read it on the glasses; YES posts it in Telegram.</p>
        </section>
        <section class="block">
          <div class="block-head"><h3>${ico('slides', 'ico-sm')} <span data-ref="deckTitle">Presenter notes</span></h3>
            <span><button type="button" class="chip" data-menu="${MENU.Slides}">Show on glasses</button>
            <button type="button" class="chip" data-ref="present">▶ Present</button></span></div>
          <ol class="slides" data-ref="slides"><li class="empty">No presentation yet.</li></ol>
          <details class="deck-edit">
            <summary>Paste new speaker notes</summary>
            <textarea data-ref="deckText" rows="7" placeholder="${esc(DECK_EXAMPLE)}"></textarea>
            <div class="actions"><button type="button" class="btn" data-ref="deckSave">Send to glasses</button></div>
          </details>
          <p class="note">From Telegram: send <code>/presentation</code> to the bot, then “Slide 1: …” lines, or a .txt / .md file. “Diapo 1”, “# Title” and “---” work too. On the glasses: tap = next page or slide, double-tap = back, a timer runs.</p>
        </section>
      </div>

      <div class="tab" data-pane="log" hidden>
        <h3>Actions from the last 24 hours</h3><ul class="feed" data-ref="actions"></ul>
        <h3>Session activity</h3><ul class="feed" data-ref="log"><li class="empty">Voice commands and confirmed writes appear here.</li></ul>
      </div>
    </section>
  </main>

  <footer class="colophon">Nothing is sent, saved or moved until you confirm · chat messages expire after 24 h · keys stay on your server · icons are generic on purpose</footer>
</div>`

type Bubble = { me: boolean; text: string; at: number; id?: number; buttons?: SimOutbox['buttons'] }

export class Companion {
  private readonly refs: Record<string, HTMLElement> = {}
  private previewToken = 0
  private holding = false
  /** What the owner typed to the bot (the simulator only records what the bot sent). */
  private mine: Bubble[] = []
  private botOutbox: SimOutbox[] = []
  private demo = false
  private cal?: CalendarResponse
  private shownMonth?: string
  private selected?: string
  private people: Contact[] = []
  private knownFiles: FileItem[] = []

  constructor(
    private readonly root: HTMLElement,
    private readonly handlers: CompanionHandlers,
  ) {
    root.innerHTML = TEMPLATE()
    root.querySelectorAll<HTMLElement>('[data-ref]').forEach(el => (this.refs[el.dataset.ref!] = el))

    this.setupContext()
    this.setupPreferences()
    this.setupViewMode()
    this.refs.setupBtn.addEventListener('click', () => {
      this.refs.roles.scrollIntoView({ block: 'center', behavior: 'smooth' })
      this.refs.roles.querySelector<HTMLElement>('[aria-checked="true"]')?.focus()
    })
    this.refs.fileSearch.addEventListener('input', () => this.renderFiles(this.knownFiles))
    this.workspaceForms(handlers)
    this.refs.sessionForm?.addEventListener('submit', e => {
      e.preventDefault()
      setSessionToken((this.refs.sessionToken as HTMLInputElement).value.trim())
      location.reload()
    })
    this.refs.signOut?.addEventListener('click', () => {
      setSessionToken('')
      location.reload()
    })
    const input = this.refs.input as HTMLInputElement
    this.refs.form.addEventListener('submit', e => {
      e.preventDefault()
      const text = input.value.trim()
      if (!text) return
      input.value = ''
      handlers.onCommand(text)
    })
    const botInput = this.refs.botInput as HTMLInputElement
    this.refs.botForm.addEventListener('submit', e => {
      e.preventDefault()
      const text = botInput.value.trim()
      if (text) this.sendBot(text)
      botInput.value = ''
    })
    const noteInput = this.refs.noteInput as HTMLInputElement
    this.refs.noteForm.addEventListener('submit', e => {
      e.preventDefault()
      const text = noteInput.value.trim()
      if (text) handlers.onAddNote(text)
      noteInput.value = ''
    })
    root.addEventListener('click', e => {
      const el = (e.target as HTMLElement).closest<HTMLElement>('button')
      if (!el) return
      const d = el.dataset
      if (d.review) handlers.onReview(d.review)
      else if (d.command) handlers.onCommand(d.command)
      else if (d.g) {
        const g = d.g as Gesture
        if (g === 'hold') this.setHolding(!this.holding)
        handlers.onGesture(g)
      } else if (d.menu) handlers.onMenu(Number(d.menu))
      else if (d.engine && !el.hasAttribute('disabled')) handlers.onEngine(d.engine as AiEngineId)
      else if (d.sim) handlers.onSimulate(SIM_MESSAGES[Number(d.sim)].body)
      else if (d.bot) this.sendBot(d.bot)
      else if (d.file) {
        this.mine.push({ me: true, text: '📎 Q4-board-report.pdf', at: Date.now() })
        this.renderBubbles()
        handlers.onBot({ file: 'report' })
      } else if (d.press) handlers.onBot({ press: d.press, messageId: Number(d.msg) })
      else if (d.tab) this.showTab(d.tab as Tab)
      else if (d.role) {
        const pick = this.refs.profileSelect as HTMLSelectElement
        pick.value = d.role
        pick.dispatchEvent(new Event('change'))
      } else if (d.fileAction && d.fileId) handlers.onFileAction(d.fileId, d.fileAction)
      else if (d.openFile) handlers.onFile(d.openFile)
      else if (d.task) handlers.onTask(d.task, d.done !== '1')
      else if (d.uncontact) {
        handlers.onContacts(this.people.filter((_, i) => i !== Number(d.uncontact)))
      } else if (d.chat) handlers.onWatch(Number(d.chat), d.watched !== '1')
      else if (d.day) this.pickDay(d.day)
      else if (d.cal) this.moveMonth(d.cal)
      else if (el === this.refs.tgPair) handlers.onPair()
      else if (el === this.refs.tourBtn) handlers.onTour()
      else if (el === this.refs.deckSave) {
        const text = (this.refs.deckText as HTMLTextAreaElement).value.trim()
        if (text) handlers.onSaveDeck('', text)
      } else if (el === this.refs.present) {
        handlers.onMenu(MENU.Slides)
        setTimeout(() => handlers.onGesture('tap'), 400)
      }
    })

    const contactForm = this.refs.contactForm as HTMLFormElement
    contactForm.addEventListener('submit', e => {
      e.preventDefault()
      const f = new FormData(contactForm)
      const name = String(f.get('name') ?? '').trim()
      const email = String(f.get('email') ?? '').trim()
      const tg = String(f.get('telegram') ?? '')
        .trim()
        .replace(/^@/, '')
      if (!name || !email) return
      handlers.onContacts([...this.people, { name, email, ...(tg ? { telegram: tg } : {}) }].slice(0, 10))
      contactForm.reset()
    })

    new ResizeObserver(() => this.fitPreview()).observe(this.refs.previewWrap)
    this.fitPreview()
  }

  private setupViewMode(): void {
    let advanced = false
    try {
      advanced = localStorage.getItem('glance.advanced') === 'true'
    } catch {
      // Simple view is the default.
    }
    const apply = () => {
      this.root.classList.toggle('simple-workspace', !advanced)
      this.refs.viewMode.setAttribute('aria-pressed', String(advanced))
      this.refs.viewMode.textContent = advanced ? 'Simple view' : 'Advanced tools'
    }
    this.refs.viewMode.addEventListener('click', () => {
      advanced = !advanced
      try {
        localStorage.setItem('glance.advanced', String(advanced))
      } catch {
        // The current session still works.
      }
      apply()
    })
    apply()
  }

  private renderRole(): void {
    const id = this.contextOptions.profile
    this.refs.roles
      .querySelectorAll<HTMLElement>('[data-role]')
      .forEach(b => b.setAttribute('aria-checked', String(b.dataset.role === id)))
    const guide = roleGuide(id)
    this.refs.roleTitle.textContent = profiles[id].label
    this.refs.roleGoal.textContent = guide.goal
    this.refs.roleShortcuts.innerHTML = guide.shortcuts
      .map(space => `<button type="button" class="chip" data-tab="${space}">${esc(spaces[space])}</button>`)
      .join('')
    this.refs.workspaceStats.textContent = 'Loading priorities…'
  }

  /** Live numbers on the app tiles: "3 today · next 17:32", "5 to act on"… */
  private metrics = new Map<string, string>()
  private metric(app: string, text: string): void {
    this.metrics.set(app, text)
    const el = this.refs.services.querySelector<HTMLElement>(`[data-metric="${app}"]`)
    if (el) el.textContent = text
  }

  private contextOptions: ContextOptions = { profile: 'manager' }
  private contextUpdated = 0
  private contextRequest = 0
  private currentBrief?: DailyBrief
  private ignored = new Set<string>()

  private ignoredKey(): string {
    return 'glance.ignored.' + (config.localDemo ? 'demo.' : 'live.') + this.contextOptions.profile
  }

  private loadIgnored(): void {
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(this.ignoredKey()) ?? '[]')
      this.ignored = new Set(
        Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string').slice(-100) : [],
      )
    } catch {
      this.ignored = new Set()
    }
  }

  private saveIgnored(): void {
    try {
      localStorage.setItem(this.ignoredKey(), JSON.stringify([...this.ignored].slice(-100)))
    } catch {
      // Storage may be unavailable; the current session still works.
    }
  }

  refreshToday(force = false): void {
    if (!force && Date.now() - this.contextUpdated < 60000) return
    this.contextUpdated = Date.now()
    const version = ++this.contextRequest
    void this.handlers
      .onContext(this.contextOptions)
      .then(brief => {
        if (version !== this.contextRequest) return
        this.currentBrief = brief
        this.renderTodayContext()
      })
      .catch((err: Error) => {
        if (version === this.contextRequest) {
          this.contextUpdated = 0
          this.refs.contextStatus.textContent = err.message
          this.refs.workspaceStats.textContent = 'Priorities unavailable. Refresh to retry.'
        }
      })
  }

  private contextCard(item: ContextItem, suggested = false): string {
    const source = [
      item.source,
      item.actor ? 'Source author: ' + item.actor : undefined,
      item.responsibility === 'external' ? 'External commitment' : undefined,
      item.due ? 'Due ' + item.due : undefined,
      item.kind === 'meeting' && item.at
        ? new Date(item.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        : undefined,
    ]
      .filter(Boolean)
      .join(' · ')
    const link =
      item.url && /^https:\/\//i.test(item.url)
        ? `<a href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">Open source</a>`
        : ''
    const file =
      item.kind === 'document' && item.id.startsWith('file/')
        ? `<button class="chip" type="button" data-open-file="${esc(item.ref)}">Open on glasses</button>`
        : ''
    return `<article class="context-card"><b>${esc(item.title)}</b><small>${esc(source)}</small>
      <small>${esc(item.why.join(' · '))}</small>
      <details><summary>Consult</summary><p>${esc(item.excerpt || item.title)}</p>${link}${file}</details>
      ${suggested && item.action ? `<button class="chip" type="button" data-context-prepare="${esc(item.id)}">Prepare action</button>` : ''}
      ${suggested ? `<button class="chip" type="button" data-context-ignore="${esc(item.id)}">Ignore</button>` : ''}</article>`
  }

  private renderTodayContext() {
    const brief = this.currentBrief
    if (!brief) return
    this.refs.contextStatus.textContent =
      `${profiles[brief.profile].label} · ${brief.date} · Working hours ${brief.workHours.startHour}:00–${brief.workHours.endHour}:00` +
      (brief.unavailable.length ? ' · Unavailable: ' + brief.unavailable.join(', ') : '')
    const section = (title: string, items: ContextItem[], suggested = false) =>
      items.length ? `<h4>${title}</h4>${items.map(item => this.contextCard(item, suggested)).join('')}` : ''
    const priorities = brief.priorities.filter(item => !this.ignored.has(item.id))
    const suggestions = brief.commitments.filter(item => !this.ignored.has(item.id))
    const focus = this.contextOptions.focus
    this.refs.workspaceStats.innerHTML = [
      ['Priorities', priorities.length, 'today'],
      ['Upcoming meetings', brief.meetings.length, 'today'],
      ['Open tasks', brief.tasks.length, 'work'],
    ]
      .map(
        ([label, count, tab]) =>
          `<button type="button" data-tab="${tab}"><strong>${count}</strong><span>${label}</span></button>`,
      )
      .join('')
    this.refs.contextResults.innerHTML =
      (section('Top priorities', priorities) ||
        '<p class="note">No priorities available in the connected sources.</p>') +
      section('Suggested follow-ups', focus ? suggestions.slice(0, 1) : suggestions, true) +
      (this.ignored.size
        ? '<button class="chip" type="button" data-context-reset>Reset ignored suggestions</button>'
        : '') +
      (focus
        ? ''
        : section('Upcoming meetings', brief.meetings) +
          section('Open tasks', brief.tasks) +
          section('New documents', brief.documents))
  }

  private setupContext() {
    const form = this.refs.contextSearch as HTMLFormElement
    let request = 0
    form.addEventListener('submit', async e => {
      e.preventDefault()
      const q = String(new FormData(form).get('q') ?? '').trim()
      if (q.length < 2) return
      const id = ++request
      this.refs.contextMatches.textContent = ''
      this.refs.contextSearchStatus.textContent = 'Searching…'
      try {
        const result = await this.handlers.onContextSearch(q)
        if (id !== request) return
        const sources = [...new Set(result.results.map(row => row.source))]
        this.refs.contextMatches.innerHTML = sources
          .map(
            source =>
              `<h4>${esc(source)}</h4>` +
              result.results
                .filter(row => row.source === source)
                .map(row => this.contextCard(row))
                .join(''),
          )
          .join('')
        this.refs.contextSearchStatus.textContent = [
          result.results.length + ' matches',
          result.unavailable.length ? 'Unavailable: ' + result.unavailable.join(', ') : '',
          result.driveMore ? 'More Drive results may be available in Smart Workspace.' : '',
        ]
          .filter(Boolean)
          .join(' · ')
      } catch (err) {
        if (id === request) this.refs.contextSearchStatus.textContent = (err as Error).message
      }
    })
    this.refs.contextResults.addEventListener('click', async e => {
      const button = (e.target as Element).closest<HTMLButtonElement>('button')
      if (button?.hasAttribute('data-context-reset')) {
        this.ignored.clear()
        this.saveIgnored()
        this.renderTodayContext()
        return
      }
      const ignore = button?.dataset.contextIgnore
      if (ignore) {
        this.ignored.add(ignore)
        this.saveIgnored()
        this.renderTodayContext()
        return
      }
      const id = button?.dataset.contextPrepare
      if (!button || !id) return
      button.disabled = true
      try {
        await this.handlers.onPrepareContext(id)
        this.refs.contextAction.textContent = 'Review the source and Notion task on the lens.'
      } catch (err) {
        this.refs.contextAction.textContent = (err as Error).message
      } finally {
        button.disabled = false
      }
    })
  }

  private setupPreferences() {
    const pick = this.refs.profileSelect as HTMLSelectElement,
      space = this.refs.spaceSelect as HTMLSelectElement,
      commands = this.refs.profileCommands as HTMLTextAreaElement,
      prefer = this.refs.contextPrefer as HTMLSelectElement,
      important = this.refs.contextImportant as HTMLInputElement,
      focus = this.refs.contextFocus as HTMLInputElement
    const read = (key: string) => {
      try {
        return localStorage.getItem('glance.' + key)
      } catch {
        return null
      }
    }
    const write = (key: string, v: string) => {
      try {
        localStorage.setItem('glance.' + key, v)
        return true
      } catch {
        return false
      }
    }
    // The role is picked on the cards above; here: stage 1 (start screen, priorities), stage 2 (shortcuts).
    let stage = 1
    const showStage = () => {
      this.root.querySelectorAll<HTMLElement>('[data-setup-stage]').forEach(el => {
        el.hidden = Number(el.dataset.setupStage) !== stage
      })
      this.refs.setupHint.textContent = [
        '',
        'Step 1 of 2 · Start screen and what comes first. Every role keeps every feature.',
        'Step 2 of 2 · Your shortcuts, then save on this device.',
      ][stage]
      this.refs.setupBack.hidden = stage === 1
      this.refs.setupNext.hidden = stage === 2
      this.refs.setupSave.hidden = stage !== 2
    }
    this.refs.setupBack.addEventListener('click', () => {
      stage = Math.max(1, stage - 1)
      showStage()
    })
    this.refs.setupNext.addEventListener('click', () => {
      stage = Math.min(2, stage + 1)
      showStage()
    })
    showStage()
    const selected = new URLSearchParams(location.search).get('profile') || read('profile') || 'manager'
    pick.value = Object.hasOwn(profiles, selected) ? selected : 'manager'
    const apply = () => {
      let stored: unknown
      try {
        stored = JSON.parse(read('prefs.' + pick.value) || 'null')
      } catch {
        stored = null
      }
      const p = preferences(pick.value, stored)
      const ctx = stored as Partial<ContextOptions> | null
      prefer.value = typeof ctx?.prefer === 'string' ? ctx.prefer : ''
      important.value = typeof ctx?.important === 'string' ? ctx.important : ''
      focus.checked = ctx?.focus === true
      this.contextOptions = {
        profile: pick.value as ContextProfile,
        prefer: prefer.value as ContextOptions['prefer'],
        important: important.value,
        focus: focus.checked,
      }
      this.loadIgnored()
      this.renderRole()
      this.currentBrief = undefined
      this.refs.contextResults.textContent = ''
      this.refs.contextStatus.textContent = 'Loading workspace…'
      this.refreshToday(true)
      space.value = p.space
      commands.value = p.commands.join('\n')
      this.refs.profileChips.innerHTML = p.commands
        .map(s => `<button type="button" class="chip" data-command="${esc(s)}">${esc(s)}</button>`)
        .join('')
      this.personalize()
      this.showTab(p.space)
    }
    pick.addEventListener('change', () => {
      write('profile', pick.value)
      this.refs.profileSaved.textContent = ''
      apply()
    })
    this.refs.profileForm.addEventListener('submit', e => {
      e.preventDefault()
      const p = preferences(pick.value, { space: space.value as Space, commands: commands.value.split('\n') })
      const saved =
        write('profile', pick.value) &&
        write(
          'prefs.' + pick.value,
          JSON.stringify({
            ...p,
            prefer: prefer.value,
            important: important.value.trim(),
            focus: focus.checked,
          }),
        )
      this.refs.profileSaved.textContent = saved ? 'Saved on this device.' : 'Device storage unavailable.'
      if (saved) {
        apply()
        const settings = this.refs.workspaceSettings as HTMLDetailsElement
        settings.open = false
      }
    })
    apply()
  }

  renderActions(actions: ActionRecord[] | undefined) {
    this.refs.actions.innerHTML = actions?.length
      ? actions
          .map(
            a => `<li><b>${esc(a.kind)}</b> · ${esc(a.status)} <time>${ago(Date.now() - a.updatedAt)}</time>
      ${a.message ? '<div>' + esc(a.message) + '</div>' : ''}${a.steps?.map(s => `<small>${esc(s.label)} · ${esc(s.status)}</small>`).join(' · ') ?? ''}
      ${a.status === 'pending' ? `<button class="chip" data-review="${esc(a.id)}">Review on glasses</button>` : ''}</li>`,
          )
          .join('')
      : actions
        ? 'No recent actions.'
        : 'History unavailable.'
  }

  /** Tour controls are wired by the tour itself. */
  get tourEls() {
    return {
      box: this.refs.tour,
      step: this.refs.tourStep,
      text: this.refs.tourText,
      bar: this.refs.tourBar,
      play: this.refs.tourPlay,
      button: this.refs.tourBtn,
    }
  }

  private sendBot(text: string): void {
    this.mine.push({ me: true, text, at: Date.now() })
    this.renderBubbles()
    this.handlers.onBot({ text })
  }

  showTab(name: Tab): void {
    this.root.querySelectorAll<HTMLElement>('.tabs [data-tab]').forEach(b => {
      const selected = b.dataset.tab === name
      b.classList.toggle('on', selected)
      b.setAttribute('aria-selected', String(selected))
    })
    this.root.querySelectorAll<HTMLElement>('[data-pane]').forEach(p => (p.hidden = p.dataset.pane !== name))
  }

  setHolding(on: boolean): void {
    this.holding = on
    this.refs.hold.classList.toggle('live', on)
    this.refs.hold.innerHTML = on ? 'Release · send' : `${ico('mic', 'ico-sm')} Hold · speak`
  }

  setLink(status: LinkStatus, text: string): void {
    const el = this.refs.link
    el.className = `tag tag-${status}`
    el.querySelector('b')!.textContent = text
    if (status !== 'listening' && this.holding) this.setHolding(false)
  }

  renderHome(home: HomeResponse, unread: ChatMessage[], emails: Email[]): void {
    this.demo = home.demo
    this.refs.tourBtn.hidden = !home.demo
    this.refs.mode.textContent = home.demo ? 'Demo data' : 'Live'
    this.refs.mode.className = `tag ${home.demo ? 'tag-demo' : 'tag-live'}`
    const s = home.services
    // Each app: what it is used for, its state, and where to see it (a tab, or the assistant row).
    const svc: {
      icon: IconName
      name: string
      on: boolean
      app: string
      use: string
      tab?: Tab
      setup: string
    }[] = [
      {
        icon: 'calendar',
        name: 'Calendar',
        on: s.calendar,
        app: 'cal',
        use: 'reads your day · adds and moves meetings',
        tab: 'today',
        setup: 'google',
      },
      {
        icon: 'mail',
        name: 'Gmail',
        on: s.gmail,
        app: 'gmail',
        use: 'ranks what to answer · replies and sends',
        tab: 'mail',
        setup: 'google',
      },
      {
        icon: 'doc',
        name: 'Drive',
        on: s.drive,
        app: 'drive',
        use: 'answers from your documents · summaries',
        tab: 'notes',
        setup: 'google',
      },
      {
        icon: 'notes',
        name: 'Notion',
        on: s.notes,
        app: 'notion',
        use: 'notes, answers · adds and ticks tasks',
        tab: 'notes',
        setup: 'notion',
      },
      {
        icon: 'send',
        name: 'Telegram',
        on: s.telegram,
        app: 'tg',
        use: 'group messages · files · posts to the team',
        tab: 'tg',
        setup: 'telegram',
      },
      {
        icon: 'ai',
        name: home.engine ?? 'AI',
        on: s.ai,
        app: 'ai',
        use: 'briefs · drafts · summaries',
        setup: 'ai',
      },
      {
        icon: 'mic',
        name: 'Voice',
        on: s.stt,
        app: 'voice',
        use:
          home.voice === 'live'
            ? 'Whisper · your microphone'
            : home.voice === 'scripted'
              ? 'scripted phrases (demo)'
              : 'speech → text',
        setup: 'stt',
      },
    ]
    const state = (on: boolean, setup: string) =>
      !on
        ? `<b class="off">Not connected</b><code>npm run setup -- ${setup}</code>`
        : home.demo
          ? '<b class="demo">Demo data</b>'
          : '<b class="live">Connected</b>'
    this.refs.services.innerHTML = svc
      .map(
        a =>
          `<button type="button" class="svc app-${a.app} ${a.on ? 'on' : ''}" ${a.tab ? `data-tab="${a.tab}"` : ''}>
            <span class="svc-ico">${ico(a.icon, 'ico-sm')}</span>
            <span class="svc-txt"><span class="svc-name">${esc(a.name)}</span><strong class="svc-metric" data-metric="${a.app}">${esc(this.metrics.get(a.app) ?? '')}</strong><small>${esc(a.use)}</small>${state(a.on, a.setup)}</span>
          </button>`,
      )
      .join('')
    this.refs.appsNote.textContent = home.demo
      ? 'Demo: every app answers with sample data. npm run dev uses your accounts.'
      : `${svc.filter(a => a.on).length} of ${svc.length} connected`
    this.refs.problems.textContent = home.problems.join(' · ')

    const now = Date.now()
    this.refs.mailCount.textContent = emails.length ? String(emails.length) : ''
    if (s.gmail) this.metric('gmail', emails.length ? `${emails.length} to act on` : 'inbox clear')
    if (s.telegram)
      this.metric(
        'tg',
        unread.length ? `${unread.length} new message${unread.length > 1 ? 's' : ''}` : 'no new message',
      )
    this.refs.mail.innerHTML = emails.length
      ? emails
          .map(
            e => `<li class="${e.important ? 'imp' : ''}">
              <div class="mail-top"><b>${esc(e.from)}</b><time>${ago(now - e.at)}</time></div>
              <div class="mail-subj">${e.important ? '<span class="star">★</span>' : ''}${esc(e.subject)}</div>
              <div class="mail-gist">${esc(e.gist ?? e.snippet)}</div>${link(e.url, 'Gmail')}
              ${e.triage ? `<div class="rule rule-${e.triage.action}">${e.triage.action.toUpperCase()} · ${esc(e.triage.rule)}</div>` : ''}</li>`,
          )
          .join('')
      : `<li class="empty">${s.gmail ? 'Inbox clear: nothing to act on.' : 'Gmail is not connected.'}</li>`

    this.refs.tgCount.textContent = unread.length ? String(unread.length) : ''
    this.refs.unread.innerHTML = unread.length
      ? unread
          .map(
            m => `<li class="${m.chatKind === 'channel' ? 'chan' : ''}"><div class="mail-top"><b>${esc(m.chatTitle)}</b><time>${ago(now - m.at)}</time></div>
              <div>${m.from ? `<span class="who">${esc(m.from)}</span> ` : ''}${esc(m.text)}</div></li>`,
          )
          .join('')
      : '<li class="empty">Nothing unread.</li>'
    if (!s.calendar && !this.cal)
      this.refs.agenda.innerHTML = '<li class="empty">Google Calendar is not connected.</li>'
  }

  // ---------- calendar ----------

  renderCalendar(cal: CalendarResponse | undefined): void {
    if (!cal) return
    this.cal = cal
    const today = dayOf(cal, cal.today)?.meetings ?? []
    const next = today.find(m => Date.parse(m.endIso) > Date.now())
    this.metric(
      'cal',
      today.length ? `${today.length} today${next ? ` · next ${hhmm(next.startIso)}` : ''}` : 'free today',
    )
    this.selected ??= cal.today
    this.shownMonth ??= monthOf(cal.today)
    this.drawCalendar()
  }

  private moveMonth(how: string): void {
    if (!this.cal) return
    if (how === 'today') {
      this.selected = this.cal.today
      this.shownMonth = monthOf(this.cal.today)
    } else {
      const d = new Date(`${this.shownMonth}T00:00:00Z`)
      d.setUTCMonth(d.getUTCMonth() + Number(how))
      this.shownMonth = d.toISOString().slice(0, 10)
      if (!dayOf(this.cal, this.shownMonth) || !dayOf(this.cal, addDays(nextMonth(this.shownMonth), -1)))
        this.handlers.onMonth(this.shownMonth)
    }
    this.drawCalendar()
  }

  private pickDay(date: string): void {
    this.selected = date
    this.drawCalendar()
    this.handlers.onDay(date)
  }

  private drawCalendar(): void {
    const cal = this.cal
    const month = this.shownMonth
    if (!cal || !month) return
    const [y, m] = month.split('-').map(Number)
    this.refs.calTitle.textContent = `${MONTH_NAMES[m - 1]} ${y}`
    const lead = (new Date(`${month}T00:00:00Z`).getUTCDay() + 6) % 7
    const start = addDays(month, -lead)
    const cells: string[] = WEEKDAYS.map(d => `<span class="wd">${d.slice(0, 2)}</span>`)
    for (let i = 0; i < 42; i++) {
      const date = addDays(start, i)
      if (i >= 35 && date.slice(0, 7) !== month.slice(0, 7)) break
      const day = dayOf(cal, date)
      const n = day?.meetings.length ?? 0
      const cls = [
        date.slice(0, 7) !== month.slice(0, 7) ? 'out' : '',
        date === cal.today ? 'today' : '',
        date === this.selected ? 'sel' : '',
        n >= 3 ? 'busy' : '',
        i % 7 >= 5 ? 'we' : '',
      ].join(' ')
      cells.push(
        `<button type="button" class="${cls}" data-day="${date}" title="${n} meeting${n === 1 ? '' : 's'}"><b>${Number(date.slice(8))}</b><span class="marks">${'<i></i>'.repeat(Math.min(3, n))}</span></button>`,
      )
    }
    this.refs.cal.innerHTML = cells.join('')

    const sel = this.selected ?? cal.today
    const day = dayOf(cal, sel)
    const d = new Date(`${sel}T00:00:00Z`)
    this.refs.dayTitle.textContent = `${sel === cal.today ? 'Today · ' : ''}${WEEKDAYS[(d.getUTCDay() + 6) % 7]} ${d.getUTCDate()} ${MONTH_NAMES[d.getUTCMonth()]}`
    this.refs.daySum.textContent = day
      ? day.meetings.length
        ? `${day.meetings.length} meetings · ${duration(day.busyMin)}`
        : 'free'
      : ''
    this.refs.agenda.innerHTML = day?.meetings.length
      ? day.meetings
          .map(
            mt => `<li><time>${hhmm(mt.startIso)}<small>${hhmm(mt.endIso)}</small></time>
              <div><b>${esc(mt.title)}</b><small>${esc([mt.attendees.slice(0, 3).join(', '), mt.location].filter(Boolean).join(' · '))}</small></div>${link(mt.url, 'Calendar')}</li>`,
          )
          .join('')
      : `<li class="empty">${day ? 'No meetings. A free day.' : 'Outside the loaded range.'}</li>`
    const w = weekSummary(cal, sel)
    const busiest = w.busiest >= 0 ? w.days[w.busiest] : undefined
    this.refs.weekSum.innerHTML = [
      busiest
        ? `<b>Busiest this week:</b> ${WEEKDAYS[w.busiest]} ${busiest.day} · ${busiest.count} meetings, ${duration(busiest.min)}`
        : '<b>No meetings this week.</b>',
      w.free.length
        ? `<b>Free:</b> ${w.free.map(f => `${WEEKDAYS[(new Date(`${f}T00:00:00Z`).getUTCDay() + 6) % 7]} ${Number(f.slice(8))}`).join(', ')}`
        : '',
    ]
      .filter(Boolean)
      .join(' · ')
  }

  // ---------- files, tasks, team ----------

  private workspaceForms(handlers: CompanionHandlers) {
    let query: DriveQuery = {}
    let cursor: string | undefined
    let request = 0
    let shareId = ''
    const load = async (next: DriveQuery) => {
      const id = ++request
      query = { ...next, cursor: undefined }
      this.refs.driveMore.hidden = true
      this.refs.driveStatus.textContent = 'Loading Drive…'
      this.refs.driveResults.textContent = ''
      this.refs.driveFolders.textContent = ''
      try {
        const page = await handlers.onDriveSearch(next)
        if (id !== request) return
        cursor = page.cursor
        this.refs.driveMore.hidden = !cursor
        this.refs.driveResults.innerHTML = page.files.map(f => this.fileRow(f)).join('')
        this.refs.driveFolders.innerHTML = [
          ...(next.folder ? [{ id: page.parent ?? '', name: 'Up to parent' }] : []),
          ...page.folders,
        ]
          .map(
            f =>
              `<button type="button" class="chip" data-drive-folder="${esc(f.id)}">${esc(f.name)}</button>`,
          )
          .join('')
        this.refs.driveStatus.textContent = [
          page.files.length + ' files · ' + page.folders.length + ' folders',
          page.incomplete ? 'Drive reported incomplete results.' : null,
          !page.files.length && cursor
            ? 'This page can be empty after folder access checks. Continue to the next page.'
            : null,
        ]
          .filter(Boolean)
          .join(' ')
      } catch (err) {
        if (id === request) this.refs.driveStatus.textContent = (err as Error).message
      }
    }
    const search = this.refs.driveSearch as HTMLFormElement
    search.addEventListener('submit', e => {
      e.preventDefault()
      const form = new FormData(search)
      const fields = ['name', 'content', 'mime', 'from', 'to'] as const
      void load(
        Object.fromEntries(fields.map(key => [key, String(form.get(key) ?? '').trim()])) as DriveQuery,
      )
    })
    this.refs.driveRoot.addEventListener('click', () => {
      search.reset()
      void load({})
    })
    this.refs.driveMore.addEventListener('click', () => {
      if (cursor) void load({ ...query, cursor })
    })
    this.refs.driveFolders.addEventListener('click', e => {
      const button = (e.target as Element).closest<HTMLElement>('[data-drive-folder]')
      if (button) void load({ folder: button.dataset.driveFolder || undefined })
    })
    const share = this.refs.fileShare as HTMLFormElement
    for (const list of [this.refs.files, this.refs.driveResults])
      list.addEventListener('click', e => {
        const button = (e.target as Element).closest<HTMLElement>('[data-share-file]')
        if (!button) return
        shareId = button.dataset.shareFile!
        share.reset()
        share.hidden = false
        this.refs.shareName.textContent = 'Share ' + button.dataset.shareName
        this.refs.shareStatus.textContent = ''
        share.querySelector<HTMLInputElement>('[name=to]')?.focus()
      })
    share.addEventListener('submit', async e => {
      e.preventDefault()
      const form = new FormData(share)
      const button = share.querySelector('button')!
      button.disabled = true
      this.refs.shareStatus.textContent = 'Preparing review…'
      try {
        await handlers.onShareFile({
          id: shareId,
          medium: form.get('medium') as FileShare['medium'],
          mode: form.get('mode') as FileShare['mode'],
          to: String(form.get('to') ?? ''),
          comment: String(form.get('comment') ?? ''),
        })
        this.refs.shareStatus.textContent = 'Review all pages on the lens before confirming.'
      } catch (err) {
        this.refs.shareStatus.textContent = (err as Error).message
      } finally {
        button.disabled = false
      }
    })
  }

  private fileRow(f: FileItem) {
    const time = f.at ? ago(Date.now() - f.at) : ''
    return `<li class="${f.opened ? '' : 'new'}">
      <button type="button" class="file-row" data-open-file="${esc(f.id)}"><span class="dot">${f.opened ? '○' : '●'}</span><b>${esc(f.name)}</b><span class="src src-${f.source}">${f.source === 'drive' ? 'Drive' : 'Telegram'}</span><time>${time}</time></button>${link(f.url, f.source === 'drive' ? 'Drive' : 'Telegram')}
      <div class="actions"><button class="chip" type="button" data-share-file="${esc(f.id)}" data-share-name="${esc(f.name)}">Share</button>
      <button class="chip" type="button" data-file-id="${esc(f.id)}" data-file-action="requirements checklist">Requirements checklist</button>
      ${f.summary?.length ? `<button class="chip" type="button" data-file-id="${esc(f.id)}" data-file-action="create revision task">Draft revision task</button><button class="chip" type="button" data-file-id="${esc(f.id)}" data-file-action="prepare speaker notes">Draft speaker notes</button>` : ''}</div>
      ${f.notice ? `<small class="muted">${esc(f.notice)}</small>` : ''}
      ${f.summary?.length ? `<ul class="file-sum">${f.summary.map(l => `<li>${esc(l)}</li>`).join('')}</ul><small class="muted">${f.source === 'telegram' ? 'Saved Telegram summary' : 'Drive extract'}${f.engine ? ' · ' + esc(f.engine) : ''}</small>` : ''}
      </li>`
  }

  renderFiles(files: FileItem[] | undefined): void {
    if (!files) return
    this.knownFiles = files
    const drive = files.filter(f => f.source === 'drive').length
    const fresh0 = files.filter(f => !f.opened).length
    this.metric('drive', `${drive} file${drive === 1 ? '' : 's'}${fresh0 ? ` · ${fresh0} new` : ''}`)
    const query = (this.refs.fileSearch as HTMLInputElement).value.trim().toLocaleLowerCase()
    const fresh = files.filter(f => !f.opened).length
    files = files.filter(f => [f.name, ...(f.summary ?? [])].join(' ').toLocaleLowerCase().includes(query))
    this.refs.filesCount.textContent = fresh ? String(fresh) : ''
    this.refs.files.innerHTML = files.length
      ? files.map(f => this.fileRow(f)).join('')
      : query
        ? '<li class="empty">No matching file.</li>'
        : '<li class="empty">No files yet. Send a PDF, Word, PowerPoint or text file to the bot, or set GOOGLE_DRIVE_FOLDER.</li>'
  }

  renderTasks(tasks: TaskItem[] | undefined, error?: string): void {
    if (!tasks) {
      if (error) this.refs.tasks.innerHTML = `<li class="empty">${esc(error)}</li>`
      return
    }
    const open = tasks.filter(t => !t.done).length
    this.metric('notion', `${open} open task${open === 1 ? '' : 's'} · ${tasks.length - open} done`)
    this.refs.tasks.innerHTML = tasks.length
      ? tasks
          .map(
            t => `<li class="${t.done ? 'done' : ''}"><button type="button" class="task-row" data-task="${esc(t.id)}" data-done="${t.done ? 1 : 0}" role="checkbox" aria-checked="${t.done}">
              <span class="box">${t.done ? '☑' : '☐'}</span><span>${esc(t.title)}</span></button>${link(t.url, 'Notion')}</li>`,
          )
          .join('')
      : '<li class="empty">No tasks. Say “add task …” on the glasses.</li>'
  }

  /**
   * Example commands name "Anna", the demo contact. With your own contacts saved, they name your
   * first contact instead, so a click works on your real accounts.
   */
  private personalize(): void {
    const lead = this.people[0]?.name.split(/\s+/)[0]
    const swap = (s: string) =>
      lead && !this.people.some(c => /^anna\b/i.test(c.name)) ? s.replace(/\bAnna\b/g, lead) : s
    this.root.querySelectorAll<HTMLElement>('[data-command]').forEach(b => {
      const orig = (b.dataset.orig ??= b.dataset.command ?? '')
      b.dataset.command = swap(orig)
      if (b.children.length === 0) b.textContent = swap(orig)
    })
  }

  renderContacts(contacts: Contact[] | undefined, team?: { title: string }): void {
    if (!contacts) return
    this.people = contacts
    this.personalize()
    this.refs.teamNote.textContent = team
      ? `Telegram group: ${team.title}`
      : 'Telegram group: send /team to the bot'
    this.refs.contacts.innerHTML = contacts.length
      ? contacts
          .map(
            (
              c,
              i,
            ) => `<li><b>${esc(c.name)}</b><span>${esc(c.email)}</span>${c.telegram ? `<span class="muted">@${esc(c.telegram.replace(/^@/, ''))}</span>` : ''}
              <button type="button" class="x" data-uncontact="${i}" aria-label="Remove ${esc(c.name)}">✕</button></li>`,
          )
          .join('')
      : '<li class="empty">Add up to 10 people: name, email and Telegram username.</li>'
  }

  // ---------- notes and slides ----------

  renderNotes(notes: MeetingNotes | undefined): void {
    if (!notes) return
    this.refs.notesTitle.textContent = `Notes · ${notes.title}`
    this.refs.notesCount.textContent = notes.lines.length ? String(notes.lines.length) : ''
    this.refs.notes.innerHTML = notes.lines.length
      ? notes.lines.map(l => `<li><time>${clock(l.at)}</time> ${esc(l.text)}</li>`).join('')
      : '<li class="empty">No notes yet. Hold on the glasses and say “note: …”, or type one below.</li>'
  }

  renderDeck(deck: Deck | null | undefined): void {
    if (deck === undefined) return
    this.refs.deckTitle.textContent = deck
      ? `${deck.title} · ${deck.slides.length} slides`
      : 'Presenter notes'
    this.refs.slides.innerHTML = deck
      ? deck.slides
          .map(s => `<li><b>${esc(s.title)}</b><small>${esc(s.notes.split('\n')[0] ?? '')}</small></li>`)
          .join('')
      : '<li class="empty">No presentation yet. Send one with /presentation in Telegram, or paste it below.</li>'
    ;(this.refs.present as HTMLButtonElement).disabled = !deck
  }

  // ---------- assistant ----------

  renderAi(status: AiStatus | undefined): void {
    if (!status) {
      this.refs.engines.innerHTML = '<span class="muted">No AI key on the server.</span>'
      return
    }
    const active = status.engines.find(e => e.id === status.active)
    this.refs.engineNote.textContent = status.demo
      ? 'Demo: an offline stand-in answers for every engine. Add keys to use the real models.'
      : active
        ? `${active.label} · ${active.model}`
        : ''
    this.refs.engines.innerHTML = status.engines
      .map(
        e => `<button type="button" role="radio" aria-checked="${e.id === status.active}" data-engine="${e.id}" class="${e.id === status.active ? 'on' : ''}" ${e.available ? '' : 'disabled title="No API key on the server"'}>
          <b>${esc(e.label)}</b><small>${esc(ENGINE_NOTE[e.id])}</small></button>`,
      )
      .join('')
  }

  /** Draws the same Layout the glasses receive, scaled to the lens width. */
  async renderMirror(layout: Layout): Promise<void> {
    const token = ++this.previewToken
    const parts = await Promise.all(
      layout.boxes.map(async b => {
        const box = `left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px`
        if (b.kind === 'image') {
          const { previewUrl } = await drawSpec(b.spec, b.w, b.h, imageKey(b.spec))
          return `<img class="g-img" style="${box}" src="${previewUrl}" alt="" />`
        }
        const border = b.border?.width
          ? `border:${b.border.width}px solid rgba(60,250,68,${Math.max(0.15, b.border.color / 15)});border-radius:${b.border.radius}px;`
          : ''
        const opacity = BRIGHTNESS_OPACITY[b.color ?? 4]
        return `<div class="g-text" style="${box};${border}padding:${b.padding ?? 0}px;opacity:${opacity}">${esc(b.content)}</div>`
      }),
    )
    if (token === this.previewToken) this.refs.preview.innerHTML = parts.join('')
  }

  renderTelegram(status: TelegramStatus | undefined): void {
    const pill = this.refs.tgPill
    pill.className = `tag ${status?.linked ? 'tag-ok' : status ? 'tag-wait' : 'tag-error'}`
    pill.querySelector('b')!.textContent = !status
      ? 'Unavailable'
      : status.demo
        ? 'Demo chats'
        : status.linked
          ? `Linked · ${status.ownerName ?? 'owner'}`
          : status.enabled
            ? 'Not linked'
            : 'No bot'
    if (status?.botUsername) this.refs.botName.textContent = `@${status.botUsername}`
    this.refs.tgPair.hidden = !status?.enabled || status.linked
    this.refs.tgSim.hidden = !status?.demo
    this.refs.botForm.hidden = !status?.demo
    this.refs.botNote.textContent = status?.demo
      ? 'Demo: this chat runs through the real bot code (commands, inline buttons, receipts, /presentation). With a bot token, use Telegram itself.'
      : `Open Telegram and talk to ${status?.botUsername ? `@${status.botUsername}` : 'your bot'}: /next, /mail, /notes, /presentation, /ai, or just type a task.`
    this.refs.chats.innerHTML = (status?.chats ?? [])
      .map(
        (c: KnownChat) =>
          `<li><span><b>${esc(c.title)}</b><small>${c.kind}${c.kind === 'channel' ? ' · read-only' : ''}</small></span>
            <button type="button" class="toggle ${c.watched ? 'on' : ''}" data-chat="${c.id}" data-watched="${c.watched ? 1 : 0}" aria-pressed="${c.watched}">${c.watched ? 'Watching' : 'Ignored'}</button></li>`,
      )
      .join('')
  }

  showPairCode(code: string, bot?: string): void {
    this.refs.tgCode.textContent = `/start ${code}${bot ? `  →  @${bot}` : ''}`
  }

  /** Demo simulator: replies sent into groups, and the owner's private chat with the bot. */
  renderOutbox(outbox: SimOutbox[] | undefined, ownerChatId?: number): void {
    if (!outbox) return
    const sent = outbox.filter(m => m.chatId !== ownerChatId)
    this.refs.sent.innerHTML = sent.length
      ? sent
          .slice(-6)
          .map(
            m =>
              `<li><span class="who">You</span> <span class="pre">${esc(m.text)}</span> <time>${clock(m.at)}</time></li>`,
          )
          .join('')
      : '<li class="empty">Replies and notes you approve on the glasses appear here.</li>'
    this.botOutbox = outbox.filter(m => m.chatId === ownerChatId)
    this.renderBubbles()
  }

  private renderBubbles(): void {
    const list: Bubble[] = [
      ...this.mine,
      ...this.botOutbox.map(m => ({ me: false, text: m.text, at: m.at, id: m.id, buttons: m.buttons })),
    ].sort((a, b) => a.at - b.at || Number(b.me) - Number(a.me))
    const el = this.refs.bubbles
    el.innerHTML = list.length
      ? list
          .slice(-30)
          .map(
            b =>
              `<li class="${b.me ? 'me' : 'bot'}"><p>${esc(b.text)}</p>${
                b.buttons?.length
                  ? `<div class="kb">${b.buttons
                      .map(
                        r =>
                          `<div>${r.map(x => `<button type="button" data-press="${esc(x.data)}" data-msg="${b.id}">${esc(x.text)}</button>`).join('')}</div>`,
                      )
                      .join('')}</div>`
                  : ''
              }<time>${clock(b.at)}</time></li>`,
          )
          .join('')
      : `<li class="empty">${this.demo ? 'Send /next, /mail or just type a task.' : 'Use Telegram itself to talk to your bot.'}</li>`
    el.scrollTop = el.scrollHeight
  }

  log(kind: LogKind, text: string): void {
    const list = this.refs.log
    list.querySelector('.empty')?.remove()
    const label = { heard: 'Heard', info: 'Info', error: 'Error', sent: 'Done' }[kind]
    const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    const li = document.createElement('li')
    li.className = `feed-${kind}`
    li.innerHTML = `<span class="dot"></span><span class="what"><b>${label}</b> <span></span></span><time>${time}</time>`
    li.querySelector('.what span')!.textContent = kind === 'heard' ? `“${text}”` : text
    list.prepend(li)
    while (list.children.length > MAX_LOG_ENTRIES) list.lastChild?.remove()
  }

  private fitPreview(): void {
    const scale = this.refs.previewWrap.clientWidth / CANVAS.width
    this.refs.preview.style.transform = `scale(${scale})`
    this.refs.previewWrap.style.height = `${CANVAS.height * scale}px`
  }
}
