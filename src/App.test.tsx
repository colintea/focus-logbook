import { renderToString } from 'react-dom/server'
import { StaticRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AlertsContext } from './alerts/useAlerts.ts'
import App from './App.tsx'
import { PopOutBar, PopOutSection } from './popout/PopOutBar.tsx'
import { type PopOutControls, PopOutContext } from './popout/usePopOut.ts'
import { SettingsPage } from './pages/SettingsPage.tsx'
import { TimerPage, TimerScreen } from './pages/TimerPage.tsx'
import { BehindContext } from './shell/behind.ts'
import { addressOf, browserTitle, pageAt } from './shell/pages.ts'
import { Shell } from './shell/Shell.tsx'
import { settingsLine, settingsWait, type TroubleLine } from './shell/troubleLine.ts'
import { type ClosedReason, DB_VERSION, type LogbookStorage } from './storage/db.ts'
import { createSessionLog, type SessionLog, STORAGE_WORDS, timerPagePhase } from './storage/sessionLog.ts'
import { SessionLogContext } from './storage/useSessionLog.ts'
import { ANSWER_TIMEOUT_MS, TAB_WORDS, type TabDevice, TIMER_LOCK } from './tabs/tabCoordinator.ts'
import { HISTORY_WORDS } from './stats/history.ts'
import type { CurrentStreak } from './stats/streaks.ts'
import { headerTotal } from './stats/today.ts'
import { FakeNotifier, FakePlayer } from './testing/alerts.ts'
import { FakeLocks, FakeTimeouts } from './testing/fakeTabs.ts'
import { DEEP_WORK, ONLY_POMODORO, POMODORO_AND_DEEP_WORK } from './testing/presets.ts'
import { sessionOn } from './testing/sessions.ts'
import { AZ_104, tagRecord, WRITING } from './testing/tags.ts'
import { chimeToggleStep, chimeToggleView, popOutNumbers, presetSwitcherView } from './timer/popOut.ts'
import { panelStep, PANEL_CLOSED, PANEL_WORDS, presetButton, runPanelCommands } from './timer/presetPanel.ts'
import { clockTimeIn } from './timer/localTime.ts'
import { SETTINGS_LINE_WORDS, SETTINGS_WORDS } from './timer/settings.ts'
import type { NotificationState } from './timer/alerts.ts'
import { SETTINGS_PAGE_AT_REST, type SettingsLog, type SettingsPage as SettingsPageState } from './timer/settingsPage.ts'
import { runTagChoice } from './timer/tagPicker.ts'
import { MAX_TAGS } from './timer/tags.ts'
import { createTimerStore, type TimerStore } from './timer/timerStore.ts'
import { TimerStoreContext } from './timer/useTimer.ts'

afterEach(() => {
  vi.restoreAllMocks()
})

/** Server-renders the app at a URL. StaticRouter is the router made for server rendering. */
function renderAt(location: string): string {
  return renderToString(
    <StaticRouter location={location}>
      <App />
    </StaticRouter>,
  )
}

/**
 * A timer store on a clock the test moves, in Toronto, running a fresh timer;
 * with `loaded: false`, no timer is loaded yet (the session log loads it).
 */
function storeWithClock({ loaded = true } = {}) {
  const clock = { now: Date.parse('2026-12-08T14:00:00Z') }
  const store = createTimerStore(() => ({
    now: clock.now,
    timeZone: 'America/Toronto',
    newId: () => 'session-id',
  }))
  if (loaded) {
    store.load(null, ONLY_POMODORO)
  }
  return { store, clock }
}

/**
 * A started session log on a stand-in database that holds `todaySeconds` of
 * sessions on the date the timer shows, whose saves fail if `failSaves`, and whose
 * saved timer is `savedTimer`, and whose tags and setting records are `tags` and `settings`; with `failPresets`, its presets can't
 * be read; with `failOpen`, the database can't be opened at all; with `closeWith`, the connection then closes under the app for that
 * reason. With `tabs`, it runs on those tab fakes; otherwise uncoordinated.
 * With `sessions`, the database holds those instead of `todaySeconds`.
 */
async function startedLog(
  { store, clock }: { store: TimerStore; clock: { now: number } },
  {
    todaySeconds = 0,
    failSaves = false,
    failPresets = false,
    failOpen = false,
    closeWith = undefined as ClosedReason | undefined,
    savedTimer = undefined as unknown,
    tags = [] as unknown[],
    settings = [] as unknown[],
    sessions = undefined as unknown[] | undefined,
    tabs = undefined as TabDevice | undefined,
  } = {},
): Promise<SessionLog> {
  const storage: LogbookStorage = {
    saveStep: async () => {
      if (failSaves) {
        throw new DOMException('The disk is full.', 'QuotaExceededError')
      }
    },
    saveSessions: async () => undefined,
    readTimer: async () => savedTimer,
    readPresets: async () => {
      if (failPresets) {
        throw new DOMException('The data is damaged.', 'DataError')
      }
      return [...ONLY_POMODORO]
    },
    readTags: async () => [...tags],
    changeTags: async () => undefined,
    readSettings: async () => [...settings],
    saveSetting: async () => undefined,
    changeSession: async () => undefined,
    readNotes: async () => [],
    saveNote: async () => undefined,
    deleteTimer: async () => undefined,
    // One session that passes the session checks (D-135), on the date the timer shows; none for 0.
    readSessions: async () => {
      if (sessions !== undefined) {
        return [...sessions]
      }
      if (todaySeconds === 0) {
        return []
      }
      const startedAt = '2026-12-08T13:00:00.000Z'
      const endedAt = new Date(Date.parse(startedAt) + todaySeconds * 1000).toISOString()
      return [
        {
          id: '00000000-0000-4000-8000-0000000005ed',
          tagId: null,
          startedAt,
          endedAt,
          localDate: store.getSnapshot().view.today,
          timeZone: 'America/Toronto',
          utcOffsetMinutes: -300,
          plannedMinutes: 180,
          focusedSeconds: todaySeconds,
          stretches: [{ start: startedAt, end: endedAt }],
          outcome: 'completed',
        },
      ]
    },
    persistRequestedAt: async () => null,
    setPersistRequestedAt: async () => undefined,
    notificationsAskedAt: async () => null,
    setNotificationsAskedAt: async () => undefined,
    close: () => undefined,
  }
  let closeUnderTheApp: (reason: ClosedReason) => void = () => undefined
  const log = createSessionLog({
    timer: store,
    open: async ({ onClosed }) => {
      if (failOpen) {
        throw new DOMException('IndexedDB is not available.', 'InvalidStateError')
      }
      closeUnderTheApp = onClosed
      return storage
    },
    storageManager: undefined,
    now: () => clock.now,
    tabs,
  })
  log.start()
  await log.settled()
  if (closeWith !== undefined) {
    closeUnderTheApp(closeWith)
  }
  return log
}

/** Server-renders the whole shell at an address, on the given timer store and session log, with a stand-in pop-out if given. */
function renderShell(location: string, store: TimerStore, log: SessionLog = openingLog(store), popOut?: Pick<PopOutControls, 'buttonShown' | 'open'>): string {
  const controls: PopOutControls | null =
    popOut === undefined ? null : { ...popOut, toggle: () => undefined, isOpen: () => popOut.open }
  return renderToString(
    <StaticRouter location={location}>
      <TimerStoreContext value={store}>
        <SessionLogContext value={log}>
          <PopOutContext value={controls}>
            <AlertsContext value={{ player: new FakePlayer(), notifier: new FakeNotifier('default') }}>
              <Shell />
            </AlertsContext>
          </PopOutContext>
        </SessionLogContext>
      </TimerStoreContext>
    </StaticRouter>,
  )
}

/** Text as React's server renderer escapes it. */
const escaped = (text: string): string => text.replaceAll("'", '&#x27;')

/** Text as it was before React's server renderer escaped it. */
const plain = (html: string): string => html.replaceAll('&#x27;', "'")

/** The lines about trouble on a whole page (renderShell), each with its button's words in brackets; each must be in a status region too, once. */
function shownLines(html: string): string[] {
  return [...html.matchAll(/<div class="trouble"><p (?:id="settings-line" )?class="trouble-words" tabindex="-1">([^<]*)<\/p>(?:<button type="button" class="trouble-button">([^<]*)<\/button>)?<\/div>/g)].map(
    ([, words, button]) => {
      expect(html.split(`<p class="visually-hidden" role="status">${words}</p>`)).toHaveLength(2)
      return plain(button === undefined ? words : `${words} [${button}]`)
    },
  )
}

/** The presets' panel, right after the card (slice R5): up to its line under the strip and Delete, its last parts. */
const PANEL = /<\/button><\/div><\/div><\/div>(<div id="presets" class="presets"(?:(?!<\/p>).)*<\/p>(?:<button type="button" class="presets-delete">Delete<\/button><\/div><\/div>|<\/div><\/div>|)<\/div><\/div><\/div>)/

/** The preset's name on the card, or the presets under it. */
const NO_PRESETS = /card-preset|class="presets"/

/** The paper with the note, after the presets' (NotesPaper.tsx). */
const NOTES = /(<div id="notes" class="notes"[^>]*><div class="notes-roll"[^>]*><div class="notes-content"><div class="notes-text"[^>]*><textarea[^>]*>[^<]*<\/textarea><\/div><\/div><\/div><\/div>)/

/** The line right after the card, the presets and the note under it, or null without one there. */
function lineUnderCard(html: string): string | null {
  return html.match(new RegExp(`${PANEL.source}${NOTES.source}<div class="trouble"><p class="trouble-words" tabindex="-1">([^<]*)</p>`))?.[3] ?? null
}

/** The presets' panel (PresetPanel.tsx), or null without one under the card. */
function presetsOf(html: string): string | null {
  return html.match(PANEL)?.[1] ?? null
}

/** The message in the card's place: its title, a real heading, its text and its button's words in brackets; null without one. The whole of a page (renderShell) also holds it in a status region, once. */
function messageOnCard(html: string): string | null {
  const [, title, detail, button] =
    html.match(
      /<div class="card message-card"><div class="message-card-words"><h2 class="message-card-title">([^<]*)<\/h2><p class="message-card-detail">([^<]*)<\/p><\/div>(?:<button type="button" class="message-card-button">([^<]*)<\/button>)?<\/div>/,
    ) ?? []
  if (title === undefined) {
    return null
  }
  if (html.includes('class="app"')) {
    const spoken = html.match(/<p class="visually-hidden" role="status">([^<]*)<\/p>/g)?.filter((region) => region.includes(title)) ?? []
    expect(spoken).toEqual([`<p class="visually-hidden" role="status">${title}. ${detail}${button === TAB_WORDS.moving ? ` ${button}.` : ''}</p>`])
  }
  return plain(`${title}. ${detail}${button === undefined ? '' : ` [${button}]`}`)
}

/** The browser tab's title at an address, with no timer running and nothing read yet. */
function idleTitleAt(path: string): string {
  return browserTitle(pageAt(addressOf(path), { status: 'opening', tags: null, lastReadTags: [], tagsPending: false }), null)
}

/** On the tab fakes, with the lock held by another tab. */
function secondTab() {
  const locks = new FakeLocks()
  void locks.forTab('other').request(TIMER_LOCK, {}, () => new Promise(() => undefined))
  const timeouts = new FakeTimeouts()
  return { timeouts, tabs: { locks: locks.forTab('this'), openChannel: () => undefined, after: timeouts.after, databaseVersion: DB_VERSION } }
}

/** A session log not started yet: the database still opening, as on the first render. */
function openingLog(store: TimerStore): SessionLog {
  return createSessionLog({ timer: store, open: () => new Promise(() => undefined), storageManager: undefined, now: () => 0 })
}

/** Server-renders the timer page alone, on the given timer store and session log. */
function renderTimerPage(store: TimerStore, log: SessionLog = openingLog(store)): string {
  return renderToString(
    <TimerStoreContext value={store}>
      <SessionLogContext value={log}>
        <TimerPage />
      </SessionLogContext>
    </TimerStoreContext>,
  )
}

/** The line under a break's name on the card, or null without it. */
function upNextLine(html: string): string | null {
  return html.match(/<p class="card-next">([^<]*)<\/p>/)?.[1] ?? null
}

/** The words on the card's buttons, in order: only the ones that show. */
function buttonsOf(html: string): string[] {
  const row = html.match(/<div class="card-buttons">(.*?)<\/div>/)?.[1] ?? ''
  // Without the icon of the Notes button.
  return [...row.replace(/<svg.*?<\/svg>/g, '').matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map((match) => match[1])
}

/** The states of the card's dots, in order. */
function dotsOf(html: string): string[] {
  return [...html.matchAll(/<svg class="card-dot" data-state="([a-z]+)"/g)].map((match) => match[1])
}

/** The opening <a> tag of the link to a path. */
function linkTo(html: string, path: string): string | undefined {
  return html.match(/<a\b[^>]*>/g)?.find((tag) => tag.includes(`href="${path}"`))
}

/** The first opening tag of an element with this name whose attributes contain `needle`. */
function openingTag(html: string, name: string, needle: string): string | undefined {
  return html.match(new RegExp(`<${name}\\b[^>]*>`, 'g'))?.find((tag) => tag.includes(needle))
}

/** Server-renders the Settings page alone, on the given session log, as the shell shows it once the app has been open for a while, with the notification permission given (not asked yet by default). */
function renderSettingsPage(log: SessionLog, permission: NotificationState = 'default'): string {
  const snapshot = log.getSnapshot()
  return renderToString(
    <SessionLogContext value={log}>
      <AlertsContext value={{ player: new FakePlayer(), notifier: new FakeNotifier(permission) }}>
        <SettingsPage trouble={settingsLine(snapshot, timerPagePhase(snapshot, true), true)} waits={settingsWait(snapshot, true)} />
      </AlertsContext>
    </SessionLogContext>,
  )
}

describe('App', () => {
  it('renders the shell with the Wellspent wordmark, and no timer until the saved one has been read (D-88)', () => {
    // A server render is the first render: nothing has been read yet.
    const html = renderAt('/')

    expect(html).toContain('<p class="sidebar-brand">Wellspent</p>')
    expect(html).toContain('<section class="timer" data-mode="focus" aria-labelledby="timer-heading">')
    expect(html).not.toContain('role="timer"')
    expect(html).not.toContain('25:00')
    expect(html).not.toContain('Start focus')
    expect(html).not.toContain('Keyboard shortcuts')
    // The line that it is loading comes only after half a second (R4: C7).
    expect(html).not.toContain(STORAGE_WORDS.loading)
    expect(html).not.toContain(TAB_WORDS.elsewhere)
  })

  it('renders the timer page on a fresh focus timer once it is loaded', () => {
    const html = renderTimerPage(storeWithClock().store)

    // The words beside the dots and the time, each as an element's whole text.
    expect(html).toContain('<p class="card-sessions-label">Session 1 of 4</p>')
    expect(html).toMatch(/>25:00</)
    // The button is its words, with no icon, and there is nothing to stop yet (C4).
    expect(buttonsOf(html)).toEqual(['Notes', 'Start focus'])
    // During focus the tag pill is under the name, not Up next (D-101).
    expect(html).not.toContain('Up next')
    expect(html).toMatch(/<div class="card-side"><input [^>]*\/><div class="card-choices"><button type="button" class="card-tag"/)
  })

  it('puts the quiet "Add a tag" pill under the name with no tag chosen: named "Add a tag", a timer control that opens a closed dialog (D-101, D-108)', () => {
    const html = renderTimerPage(storeWithClock().store)
    expect(html).toMatch(
      /<button type="button" class="card-tag" data-chosen="false" aria-label="Add a tag" aria-haspopup="dialog" aria-expanded="false" data-timer-control=""><span class="card-tag-text">Add a tag<\/span><\/button>/,
    )
    // The picker is in the page only while it is open.
    expect(html).not.toContain('class="tag-picker"')
    expect(html).not.toContain('role="dialog"')
  })

  it('shows the chosen tag in the pill: named "Tag: AZ-104 study. Change tag", with no icon (D-101, C6)', async () => {
    const timer = storeWithClock()
    const log = await startedLog(timer, { tags: [AZ_104, WRITING] })
    expect(timer.store.setTag(AZ_104.id)).toBeNull()
    const html = renderTimerPage(timer.store, log)
    expect(html).toMatch(
      /<button type="button" class="card-tag" data-chosen="true" aria-label="Tag: AZ-104 study. Change tag" aria-haspopup="dialog" aria-expanded="false" data-timer-control=""><span class="card-tag-text">AZ-104 study<\/span><\/button>/,
    )
  })

  it('reads a tag choice out politely from the timer’s status region: "AZ-104 study chosen" (D-107)', async () => {
    const timer = storeWithClock()
    const log = await startedLog(timer, { tags: [AZ_104, WRITING] })
    expect(runTagChoice(timer.store, { type: 'choose', tagId: AZ_104.id, announcement: 'AZ-104 study chosen' })).toBeNull()
    const html = renderTimerPage(timer.store, log)
    expect(html).toContain('<p class="visually-hidden" role="status">AZ-104 study chosen</p>')
    expect(html.match(/AZ-104 study chosen/g)).toHaveLength(1)
  })

  it('puts the preset’s name beside the tag, named "Preset: Pomodoro", with what it holds as its description, for screen readers only (C1 to C3, D-180)', () => {
    const html = renderTimerPage(storeWithClock().store)
    const button = html.match(/<\/button>(<button type="button" class="card-preset".*?<\/button>)<\/div><\/div><button type="button" class="card-clock/)?.[1]
    expect(button).toMatch(
      /^<button type="button" class="card-preset" data-shown="true" aria-label="Preset: Pomodoro" aria-expanded="false" aria-controls="presets" aria-describedby="card-preset-description" data-timer-control="" data-preset-control="">/,
    )
    expect(button).toContain('<span class="card-preset-text">Pomodoro</span>')
    expect(button).toContain('<span id="card-preset-description" hidden="">Preset: 25 min focus, 5 min break, 15 min long break after 4 sessions (E)</span>')
  })

  it('it reads "Just this once" while such a length is set, and its description has no "(E)" with the keys off (C2, C3)', async () => {
    const timer = storeWithClock({ loaded: false })
    const log = await startedLog(timer, { settings: [{ name: 'keyboardShortcuts', value: false, updatedAt: '2026-12-08T13:00:00.000Z' }] })
    timer.store.editLength(40)
    const html = renderTimerPage(timer.store, log)
    expect(html).toContain('aria-label="Preset: Just this once"')
    expect(html).toContain('<span class="card-preset-text">Just this once</span>')
    expect(html).toContain(`<span id="card-preset-description" hidden="">${presetButton(timer.store.getSnapshot().state, false).description}</span>`)
    expect(html).not.toContain('(E)')
  })

  it('once a session starts it is still there, but nothing can reach it; on a break it is gone (C1)', () => {
    const { store, clock } = storeWithClock()
    store.act('start')
    expect(renderTimerPage(store)).toMatch(/class="card-preset" data-shown="false" inert=""/)
    store.act('pause')
    expect(renderTimerPage(store)).toMatch(/class="card-preset" data-shown="false" inert=""/)
    store.act('resume')
    clock.now += 25 * 60 * 1000
    store.tick()
    expect(renderTimerPage(store)).not.toContain('card-preset')
  })

  it('has the presets under the card, closed, where nothing in them can be focused or read out (P3)', () => {
    const presets = presetsOf(renderTimerPage(storeWithClock().store))
    expect(presets).toMatch(/^<div id="presets" class="presets" data-open="false" data-timer-control="" data-preset-control=""><div class="presets-roll" inert="">/)
  })

  it('in them: the one in use as a field, the others as buttons, a plus, the four numbers, and Delete, but not with one left (P4)', () => {
    const { store } = storeWithClock({ loaded: false })
    store.load(null, POMODORO_AND_DEEP_WORK)
    const two = presetsOf(renderTimerPage(store))
    expect(two).toMatch(/<div class="presets-names" role="group" aria-label="Preset">.*<input [^>]*aria-label="Preset name"[^>]*value="Pomodoro"\/>.*<span class="presets-cut" data-may-be-cut="">Deep work<\/span><span class="tooltip tooltip-inside" aria-hidden="true">Deep work<\/span><\/button><button [^>]*aria-label="New preset"/)
    expect([...(two ?? '').matchAll(/<span class="presets-label">([^<]*)<\/span>/g)].map(([, label]) => label)).toEqual(['Focus', 'Short break', 'Sessions', 'Long break'])
    expect(two).toContain('<span aria-hidden="true">4 sessions with breaks take 2h 10m.</span><span class="visually-hidden">4 sessions with breaks take 2 hours 10 minutes.</span>')
    expect(two).toContain('class="presets-delete"')

    const one = presetsOf(renderTimerPage(storeWithClock().store))
    expect(one).toContain('aria-label="Preset name"')
    expect(one).not.toContain('presets-delete')
  })

  it('is one line while the presets can’t be read: no names, no numbers and no plus, and the clock still opens "Just this once" (U1)', async () => {
    const timer = storeWithClock({ loaded: false })
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const html = renderTimerPage(timer.store, await startedLog(timer, { failPresets: true }))
    expect(html).toContain(`<div class="presets-content"><p class="presets-unread">${escaped(PANEL_WORDS.unread)}</p></div></div></div>`)
    expect(html).not.toMatch(/presets-(name|number|strip|foot)|Preset name|New preset/)
    expect(html).toMatch(/<button type="button" class="card-clock card-clock-button[^>]*aria-haspopup="dialog"/)
  })

  it('reads a pick out politely, from the timer’s status region: "Deep work selected", never as an alert (D-99)', () => {
    const { store } = storeWithClock({ loaded: false })
    store.load(null, POMODORO_AND_DEEP_WORK)
    const pick = panelStep({ ...PANEL_CLOSED, open: true }, { type: 'pick', presetId: DEEP_WORK.id }, { state: store.getSnapshot().state, unread: false })
    runPanelCommands(store, pick.commands)
    const html = renderTimerPage(store)
    expect(html).toContain('<p class="visually-hidden" role="status">Deep work selected</p>')
    expect(html.match(/Deep work selected/g)).toHaveLength(1)
    expect(html).toContain('aria-label="Preset: Deep work"')
  })

  it('shows no presets before the saved timer is read (D-88)', () => {
    expect(renderTimerPage(storeWithClock({ loaded: false }).store)).not.toMatch(NO_PRESETS)
  })

  it('keeps Up next in one element, with all of a long name for screen readers: the "…" is only drawn (C7)', async () => {
    const timer = storeWithClock()
    timer.store.setTaskName('W'.repeat(120))
    timer.store.act('start')
    timer.clock.now += 25 * 60 * 1000
    timer.store.tick()

    expect(renderTimerPage(timer.store)).toContain(`<p class="card-next">Up next: ${'W'.repeat(120)}</p></div>`)
  })

  it('shows no Today total until the saved sessions are read, and says nothing about saving', () => {
    const html = renderAt('/')

    expect(html).not.toContain('timer-today')
    expect(html).not.toContain('class="trouble"')
    expect(html).not.toContain('On this device')
    expect(html).not.toContain('Not saving')
  })

  it("shows Today's total at the right of the title, for the eye and in words for screen readers (D-82, H1)", async () => {
    const timer = storeWithClock({ loaded: false })
    const html = renderTimerPage(timer.store, await startedLog(timer, { todaySeconds: 75 * 60 }))
    const header = html.match(/<header class="page-header">.*?<\/header>/)?.[0]

    // After the title. "1h 15m" is for the eye; screen readers get it in words.
    expect(header).toMatch(
      /<\/h1><\/div><p class="timer-today"><span aria-hidden="true">1h 15m focused<\/span><span class="visually-hidden">1 hour 15 minutes focused<\/span><\/p><\/header>$/,
    )
    expect(html).not.toContain(escaped(STORAGE_WORDS.saveFailed))
  })

  it('shows no total at zero (H1)', async () => {
    const timer = storeWithClock({ loaded: false })
    const log = await startedLog(timer)
    expect(log.getSnapshot().todaySeconds).toBe(0)
    expect(renderTimerPage(timer.store, log)).not.toMatch(/timer-today|focused|\b0m/)
  })

  // The streak left with the footer: it is on History and in the pop-out (H2). Today only has the reminder (D-159, slice R3b).
  describe('the Today page speaks of the streak only while it is at risk', () => {
    /** The page with sessions on these dates; the timer shows Tuesday, December 8, 2026. */
    async function pageWith(...dates: string[]): Promise<{ readonly html: string; readonly streak: CurrentStreak | null }> {
      const timer = storeWithClock({ loaded: false })
      const log = await startedLog(timer, { sessions: dates.map((date) => sessionOn(date, { start: `${date}T10:00:00.000Z` })) })
      return { html: renderTimerPage(timer.store, log), streak: log.getSnapshot().streak }
    }

    it('going: 2 days, with the total beside the title', async () => {
      const { html, streak } = await pageWith('2026-12-07', '2026-12-08')
      expect(streak).toEqual({ days: 2, state: 'going' })
      expect(html).not.toMatch(/streak|2 days/i)
      expect(html).toContain('<p class="timer-today">')
    })

    it('at risk: "2 days in a row. Focus today to keep it going.", and not the word "streak" (E2)', async () => {
      const { html, streak } = await pageWith('2026-12-06', '2026-12-07')
      expect(streak).toEqual({ days: 2, state: 'at_risk' })
      expect(html).toContain('<p class="timer-line"><strong>2 days</strong> in a row. Focus today to keep it going.</p>')
      expect(html).not.toMatch(/streak/i)
    })

    it('0: never "0 days"', async () => {
      const { html, streak } = await pageWith('2026-12-01')
      expect(streak).toEqual({ days: 0, state: 'none' })
      expect(html).not.toMatch(/streak|0 days/i)
    })

    it('a day of one tagged session: its time counts in the total, whatever its tag (D-125)', async () => {
      const timer = storeWithClock({ loaded: false })
      const log = await startedLog(timer, { sessions: [sessionOn('2026-12-08', { start: '2026-12-08T10:00:00.000Z', tagId: AZ_104.id })] })
      const html = renderTimerPage(timer.store, log)
      expect(html).toContain(headerTotal(log.getSnapshot().todaySeconds)?.text)
      expect(html).not.toMatch(/streak|1 day/i)
    })

    it('the total is plain text, not a link, and no live region: a change is never announced', async () => {
      const total = (await pageWith('2026-12-08')).html.match(/<p class="timer-today">.*?<\/p>/)?.[0]
      expect(total).toBeDefined()
      expect(total).not.toMatch(/<a\b|<button|role=|aria-live/)
    })

    it('hides the total while the saved sessions can’t be read, and never shows "0m" then', async () => {
      const dates = { sessions: [sessionOn('2026-12-07'), sessionOn('2026-12-08', { start: '2026-12-08T10:00:00.000Z' })] }
      const opening = storeWithClock()
      expect(renderTimerPage(opening.store)).not.toMatch(/timer-today|focused|\b0m/)
      for (const why of [{ failOpen: true }, { closeWith: 'newer_version' }, { closeWith: 'closed_by_browser' }] as const) {
        const timer = storeWithClock({ loaded: false })
        expect(renderTimerPage(timer.store, await startedLog(timer, { ...dates, ...why }))).not.toMatch(/timer-today|focused|\b0m/)
      }
    })
  })

  it('says in words, under the card, that a session could not be saved (D-85, H3)', async () => {
    const { store, clock } = storeWithClock({ loaded: false })
    const log = await startedLog({ store, clock }, { failSaves: true })
    store.act('start')
    clock.now += 25 * 60 * 1000
    store.tick()
    await log.settled()

    const html = renderShell('/', store, log)

    expect(lineUnderCard(html)).toBe(escaped(STORAGE_WORDS.saveFailed))
    expect(shownLines(html)).toEqual(["Your last session isn't saved yet. Keep this tab open. [Try again]"])
  })

  it('says on the Today page that sessions aren’t saved, and hides Today, when the database cannot be opened (D-82, D-85)', async () => {
    const timer = storeWithClock({ loaded: false })
    const { store } = timer
    const log = await startedLog(timer, { todaySeconds: 75 * 60, failOpen: true })

    expect(shownLines(renderShell('/', store, log))).toEqual(["Your sessions aren't being saved right now. [Try again]"])
    expect(renderTimerPage(store, log)).not.toContain('timer-today')
    // A fresh timer runs.
    expect(renderTimerPage(store, log)).toMatch(/>25:00</)
  })

  it.each([
    ['newer_version', 'Wellspent was updated. Reload this tab and your timer carries on. [Reload tab]', "This tab can't save your time. Press Use here in a new one. [Open a new tab]"],
    ['closed_by_browser', "Your sessions aren't being saved right now. [Try again]", "Your last session isn't saved yet. Keep this tab open. [Try again]"],
  ] as const)(
    'after the connection closes (%s): the reason on the Today page, Today hidden, and a session ending afterwards is reported not saved, alone (D-85)',
    async (reason, sentence, afterwards) => {
      const { store, clock } = storeWithClock({ loaded: false })
      const log = await startedLog({ store, clock }, { todaySeconds: 75 * 60, closeWith: reason })

      expect(shownLines(renderShell('/', store, log))).toEqual([sentence])
      expect(renderTimerPage(store, log)).not.toContain('timer-today')

      store.act('start')
      clock.now += 25 * 60 * 1000
      store.tick()
      await log.settled()

      const html = renderShell('/', store, log)
      expect(shownLines(html)).toEqual([afterwards])
      expect(html).not.toContain('timer-today')
    },
  )

  it("says \"Couldn't restore your last timer.\" in words and in a status region, until the next Start: a letter in the name leaves it (D-87, T1)", async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const timer = storeWithClock({ loaded: false })
    const log = await startedLog(timer, { savedTimer: { version: 99 } })

    const words = escaped(STORAGE_WORDS.restoreFailed)
    const html = renderShell('/', timer.store, log)
    expect(lineUnderCard(html)).toBe(words)
    expect(shownLines(html)).toEqual(["Couldn't restore your last timer."])
    expect(html).toMatch(/>25:00</)

    timer.store.setTaskName('R')
    expect(lineUnderCard(renderShell('/', timer.store, log))).toBe(words)
    timer.store.act('start')
    expect(renderTimerPage(timer.store, log)).not.toContain(words)
  })

  it('while the upgrade waits for an older tab, says to close other tabs, in words and in a status region, and shows no timer (D-88)', async () => {
    const { store } = storeWithClock({ loaded: false })
    const log = createSessionLog({
      timer: store,
      open: ({ onBlocked }) => {
        onBlocked()
        return new Promise(() => undefined)
      },
      storageManager: undefined,
      now: () => 0,
    })
    log.start()
    await vi.waitFor(() => expect(log.getSnapshot().status).toBe('upgrade_blocked'))

    const html = renderShell('/', store, log)
    expect(messageOnCard(html)).toBe("Close other Wellspent tabs to finish updating. This one carries on by itself once they're closed.")
    expect(shownLines(html)).toEqual([])
    expect(html).not.toContain('role="timer"')
    expect(html).not.toContain('Keyboard shortcuts')
  })

  it('in a tab that waits, shows the message with Use here instead of the timer and the shortcuts; Today stays (D-81)', async () => {
    // Another tab holds the lock.
    const locks = new FakeLocks()
    void locks.forTab('other').request(TIMER_LOCK, {}, () => new Promise(() => undefined))
    const timeouts = new FakeTimeouts()
    const timer = storeWithClock({ loaded: false })
    const log = await startedLog(timer, {
      todaySeconds: 30 * 60,
      tabs: { locks: locks.forTab('this'), openChannel: () => undefined, after: timeouts.after, databaseVersion: DB_VERSION },
    })
    await vi.waitFor(() => expect(log.getSnapshot().tab).toBe('waiting'))

    const html = renderShell('/', timer.store, log)
    expect(messageOnCard(html)).toBe('Wellspent is open in another tab. The timer is in that tab. [Use here]')
    expect(html).not.toContain('role="timer"')
    expect(html).not.toContain('Start focus')
    expect(html).not.toContain('Keyboard shortcuts')
    // The presets come with the timer (D-90): they change only in the tab that runs it.
    expect(html).not.toMatch(NO_PRESETS)
    expect(html).toContain('<p class="timer-today">')

    // Use here, and no answer within about 3 seconds: say to close that tab.
    log.askForTimer()
    expect(messageOnCard(renderShell('/', timer.store, log))).toBe('Wellspent is open in another tab. The timer is in that tab. [Moving it here]')
    timeouts.advance(ANSWER_TIMEOUT_MS)
    expect(log.getSnapshot().tab).toBe('no_answer')
    expect(messageOnCard(renderShell('/', timer.store, log))).toBe("The other tab isn't answering. Close it to use the timer here.")
  })

  it('in a tab that is out of date, says to reload with a Reload tab button, and offers no Use here, timer or shortcuts (D-95)', async () => {
    // Another tab holds the lock; then a newer version upgrades the database, and this waiting tab steps back.
    const locks = new FakeLocks()
    void locks.forTab('other').request(TIMER_LOCK, {}, () => new Promise(() => undefined))
    const timer = storeWithClock({ loaded: false })
    const log = await startedLog(timer, {
      closeWith: 'newer_version',
      tabs: { locks: locks.forTab('this'), openChannel: () => undefined, after: new FakeTimeouts().after, databaseVersion: DB_VERSION },
    })
    await vi.waitFor(() => expect(log.getSnapshot().tab).toBe('out_of_date'))

    const html = renderShell('/', timer.store, log)
    expect(messageOnCard(html)).toBe('Wellspent was updated in another tab. Reload this tab to use the timer here. [Reload tab]')
    expect(html).not.toContain(TAB_WORDS.useHere)
    expect(html).not.toContain('role="timer"')
    expect(html).not.toContain('Keyboard shortcuts')
    expect(html).not.toMatch(NO_PRESETS)
    expect(html).not.toContain('timer-today')
    // The message says it all: "aren't being saved" is only for the tab that has the timer.
    expect(shownLines(html)).toEqual([])
  })

  it('marks only the current page in the sidebar', () => {
    const html = renderAt('/history')

    expect(html).toContain('<h1 class="page-title" tabindex="-1">History</h1>')
    expect(linkTo(html, '/history')).toContain('aria-current="page"')
    expect(linkTo(html, '/')).not.toContain('aria-current')
  })

  it('/tags, the old Tags page, has nothing of its own: it goes to Today, with no name in the browser tab on the way (D-186)', () => {
    const html = renderAt('/tags')

    expect(html).toMatch(/<main class="app-page-area"><div class="app-page"><\/div><\/main>/)
    expect(html).not.toContain('aria-current')
    expect(idleTitleAt('/tags')).toBe('Wellspent')
  })

  it('leaves the key out of what the preset’s name says while keyboard shortcuts are off; the total stays (D-115, C6)', async () => {
    const descriptionWith = async (settings: unknown[]) => {
      const timer = storeWithClock({ loaded: false })
      const html = renderTimerPage(timer.store, await startedLog(timer, { todaySeconds: 30 * 60, settings }))
      expect(html).toContain('30m focused')
      return html.match(/<span id="card-preset-description" hidden="">([^<]*)<\/span>/)?.[1]
    }
    const holds = 'Preset: 25 min focus, 5 min break, 15 min long break after 4 sessions'
    expect(await descriptionWith([])).toBe(`${holds} (E)`)
    expect(await descriptionWith([{ name: 'keyboardShortcuts', value: false, updatedAt: '2026-12-08T13:00:00.000Z' }])).toBe(holds)
  })

  it('serves the Settings page at /settings, titled "Settings · Wellspent" and marked in the sidebar; only its heading shows until the settings are read', () => {
    const html = renderAt('/settings')

    expect(html).toContain('<h1 class="page-title" tabindex="-1">Settings</h1>')
    expect(linkTo(html, '/settings')).toContain('aria-current="page"')
    expect(idleTitleAt('/settings')).toBe('Settings · Wellspent')
    // Neither the switches nor the "can't be changed" message flash while the database opens.
    expect(html).not.toContain('role="switch"')
    expect(html).not.toContain(escaped(SETTINGS_LINE_WORDS.cantRead))
    expect(html).not.toContain('Coming later')
  })

  it('shows Alerts, Appearance, Keyboard and Your data, in that order, with both settings on by default (spec 6.7, P1, P2)', async () => {
    const timer = storeWithClock()
    const html = renderSettingsPage(await startedLog(timer))

    expect(html.match(/<h2 [^>]*class="settings-heading">[^<]*<\/h2>/g)).toEqual([
      '<h2 id="settings-alerts-heading" class="settings-heading">Alerts</h2>',
      '<h2 id="settings-appearance-heading" class="settings-heading">Appearance</h2>',
      '<h2 id="settings-keyboard-heading" class="settings-heading">Keyboard</h2>',
      '<h2 id="settings-data-heading" class="settings-heading">Your data</h2>',
    ])
    expect(html).toContain('<section class="settings-section" aria-labelledby="settings-alerts-heading">')
    expect([...html.matchAll(/class="settings-words">([^<]*)/g)].map(([, words]) => words)).toEqual(['Chime', 'Notifications', 'Theme', 'Shortcuts', 'Saved in this browser'])
    // Every control, in Tab order, by its name.
    expect([...html.matchAll(/<button [^>]*?(?:aria-label="([^"]*)"[^>]*)?>(?:<svg.*?<\/svg>)?([^<]*)<\/button>/g)].map(([, name, words]) => name ?? words)).toEqual([
      'Play the chime',
      'Chime',
      'Turn on notifications',
      'Light',
      'Dark',
      'Auto',
      'Keyboard shortcuts',
    ])
    expect(html.match(/role="switch"[^>]*aria-checked="true"/g)).toHaveLength(2)
    expect(html).not.toMatch(/aria-disabled|class="trouble"|has-tooltip/)
    // Your data has no button yet (phase 3).
    expect(html.slice(html.indexOf('settings-data-heading"'))).not.toContain('<button')
  })

  it('the theme is three buttons in a group called "Theme", Auto pressed while nothing was picked (P7)', async () => {
    const html = renderSettingsPage(await startedLog(storeWithClock()))
    expect(html).toContain(
      '<span id="settings-theme-label" class="settings-words">Theme</span><div class="settings-theme" role="group" aria-labelledby="settings-theme-label" data-choice="auto"><span class="settings-theme-chosen" aria-hidden="true"></span><button type="button" class="settings-theme-part" aria-pressed="false">Light</button><button type="button" class="settings-theme-part" aria-pressed="false">Dark</button><button type="button" class="settings-theme-part" aria-pressed="true">Auto</button></div>',
    )
  })

  it('a stored value that is off shows as off, and the keys that do nothing then fade, but not Esc and Undo (P6)', async () => {
    const off = { name: 'keyboardShortcuts', value: false, updatedAt: '2026-12-08T13:00:00.000Z' }
    const fadedIn = async (settings: unknown[]) => {
      const html = renderSettingsPage(await startedLog(storeWithClock(), { settings }))
      const keys = [...html.matchAll(/<li data-faded="(true|false)"><kbd>([^<]*)<\/kbd>/g)].map(([, faded, key]) => [key, faded === 'true'])
      return { shortcuts: openingTag(html, 'button', 'Keyboard shortcuts'), chime: openingTag(html, 'button', 'aria-label="Chime"'), keys }
    }
    const isOff = await fadedIn([off])
    expect(isOff.shortcuts).toContain('aria-checked="false"')
    expect(isOff.chime).toContain('aria-checked="true"')
    expect(isOff.keys).toEqual([['Space', true], ['S', true], ['E', true], ['T', true], ['N', true], ['D', true], ['Esc', false], ['Ctrl+Z', false]])
    expect((await fadedIn([])).keys.map(([, faded]) => faded)).not.toContain(true)
  })

  it('in a tab that went out of date: the line, and both switches outlines with the last values read; the rest works (L1, L3, P5)', async () => {
    const timer = storeWithClock()
    const off = { name: 'keyboardShortcuts', value: false, updatedAt: '2026-12-08T13:00:00.000Z' }
    const log = await startedLog(timer, { settings: [off], closeWith: 'newer_version' })
    expect(log.getSnapshot()).toMatchObject({ settings: null, lastReadSettings: { chime: true, keyboardShortcuts: false } })
    const html = renderShell('/settings', timer.store, log)

    // The tab with the timer says the same as on Today.
    expect(shownLines(html)).toEqual(['Wellspent was updated. Reload this tab and your timer carries on. [Reload tab]'])
    expect(html).toContain('<p id="settings-line" class="trouble-words"')
    expect(openingTag(html, 'button', 'Keyboard shortcuts')).toMatch(/aria-checked="false" aria-describedby="setting-keyboardShortcuts-hint settings-line" aria-disabled="true"/)
    expect(openingTag(html, 'button', 'aria-label="Chime"')).toMatch(/aria-checked="true" aria-describedby="setting-chime-hint settings-line" aria-disabled="true"/)
    expect(html.match(/aria-disabled/g)).toHaveLength(2)
    expect(html).toContain('aria-label="Turn on notifications"')
    // The old page's notice is the old pop-out's now.
    expect(html).not.toContain(escaped(SETTINGS_WORDS.unreadable))
  })

  it('both switches stay outlines while there is a line, also once the settings are back: they go together (L3, L5)', async () => {
    const log = await startedLog(storeWithClock())
    expect(log.getSnapshot().settings).not.toBeNull()
    const pageWith = (trouble: TroubleLine | null): string =>
      renderToString(
        <SessionLogContext value={log}>
          <AlertsContext value={{ player: new FakePlayer(), notifier: new FakeNotifier('default') }}>
            <SettingsPage trouble={trouble} waits={false} />
          </AlertsContext>
        </SessionLogContext>,
      )
    expect(pageWith({ text: SETTINGS_LINE_WORDS.loading, action: null }).match(/aria-disabled="true"/g)).toHaveLength(2)
    expect(pageWith(null)).not.toContain('aria-disabled')
  })

  it('with no database at all: only the title at first, then the line with Try again, over the defaults (L4)', async () => {
    const timer = storeWithClock()
    const log = await startedLog(timer, { failOpen: true })
    const atFirst = renderShell('/settings', timer.store, log)
    expect(shownLines(atFirst)).toEqual([])
    expect(atFirst).not.toMatch(/settings-section|role="switch"/)

    const html = renderSettingsPage(log)
    expect(html).toContain(`>${escaped(SETTINGS_LINE_WORDS.cantRead)}</p><button type="button" class="trouble-button">Try again</button>`)
    expect(html.match(/role="switch"[^>]*aria-checked="true"[^>]*aria-disabled="true"/g)).toHaveLength(2)
  })

  it('shows "Nothing here" with a link to Today for unknown paths', () => {
    const html = renderAt('/no-such-page')

    expect(html).toContain('<h1 class="page-title" tabindex="-1">Nothing here</h1>')
    expect(html).toContain(`<p class="page-say">${escaped("This page doesn't exist. It might be a tag you deleted.")}</p>`)
    expect(html).toContain('<a class="page-link" href="/" data-discover="true">Go to Today</a>')
  })
})

/** Server-renders the pop-out's bar alone on the given timer store, as the main tab draws it into the pop-out (D-117). */
function renderPopOutBar(store: TimerStore): string {
  // The bar uses its window only in effects and handlers, which a server render never runs.
  const popOutWindow = {} as Window
  return renderToString(
    <TimerStoreContext value={store}>
      <SessionLogContext value={openingLog(store)}>
        <PopOutBar window={popOutWindow} />
      </SessionLogContext>
    </TimerStoreContext>,
  )
}

// Handoff 4.2, 4.5, 4.13 (D-175): the list, the line and going quiet, from the real store and session log.
describe('around the card (slice R3b)', () => {
  /** What shows under Today's title, in order: the card or the message in its place, the line, and the list with its rows. */
  function under(html: string): string[] {
    const parts = html.matchAll(/<div class="(card(?: message-card)?)"|<p class="(trouble-words|timer-line)"[^>]*>(.*?)<\/p>|<h2 class="finished-heading">([^<]*)|<button type="button" class="finished-hit"[^>]* aria-label="([^"]*)"/g)
    return [...parts].map(([, place, line, words, heading, row]) => place ?? heading ?? row ?? plain(`${line}: ${words}`))
  }

  /** Start times as this machine's Node writes them: the app leaves it to the browser. */
  const clockAt = (iso: string): string => clockTimeIn(Date.parse(iso), 'America/Toronto', undefined)

  const TODAYS = [
    sessionOn('2026-12-08', { start: '2026-12-08T10:00:00.000Z', taskName: 'Reply to emails' }),
    sessionOn('2026-12-08', { start: '2026-12-08T11:00:00.000Z', taskName: 'Choose the tag colors', tagId: AZ_104.id }),
  ]
  const ROWS = [
    `Choose the tag colors, AZ-104 study, ${clockAt('2026-12-08T11:00:00.000Z')}, 25 minutes`,
    `Reply to emails, ${clockAt('2026-12-08T10:00:00.000Z')}, 25 minutes`,
  ]
  /** Two days in a row until yesterday. */
  const AT_RISK = [sessionOn('2026-12-06'), sessionOn('2026-12-07')]
  const FIRST_VISIT = 'timer-line: Finished sessions show up here.'
  const REMINDER = 'timer-line: <strong>2 days</strong> in a row. Focus today to keep it going.'

  async function page(options: Parameters<typeof startedLog>[1]) {
    const timer = storeWithClock({ loaded: false })
    const log = await startedLog(timer, { tags: [AZ_104, WRITING], ...options })
    return { ...timer, log, html: renderTimerPage(timer.store, log) }
  }

  /** A tab that waits while another one has the timer. */
  function waiting(): { readonly tabs: TabDevice } {
    const locks = new FakeLocks()
    void locks.forTab('other').request(TIMER_LOCK, {}, () => new Promise(() => undefined))
    return { tabs: { locks: locks.forTab('this'), openChannel: () => undefined, after: new FakeTimeouts().after, databaseVersion: DB_VERSION } }
  }

  it('the list, under the card: its heading, and the newest first', async () => {
    expect(under((await page({ sessions: TODAYS })).html)).toEqual(['card', 'Finished', ...ROWS])
  })

  it('a row for the eye: the check, the name and the tag, the start and the length; one button, closed, that says all of it once, nothing else to press or to Tab to, and none drops in when the page opens (O1, O2, O4)', async () => {
    const { html } = await page({ sessions: TODAYS })
    const list = html.match(/<section class="finished".*?<\/section>/)?.[0] ?? ''
    expect(list).toMatch(/^<section class="finished" aria-label="Finished today"><h2 class="finished-heading">Finished<\/h2><ul class="finished-list" data-hours="false">/)
    expect(list).toContain(
      '<span class="finished-words" aria-hidden="true" data-wraps="true"><span class="finished-name">Choose the tag colors</span><span class="finished-meta"><span class="finished-tag">AZ-104 study</span></span></span>' +
        `<span class="finished-start tabular-nums" aria-hidden="true">${clockAt('2026-12-08T11:00:00.000Z')}</span>` +
        '<span class="finished-length tabular-nums" aria-hidden="true">25m</span>',
    )
    expect(list).toContain('<span class="finished-name">Reply to emails</span></span>')
    const rows = list.match(/<li .*?<\/li>/g) ?? []
    expect(rows).toHaveLength(2)
    rows.forEach((row, index) => {
      // The row itself. There is nothing under it to focus or to hear: its paper comes with opening it (R7b).
      const [, top = ''] = /^<li class="finished-row" data-joined="false" data-open="false">(<div class="finished-top">(?:(?!<\/?div).)*<\/div>)<\/li>$/.exec(row) ?? []
      expect(top).toMatch(new RegExp(`^<div class="finished-top"><button type="button" class="finished-hit" data-session="[^"]+" aria-expanded="false" aria-label="${ROWS[index]}"></button><svg [^>]*aria-hidden="true">`))
      expect(top.match(/<button|<textarea|<input|<a\b|tabindex/gi)).toEqual(['<button'])
      // Apart from the button, all of it is for the eye only.
      expect(top.match(/<span class="finished-(?:words|start|length)[^"]*" aria-hidden="true"/g)).toHaveLength(3)
      expect(top).not.toMatch(/role=|aria-live|visually-hidden/)
    })
    expect(list).not.toMatch(/data-joined="true"|data-open="true"/i)
  })

  it('the lengths get the wider column when one is an hour or more (S4)', async () => {
    const long = sessionOn('2026-12-08', { start: '2026-12-08T10:00:00.000Z', focusedSeconds: 175 * 60 })
    expect((await page({ sessions: [long] })).html).toContain('<ul class="finished-list" data-hours="true">')
  })

  it('with nothing finished today there is no heading (S5): the line for a first visit, the reminder, or only the card (E1 to E3)', async () => {
    expect(under((await page({})).html)).toEqual(['card', FIRST_VISIT])
    expect(under((await page({ sessions: AT_RISK })).html)).toEqual(['card', REMINDER])
    expect(under((await page({ sessions: [sessionOn('2026-12-07')] })).html)).toEqual(['card'])
  })

  it('the reminder stays when a session starts, and while it runs or is paused (E5)', async () => {
    const { store, log } = await page({ sessions: AT_RISK })
    for (const action of ['start', 'pause'] as const) {
      store.act(action)
      expect(under(renderShell('/', store, log))).toEqual(['card', REMINDER])
    }
  })

  it('a message about trouble comes between the card and the list, and takes the place of either line (E4, S10)', async () => {
    const message = `trouble-words: ${STORAGE_WORDS.restoreFailed}`
    const broken = { savedTimer: { version: 999 } }
    expect(under((await page({ ...broken, sessions: TODAYS })).html)).toEqual(['card', message, 'Finished', ...ROWS])
    expect(under((await page({ ...broken, sessions: AT_RISK })).html)).toEqual(['card', message])
    expect(under((await page(broken)).html)).toEqual(['card', message])
  })

  it('while the sessions can’t be read: the card and the message, and neither the list nor a line (E6)', async () => {
    for (const why of [{ failOpen: true }, { closeWith: 'newer_version' }, { closeWith: 'closed_by_browser' }] as const) {
      for (const sessions of [TODAYS, AT_RISK, []]) {
        const parts = under((await page({ ...why, sessions })).html)
        expect(parts).toEqual(['card', expect.stringMatching(/^trouble-words: /)])
      }
    }
  })

  it('nothing before the card: not while the saved timer is being read, though the sessions are known (S9)', async () => {
    const { log } = await page({ sessions: TODAYS })
    const first = await page({})
    const notLoaded = storeWithClock({ loaded: false }).store
    expect(log.getSnapshot().sessions).toHaveLength(2)
    expect(under(renderTimerPage(notLoaded, log))).toEqual([])
    expect(under(renderTimerPage(notLoaded, first.log))).toEqual([])
  })

  it('in a tab that waits: the message, then the list or the line', async () => {
    expect(under((await page({ ...waiting(), sessions: TODAYS })).html)).toEqual(['card message-card', 'Finished', ...ROWS])
    expect(under((await page({ ...waiting(), sessions: AT_RISK })).html)).toEqual(['card message-card', REMINDER])
    expect(under((await page(waiting())).html)).toEqual(['card message-card', FIRST_VISIT])
  })

  it('in a tab that is out of date: only the message', async () => {
    const { log, store } = await page({ ...waiting(), sessions: TODAYS, closeWith: 'newer_version' })
    await vi.waitFor(() => expect(log.getSnapshot().tab).toBe('out_of_date'))
    expect(under(renderTimerPage(store, log))).toEqual(['card message-card'])
  })

  it('the shell goes quiet on Today while the clock runs, and on no other page (Q1)', async () => {
    const { store, log } = await page({ sessions: TODAYS })
    const quiet = (path: string): string | undefined => renderShell(path, store, log).match(/<div class="app" data-quiet="(true|false)">/)?.[1]
    expect(quiet('/')).toBe('false')
    store.act('start')
    expect(quiet('/')).toBe('true')
    for (const path of ['/history', `/tag/${AZ_104.id}`, '/settings', '/no-such-page']) {
      expect(quiet(path)).toBe('false')
    }
    store.act('pause')
    expect(quiet('/')).toBe('false')
  })
})

// Handoff 4.13 and 4.15 (D-170, D-176): the card and the line together with all the rest of the page, from the real
// store and session log. The numbers in the names (W1 to H4) are slice R4's checks.
describe('tabs and trouble on the page (slice R4)', () => {
  const TODAYS = [sessionOn('2026-12-08', { start: '2026-12-08T10:00:00.000Z', taskName: 'Write', tagId: AZ_104.id })]
  const AT_RISK = [sessionOn('2026-12-06'), sessionOn('2026-12-07')]
  const TOTAL = '25m focused'
  const FIRST_VISIT = 'Finished sessions show up here.'
  const REMINDER = '2 days in a row. Focus today to keep it going.'
  const NOT_SAVING = "Your sessions aren't being saved right now. [Try again]"
  const NOT_SAVED_YET = "Your last session isn't saved yet. Keep this tab open. [Try again]"
  const CANT_LOAD = "Your sessions can't be loaded right now. [Try again]"

  /** All that shows on Today, in order: the total, the card or the message in its place, every line, and the list's names. */
  function shownOn(html: string): string[] {
    const page = html.match(/<main .*<\/main>/)?.[0] ?? ''
    expect(shownLines(html).length).toBeLessThanOrEqual(1)
    const lines = [...page.matchAll(/class="(?:trouble-words|timer-line|stats-empty)"/g)]
    expect(lines.length).toBeLessThanOrEqual(1)
    const parts = page.matchAll(
      /<p class="timer-today"><span aria-hidden="true">([^<]*)|<div class="(card)">|<div class="card (message)-card">|<div class="(trouble)">|<p class="timer-line">(.*?)<\/p>|<span class="finished-name">([^<]*)/g,
    )
    return [...parts].map(([, total, card, message, trouble, line, row]) =>
      message !== undefined ? (messageOnCard(html) ?? '') : trouble !== undefined ? shownLines(html)[0] : (total ?? card ?? row ?? plain(line).replace(/<\/?strong>/g, '')),
    )
  }

  /** Reads fail from the start, or once `later` is set. */
  async function tabWith(options: Parameters<typeof startedLog>[1] = {}) {
    const timer = storeWithClock({ loaded: false })
    const log = await startedLog(timer, { tags: [AZ_104], ...options })
    return { ...timer, log, html: renderShell('/', timer.store, log) }
  }

  /** One 25-minute session run to its end, named "Unsaved". */
  async function finish({ store, clock, log }: { store: TimerStore; clock: { now: number }; log: SessionLog }): Promise<void> {
    store.setTaskName('Unsaved')
    store.act('start')
    clock.now += 25 * 60 * 1000
    store.tick()
    await log.settled()
  }

  it.each([
    ['with sessions today', TODAYS, [TOTAL, 'card', 'Write'], [TOTAL, 'card', NOT_SAVED_YET, 'Write']],
    ['on the first visit', [], ['card', FIRST_VISIT], ['card', NOT_SAVED_YET]],
    ['with a streak at risk', AT_RISK, ['card', REMINDER], ['card', NOT_SAVED_YET]],
  ])('in the tab with the timer, %s: the line takes the place of the quiet one, and a session that isn’t saved is in no list and no total (W1, D-176)', async (_when, sessions, fine, troubled) => {
    const tab = await tabWith({ sessions, failSaves: true })
    expect(shownOn(tab.html)).toEqual(fine)
    await finish(tab)
    expect(shownOn(renderShell('/', tab.store, tab.log))).toEqual(troubled)
  })

  it('a pause that couldn’t be saved says so, and the list and the total stay (W5)', async () => {
    const tab = await tabWith({ sessions: TODAYS, failSaves: true })
    tab.store.act('start')
    tab.store.act('pause')
    await tab.log.settled()
    expect(shownOn(renderShell('/', tab.store, tab.log))).toEqual([TOTAL, 'card', NOT_SAVING, 'Write'])
  })

  it('without a database: the card and the line, on Today and on History (W1, H1)', async () => {
    const { store, log, html } = await tabWith({ sessions: TODAYS, failOpen: true })
    expect(shownOn(html)).toEqual(['card', NOT_SAVING])
    expect(shownLines(renderShell('/history', store, log))).toEqual([NOT_SAVING])
  })

  it('in every phase without the card (C6, S9): the message with the list, the total and the lines as usual, or alone in the last two', async () => {
    const elsewhere = 'Wellspent is open in another tab. The timer is in that tab. [Use here]'
    for (const [sessions, rest] of [
      [TODAYS, ['Write']],
      [[], [FIRST_VISIT]],
      [AT_RISK, [REMINDER]],
    ] as const) {
      const { timeouts, tabs } = secondTab()
      const waiting = await tabWith({ sessions: [...sessions], tabs })
      const total = sessions === TODAYS ? [TOTAL] : []
      const shown = (): string[] => shownOn(renderShell('/', waiting.store, waiting.log))
      expect(shown()).toEqual([...total, elsewhere, ...rest])
      waiting.log.askForTimer()
      expect(shown()).toEqual([...total, elsewhere.replace('Use here', 'Moving it here'), ...rest])
      timeouts.advance(ANSWER_TIMEOUT_MS)
      expect(shown()).toEqual([...total, "The other tab isn't answering. Close it to use the timer here.", ...rest])

      const outOfDate = await tabWith({ sessions: [...sessions], tabs: secondTab().tabs, closeWith: 'newer_version' })
      await vi.waitFor(() => expect(outOfDate.log.getSnapshot().tab).toBe('out_of_date'))
      expect(shownOn(renderShell('/', outOfDate.store, outOfDate.log))).toEqual(['Wellspent was updated in another tab. Reload this tab to use the timer here. [Reload tab]'])
    }
  })

  it('a tab without the timer that can’t read says so under the message, and nothing about saving (W2)', async () => {
    const { log, store } = await tabWith({ failOpen: true, tabs: secondTab().tabs })
    await vi.waitFor(() => expect(log.getSnapshot().tab).toBe('waiting'))
    expect(shownOn(renderShell('/', store, log))).toEqual(['Wellspent is open in another tab. The timer is in that tab. [Use here]', CANT_LOAD])
    expect(shownLines(renderShell('/history', store, log))).toEqual([CANT_LOAD])
  })

  it('out of date with the timer: the line, and only what finished here since, with no total and no reminder (O2)', async () => {
    const tab = await tabWith({ sessions: TODAYS, closeWith: 'newer_version' })
    expect(shownOn(renderShell('/', tab.store, tab.log))).toEqual(['card', 'Wellspent was updated. Reload this tab and your timer carries on. [Reload tab]'])
    await finish(tab)
    const line = "This tab can't save your time. Press Use here in a new one. [Open a new tab]"
    expect(shownOn(renderShell('/', tab.store, tab.log))).toEqual(['card', line, 'Unsaved'])
    // History has no list of its own: the line, and no numbers.
    const history = renderShell('/history', tab.store, tab.log)
    expect(shownLines(history)).toEqual([line])
    expect(history).not.toMatch(/page-say|history-bars/)
  })

  it('while the database opens there is neither a card nor a line, on any page (W9, C7)', () => {
    const { store } = storeWithClock({ loaded: false })
    for (const path of ['/', '/history', `/tag/${AZ_104.id}`]) {
      const html = renderShell(path, store)
      expect(html).not.toMatch(/class="(card|trouble|timer-line)/)
      expect(html).not.toContain(STORAGE_WORDS.loading)
    }
  })

  it('once that has taken half a second the line comes where the card will be, with nothing else (C7)', () => {
    const { store } = storeWithClock({ loaded: false })
    const html = renderToString(
      <TimerStoreContext value={store}>
        <SessionLogContext value={openingLog(store)}>
          <TimerPage slow={{ timer: true, sessions: true, tags: true }} />
        </SessionLogContext>
      </TimerStoreContext>,
    )
    expect(html).toContain('Today</h1></div></header><div class="trouble"><p class="trouble-words" tabindex="-1">Loading your sessions</p></div>')
    expect(html).not.toMatch(/class="(card|timer-line|finished|timer-spinner)/)
  })

  it('on History and a tag’s page the line is right under the title, above the numbers; "Nothing here" has none, and Settings none about sessions (H1, H4, L2)', async () => {
    const tab = await tabWith({ sessions: TODAYS, failSaves: true })
    await finish(tab)
    for (const [path, under] of [
      ['/history', /<\/header><div class="trouble">(?:(?!<\/div>).)*<\/div><div><p class="page-say"><strong>/],
      [`/tag/${AZ_104.id}`, /<\/header><div class="trouble">(?:(?!<\/div>).)*<\/div><p class="page-say"><strong>/],
    ] as const) {
      const html = renderShell(path, tab.store, tab.log)
      expect(shownLines(html)).toEqual([NOT_SAVED_YET])
      expect(html).toMatch(under)
    }
    for (const path of ['/settings', '/no-such-page']) {
      expect(shownLines(renderShell(path, tab.store, tab.log))).toEqual([])
    }
  })

  it('History with no sessions: the line takes the place of the empty line (H1)', async () => {
    const tab = await tabWith({ failSaves: true })
    expect(renderShell('/history', tab.store, tab.log)).toContain(`<p class="page-say">${HISTORY_WORDS.empty}</p>`)
    tab.store.act('start')
    await tab.log.settled()
    const html = renderShell('/history', tab.store, tab.log)
    expect(shownLines(html)).toEqual([NOT_SAVING])
    expect(html).not.toContain(HISTORY_WORDS.empty)
  })

  it('History shows its numbers only while the sessions are read: not while loading, not when they can’t be, and not out of date (slice R7a: P3)', async () => {
    const NUMBERS = /page-say|history-bars|role="grid"|history-year/
    const fine = await tabWith({ sessions: TODAYS })
    expect(renderShell('/history', fine.store, fine.log)).toMatch(NUMBERS)
    expect(renderShell('/history', fine.store)).not.toMatch(NUMBERS)
    const unread = await tabWith({ failOpen: true, tabs: secondTab().tabs })
    const old = await tabWith({ sessions: TODAYS, closeWith: 'newer_version' })
    await finish(old)
    for (const { store, log } of [unread, old]) {
      const html = renderShell('/history', store, log)
      expect(shownLines(html)).toHaveLength(1)
      expect(html).not.toMatch(NUMBERS)
    }
  })

  it('a session that joins shows in History at once (slice R7a: P5)', async () => {
    // What the database holds: the session is read back once it is saved.
    const stored: unknown[] = []
    const tab = await tabWith({ sessions: stored })
    expect(renderShell('/history', tab.store, tab.log)).toContain(HISTORY_WORDS.empty)
    stored.push(sessionOn('2026-12-08', { start: '2026-12-08T14:00:00.000Z' }))
    await finish(tab)
    const html = renderShell('/history', tab.store, tab.log)
    expect(html).not.toContain(HISTORY_WORDS.empty)
    expect(html).toContain('<p class="page-say"><strong><span aria-hidden="true">25m</span><span class="visually-hidden">25 minutes</span></strong> this week.</p>')
  })

  it.each([
    ['the name last read', false, 'AZ-104 study'],
    ['"Tag" when none was', true, 'Tag'],
  ])('while only the tags can’t be read, a tag’s page keeps its numbers and its list, without a line, a field, the options and Start a session, under %s (H2, P10)', async (_name, neverRead, title) => {
    const timer = storeWithClock({ loaded: false })
    const others = sessionOn('2026-12-08', { start: '2026-12-08T12:00:00.000Z', focusedSeconds: 50 * 60 })
    const log = await startedLog(timer, { sessions: [...TODAYS, others], tags: [AZ_104] })
    // The log as it is when only its reads of the tags fail.
    const snapshot = { ...log.getSnapshot(), tags: null, lastReadTags: neverRead ? null : [AZ_104], tagsPending: false }
    const html = renderShell(`/tag/${AZ_104.id}`, timer.store, { ...log, getSnapshot: () => snapshot })
    expect(html).toContain(`<h1 class="page-title tag-title has-tooltip" tabindex="-1"><span class="tag-title-name" data-may-be-cut="">${title}</span>`)
    expect(shownLines(html)).toEqual([])
    // The tag's own time, not every session's, which the sidebar has.
    const page = html.match(/<main .*<\/main>/)?.[0]
    expect(page).toContain('<p class="page-say"><strong><span aria-hidden="true">25m</span>')
    expect(page).toContain('<div class="history-list"')
    expect(page).not.toContain('1h 15m')
    expect(page).not.toMatch(/<input|Tag options|Start a session/)
  })

  it('the words of the message and of the line are read from regions that are in the page before any page is (C3, S3)', () => {
    const { store } = storeWithClock({ loaded: false })
    for (const path of ['/', '/history', '/settings']) {
      expect(renderShell(path, store)).toMatch(/<div class="app" data-quiet="false"><p class="visually-hidden" role="status"><\/p><p class="visually-hidden" role="status"><\/p>/)
    }
  })
})

// Handoff 4.2 (C3 to C5): what the card says in every state, from the real store on a clock the test moves.
describe('the card, in every timer state', () => {
  /** What the card shows: its name's place, the line under it, the time, the dots with their words, and the buttons. */
  function card(store: TimerStore) {
    const html = renderTimerPage(store)
    return {
      tone: html.match(/<section class="timer" data-mode="([a-z_]+)"/)?.[1],
      name: html.match(/<p class="card-break"[^>]*>([^<]*)<\/p>/)?.[1] ?? html.match(/<input class="card-name"[^>]*value="([^"]*)"/)?.[1],
      under: upNextLine(html) ?? html.match(/<span class="card-tag-text">([^<]*)<\/span>/)?.[1],
      time: html.match(/>(\d+:\d\d)</)?.[1],
      dots: `${dotsOf(html).join(' ')} | ${html.match(/<p class="card-sessions-label">([^<]*)<\/p>/)?.[1]}`,
      buttons: buttonsOf(html),
    }
  }
  /** Runs what the main button offers to its end. */
  function run({ store, clock }: ReturnType<typeof storeWithClock>): void {
    store.act('start')
    clock.now += store.getSnapshot().view.plannedMinutes * 60 * 1000
    store.tick()
  }

  it('a focus session: ready, running and paused', () => {
    const timer = storeWithClock()
    const { store, clock } = timer
    store.setTaskName('Reply to emails')
    const ready = { tone: 'focus', name: 'Reply to emails', under: 'Add a tag', time: '25:00', dots: 'current todo todo todo | Session 1 of 4', buttons: ['Notes', 'Start focus'] }
    expect(card(store)).toEqual(ready)
    store.act('start')
    clock.now += 60 * 1000
    store.tick()
    expect(card(store)).toEqual({ ...ready, time: '24:00', buttons: ['Notes', 'Stop', 'Pause'] })
    store.act('pause')
    expect(card(store)).toEqual({ ...ready, time: '24:00', buttons: ['Notes', 'Stop', 'Resume'] })
    store.stopWithUndo()
    expect(card(store)).toEqual(ready)
    expect(store.undoStop()).toBe(true)
    expect(card(store)).toEqual({ ...ready, time: '24:00', buttons: ['Notes', 'Stop', 'Resume'] })
  })

  it('a short break: on offer, running and paused, with the session just done checked and no current one (D-67)', () => {
    const timer = storeWithClock()
    const { store, clock } = timer
    run(timer)
    const offered = { tone: 'short_break', name: 'Short break', under: 'Up next: session 2', time: '05:00', dots: 'done todo todo todo | 1 of 4 done', buttons: ['Notes', 'Skip break', 'Start break'] }
    expect(card(store)).toEqual(offered)
    store.act('start')
    clock.now += 60 * 1000
    store.tick()
    expect(card(store)).toEqual({ ...offered, time: '04:00', buttons: ['Notes', 'Skip break', 'Pause'] })
    store.act('pause')
    expect(card(store)).toEqual({ ...offered, time: '04:00', buttons: ['Notes', 'Skip break', 'Resume'] })
    store.act('skip')
    expect(card(store)).toEqual({ tone: 'focus', name: '', under: 'Add a tag', time: '25:00', dots: 'done current todo todo | Session 2 of 4', buttons: ['Notes', 'Start focus'] })
  })

  it('the long break after four sessions, and session 1 again after it', () => {
    const timer = storeWithClock()
    const { store } = timer
    store.setTaskName('Write landing page copy')
    for (let session = 1; session <= 4; session += 1) {
      if (session > 1) {
        store.act('skip')
      }
      run(timer)
    }
    expect(card(store)).toEqual({
      tone: 'long_break',
      name: 'Long break',
      under: 'Up next: Write landing page copy',
      time: '15:00',
      dots: 'done done done done | 4 of 4 done',
      buttons: ['Notes', 'Skip break', 'Start break'],
    })
    run(timer)
    expect(card(store)).toEqual({
      tone: 'focus',
      name: 'Write landing page copy',
      under: 'Add a tag',
      time: '25:00',
      dots: 'current todo todo todo | Session 1 of 4',
      buttons: ['Notes', 'Start focus'],
    })
  })

  it('the name’s field: empty with its hint, which is its accessible name too, and no limit of the browser’s own (F1, N2)', () => {
    const field = renderTimerPage(storeWithClock().store).match(/<input class="card-name"[^>]*>/)?.[0]
    expect(field).toContain('type="text"')
    expect(field).toContain('aria-label="What are you working on?"')
    expect(field).toContain('placeholder="What are you working on?"')
    expect(field).toContain('value=""')
    expect(field).not.toMatch(/maxlength|data-timer-control/i)
  })

  it('the main button and Stop are the timer’s own controls, and the Notes button and the note aren’t (F4)', () => {
    const { store } = storeWithClock()
    store.act('start')
    const html = renderTimerPage(store)
    for (const label of ['Stop', 'Pause']) {
      expect(html).toMatch(new RegExp(`<button [^>]*data-timer-control=""[^>]*>${label}</button>`))
    }
    expect(html).toContain('<div class="card-buttons"><button')
    expect(openingTag(html, 'button', 'card-notes')).not.toContain('data-timer-control')
    expect(html.match(NOTES)?.[1]).not.toContain('data-timer-control')
  })

  it('the main button is the one the shell finds after Undo, and there is only one', () => {
    const { store } = storeWithClock()
    expect(renderTimerPage(store).match(/data-timer-primary/g)).toHaveLength(1)
    store.act('start')
    expect(renderTimerPage(store)).toMatch(/data-timer-primary="">Pause</)
  })
})

describe('the notes under the card (handoff 4.4, D-178)', () => {
  const render = (store: TimerStore, notes?: { readonly open: boolean }, log = openingLog(store)): string =>
    renderToString(
      <TimerStoreContext value={store}>
        <SessionLogContext value={log}>
          <TimerPage notes={notes === undefined ? undefined : { ...notes, set: () => undefined }} />
        </SessionLogContext>
      </TimerStoreContext>,
    )
  const button = (html: string): string => html.match(/<button [^>]*class="card-button card-notes.*?<\/button>/)?.[0] ?? ''
  const paper = (html: string): string => html.match(NOTES)?.[1] ?? ''

  it('the button says "Notes", or "Notes, has a note", and whether they are open (G2, G3)', () => {
    const { store } = storeWithClock()
    const none = button(render(store))
    expect(none).toContain('data-written="false" aria-label="Notes" aria-expanded="false" aria-controls="notes"')
    expect(none).toMatch(/<\/svg>Notes<\/button>$/)

    store.setNote(' \n')
    expect(button(render(store))).toBe(none) // Only spaces are no note.
    store.setNote('Slides')
    expect(button(render(store))).toContain('data-written="true" aria-label="Notes, has a note" aria-expanded="false"')
    const open = button(render(store, { open: true }))
    expect(open).toContain('aria-label="Notes, has a note" aria-expanded="true"')
  })

  it('closed, nothing in the paper can be reached, and only a note shows its edge (G4, G6)', () => {
    const { store } = storeWithClock()
    expect(paper(render(store))).toMatch(/^<div id="notes" class="notes" data-shows="nothing"><div class="notes-roll" inert="">/)
    store.setNote('Slides')
    expect(paper(render(store))).toMatch(/^<div id="notes" class="notes" data-shows="edge"><div class="notes-roll" inert="">/)
    const open = paper(render(store, { open: true }))
    expect(open).toMatch(/^<div id="notes" class="notes" data-shows="open"><div class="notes-roll">/)
    expect(open).toContain('aria-label="Notes" placeholder="Jot it down and get back to it"')
  })

  it('it is there in every state of the timer, and gone without one (G1)', () => {
    const { store, clock } = storeWithClock()
    for (const act of ['start', 'pause', 'resume'] as const) {
      store.act(act)
      expect(button(render(store))).not.toBe('')
      expect(paper(render(store, { open: true }))).toContain('data-shows="open"')
    }
    clock.now += 25 * 60_000
    store.tick()
    expect(store.getSnapshot().view.mode).toBe('short_break')
    expect(paper(render(store, { open: true }))).toContain('data-shows="open"')
    store.unload()
    expect(render(store)).not.toMatch(/card-notes|id="notes"/)
  })

  it('shows a note as it was typed, never as HTML, nor in the page’s title or an address (P1, P2)', () => {
    const { store } = storeWithClock()
    const markup = '<b>bold</b> <script>alert(1)</script>'
    store.setTaskName(markup)
    store.setNote(markup)
    const html = renderShell('/', store)
    const shown = markup.replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    expect(html).not.toMatch(/<b>|<script/)
    expect(html).toContain(`<textarea rows="3" aria-label="Notes" placeholder="Jot it down and get back to it">${shown}</textarea>`)
    expect(html).toContain(`data-text="${shown}"`)
    expect([...html.matchAll(/(?:href|title)="([^"]*)"/g)].map(([, value]) => value).join()).not.toMatch(/bold|alert/)
  })
})

describe('the shell around every page (handoff 4.1, 4.14, 4.17)', () => {
  /** The sidebar in a rendered shell. */
  const sidebarOf = (html: string): string => html.match(/<nav\b.*?<\/nav>/)?.[0] ?? ''
  /** The row at the top of the page. */
  const topBarOf = (html: string): string => html.match(/<div class="top-bar">.*?<main/)?.[0] ?? ''
  /** The page itself. */
  const pageOf = (html: string): string => html.match(/<main\b.*<\/main>/)?.[0] ?? ''
  const tagPath = `/tag/${AZ_104.id}`

  /** A tab with two tags, 1h 15m of AZ-104 study and 40m without a tag today. */
  async function tabWithTags(options: Parameters<typeof startedLog>[1] = {}) {
    const timer = storeWithClock({ loaded: false })
    const log = await startedLog(timer, {
      tags: [WRITING, AZ_104],
      sessions: [
        sessionOn('2026-12-08', { start: '2026-12-08T10:00:00.000Z', focusedSeconds: 75 * 60, tagId: AZ_104.id }),
        sessionOn('2026-12-08', { start: '2026-12-08T12:00:00.000Z', focusedSeconds: 40 * 60 }),
      ],
      ...options,
    })
    return { ...timer, log }
  }

  it('the sidebar, from the top: Wellspent, Today with its total, History, the tags A to Z, New tag and Settings; real links, the current one marked', async () => {
    const { store, log } = await tabWithTags()
    const sidebar = sidebarOf(renderShell('/history', store, log))

    expect(sidebar).toContain('<nav id="sidebar" class="sidebar" aria-label="Main" data-open="false"><p class="sidebar-brand">Wellspent</p>')
    const links = [...sidebar.matchAll(/<a\b[^>]*href="([^"]*)"/g)].map((match) => match[1])
    expect(links).toEqual(['/', '/history', tagPath, `/tag/${WRITING.id}`, '/settings'])
    expect(linkTo(sidebar, '/history')).toContain('aria-current="page"')
    expect(sidebar.match(/aria-current/g)).toHaveLength(1)
    // The times: for the eye, and in words after the name for screen readers.
    expect(sidebar).toContain('<span class="sidebar-name">Today</span><span class="sidebar-time tabular-nums"><span aria-hidden="true">1h 55m</span><span class="visually-hidden">, 1 hour 55 minutes</span></span></a>')
    expect(sidebar).toContain('<span class="sidebar-name" data-may-be-cut="">AZ-104 study</span><span class="sidebar-time tabular-nums"><span aria-hidden="true">1h 15m</span><span class="visually-hidden">, 1 hour 15 minutes</span></span>')
    expect(sidebar).toContain('<span class="sidebar-name" data-may-be-cut="">Writing</span><span class="tooltip sidebar-tooltip" aria-hidden="true">Writing</span></a>')
    expect(linkTo(sidebar, '/settings')).toContain('aria-label="Settings"')
    expect(sidebar).toContain('<span class="tooltip tooltip-end" aria-hidden="true">Settings</span>')
    // New tag is its only button: it opens a field, and no page.
    expect(sidebar.match(/<button\b/g)).toHaveLength(1)
    expect(sidebar).toMatch(/<button type="button" class="sidebar-new-tag" data-place="new-tag"><svg.*?<\/svg>New tag<\/button>/)
    // Gone from it: the old status line and the theme button.
    expect(sidebar).not.toMatch(/On this device|theme/)
  })

  it('while a session runs, the clock is beside Today and beside the button on another page, and in neither on Today', async () => {
    const { store, clock, log } = await tabWithTags()
    store.act('start')
    clock.now += 47_000
    store.tick()

    const history = renderShell('/history', store, log)
    expect(sidebarOf(history)).toContain('<span class="sidebar-name">Today</span><span class="sidebar-time tabular-nums"><span aria-hidden="true">24:13</span>')
    expect(topBarOf(history)).toMatch(/<a class="top-clock tabular-nums" data-tone="focus" aria-label="24:13, Go to Today" href="\/"[^>]*>24:13</)
    const today = renderShell('/', store, log)
    expect(sidebarOf(today)).toContain('<span aria-hidden="true">1h 55m</span>')
    expect(topBarOf(today)).not.toContain('top-clock')
  })

  it('the button at the top left is named "Open the sidebar", with the tooltip "Sidebar", and says whether it is open', () => {
    const bar = topBarOf(renderAt('/'))
    expect(openingTag(bar, 'button', 'Open the sidebar')).toBe(
      '<button type="button" class="top-button has-tooltip" aria-label="Open the sidebar" aria-expanded="false" aria-controls="sidebar">',
    )
    expect(bar).toContain('<span class="tooltip tooltip-below" aria-hidden="true">Sidebar</span>')
    // Closed, nothing is inert.
    expect(renderAt('/')).not.toContain('inert')
  })

  it.each([
    ['/', 'Today', 'today-icon'],
    ['/history', 'History', 'history-icon'],
    ['/settings', 'Settings', 'quiet-icon'],
    ['/no-such-page', 'Nothing here', null],
  ])('%s starts with its title, %s, and its 26 px icon (%s)', async (path, title, icon) => {
    const { store, log } = await tabWithTags()
    const page = pageOf(renderShell(path, store, log))
    const heading = page.match(/<header class="page-header"><div class="page-heading">(.*?)<h1[^>]*class="page-title" tabindex="-1">([^<]*)<\/h1>/)
    expect(heading?.[2]).toBe(title)
    expect(page.match(/<h1\b/g)).toHaveLength(1)
    if (icon === null) {
      expect(heading?.[1]).toBe('')
    } else {
      expect(heading?.[1]).toMatch(new RegExp(`^<svg [^>]*width="26" height="26"[^]*<\\/svg>$`))
      expect(heading?.[1]).toContain(icon)
    }
  })

  it('a tag’s page starts with its 26 px icon, its name in a field inside the only h1, which takes focus itself, Start a session and the options (P1, P5, P9)', async () => {
    const { store, log } = await tabWithTags()
    const page = pageOf(renderShell(tagPath, store, log))
    expect(page.match(/<h1\b/g)).toHaveLength(1)
    const [, icon, heading, rest] = page.match(/<header class="page-header tag-header">(<svg.*?<\/svg>)(<h1.*?<\/h1>)(.*?)<\/header>/) ?? []
    expect(icon).toMatch(/width="26" height="26"/)
    expect(icon).toContain('quiet-icon')
    expect(heading).toMatch(/^<h1 class="page-title tag-title has-tooltip" tabindex="-1"><input /)
    const field = openingTag(heading, 'input', 'tag-title-name')
    expect(field).toContain('aria-label="Tag name"')
    expect(field).toContain('value="AZ-104 study"')
    expect(field).toContain('data-may-be-cut=""')
    expect(rest).toMatch(/^<div class="tag-start"><button type="button" class="tag-start-button">Start a session<\/button><\/div><div class="tag-options"><button /)
    const options = openingTag(rest, 'button', 'tag-options-button')
    expect(options).toContain('aria-label="Tag options"')
    expect(options).toContain('aria-haspopup="menu" aria-expanded="false"')
    expect(rest).toContain('<span class="tooltip tooltip-end" aria-hidden="true">Tag options</span>')
    // The menu is made when it opens.
    expect(page).not.toContain('role="menu"')
  })

  it('Start a session is hidden while a session is under way and in a tab without the timer, and shows on a break (P9)', async () => {
    const { store, clock, log } = await tabWithTags()
    const starts = (): boolean => pageOf(renderShell(tagPath, store, log)).includes('Start a session')
    expect(starts()).toBe(true)
    store.act('start')
    expect(starts()).toBe(false)
    store.act('pause')
    expect(starts()).toBe(false)
    store.act('resume')
    clock.now += 25 * 60_000
    store.tick()
    expect(store.getSnapshot().view).toMatchObject({ mode: 'short_break', status: 'idle' })
    expect(starts()).toBe(true)
    store.act('start')
    expect(starts()).toBe(true)

    const other = await tabWithTags({ tabs: secondTab().tabs })
    await vi.waitFor(() => expect(other.log.getSnapshot().tab).toBe('waiting'))
    const page = pageOf(renderShell(tagPath, other.store, other.log))
    expect(page).toContain('Tag options')
    expect(page).not.toContain('Start a session')
  })

  it('a tag’s page before its first session: one line, no bars and no rows (N2)', async () => {
    const { store, log } = await tabWithTags()
    const page = pageOf(renderShell(`/tag/${WRITING.id}`, store, log))
    expect(page).toContain('<p class="page-say">Nothing here yet. Sessions you tag with Writing show up on this page.</p>')
    expect(page).not.toMatch(/history-bars|finished-row/)
  })

  it('only its own sessions count, for the streak too: other tags’ days make none (N1)', async () => {
    const { store, log } = await tabWithTags({
      sessions: [
        sessionOn('2026-12-08', { start: '2026-12-08T10:00:00.000Z', focusedSeconds: 75 * 60, tagId: AZ_104.id }),
        sessionOn('2026-12-07', { start: '2026-12-07T10:00:00.000Z', focusedSeconds: 30 * 60, tagId: WRITING.id }),
        sessionOn('2026-12-06', { start: '2026-12-06T10:00:00.000Z', focusedSeconds: 30 * 60 }),
      ],
    })
    const lineAt = (path: string): string => pageOf(renderShell(path, store, log)).match(/<p class="page-say">.*?<\/p>/)?.[0].replace(/<span class="visually-hidden">.*?<\/span>|<[^>]*>/g, '') ?? ''
    expect(lineAt('/history')).toContain('3 days in a row')
    expect(lineAt(tagPath)).toBe('1h 15m this week, 1h 15m in all.')
    expect(lineAt(`/tag/${WRITING.id}`)).toBe('30m this week, 30m in all.')
  })

  it('that line goes for one about trouble (P10)', async () => {
    const { store, log } = await tabWithTags({ failSaves: true })
    store.act('start')
    await log.settled()
    const html = renderShell(`/tag/${WRITING.id}`, store, log)
    expect(shownLines(html)).toHaveLength(1)
    expect(html).not.toContain('Nothing here yet')
  })

  it('its rows say no tag: the page does (handoff 4.7)', async () => {
    const { store, log } = await tabWithTags()
    const page = pageOf(renderShell(tagPath, store, log))
    expect(page.match(/AZ-104 study/g)).toHaveLength(2) // In the field, and its tooltip.
    expect(pageOf(renderShell('/history', store, log)).match(/AZ-104 study/g)).not.toBeNull()
  })

  it('30 tags take New tag away, and with none it stays, without a list (B3)', async () => {
    const thirty = Array.from({ length: MAX_TAGS }, (_, index) => tagRecord(index + 10, `tag ${String(index + 1).padStart(2, '0')}`))
    const full = await tabWithTags({ tags: thirty })
    const sidebar = sidebarOf(renderShell('/', full.store, full.log))
    expect(sidebar.match(/href="\/tag\//g)).toHaveLength(30)
    expect(sidebar).not.toContain('New tag')

    const none = await tabWithTags({ tags: [] })
    const empty = sidebarOf(renderShell('/', none.store, none.log))
    expect(empty).toContain('New tag</button>')
    expect(empty).not.toContain('aria-label="Tags"')
  })

  it('tags not used or changed for more than 30 days are under "Show 2 more", closed, A to Z; on the page of one of them it is open (B1, B2, K1)', async () => {
    const old = (index: number, name: string) => ({ ...tagRecord(index, name), updatedAt: '2026-10-01T12:00:00.000Z' })
    const fresh = { ...AZ_104, updatedAt: '2026-10-01T12:00:00.000Z' } // It has a session today.
    const [piano, garden] = [old(20, 'Piano'), old(21, 'Garden')]
    const { store, log } = await tabWithTags({ tags: [piano, fresh, garden] })
    const names = (html: string): string[] => [...html.matchAll(/<span class="sidebar-name" data-may-be-cut="">([^<]*)<\/span>/g)].map(([, name]) => name)

    const closed = sidebarOf(renderShell('/', store, log))
    expect(names(closed)).toEqual(['AZ-104 study', 'Garden', 'Piano'])
    const [inView, more] = closed.split('<li class="sidebar-more" data-open="false">')
    expect(names(inView)).toEqual(['AZ-104 study'])
    expect(more).toMatch(/<\/ul><\/div><button type="button" class="sidebar-more-button" data-place="more" aria-expanded="false" aria-controls="[^"]*"><svg.*?<\/svg>Show 2 more<\/button>/)

    const open = sidebarOf(renderShell(`/tag/${piano.id}`, store, log))
    expect(open).toContain('<li class="sidebar-more" data-open="true">')
    expect(open).toMatch(/aria-expanded="true"[^>]*><svg.*?<\/svg>Show fewer<\/button>/)
    // The tag on the card never tucks away (K2).
    store.setTag(garden.id)
    expect(sidebarOf(renderShell('/', store, log))).toContain('Show 1 more')
  })

  it('shows a tag called <b> as typed, in the sidebar, the title and the sentence, and never as markup', async () => {
    const markup = '<b>bold</b>'
    const tag = tagRecord(30, markup)
    const { store, log } = await tabWithTags({ tags: [tag] })
    const html = renderShell(`/tag/${tag.id}`, store, log)
    const shown = '&lt;b&gt;bold&lt;/b&gt;'
    expect(html).not.toContain('<b>')
    expect(sidebarOf(html)).toContain(`<span class="sidebar-name" data-may-be-cut="">${shown}</span>`)
    expect(pageOf(html)).toContain(`value="${shown}"`)
    expect(pageOf(html)).toContain(`Sessions you tag with ${shown} show up on this page.`)
  })

  it('a tag’s page has that tag’s numbers, and History those of every tag, with no filter on either', async () => {
    const { store, log } = await tabWithTags()
    const page = pageOf(renderShell(tagPath, store, log))
    expect(page).toContain('<p class="page-say"><strong><span aria-hidden="true">1h 15m</span>')
    expect(page).not.toContain('1h 55m')
    const history = pageOf(renderShell('/history', store, log))
    // Its numbers, above the list: a row there says how long that session was (R7b).
    const [numbers, list] = history.split('<div class="history-list"')
    expect(numbers).toContain('<strong><span aria-hidden="true">1h 55m</span>')
    expect(numbers).not.toContain('1h 15m')
    expect(list).toContain('1h 15m')
    expect(page + history).not.toMatch(/All tags|Filter by tag/)
  })

  it('a deleted tag’s page says "Nothing here", but only once the tags have been read; then no row is marked', async () => {
    const { store, log } = await tabWithTags({ tags: [WRITING, { ...AZ_104, deleted: true }] })
    const html = renderShell(tagPath, store, log)
    expect(pageOf(html)).toContain('>Nothing here</h1>')
    expect(sidebarOf(html)).not.toContain('aria-current')

    const waiting = renderShell(tagPath, store)
    expect(pageOf(waiting)).toMatch(/^<main class="app-page-area"><div class="app-page"><\/div><\/main>$/)
    expect(sidebarOf(waiting)).toContain('Wellspent')
  })

  it('a tag’s page in an out-of-date tab: the name last read above the line, and no numbers', async () => {
    const { store, log } = await tabWithTags({ closeWith: 'newer_version' })
    const html = renderShell(tagPath, store, log)
    const page = pageOf(html)
    expect(page).toMatch(/<span class="tag-title-name" data-may-be-cut="">AZ-104 study<\/span>.*?<\/h1><\/header><div class="trouble">/)
    expect(shownLines(html)).toEqual(['Wellspent was updated. Reload this tab and your timer carries on. [Reload tab]'])
    expect(page).not.toMatch(/page-say|history-bars|finished-row|<input|Tag options|Start a session/)
    // Never read here: "Tag".
    const never = await tabWithTags({ failOpen: true })
    expect(pageOf(renderShell(tagPath, never.store, never.log))).toContain('data-may-be-cut="">Tag</span>')
  })

  it('while the settings can’t be read the theme, Play and Turn on are as always (P5)', async () => {
    const { log } = await tabWithTags({ failOpen: true })
    const html = renderSettingsPage(log)
    expect(html.match(/aria-disabled/g)).toHaveLength(2)
    for (const name of ['Play the chime', 'Turn on notifications', 'settings-theme-part']) {
      expect(openingTag(html, 'button', name)).not.toMatch(/disabled/)
    }
  })

  it('no page says Logbook, whatever state the app is in', async () => {
    const states = [
      await tabWithTags(),
      await tabWithTags({ failOpen: true }),
      await tabWithTags({ closeWith: 'newer_version' }),
      await tabWithTags({ closeWith: 'closed_by_browser' }),
    ]
    for (const { store, log } of states) {
      for (const path of ['/', '/history', tagPath, '/settings', '/no-such-page']) {
        const html = renderShell(path, store, log, { buttonShown: true, open: true })
        expect(html).toContain('Wellspent')
        expect(html).not.toMatch(/logbook/i)
      }
    }
  })
})

describe('the pop-out (spec 6.5; D-117, D-119)', () => {
  /** The pages with an address of their own; a tag's page needs the tags read. */
  const PAGES = ['/', '/history', '/settings', '/no-such-page']

  it('every page shows the pop-out button at the top right, named and with the tooltip "Pop out", outside the timer controls', () => {
    for (const path of PAGES) {
      const html = renderShell(path, storeWithClock().store, undefined, { buttonShown: true, open: false })
      const button = openingTag(html, 'button', 'aria-label="Pop out"')
      expect(button).toBe('<button type="button" class="top-button has-tooltip" aria-label="Pop out" data-open="false">')
      // Not one of the timer's controls (D-77): pressing it leaves focus where it was.
      expect(button).not.toContain('data-timer-control')
      // At the right in the row at the top, before the button for distraction-free, which is the last thing before the page (P1).
      expect(html).toMatch(/aria-label="Pop out"[^>]*><svg[^>]*aria-hidden="true"[^]*?<\/svg><span class="tooltip tooltip-end tooltip-below" aria-hidden="true">Pop out<\/span><\/button><button [^>]*aria-label="Distraction-free"[^]*?<\/button><\/div><main/)
    }
  })

  it('reads "Close the pop-out" while the pop-out is open', () => {
    for (const path of PAGES) {
      const html = renderShell(path, storeWithClock().store, undefined, { buttonShown: true, open: true })
      expect(openingTag(html, 'button', 'data-open="true"')).toContain('aria-label="Close the pop-out" data-open="true"')
      expect(html).toContain('aria-hidden="true">Close the pop-out</span>')
    }
  })

  it('has no button where it isn’t shown, nor without a pop-out at all (the row at the top keeps its place)', () => {
    for (const html of [
      renderShell('/', storeWithClock().store, undefined, { buttonShown: false, open: false }),
      renderShell('/', storeWithClock().store),
    ]) {
      expect(html).not.toMatch(/pop-out|Pop out/)
      expect(html).toMatch(/<div class="top-bar"><div class="top-menu">.*?<\/div><button [^>]*aria-label="Distraction-free"[^]*?<\/button><\/div><main/)
    }
  })

  it('the bar, ready: Start focus named by what it does, the time, "Focus", no Stop, and Show more in the second slot', () => {
    const html = renderPopOutBar(storeWithClock().store)
    expect(html).toContain('<div class="popout" data-tone="focus"><div class="popout-bar" role="group" aria-label="Timer">')
    expect(html).toMatch(/<button type="button" class="popout-primary" aria-label="Start focus" title="Start focus"><svg class="popout-ring" viewBox="0 0 100 100" aria-hidden="true">/)
    expect(html).toContain('<p class="popout-time tabular-nums" role="timer">25:00</p><p class="popout-mode">Focus</p>')
    // No Stop before the session starts: a button that does nothing isn't drawn. Show more keeps the second slot (D-118).
    expect(html).toContain('<div class="popout-slot"></div><div class="popout-slot"><button type="button" class="popout-icon-button popout-expand"')
    expect(html).not.toContain('aria-label="Stop"')
    // Every icon is hidden from screen readers; the status region is there from the start.
    for (const svg of html.match(/<svg[^>]*>/g) ?? []) {
      expect(svg).toContain('aria-hidden="true"')
    }
    expect(html).toContain('<p class="popout-status visually-hidden" role="status"></p>')
  })

  it('the bar, running then paused: Pause or Resume, a Stop icon button, the label still just "Focus", the ring filled to the share done', () => {
    const { store, clock } = storeWithClock()
    store.act('start')
    clock.now += 5 * 60_000
    store.tick()
    let html = renderPopOutBar(store)
    expect(html).toContain('aria-label="Pause" title="Pause"')
    expect(html).toContain('<circle class="popout-ring-fill" cx="50" cy="50" r="45" pathLength="100" stroke-dasharray="20 100" data-empty="false"></circle>')
    expect(html).toMatch(/<button type="button" class="popout-icon-button" aria-label="Stop" title="Stop"><span class="popout-icon-button-face"><svg[^>]*aria-hidden="true"/)
    // The announcement is read out in the pop-out too (D-120).
    expect(html).toContain('<p class="popout-status visually-hidden" role="status">Focus started.</p>')

    store.act('pause')
    clock.now += 10 * 60_000
    store.tick()
    html = renderPopOutBar(store)
    expect(html).toContain('aria-label="Resume" title="Resume"')
    expect(html).toContain('<p class="popout-time tabular-nums" role="timer">20:00</p><p class="popout-mode">Focus</p>')
    expect(html).toContain('stroke-dasharray="20 100"')
  })

  it('the bar during a break: green (break tone), Start break and Skip break, "Short break"', () => {
    const { store, clock } = storeWithClock()
    store.act('start')
    clock.now += 25 * 60_000
    store.tick()
    const html = renderPopOutBar(store)
    expect(html).toContain('<div class="popout" data-tone="break">')
    expect(html).toContain('aria-label="Start break" title="Start break"')
    expect(html).toContain('<p class="popout-time tabular-nums" role="timer">05:00</p><p class="popout-mode">Short break</p>')
    expect(html).toContain('aria-label="Skip break" title="Skip break"')
  })
})

describe('the pop-out’s expanded section (spec 6.5; D-118, D-121)', () => {
  const ready = { status: 'ready', settings: { chime: true, keyboardShortcuts: true }, lastReadSettings: { chime: true, keyboardShortcuts: true }, settingsPending: false }

  interface TodayNumbers {
    todaySeconds: number | null
    todaySessions: number | null
    weekSeconds: number | null
    streak: CurrentStreak | null
  }
  const TODAY_READ: TodayNumbers = { todaySeconds: 75 * 60, todaySessions: 3, weekSeconds: 10 * 3600 + 30 * 60, streak: { days: 12, state: 'going' } }

  /** Server-renders the section alone for a timer state, the Chime toggle's page state and log, and today's numbers. */
  function renderSection(
    store: TimerStore,
    { page = SETTINGS_PAGE_AT_REST, log = ready, today = TODAY_READ }: { page?: SettingsPageState; log?: SettingsLog; today?: TodayNumbers } = {},
  ): string {
    const { state, view } = store.getSnapshot()
    return renderToString(
      <PopOutSection
        switcher={presetSwitcherView(state)}
        chime={chimeToggleView(page, log)}
        numbers={popOutNumbers({ ...today, view })}
        onSwitcherChange={() => undefined}
        onSwitcherKey={() => undefined}
        onSwitcherPress={() => undefined}
        onChimePress={() => undefined}
      />,
    )
  }

  /** A store with Pomodoro and Deep work, Pomodoro selected. */
  function twoPresets() {
    const { store, clock } = storeWithClock({ loaded: false })
    store.load(null, POMODORO_AND_DEEP_WORK)
    return { store, clock }
  }

  it('Show more is a 32 px-looking icon button that says whether the section is open, with that tooltip', () => {
    const html = renderPopOutBar(storeWithClock().store)
    const button = openingTag(html, 'button', 'popout-expand')
    expect(button).toBe('<button type="button" class="popout-icon-button popout-expand" aria-label="Show more" title="Show more" aria-expanded="false">')
    // A chevron pointing down, hidden from screen readers.
    expect(html).toMatch(/popout-expand"[^>]*><span class="popout-icon-button-face"><svg[^>]*aria-hidden="true"><path d="M6 9l6 6 6-6"><\/path><\/svg>/)
    // The pop-out always opens with the section closed (D-118).
    expect(html).not.toContain('popout-section')
  })

  it('the switcher: a native select named "Preset", the presets in their order, the one in use as its value; then the Chime toggle', () => {
    const html = renderSection(twoPresets().store)
    expect(html).toContain('<div id="popout-section" class="popout-section"><div class="popout-controls"><div class="popout-switcher has-tooltip" data-greyed="false"><select class="popout-switcher-select" aria-label="Preset">')
    expect(html).toMatch(/<option value="[^"]+" selected="">Pomodoro · 25 \/ 5<\/option><option value="0b9d2f4e-6a1c-4c3e-9f57-2d8e1a7b3c40">Deep work · 50 \/ 10<\/option><\/select>/)
    // The chevron lets presses through to the select (CSS) and is hidden from screen readers.
    expect(html).toMatch(/<\/select><svg class="popout-switcher-chevron"[^>]*aria-hidden="true"/)
    expect(html).not.toContain('aria-disabled')
    expect(html).not.toContain('popout-switcher-reason')
    expect(openingTag(html, 'button', 'popout-chime')).toBe('<button type="button" class="popout-chime has-tooltip" aria-label="Chime" aria-pressed="true" data-greyed="false">')
    expect(html).toContain('<span class="tooltip tooltip-end" aria-hidden="true">Chime on</span>')
  })

  it('greyed during a run: aria-disabled, never disabled, the reason as its tooltip and description (D-90, D-121)', () => {
    const { store } = twoPresets()
    store.act('start')
    const html = renderSection(store)
    const select = openingTag(html, 'select', 'popout-switcher-select')
    expect(select).toBe('<select class="popout-switcher-select" aria-label="Preset" aria-disabled="true" aria-describedby="popout-switcher-reason">')
    expect(html).toContain('<div class="popout-switcher has-tooltip" data-greyed="true">')
    expect(html).toContain('<span id="popout-switcher-reason" class="tooltip" aria-hidden="true">Stop or finish the session to change presets.</span>')
    expect(html).not.toMatch(/<select[^>]*\sdisabled=/)
  })

  /** The numbers in the section, in order: key, whether in the accent, value, label, spoken text. */
  function numbersIn(html: string): string[][] {
    return [
      ...html.matchAll(
        /<p class="popout-number" data-number="([^"]*)" data-accent="([^"]*)"><span class="popout-number-value tabular-nums" aria-hidden="true">([^<]*)<\/span><span class="popout-number-label" aria-hidden="true">([^<]*)<\/span><span class="visually-hidden">([^<]*)<\/span><\/p>/g,
      ),
    ].map((match) => match.slice(1))
  }

  it('the five numbers in order, each read out with its label (D-133, D-137)', () => {
    expect(numbersIn(renderSection(storeWithClock().store))).toEqual([
      ['today', 'true', '1h 15m', 'Today', 'Today, 1 hour 15 minutes'],
      ['week', 'true', '10h 30m', 'This week', 'This week, 10 hours 30 minutes'],
      ['streak', 'true', '12 days', 'Streak', 'Streak, 12 days'],
      ['sessions', 'true', '3', 'Sessions today', 'Sessions today, 3'],
      ['long_break', 'false', '0 of 4', 'To long break', 'To long break, 0 of 4'],
    ])
  })

  it('the streak at risk: "Streak · focus today", in the accent, with the whole sentence for screen readers (D-131)', () => {
    const html = renderSection(storeWithClock().store, { today: { ...TODAY_READ, streak: { days: 11, state: 'at_risk' } } })
    expect(numbersIn(html)[2]).toEqual(['streak', 'true', '11 days', 'Streak · focus today', 'Streak, 11 days, at risk. Focus today to keep it going.'])
  })

  it('a streak of 0 is marked for primary text, as To long break is (D-137)', () => {
    const html = renderSection(storeWithClock().store, { today: { ...TODAY_READ, streak: { days: 0, state: 'none' } } })
    expect(numbersIn(html)[2]).toEqual(['streak', 'false', '0 days', 'Streak', 'Streak, 0 days'])
  })

  it('the numbers as marked up: Today in words too', () => {
    const html = renderSection(storeWithClock().store)
    expect(html).toContain(
      '<p class="popout-number" data-number="today" data-accent="true"><span class="popout-number-value tabular-nums" aria-hidden="true">1h 15m</span><span class="popout-number-label" aria-hidden="true">Today</span><span class="visually-hidden">Today, 1 hour 15 minutes</span></p>',
    )
    expect(html).toContain('<span class="visually-hidden">Sessions today, 3</span>')
    expect(html).toContain('<span class="visually-hidden">To long break, 0 of 4</span>')
    // None of them is a live region: they aren't announced when they change.
    expect(html).not.toMatch(/popout-number[^>]*(role|aria-live)=/)
  })

  it('while saved sessions can’t be read: only To long break, first in the grid, with no empty cells (D-137)', () => {
    const html = renderSection(storeWithClock().store, { today: { todaySeconds: null, todaySessions: null, weekSeconds: null, streak: null } })
    expect(html).toMatch(/<div class="popout-numbers"><p class="popout-number" data-number="long_break"[^>]*>(?:(?!<p).)*<\/p><\/div>/)
    expect(numbersIn(html).map(([key]) => key)).toEqual(['long_break'])
  })

  it('Chime off: not pressed, the crossed-out speaker, "Chime off"', () => {
    const off = { ...ready, settings: { chime: false, keyboardShortcuts: true } }
    const html = renderSection(storeWithClock().store, { log: off })
    expect(openingTag(html, 'button', 'popout-chime')).toContain('aria-pressed="false"')
    expect(html).toContain('aria-hidden="true">Chime off</span>')
    expect(html).toContain('d="M16 9.5l5 5M21 9.5l-5 5"')
  })

  it('a failed Chime save: the message takes the numbers’ place, and describes the toggle', () => {
    const toggled = chimeToggleStep(SETTINGS_PAGE_AT_REST, { type: 'toggle' }, ready).page
    const failed = chimeToggleStep(toggled, { type: 'saved', result: { type: 'failed' } }, ready).page
    const html = renderSection(storeWithClock().store, { page: failed })
    expect(openingTag(html, 'button', 'popout-chime')).toContain('aria-pressed="true" aria-describedby="popout-chime-message"')
    expect(html).toContain(`<p id="popout-chime-message" class="popout-message" aria-hidden="true">${escaped(SETTINGS_WORDS.saveFailed)}</p>`)
    expect(html).not.toContain('popout-numbers')
  })

  it('while settings can’t be read: the toggle is greyed, still focusable, with the reason as its tooltip and description', () => {
    const unreadable = { ...ready, settings: null }
    const html = renderSection(storeWithClock().store, { log: unreadable })
    expect(openingTag(html, 'button', 'popout-chime')).toBe(
      '<button type="button" class="popout-chime has-tooltip" aria-label="Chime" aria-pressed="true" aria-disabled="true" aria-describedby="popout-chime-reason" data-greyed="true">',
    )
    expect(html).toContain(`<span id="popout-chime-reason" class="tooltip tooltip-end" aria-hidden="true">${escaped(SETTINGS_WORDS.unreadable)}</span>`)
  })
})

describe('distraction-free (D-188)', () => {
  /** The timer alone, as the shell draws it once it is on. */
  function renderBare(store: TimerStore, log: SessionLog): string {
    return renderToString(
      <TimerStoreContext value={store}>
        <SessionLogContext value={log}>
          <TimerScreen layout="bare" notes={{ open: false, set: () => undefined }} onDistractionFree={() => undefined} />
        </SessionLogContext>
      </TimerStoreContext>,
    )
  }
  const buttons = (html: string): string[] => [...html.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map(([, inside]) => inside.replace(/<[^>]+>/g, ''))

  it.each(['/', '/history', '/settings', '/nowhere'])('the icon is on every page with the timer: %s (P1)', async (address) => {
    const timer = storeWithClock()
    const html = renderShell(address, timer.store, await startedLog(timer))
    expect(html.match(/aria-label="Distraction-free"/g)).toHaveLength(1)
    expect(html).toContain('aria-hidden="true">Distraction-free (D)</span>')
    expect(html).not.toContain('class="bare"')
  })

  it('without the key in its tooltip while shortcuts are off', async () => {
    const timer = storeWithClock()
    const off = { name: 'keyboardShortcuts', value: false, updatedAt: '2026-12-08T13:00:00.000Z' }
    const html = renderShell('/', timer.store, await startedLog(timer, { settings: [off] }))
    expect(html).toContain('aria-hidden="true">Distraction-free</span>')
  })

  it('there is no icon before the saved timer has been read (I1)', () => {
    expect(renderShell('/', storeWithClock({ loaded: false }).store)).not.toContain('Distraction-free')
  })

  it.each(['/', '/history', '/settings', '/nowhere'])('nor in a tab without the timer, on any page: %s (I1)', async (address) => {
    // Another tab has it; and this one is out of date besides.
    const waiting = storeWithClock({ loaded: false })
    const waitingLog = await startedLog(waiting, { tabs: secondTab().tabs })
    const outOfDate = storeWithClock({ loaded: false })
    const outOfDateLog = await startedLog(outOfDate, { tabs: secondTab().tabs, closeWith: 'newer_version' })
    await vi.waitFor(() => expect(outOfDateLog.getSnapshot().tab).toBe('out_of_date'))
    for (const [phase, store, log] of [
      ['elsewhere', waiting.store, waitingLog],
      ['out_of_date', outOfDate.store, outOfDateLog],
    ] as const) {
      expect(timerPagePhase(log.getSnapshot(), store.getSnapshot().loaded)).toBe(phase)
      expect(renderShell(address, store, log), phase).not.toContain('aria-label="Distraction-free"')
    }
  })

  it('the same timer in a section of its own: no tag, no preset, no presets, and the dots as one image (P3, P12)', async () => {
    const timer = storeWithClock()
    const html = renderBare(timer.store, await startedLog(timer))
    expect(html).toMatch(/^<section class="bare" data-mode="focus" aria-label="Current session" tabindex="-1">/)
    expect(html).toContain('role="img" aria-label="Session 1 of 4"')
    expect(html).not.toMatch(/tag-pill|card-preset|class="presets"|card-sessions-label/)
    expect(buttons(html)).toEqual(['Focus length 25:00', 'Notes', 'Start focus'])
  })

  it('Notes, the main button, then Stop or Skip break; a break says its name and what is done', async () => {
    const timer = storeWithClock()
    const log = await startedLog(timer)
    timer.store.act('start')
    expect(buttons(renderBare(timer.store, log))).toEqual(['Notes', 'Pause', 'Stop'])
    timer.clock.now += 26 * 60_000
    timer.store.tick()
    const html = renderBare(timer.store, log)
    expect(buttons(html)).toEqual(['Short break length 05:00', 'Notes', 'Start break', 'Skip break'])
    expect(html).toContain('role="img" aria-label="1 of 4 done"')
    expect(html).toMatch(/<p class="card-break bare-name"[^>]*>Short break<\/p>/)
  })

  it('from 100 minutes up the clock is marked as long, so it fits (S2)', async () => {
    const timer = storeWithClock()
    const log = await startedLog(timer)
    expect(renderBare(timer.store, log)).toContain('data-long="false"')
    timer.store.editLength(120)
    const html = renderBare(timer.store, log)
    expect(html).toContain('120:00')
    expect(html).toContain('data-long="true"')
  })

  it('Today has no timer of its own behind it, so there is only ever one', async () => {
    const timer = storeWithClock()
    const log = await startedLog(timer)
    const today = (isBehind: boolean): string =>
      renderToString(
        <StaticRouter location="/">
          <TimerStoreContext value={timer.store}>
            <SessionLogContext value={log}>
              <BehindContext value={isBehind}>
                <TimerPage />
              </BehindContext>
            </SessionLogContext>
          </TimerStoreContext>
        </StaticRouter>,
      )
    expect(today(false)).toContain('class="card"')
    expect(today(true)).not.toMatch(/class="card"|id="notes"/)
  })
})
