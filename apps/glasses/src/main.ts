// Entry point: wires the Even Hub bridge (display, touchpads, R1 ring, microphone)
// and the companion page to the Controller.
import { AudioInputSource, waitForEvenAppBridge } from '@evenrealities/even_hub_sdk'
import { api, devTelegram, setContext } from './api/client'
import { Companion, type Gesture } from './companion/companion'
import { Tour } from './companion/tour'
import { config } from './config'
import { Controller } from './core/controller'
import { MenuAction } from './core/screens'
import { GlassesRenderer } from './display/renderer'
import { BrowserMic } from './platform/browser-mic'
import { decode } from './platform/events'

type Bridge = Awaited<ReturnType<typeof waitForEvenAppBridge>>
/** Filled once the bridge is ready; the companion page works before that. */
const device: { bridge?: Bridge; glasses?: GlassesRenderer } = {}

/** Demo mode only: the API exposes a simulated Telegram. Checked once; a real bot turns it off. */
let simulatorAvailable = true
let ownerChatId: number | undefined
async function syncSimulator(): Promise<void> {
  if (!simulatorAvailable) return
  try {
    const sim = await devTelegram.outbox()
    ownerChatId = sim.ownerChatId
    companion.renderOutbox(sim.outbox, ownerChatId)
  } catch {
    simulatorAvailable = false
  }
}

let engineLabel: string | undefined
async function syncAi(): Promise<void> {
  try {
    companion.renderAi(await api.ai())
  } catch {
    companion.renderAi(undefined)
  }
}

let holding = false
function gesture(g: Gesture): void {
  if (g === 'prev') controller.onSwipe(-1)
  else if (g === 'next') controller.onSwipe(1)
  else if (g === 'tap') controller.onTap()
  else if (g === 'back') controller.onDoubleTap()
  else {
    holding = !holding
    if (holding) controller.onLongPress()
    else controller.onLongPressRelease()
  }
}

/** Notes and the presentation change from the glasses, the page and Telegram: keep the page in sync. */
async function syncWork(): Promise<void> {
  const [notes, deck, files, tasks, people, history] = await Promise.all([
    api.notes().catch(() => undefined),
    api.deck().catch(() => undefined),
    api.files().catch(() => undefined),
    api.tasks().catch((err: Error) => err),
    api.contacts().catch(() => undefined),
    api.actions().catch(() => undefined),
  ])
  companion.renderActions(history?.actions)
  companion.renderNotes(notes)
  companion.renderDeck(deck?.deck)
  companion.renderFiles(files?.files)
  if (tasks instanceof Error) companion.renderTasks(undefined, tasks.message)
  else companion.renderTasks(tasks.tasks)
  companion.renderContacts(people?.contacts, people?.team)
  companion.renderCalendar(controller.calendar)
}

const companion = new Companion(document.querySelector<HTMLElement>('#app')!, {
  onReview: id =>
    void api
      .review(id)
      .then(({ draft }) => controller.askConfirm(draft))
      .catch(err => companion.log('error', err.message)),
  onCommand: text => void controller.handleSpeech(text).then(syncWork),
  onGesture: g => gesture(g),
  onMenu: id => controller.onMenu(id),
  onDay: date => void controller.openCalendar(date),
  onMonth: month => {
    api
      .calendar(month, 70)
      .then(cal => companion.renderCalendar(cal))
      .catch(err => companion.log('error', `Calendar: ${(err as Error).message}`))
  },
  onAddNote: text => {
    api
      .addNote(text)
      .then(r => {
        companion.log('sent', r.message)
        companion.renderNotes(r.notes)
        if (controller.screen.name === 'notes') void controller.openNotes()
      })
      .catch(err => companion.log('error', `Notes: ${(err as Error).message}`))
  },
  onSaveDeck: (title, text) => {
    api
      .saveDeck(title, text)
      .then(r => {
        companion.log('sent', `Slides: ${r.deck.title} · ${r.deck.slides.length} slides`)
        companion.renderDeck(r.deck)
        void controller.openSlides()
      })
      .catch(err => companion.log('error', `Slides: ${(err as Error).message}`))
  },
  onTour: () => {
    if (controller.home?.demo) tour.toggle()
  },
  onEngine: id => {
    api
      .setAi(id)
      .then(status => {
        companion.renderAi(status)
        companion.log('info', `Assistant: ${status.engines.find(e => e.id === id)?.label ?? id}`)
        return controller.refresh()
      })
      .catch(err => companion.log('error', `AI: ${(err as Error).message}`))
  },
  onBot: body => {
    devTelegram
      .owner(body)
      .then(r => {
        companion.renderOutbox(r.outbox, ownerChatId)
        return controller.refresh()
      })
      .then(() => Promise.all([syncAi(), syncWork()]))
      .catch(err => companion.log('error', `Bot: ${(err as Error).message}`))
  },
  onPair: () => {
    api
      .pair()
      .then(p => companion.showPairCode(p.code, p.botUsername))
      .catch(err => companion.log('error', `Telegram: ${(err as Error).message}`))
  },
  onWatch: (chatId, watched) => {
    api
      .watch(chatId, watched)
      .then(() => api.telegram())
      .then(status => {
        companion.renderTelegram(status)
        return controller.refresh()
      })
      .catch(err => companion.log('error', `Telegram: ${(err as Error).message}`))
  },
  onFileAction: (id, text) => void controller.runFileCommand(id, text),
  onDriveSearch: query => api.driveFiles(query),
  onContext: options => {
    setContext(options)
    return api.today(options)
  },
  onContextSearch: query => api.searchContext(query),
  onPrepareContext: async id => controller.askConfirm((await api.prepareContext(id)).draft),
  onShareFile: async share => controller.askConfirm((await api.shareFile(share)).draft),
  onFile: id => {
    void controller.showFile(id).then(syncWork)
  },
  onTask: (id, done) => {
    api
      .setTask(id, done)
      .then(r => {
        companion.log('sent', r.message)
        companion.refreshToday(true)
        if (controller.screen.name === 'tasks') void controller.openTasks(controller.screen.sel, r.message)
        return syncWork()
      })
      .catch(err => companion.log('error', `Tasks: ${(err as Error).message}`))
  },
  onContacts: contacts => {
    api
      .saveContacts(contacts)
      .then(r => {
        companion.log('info', `Contacts: ${r.contacts.map(c => c.name).join(', ') || 'none'}`)
        companion.refreshToday(true)
        return syncWork()
      })
      .catch(err => companion.log('error', `Contacts: ${(err as Error).message}`))
  },
  onSimulate: body => {
    devTelegram
      .send(body)
      .then(() => controller.refresh())
      .catch(err => companion.log('error', `Simulator: ${(err as Error).message}`))
  },
})

const browserMic = new BrowserMic(
  chunk => controller.onPcm(chunk),
  text => companion.log('info', text),
)

const controller = new Controller({
  api,
  render: layout => {
    void companion.renderMirror(layout)
    device.glasses?.render(layout)
  },
  mic: on => {
    // Glasses capture requires the startup page to exist (it does before any input).
    void (on
      ? device.bridge?.audioControl(true, AudioInputSource.Glasses)
      : device.bridge?.audioControl(false))
    // No glasses (browser, phone page): the laptop microphone, when real transcription is on.
    if (!device.bridge && controller.home?.voice === 'live') {
      if (on) void browserMic.start()
      else {
        browserMic.stop()
        if (!browserMic.heard) controller.discardPcm()
      }
    }
    if (!on) holding = false
    companion.setHolding(on)
    companion.setLink(on ? 'listening' : 'ok', on ? 'Listening' : 'Online')
  },
  log: (kind, text) => {
    companion.log(kind, text)
    // A confirmed write changes Telegram, notes or slides: show it on the page at once.
    if (kind === 'sent') {
      companion.refreshToday(true)
      setTimeout(() => void Promise.all([syncSimulator(), syncWork()]), 300)
    }
  },
  onHome: (home, messages, emails) => {
    companion.renderHome(home, messages, emails)
    companion.refreshToday()
    if (home.engine !== engineLabel) {
      engineLabel = home.engine
      void syncAi()
    }
  },
  onTelegram: status => companion.renderTelegram(status),
})

controller.draw() // companion mirror shows "Connecting…" immediately

const wait = (ms: number) => new Promise(r => setTimeout(r, ms))
const say = (text: string) => controller.handleSpeech(text).then(syncWork)
const bot = (text: string) =>
  devTelegram
    .owner({ text })
    .then(r => companion.renderOutbox(r.outbox, ownerChatId))
    .catch(() => {})
const tour = new Tour(
  companion.tourEls,
  [
    {
      text: 'Your next meeting on the lens: minutes to go, who and where. The icons show what waits: emails, chats, and which assistant answers.',
      tab: 'today',
      run: () => controller.goHome(),
    },
    {
      text: 'Tap: a 3-line brief from Calendar, Notion, Drive, Gmail and Telegram, with its sources.',
      run: () => {
        controller.goHome()
        controller.onTap()
      },
    },
    {
      text: 'Swipe: the calendar card. Today is filled; the small marks are meetings.',
      run: () => {
        controller.goHome()
        controller.onSwipe(1)
      },
    },
    {
      text: 'Tap: the day. Tap again: the week, with the busiest day filled and free days marked.',
      run: async () => {
        await controller.openCalendar()
        await wait(2_000)
        controller.onTap()
      },
    },
    {
      text: 'Ask by voice: “Which day is busiest next week?” Counted from your calendar, not guessed.',
      run: () => say('which day is busiest next week'),
    },
    { text: 'Tap the answer: that day opens in the calendar.', run: () => controller.onTap() },
    {
      text: 'Gmail: one email per glance, with one line on what the sender wants.',
      tab: 'mail',
      run: () => {
        controller.goHome()
        controller.onMenu(MenuAction.Mail)
      },
    },
    {
      text: 'Tap: the AI drafts the reply. Nothing is sent until you choose YES.',
      run: () => controller.onTap(),
    },
    {
      text: 'Telegram: only the chats you picked. Dana’s voice note arrives as text.',
      tab: 'tg',
      run: () => {
        controller.goHome()
        controller.onMenu(MenuAction.Chats)
      },
    },
    {
      text: 'Files: every file sent to the bot, plus your Drive folder. ● is new. Tap one: its summary.',
      tab: 'work',
      run: async () => {
        controller.goHome()
        await controller.openFiles()
        await wait(1_500)
        controller.onTap()
      },
    },
    {
      text: 'Tasks from Notion. Tap ticks one; tap again to undo.',
      tab: 'work',
      run: async () => {
        controller.goHome()
        await controller.openTasks()
        await wait(1_500)
        controller.onTap()
      },
    },
    {
      text: 'Say “add a meeting launch review tomorrow at 3pm with the team”: the invite goes by email and the team group is told, after YES.',
      tab: 'work',
      run: () => say('add a meeting launch review tomorrow at 3pm with the team'),
    },
    {
      text: 'In the meeting, say “note: …”. Notes stay private until you share them.',
      tab: 'notes',
      run: async () => {
        controller.goHome()
        await say('note: Anna wants annual pricing shown first')
        await say('note: todo Tom updates the mockups by Friday')
      },
    },
    {
      text: 'Tap: the assistant turns them into a summary with next steps, ready for Telegram.',
      run: () => controller.onTap(),
    },
    {
      text: 'YES: the notes land in your Telegram chat with the bot (or a team group: “send notes to Northwind”).',
      tab: 'bot',
      run: async () => {
        if (!controller.home?.demo || controller.screen.name !== 'confirm') return
        while (
          controller.screen.name === 'confirm' &&
          controller.screen.page < controller.screen.pages.length - 1
        )
          controller.onTap()
        controller.onTap()
        await wait(1_200)
        await syncSimulator()
        await syncWork()
      },
    },
    {
      text: 'Presenting? Send speaker notes to the bot with /presentation. They wait in Slides.',
      tab: 'notes',
      run: () => {
        controller.goHome()
        return controller.openSlides()
      },
    },
    {
      text: 'Tap to start: a timer runs; tap for the next page or slide, double-tap to go back.',
      run: async () => {
        controller.onTap()
        await wait(2_500)
        controller.onTap()
      },
    },
    {
      text: 'Pick the assistant: Claude, ChatGPT or Gemini. Say “use Gemini”, or ask one model a single question.',
      run: async () => {
        controller.goHome()
        await say('ask Gemini how to say thank you in Japanese')
      },
    },
    {
      text: 'The same assistant in Telegram: /mail, /notes, /calendar, /presentation, with buttons for every write.',
      tab: 'bot',
      run: async () => {
        controller.goHome()
        await bot('/calendar')
        await bot('/mail')
      },
    },
    {
      text: 'That is Glance Desk. Use the gesture pad, the menu row, or type a command to try anything.',
      tab: 'today',
      run: () => controller.goHome(),
    },
  ],
  tab => companion.showTab(tab),
)

// ---- data + timers: run with or without glasses (a plain browser is a full demo console) ----
await controller.refresh()
companion.setLink(controller.error ? 'error' : 'ok', controller.error ? 'Offline' : 'Online')
await Promise.all([syncSimulator(), syncAi(), syncWork()])
const demoParams = new URLSearchParams(location.search)
if (controller.home?.demo) {
  if (demoParams.has('tour')) tour.start()
  else if (demoParams.get('show') === 'daily') {
    companion.showTab('today')
    await controller.handleSpeech('daily brief', null, null)
  }
}

const poll = setInterval(async () => {
  if (!controller.pollable) return
  await controller.refresh()
  void syncSimulator()
  void syncWork()
  companion.setLink(controller.error ? 'error' : 'ok', controller.error ? 'Offline' : 'Online')
}, config.pollMs)
const clock = setInterval(() => controller.tick(), 1_000)

// ---- lifecycle ----
let stopped = false
let unsubscribe: (() => void) | undefined
function stop(): void {
  if (stopped) return
  stopped = true
  device.glasses?.suspend()
  clearInterval(poll)
  clearInterval(clock)
  void device.bridge?.audioControl(false)
  unsubscribe?.()
}

// Phone locked / app backgrounded: mic capture stops with the WebView; refresh on return.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) controller.onHidden()
  else void controller.refresh()
})
window.addEventListener('beforeunload', stop)

// ---- glasses: attach as soon as the Even Hub bridge is ready ----
function attach(bridge: Bridge): void {
  device.bridge = bridge
  let lastError = ''
  device.glasses = new GlassesRenderer(bridge, message => {
    // The same failure repeats on every redraw: report it once.
    if (message === lastError) return
    lastError = message
    console.error(message)
    companion.log('error', message)
  })
  controller.draw() // first page on the glasses: never a black screen

  unsubscribe = bridge.onEvenHubEvent(event => {
    for (const input of decode(event)) {
      // Any interaction after an exit prompt means the user stayed: show the page again.
      if (input.type !== 'audio' && input.type !== 'exit' && input.type !== 'doubleTap')
        device.glasses?.resume()

      switch (input.type) {
        case 'audio':
          controller.onPcm(input.pcm)
          break
        case 'menu':
          controller.onMenu(input.id)
          break
        case 'tap':
          controller.onTap()
          break
        case 'swipe':
          controller.onSwipe(input.dir)
          break
        case 'longPress':
          controller.onLongPress()
          break
        case 'longPressRelease':
          controller.onLongPressRelease()
          break
        case 'overlayOpened':
          controller.onMenuOpen()
          break
        case 'overlayClosed':
          controller.draw()
          break
        case 'doubleTap':
          // Root card: "Close Glance Desk?" first; a second double-tap asks the OS to close
          // (exitMode 1, Even Hub rule). If the wearer stays, the card returns by itself after 4 s;
          // if the app closes, the 'exit' event below stops everything.
          if (controller.onDoubleTap() === 'exit') void device.bridge?.shutDownPageContainer(1)
          break
        case 'exit':
          stop()
          break
      }
    }
  })
}

void waitForEvenAppBridge().then(attach)

// ---- keyboard stand-in for the glasses (browser demo, no hardware needed) ----
// ←/→ swipe · Enter tap · V hold-to-speak (press to start, press again to send) · Esc double-tap
// M mail · C chats · D digest · B brief (the contextual menu)
window.addEventListener('keydown', e => {
  if (
    e.metaKey ||
    e.ctrlKey ||
    e.altKey ||
    (e.target instanceof HTMLElement && e.target.closest('input, textarea, select, [contenteditable="true"]'))
  )
    return
  if (e.target instanceof HTMLButtonElement && e.key === 'Enter') return
  const key = e.key.toLowerCase()
  if (key === 'arrowright' || key === 'arrowdown') gesture('next')
  else if (key === 'arrowleft' || key === 'arrowup') gesture('prev')
  else if (key === 'enter') gesture('tap')
  else if (key === 'escape') gesture('back')
  else if (key === 'v') gesture('hold')
  // Shortcuts for the contextual menu (on the glasses: tap + hold opens it).
  else if (key === 'm') controller.onMenu(MenuAction.Mail)
  else if (key === 'c') controller.onMenu(MenuAction.Chats)
  else if (key === 'd') controller.onMenu(MenuAction.Digest)
  else if (key === 'b') controller.onMenu(MenuAction.Brief)
  else return
  e.preventDefault()
})
