import { renderToString } from 'react-dom/server'
import { StaticRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AlertsContext } from './alerts/useAlerts.ts'
import App from './App.tsx'
import { PopOutBar, PopOutSection } from './popout/PopOutBar.tsx'
import { type PopOutControls, PopOutContext } from './popout/usePopOut.ts'
import { SettingsPage } from './pages/SettingsPage.tsx'
import { TagsPage } from './pages/TagsPage.tsx'
import { TimerPage } from './pages/TimerPage.tsx'
import { addressOf, browserTitle, pageAt } from './shell/pages.ts'
import { Shell } from './shell/Shell.tsx'
import { type ClosedReason, DB_VERSION, type LogbookStorage } from './storage/db.ts'
import { createSessionLog, type SessionLog, STORAGE_WORDS } from './storage/sessionLog.ts'
import { SessionLogContext } from './storage/useSessionLog.ts'
import { ANSWER_TIMEOUT_MS, TAB_WORDS, type TabDevice, TIMER_LOCK } from './tabs/tabCoordinator.ts'
import type { CurrentStreak } from './stats/streaks.ts'
import { headerTotal } from './stats/today.ts'
import { FakeNotifier, FakePlayer } from './testing/alerts.ts'
import { FakeLocks, FakeTimeouts } from './testing/fakeTabs.ts'
import { DEEP_WORK, ONLY_POMODORO, POMODORO_AND_DEEP_WORK } from './testing/presets.ts'
import { sessionOn } from './testing/sessions.ts'
import { AZ_104, tagRecord, WRITING } from './testing/tags.ts'
import { chimeToggleStep, chimeToggleView, popOutNumbers, presetSwitcherView } from './timer/popOut.ts'
import { presetStep, runPresetCommand } from './timer/presetScreen.ts'
import { clockTimeIn } from './timer/localTime.ts'
import { SETTINGS_WORDS } from './timer/settings.ts'
import type { NotificationState } from './timer/alerts.ts'
import { NOTIFICATION_WORDS, SETTING_ROWS, SETTINGS_PAGE_AT_REST, type SettingsLog, type SettingsPage as SettingsPageState } from './timer/settingsPage.ts'
import { runTagChoice } from './timer/tagPicker.ts'
import { MAX_TAGS } from './timer/tags.ts'
import { TAGS_PAGE_WORDS } from './timer/tagsPage.ts'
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
 * saved timer is `savedTimer`, and whose tags and setting records are `tags` and `settings`; with `failOpen`, the database can't be opened
 * at all; with `closeWith`, the connection then closes under the app for that
 * reason. With `tabs`, it runs on those tab fakes; otherwise uncoordinated.
 * With `sessions`, the database holds those instead of `todaySeconds`.
 */
async function startedLog(
  { store, clock }: { store: TimerStore; clock: { now: number } },
  {
    todaySeconds = 0,
    failSaves = false,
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
    readTimer: async () => savedTimer,
    readPresets: async () => [...ONLY_POMODORO],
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
    popOut === undefined ? null : { ...popOut, toggle: () => undefined, isOpen: () => popOut.open, onPresetSwitch: () => () => undefined }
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

/** The messages under the Today page's card; each must be in a status region too, once. */
function shownMessages(html: string): string[] {
  const shown = [...html.matchAll(/<p class="timer-message" aria-hidden="true">([^<]*)<\/p>/g)].map((match) => match[1])
  for (const words of shown) {
    expect(html.split(`<p class="visually-hidden" role="status">${words}</p>`)).toHaveLength(2)
  }
  return shown.map((words) => words.replaceAll('&#x27;', "'"))
}

/** The message right after the card, or null without one there. */
function messageUnderCard(html: string): string | null {
  return html.match(/<\/button><\/div><\/div><\/div><p class="timer-message" aria-hidden="true">([^<]*)<\/p>/)?.[1] ?? null
}

/** The browser tab's title at an address, with no timer running and nothing read yet. */
function idleTitleAt(path: string): string {
  return browserTitle(pageAt(addressOf(path), { status: 'opening', tags: null, lastReadTags: [], tagsPending: false }), null)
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
  const row = html.match(/<div class="card-buttons" data-timer-control="">(.*?)<\/div>/)?.[1] ?? ''
  return [...row.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map((match) => match[1])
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

/** Server-renders the Tags page alone, on the given timer store and session log. */
function renderTagsPage(store: TimerStore, log: SessionLog): string {
  return renderToString(
    <TimerStoreContext value={store}>
      <SessionLogContext value={log}>
        <TagsPage />
      </SessionLogContext>
    </TimerStoreContext>,
  )
}

/** Server-renders the Settings page alone, on the given session log, with the notification permission given (not asked yet by default). */
function renderSettingsPage(log: SessionLog, permission: NotificationState = 'default'): string {
  return renderToString(
    <SessionLogContext value={log}>
      <AlertsContext value={{ player: new FakePlayer(), notifier: new FakeNotifier(permission) }}>
        <SettingsPage />
      </AlertsContext>
    </SessionLogContext>,
  )
}

/** The tag names in the Tags page's list, in order. */
function tagNames(html: string): string[] {
  return [...html.matchAll(/<span class="tags-name">([^<]*)<\/span>/g)].map((match) => match[1])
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
    // A spinner only if reading takes over 300 ms.
    expect(html).not.toContain('timer-spinner')
    expect(html).not.toContain(TAB_WORDS.elsewhere)
  })

  it('renders the timer page on a fresh focus timer once it is loaded', () => {
    const html = renderTimerPage(storeWithClock().store)

    // The words beside the dots and the time, each as an element's whole text.
    expect(html).toContain('<p class="card-sessions-label">Session 1 of 4</p>')
    expect(html).toMatch(/>25:00</)
    // The button is its words, with no icon, and there is nothing to stop yet (C4).
    expect(buttonsOf(html)).toEqual(['Start focus'])
    // During focus the tag pill is under the name, not Up next (D-101).
    expect(html).not.toContain('Up next')
    expect(html).toMatch(/<div class="card-side"><input [^>]*\/><button type="button" class="card-tag has-tooltip"/)
  })

  it('puts the quiet "Add a tag" pill under the name with no tag chosen: named "Add a tag", a timer control that opens a closed dialog (D-101, D-108)', () => {
    const html = renderTimerPage(storeWithClock().store)
    expect(html).toMatch(
      /<button type="button" class="card-tag has-tooltip" data-chosen="false" aria-label="Add a tag" aria-haspopup="dialog" aria-expanded="false" data-timer-control=""><span class="card-tag-text">Add a tag<\/span><span class="tooltip tooltip-below" aria-hidden="true">Pick a tag \(T\)<\/span><\/button>/,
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
      /<button type="button" class="card-tag has-tooltip" data-chosen="true" aria-label="Tag: AZ-104 study. Change tag" aria-haspopup="dialog" aria-expanded="false" data-timer-control=""><span class="card-tag-text">AZ-104 study<\/span><span class="tooltip tooltip-below" aria-hidden="true">Pick a tag \(T\)<\/span><\/button>/,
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

  it('puts the preset chips above the timer, in a group labelled "Presets", with the selected one pressed (spec 6.1, D-97)', () => {
    const html = renderTimerPage(storeWithClock().store)
    const row = html.indexOf('<div class="preset-row" role="group" aria-label="Presets" data-timer-control="">')
    expect(row).toBeGreaterThan(0)
    expect(row).toBeLessThan(html.indexOf('<div class="card">'))
    expect(html).toContain('aria-label="Pomodoro, 25 minute focus, 5 minute break" aria-pressed="true">Pomodoro · 25 / 5</button>')
    expect(html).toContain('aria-label="New preset"')
    // The editor is in the page only while it is open.
    expect(html).not.toContain('preset-editor')
  })

  it('reads a preset switch out politely, from the timer’s status region: "Deep work selected", never as an alert (D-99)', () => {
    const { store } = storeWithClock({ loaded: false })
    store.load(null, POMODORO_AND_DEEP_WORK)
    const step = presetStep(null, { type: 'chip', presetId: DEEP_WORK.id }, store.getSnapshot().state)
    expect(runPresetCommand(store, step.command)).toBeNull()
    const html = renderTimerPage(store)
    expect(html).toContain('<p class="visually-hidden" role="status">Deep work selected</p>')
    expect(html.match(/Deep work selected/g)).toHaveLength(1)
    expect(html).toContain('aria-label="Deep work, 50 minute focus, 10 minute break" aria-pressed="true"')
  })

  it('shows no preset chips before the saved timer is read (D-88)', () => {
    expect(renderTimerPage(storeWithClock({ loaded: false }).store)).not.toContain('preset-row')
  })

  it('makes the time a button that opens the edit popover before the timer starts (D-29, D-78)', () => {
    const html = renderTimerPage(storeWithClock().store)

    // Named "Focus length 25:00"; it opens a dialog, closed for now.
    expect(html).toMatch(
      /<button type="button" class="card-clock card-clock-button[^"]*" aria-haspopup="dialog" aria-expanded="false" data-timer-control="">/,
    )
    expect(html).toMatch(/<span class="visually-hidden">Focus length <\/span>25:00/)
    // The popover is in the page only while it is open.
    expect(html).not.toContain('role="dialog"')
  })

  it('has no footer: the keys are described on the Settings page, not here (H2)', async () => {
    const timer = storeWithClock()
    const html = renderTimerPage(timer.store, await startedLog(timer))
    expect(html).not.toMatch(/<footer|<kbd|Keyboard shortcuts|Start \/ pause|Edit time/)
    expect(renderSettingsPage(await startedLog(storeWithClock()))).toContain('Keyboard shortcuts')
  })

  it('shows a running time as a timer, not a button', () => {
    const { store, clock } = storeWithClock()
    store.act('start')
    clock.now += 61 * 1000
    store.tick()

    const html = renderTimerPage(store)

    expect(html).toMatch(/<p class="card-clock tabular-nums" role="timer">23:59<\/p>/)
    expect(html).not.toContain('card-clock-button')
  })

  it('renders the timer page with a break on offer and what comes next under its name', () => {
    // The real store on a clock the test moves: one 25-minute focus session, run to the end.
    const { store, clock } = storeWithClock()
    store.act('start')
    clock.now += 25 * 60 * 1000
    store.tick()

    const html = renderTimerPage(store)

    expect(html).toContain('<p class="card-break">Short break</p>')
    expect(html).toContain('<p class="card-sessions-label">1 of 4 done</p>')
    expect(html).toMatch(/>05:00</)
    expect(upNextLine(html)).toBe('Up next: session 2')
    expect(buttonsOf(html)).toEqual(['Skip break', 'Start break'])
    // Breaks have no tag: Up next takes the pill's place (D-101), and the break's name the field's.
    expect(html).not.toContain('card-tag')
    expect(html).not.toContain('card-name')
  })

  it('names the task in Up next, not its tag, which the pill shows again after the break (C5)', async () => {
    const timer = storeWithClock()
    const log = await startedLog(timer, { tags: [AZ_104, WRITING] })
    expect(timer.store.setTag(AZ_104.id)).toBeNull()
    timer.store.setTaskName('Write landing page copy')
    timer.store.act('start')
    timer.clock.now += 25 * 60 * 1000
    timer.store.tick()

    const html = renderTimerPage(timer.store, log)
    expect(upNextLine(html)).toBe('Up next: Write landing page copy')
    expect(html).not.toContain('card-tag')
    expect(html).not.toContain('AZ-104 study')
    timer.store.act('skip')
    expect(renderTimerPage(timer.store, log)).toContain('aria-label="Tag: AZ-104 study. Change tag"')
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
    expect(html).not.toContain('timer-message')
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
    expect(renderTimerPage(timer.store, log)).not.toMatch(/timer-today|focused|0m/)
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
      expect(renderTimerPage(opening.store)).not.toMatch(/timer-today|focused|0m/)
      for (const why of [{ failOpen: true }, { closeWith: 'newer_version' }, { closeWith: 'closed_by_browser' }] as const) {
        const timer = storeWithClock({ loaded: false })
        expect(renderTimerPage(timer.store, await startedLog(timer, { ...dates, ...why }))).not.toMatch(/timer-today|focused|0m/)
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

    const html = renderTimerPage(store, log)

    expect(messageUnderCard(html)).toBe(escaped(STORAGE_WORDS.saveFailed))
    expect(html).toContain(`<p class="visually-hidden" role="status">${escaped(STORAGE_WORDS.saveFailed)}</p>`)
  })

  it('says on the Today page that sessions aren’t saved, and hides Today, when the database cannot be opened (D-82, D-85)', async () => {
    const timer = storeWithClock({ loaded: false })
    const { store } = timer
    const log = await startedLog(timer, { todaySeconds: 75 * 60, failOpen: true })

    expect(shownMessages(renderTimerPage(store, log))).toEqual(["This browser's storage can't be opened, so sessions aren't saved. The timer still works."])
    expect(renderTimerPage(store, log)).not.toContain('timer-today')
    // A fresh timer runs.
    expect(renderTimerPage(store, log)).toMatch(/>25:00</)
  })

  it.each([
    ['newer_version', 'Wellspent was updated in another tab. Reload this tab to keep saving sessions.'],
    ['closed_by_browser', "This browser closed Wellspent's storage. Reload this tab to keep saving sessions."],
  ] as const)(
    'after the connection closes (%s): the reason on the Today page, Today hidden, and a session ending afterwards is reported not saved, alone (D-85)',
    async (reason, sentence) => {
      const { store, clock } = storeWithClock({ loaded: false })
      const log = await startedLog({ store, clock }, { todaySeconds: 75 * 60, closeWith: reason })

      expect(shownMessages(renderTimerPage(store, log))).toEqual([sentence])
      expect(renderTimerPage(store, log)).not.toContain('timer-today')

      store.act('start')
      clock.now += 25 * 60 * 1000
      store.tick()
      await log.settled()

      const html = renderTimerPage(store, log)
      expect(html).toContain(`<p class="timer-message" aria-hidden="true">${escaped(STORAGE_WORDS.stoppedSaving)}</p>`)
      expect(html).toContain(`<p class="visually-hidden" role="status">${escaped(STORAGE_WORDS.stoppedSaving)}</p>`)
      expect(shownMessages(html)).toHaveLength(1)
      expect(html).not.toContain('Trying again')
      expect(html).not.toContain('timer-today')
    },
  )

  it("says \"Couldn't restore the last timer.\" in words and in a status region, until the next Start: a letter in the name leaves it (D-87, T1)", async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const timer = storeWithClock({ loaded: false })
    const log = await startedLog(timer, { savedTimer: { version: 99 } })

    const words = escaped(STORAGE_WORDS.restoreFailed)
    const html = renderTimerPage(timer.store, log)
    expect(messageUnderCard(html)).toBe(words)
    expect(html).toContain(`<p class="visually-hidden" role="status">${words}</p>`)
    expect(html).toMatch(/>25:00</)

    timer.store.setTaskName('R')
    expect(messageUnderCard(renderTimerPage(timer.store, log))).toBe(words)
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

    const html = renderTimerPage(store, log)
    const words = escaped(STORAGE_WORDS.upgradeBlocked)
    expect(html).toContain(`<p class="timer-notice-title" aria-hidden="true">${words}</p>`)
    expect(html).toContain(`<p class="visually-hidden" role="status">${words}</p>`)
    expect(html).not.toContain('role="timer"')
    expect(html).not.toContain('Keyboard shortcuts')
  })

  it('in a tab that waits, shows the notice with Use here instead of the timer and the shortcuts; Today stays (D-81)', async () => {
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

    const html = renderTimerPage(timer.store, log)
    expect(html).toContain(
      `<div class="timer-notice"><p class="timer-notice-title">${TAB_WORDS.elsewhere}</p><button type="button" class="timer-button timer-primary">${TAB_WORDS.useHere}</button></div>`,
    )
    expect(html).not.toContain('role="timer"')
    expect(html).not.toContain('Start focus')
    expect(html).not.toContain('Keyboard shortcuts')
    // The chips come with the timer (D-90): presets change only in the tab that runs it.
    expect(html).not.toContain('preset-row')
    expect(html).toContain('<p class="timer-today">')

    // Use here, and no answer within about 3 seconds: say to close that tab.
    log.askForTimer()
    timeouts.advance(ANSWER_TIMEOUT_MS)
    expect(log.getSnapshot().tab).toBe('no_answer')
    const noAnswer = renderTimerPage(timer.store, log)
    expect(noAnswer).toContain(`<p class="timer-notice-detail" aria-hidden="true">${escaped(TAB_WORDS.noAnswer)}</p>`)
    expect(noAnswer).toContain(`<p class="visually-hidden" role="status">${escaped(TAB_WORDS.noAnswer)}</p>`)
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

    const html = renderTimerPage(timer.store, log)
    const words = escaped(TAB_WORDS.outOfDate)
    expect(html).toContain(
      `<div class="timer-notice"><p class="timer-notice-title" aria-hidden="true">${words}</p><button type="button" class="timer-button timer-primary">${TAB_WORDS.reloadTab}</button></div>`,
    )
    expect(html).toContain(`<p class="visually-hidden" role="status">${words}</p>`)
    expect(html).not.toContain(TAB_WORDS.useHere)
    expect(html).not.toContain('role="timer"')
    expect(html).not.toContain('Keyboard shortcuts')
    expect(html).not.toContain('preset-row')
    expect(html).not.toContain('timer-today')
    // The notice says it all: "isn't saving" is only for the tab that has the timer.
    expect(html).not.toContain('timer-message')
  })

  it('marks only the current page in the sidebar', () => {
    const html = renderAt('/history')

    expect(html).toContain('<h1 class="page-title" tabindex="-1">History</h1>')
    expect(linkTo(html, '/history')).toContain('aria-current="page"')
    expect(linkTo(html, '/')).not.toContain('aria-current')
  })

  it('serves the Tags page at /tags, titled "Tags · Wellspent", with no row marked in the sidebar; only its heading shows until the tags are read', () => {
    const html = renderAt('/tags')

    expect(html).toContain('<h1 class="page-title" tabindex="-1">Tags</h1>')
    expect(html).not.toContain('aria-current')
    expect(idleTitleAt('/tags')).toBe('Tags · Wellspent')
    // Neither the field nor the "can't be changed" message flashes while the database opens.
    expect(html).not.toContain('tags-count')
    expect(html).not.toContain('tags-new')
    expect(html).not.toContain(escaped(TAGS_PAGE_WORDS.unreadable))
    expect(html).not.toContain('arrive in')
  })

  it('lists the tags A to Z under "2 of 30 tags", the New tag field and Add; each pencil and bin is named for its tag, with "Rename" and "Delete" tooltips (spec 6.6, D-110)', async () => {
    const timer = storeWithClock()
    const html = renderTagsPage(timer.store, await startedLog(timer, { tags: [WRITING, AZ_104] }))

    expect(html).toContain('<p class="tags-count">2 of 30 tags</p>')
    const field = openingTag(html, 'input', 'tags-new-field')
    expect(field).toContain('aria-label="New tag"')
    expect(field).toContain('placeholder="New tag"')
    expect(field).not.toMatch(/readonly/i)
    expect(field).not.toContain('aria-disabled')
    expect(html).toContain('<button type="submit" class="tags-add has-tooltip">Add</button>')
    expect(html).toContain('<ul class="tags-list" aria-label="Tags">')
    expect(tagNames(html)).toEqual(['AZ-104 study', 'Writing'])
    for (const name of ['AZ-104 study', 'Writing']) {
      expect(html).toMatch(new RegExp(`aria-label="Rename ${name}"><svg.*?</svg><span class="tooltip" aria-hidden="true">Rename</span></button>`))
      expect(html).toMatch(new RegExp(`aria-label="Delete ${name}"><svg.*?</svg><span class="tooltip tooltip-end" aria-hidden="true">Delete</span></button>`))
    }
    expect(html).not.toContain(TAGS_PAGE_WORDS.empty)
    // The status regions are in the page before anything is read out.
    expect(html).toContain('<p class="visually-hidden" role="status"></p><p class="visually-hidden" role="status"></p>')
  })

  it('with no tags, says so in one line under the field, with no list (D-110)', async () => {
    const timer = storeWithClock()
    const html = renderTagsPage(timer.store, await startedLog(timer))

    expect(html).toContain('<p class="tags-count">0 of 30 tags</p>')
    expect(html).toContain('tags-new-field')
    expect(html).toContain('<p class="tags-empty">No tags yet. Add one here, or from the tag pill below the timer.</p>')
    expect(html).not.toContain('tags-list')
  })

  it('at 30 tags, greys out the field and Add but keeps both focusable, with the limit under the field and as their tooltip (D-102, D-110)', async () => {
    const timer = storeWithClock()
    const thirty = Array.from({ length: MAX_TAGS }, (_, index) => tagRecord(index + 10, `tag ${String(index + 1).padStart(2, '0')}`))
    const html = renderTagsPage(timer.store, await startedLog(timer, { tags: thirty }))

    expect(html).toContain('<p class="tags-count">30 of 30 tags</p>')
    const field = openingTag(html, 'input', 'tags-new-field')
    // React writes the attribute as readOnly; HTML attribute names ignore case.
    expect(field).toMatch(/\breadonly=""/i)
    expect(field).toContain('aria-disabled="true"')
    expect(field).toContain('aria-describedby="tags-new-message"')
    const add = openingTag(html, 'button', 'tags-add')
    expect(add).toContain('aria-disabled="true"')
    expect(add).toContain('aria-describedby="tags-new-message"')
    expect(`${field}${add}`).not.toMatch(/\sdisabled=/)
    expect(html).toContain('<p id="tags-new-message" class="tags-message" data-limit="true">You can have up to 30 tags.</p>')
    expect(html.match(/<span class="tooltip" aria-hidden="true">You can have up to 30 tags\.<\/span>/g)).toHaveLength(2)
    expect(tagNames(html)).toHaveLength(30)
  })

  it('in a tab that went out of date, shows the last list read under "Tags can’t be changed in this tab right now.", in words and in a status region, with no field and no buttons (D-106)', async () => {
    const timer = storeWithClock()
    const log = await startedLog(timer, { tags: [AZ_104, WRITING], closeWith: 'newer_version' })
    expect(log.getSnapshot()).toMatchObject({ tags: null, lastReadTags: [AZ_104, WRITING] })
    const html = renderTagsPage(timer.store, log)
    const words = escaped(TAGS_PAGE_WORDS.unreadable)

    expect(html).toContain(`<p class="page-notice" aria-hidden="true">${words}</p>`)
    expect(html).toContain(`<p class="visually-hidden" role="status">${words}</p>`)
    expect(html).toContain('<p class="tags-count">2 of 30 tags</p>')
    expect(tagNames(html)).toEqual(['AZ-104 study', 'Writing'])
    expect(html).not.toContain('tags-new')
    expect(html).not.toContain('<button')
  })

  it('leaves the key out of the tag pill’s tooltip while keyboard shortcuts are off; the total stays (D-115, C6)', async () => {
    const tooltipWith = async (settings: unknown[]) => {
      const timer = storeWithClock({ loaded: false })
      const html = renderTimerPage(timer.store, await startedLog(timer, { todaySeconds: 30 * 60, settings }))
      expect(html).toContain('30m focused')
      return html.match(/<span class="tooltip tooltip-below" aria-hidden="true">([^<]*)<\/span>/)?.[1]
    }
    expect(await tooltipWith([])).toBe('Pick a tag (T)')
    expect(await tooltipWith([{ name: 'keyboardShortcuts', value: false, updatedAt: '2026-12-08T13:00:00.000Z' }])).toBe('Pick a tag')
  })

  it('serves the Settings page at /settings, titled "Settings · Wellspent" and marked in the sidebar; only its heading shows until the settings are read', () => {
    const html = renderAt('/settings')

    expect(html).toContain('<h1 class="page-title" tabindex="-1">Settings</h1>')
    expect(linkTo(html, '/settings')).toContain('aria-current="page"')
    expect(idleTitleAt('/settings')).toBe('Settings · Wellspent')
    // Neither the switches nor the "can't be changed" message flash while the database opens.
    expect(html).not.toContain('role="switch"')
    expect(html).not.toContain(escaped(SETTINGS_WORDS.unreadable))
    expect(html).not.toContain('Coming later')
  })

  it('shows "Alerts" with Chime, "Appearance" with the theme, and "Keyboard" with Keyboard shortcuts: each setting a switch named by its label, described by its description, on by default (spec 6.7, D-116)', async () => {
    const timer = storeWithClock()
    const html = renderSettingsPage(await startedLog(timer))

    expect(html.match(/<h2 [^>]*class="settings-heading">[^<]*<\/h2>/g)).toEqual([
      '<h2 id="settings-alerts-heading" class="settings-heading">Alerts</h2>',
      '<h2 id="settings-appearance-heading" class="settings-heading">Appearance</h2>',
      '<h2 id="settings-keyboard-heading" class="settings-heading">Keyboard</h2>',
    ])
    expect(html).toContain('<section class="settings-section" aria-labelledby="settings-alerts-heading">')
    for (const name of ['chime', 'keyboardShortcuts'] as const) {
      const { label, description } = SETTING_ROWS[name]
      expect(html).toContain(`<span id="setting-${name}-label" class="settings-label">${label}</span>`)
      expect(html).toContain(`<p id="setting-${name}-description" class="settings-description">${description}</p>`)
      const button = openingTag(html, 'button', `aria-labelledby="setting-${name}-label"`)
      expect(button).toBe(
        `<button type="button" role="switch" class="settings-switch has-tooltip" aria-checked="true" aria-labelledby="setting-${name}-label" aria-describedby="setting-${name}-description" data-greyed="false">`,
      )
    }
    expect(html).not.toContain('aria-disabled')
    // No switch has a tooltip; the theme button, moved here from the sidebar, has its own.
    expect(html.replace(/<section class="settings-section" aria-labelledby="settings-appearance-heading">.*?<\/section>/, '')).not.toContain('class="tooltip')
    expect(html).not.toContain('settings-unreadable')
    // The status regions are in the page before anything is read out.
    expect(html).toContain('<p class="visually-hidden" role="status"></p><p class="visually-hidden" role="status"></p>')
  })

  it('shows Play the chime under the Chime description, as a text button whose name is its words; the right column has only the switch (D-116)', async () => {
    const timer = storeWithClock()
    const html = renderSettingsPage(await startedLog(timer))

    const chimeRow = html.slice(html.indexOf('id="setting-chime-label"'), html.indexOf('role="switch"', html.indexOf('id="setting-chime-label"')))
    expect(chimeRow).toMatch(
      /<p id="setting-chime-description" class="settings-description">[^<]*<\/p><button type="button" class="settings-play"><svg [^>]*aria-hidden="true"[^>]*>.*?<\/svg>Play the chime<\/button>/,
    )
    expect(html.match(/class="settings-play"/g)).toHaveLength(1)
  })

  it.each([
    ['default', NOTIFICATION_WORDS.ask],
    ['granted', NOTIFICATION_WORDS.on],
    ['denied', NOTIFICATION_WORDS.blocked],
    ['unsupported', NOTIFICATION_WORDS.unsupported],
  ] as const)('shows the Desktop notifications row with no switch, permission %s (D-113)', async (permission, description) => {
    const timer = storeWithClock()
    const html = renderSettingsPage(await startedLog(timer), permission)
    const row = html.slice(html.indexOf('id="setting-notifications-label"'), html.indexOf('</li>', html.indexOf('id="setting-notifications-label"')))

    expect(row).toContain('class="settings-label">Desktop notifications</span>')
    expect(row).toContain(`<p id="setting-notifications-description" class="settings-description">${escaped(description)}</p>`)
    expect(row).not.toContain('role="switch"')
    const turnOn = '<button type="button" class="settings-turn-on" aria-label="Turn on notifications" aria-describedby="setting-notifications-description">Turn on</button>'
    expect(row.includes(turnOn)).toBe(permission === 'default')
    expect(row.includes('<span class="settings-status" data-on="true"><svg')).toBe(permission === 'granted')
    expect(row.includes('On</span>')).toBe(permission === 'granted')
    expect(row.includes('<span class="settings-status" data-on="false">Blocked</span>')).toBe(permission === 'denied')
  })

  it('shows a switch off when its stored value is false', async () => {
    const timer = storeWithClock()
    const off = { name: 'keyboardShortcuts', value: false, updatedAt: '2026-12-08T13:00:00.000Z' }
    const html = renderSettingsPage(await startedLog(timer, { settings: [off] }))

    expect(openingTag(html, 'button', 'setting-keyboardShortcuts-label')).toContain('aria-checked="false"')
    expect(openingTag(html, 'button', 'setting-chime-label')).toContain('aria-checked="true"')
  })

  it('in a tab that went out of date, shows "Settings can’t be changed in this tab right now." in words and in a status region, above greyed switches showing the last values read (D-114)', async () => {
    const timer = storeWithClock()
    const off = { name: 'keyboardShortcuts', value: false, updatedAt: '2026-12-08T13:00:00.000Z' }
    const log = await startedLog(timer, { settings: [off], closeWith: 'newer_version' })
    expect(log.getSnapshot()).toMatchObject({ settings: null, lastReadSettings: { chime: true, keyboardShortcuts: false } })
    const html = renderSettingsPage(log)
    const words = escaped(SETTINGS_WORDS.unreadable)

    expect(html).toContain(`<p id="settings-unreadable-notice" class="settings-unreadable" aria-hidden="true">${words}</p>`)
    expect(html).toContain(`<p class="visually-hidden" role="status">${words}</p>`)
    const shortcuts = openingTag(html, 'button', 'setting-keyboardShortcuts-label')
    // Described by its description and the notice, so a switch focused later says why it is greyed (D-116).
    expect(shortcuts).toContain('aria-describedby="setting-keyboardShortcuts-description settings-unreadable-notice"')
    expect(openingTag(html, 'button', 'setting-chime-label')).toContain('aria-describedby="setting-chime-description settings-unreadable-notice"')
    expect(html.match(/id="settings-unreadable-notice"/g)).toHaveLength(1)
    expect(shortcuts).toContain('aria-checked="false"')
    expect(shortcuts).toContain('aria-disabled="true"')
    expect(shortcuts).toContain('data-greyed="true"')
    // Still focusable: greyed with aria-disabled, never disabled.
    expect(shortcuts).not.toMatch(/\sdisabled=/)
    expect(openingTag(html, 'button', 'setting-chime-label')).toContain('aria-checked="true"')
    expect(html.match(new RegExp(`<span class="tooltip tooltip-end" aria-hidden="true">${words}</span>`, 'g'))).toHaveLength(2)
    // The notifications row doesn't depend on storage: as usual, with Turn on (D-113). Play the chime still works.
    expect(html).toContain('class="settings-turn-on" aria-label="Turn on notifications"')
    expect(html).toContain('class="settings-play"')
  })

  it('with no database at all, shows the defaults, greyed out, under the same message (D-114)', async () => {
    const timer = storeWithClock()
    const html = renderSettingsPage(await startedLog(timer, { failOpen: true }))

    expect(html).toContain(`<p id="settings-unreadable-notice" class="settings-unreadable" aria-hidden="true">${escaped(SETTINGS_WORDS.unreadable)}</p>`)
    for (const name of ['chime', 'keyboardShortcuts']) {
      const button = openingTag(html, 'button', `setting-${name}-label`)
      expect(button).toContain('aria-checked="true"')
      expect(button).toContain('aria-disabled="true"')
      expect(button).toContain(`aria-describedby="setting-${name}-description settings-unreadable-notice"`)
    }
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
        <PopOutBar window={popOutWindow} onPresetSwitched={() => undefined} />
      </SessionLogContext>
    </TimerStoreContext>,
  )
}

// Handoff 4.2, 4.5, 4.13 (D-175): the list, the line and going quiet, from the real store and session log.
describe('around the card (slice R3b)', () => {
  /** What shows under Today's title, in order: the card or the notice in its place, the line, and the list with its rows. */
  function under(html: string): string[] {
    const parts = html.matchAll(/<div class="(card|timer-notice)"|<p class="(timer-message|timer-line)"[^>]*>(.*?)<\/p>|<h2 class="finished-heading">([^<]*)|<span class="visually-hidden">([^<]*)<\/span><\/li>/g)
    return [...parts].map(([, place, line, words, heading, row]) => place ?? heading ?? row ?? `${line}: ${words}`.replaceAll('&#x27;', "'"))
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

  it('a row for the eye: the check, the name and the tag, the start and the length; nothing to press or to Tab to, and none drops in when the page opens', async () => {
    const { html } = await page({ sessions: TODAYS })
    const list = html.match(/<section class="finished".*?<\/section>/)?.[0] ?? ''
    expect(list).toMatch(/^<section class="finished" aria-label="Finished today"><h2 class="finished-heading">Finished<\/h2><ul class="finished-list" data-hours="false">/)
    expect(list).toContain(
      '<span class="finished-words" aria-hidden="true"><span class="finished-name">Choose the tag colors</span><span class="finished-tag">AZ-104 study</span></span>' +
        `<span class="finished-start tabular-nums" aria-hidden="true">${clockAt('2026-12-08T11:00:00.000Z')}</span>` +
        '<span class="finished-length tabular-nums" aria-hidden="true">25m</span>',
    )
    expect(list).toContain('<span class="finished-name">Reply to emails</span></span>')
    expect(list.match(/<li class="finished-row" data-joined="false"><svg [^>]*aria-hidden="true">/g)).toHaveLength(2)
    expect(list).not.toMatch(/<a\b|<button|tabindex|role=|aria-live|data-joined="true"/i)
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
    const message = `timer-message: ${STORAGE_WORDS.restoreFailed}`
    const broken = { savedTimer: { version: 999 } }
    expect(under((await page({ ...broken, sessions: TODAYS })).html)).toEqual(['card', message, 'Finished', ...ROWS])
    expect(under((await page({ ...broken, sessions: AT_RISK })).html)).toEqual(['card', message])
    expect(under((await page(broken)).html)).toEqual(['card', message])
  })

  it('while the sessions can’t be read: the card and the message, and neither the list nor a line (E6)', async () => {
    for (const why of [{ failOpen: true }, { closeWith: 'newer_version' }, { closeWith: 'closed_by_browser' }] as const) {
      for (const sessions of [TODAYS, AT_RISK, []]) {
        const parts = under((await page({ ...why, sessions })).html)
        expect(parts).toEqual(['card', expect.stringMatching(/^timer-message: /)])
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

  it('in a tab that waits: the notice, then the list or the line', async () => {
    expect(under((await page({ ...waiting(), sessions: TODAYS })).html)).toEqual(['timer-notice', 'Finished', ...ROWS])
    expect(under((await page({ ...waiting(), sessions: AT_RISK })).html)).toEqual(['timer-notice', REMINDER])
    expect(under((await page(waiting())).html)).toEqual(['timer-notice', FIRST_VISIT])
  })

  it('in a tab that is out of date: only the notice', async () => {
    const { log, store } = await page({ ...waiting(), sessions: TODAYS, closeWith: 'newer_version' })
    await vi.waitFor(() => expect(log.getSnapshot().tab).toBe('out_of_date'))
    expect(under(renderTimerPage(store, log))).toEqual(['timer-notice'])
  })

  it('the shell goes quiet on Today while the clock runs, and on no other page (Q1)', async () => {
    const { store, log } = await page({ sessions: TODAYS })
    const quiet = (path: string): string | undefined => renderShell(path, store, log).match(/<div class="app" data-quiet="(true|false)">/)?.[1]
    expect(quiet('/')).toBe('false')
    store.act('start')
    expect(quiet('/')).toBe('true')
    for (const path of ['/history', `/tag/${AZ_104.id}`, '/settings', '/tags', '/no-such-page']) {
      expect(quiet(path)).toBe('false')
    }
    store.act('pause')
    expect(quiet('/')).toBe('false')
  })
})

// Handoff 4.2 (C3 to C5): what the card says in every state, from the real store on a clock the test moves.
describe('the card, in every timer state', () => {
  /** What the card shows: its name's place, the line under it, the time, the dots with their words, and the buttons. */
  function card(store: TimerStore) {
    const html = renderTimerPage(store)
    return {
      tone: html.match(/<section class="timer" data-mode="([a-z_]+)"/)?.[1],
      name: html.match(/<p class="card-break">([^<]*)<\/p>/)?.[1] ?? html.match(/<input class="card-name"[^>]*value="([^"]*)"/)?.[1],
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
    const ready = { tone: 'focus', name: 'Reply to emails', under: 'Add a tag', time: '25:00', dots: 'current todo todo todo | Session 1 of 4', buttons: ['Start focus'] }
    expect(card(store)).toEqual(ready)
    store.act('start')
    clock.now += 60 * 1000
    store.tick()
    expect(card(store)).toEqual({ ...ready, time: '24:00', buttons: ['Stop', 'Pause'] })
    store.act('pause')
    expect(card(store)).toEqual({ ...ready, time: '24:00', buttons: ['Stop', 'Resume'] })
    store.stopWithUndo()
    expect(card(store)).toEqual(ready)
    expect(store.undoStop()).toBe(true)
    expect(card(store)).toEqual({ ...ready, time: '24:00', buttons: ['Stop', 'Resume'] })
  })

  it('a short break: on offer, running and paused, with the session just done checked and no current one (D-67)', () => {
    const timer = storeWithClock()
    const { store, clock } = timer
    run(timer)
    const offered = { tone: 'short_break', name: 'Short break', under: 'Up next: session 2', time: '05:00', dots: 'done todo todo todo | 1 of 4 done', buttons: ['Skip break', 'Start break'] }
    expect(card(store)).toEqual(offered)
    store.act('start')
    clock.now += 60 * 1000
    store.tick()
    expect(card(store)).toEqual({ ...offered, time: '04:00', buttons: ['Skip break', 'Pause'] })
    store.act('pause')
    expect(card(store)).toEqual({ ...offered, time: '04:00', buttons: ['Skip break', 'Resume'] })
    store.act('skip')
    expect(card(store)).toEqual({ tone: 'focus', name: '', under: 'Add a tag', time: '25:00', dots: 'done current todo todo | Session 2 of 4', buttons: ['Start focus'] })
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
      buttons: ['Skip break', 'Start break'],
    })
    run(timer)
    expect(card(store)).toEqual({
      tone: 'focus',
      name: 'Write landing page copy',
      under: 'Add a tag',
      time: '25:00',
      dots: 'current todo todo todo | Session 1 of 4',
      buttons: ['Start focus'],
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

  it('the main button is the one the shell finds after Undo, and there is only one', () => {
    const { store } = storeWithClock()
    expect(renderTimerPage(store).match(/data-timer-primary/g)).toHaveLength(1)
    store.act('start')
    expect(renderTimerPage(store)).toMatch(/data-timer-primary="">Pause</)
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
    expect(links).toEqual(['/', '/history', tagPath, `/tag/${WRITING.id}`, '/tags', '/settings'])
    expect(linkTo(sidebar, '/history')).toContain('aria-current="page"')
    expect(sidebar.match(/aria-current/g)).toHaveLength(1)
    // The times: for the eye, and in words after the name for screen readers.
    expect(sidebar).toContain('<span class="sidebar-name">Today</span><span class="sidebar-time tabular-nums"><span aria-hidden="true">1h 55m</span><span class="visually-hidden">, 1 hour 55 minutes</span></span></a>')
    expect(sidebar).toContain('<span class="sidebar-name">AZ-104 study</span><span class="sidebar-time tabular-nums"><span aria-hidden="true">1h 15m</span><span class="visually-hidden">, 1 hour 15 minutes</span></span></a>')
    expect(sidebar).toContain('<span class="sidebar-name">Writing</span></a>')
    expect(linkTo(sidebar, '/settings')).toContain('aria-label="Settings"')
    expect(sidebar).toContain('<span class="tooltip tooltip-end" aria-hidden="true">Settings</span>')
    // Gone from it: the old status line and the theme button.
    expect(sidebar).not.toMatch(/<button|On this device|theme/)
  })

  it('while a session runs, the clock is beside Today and beside the button on another page, and in neither on Today', async () => {
    const { store, clock, log } = await tabWithTags()
    store.act('start')
    clock.now += 47_000
    store.tick()

    const history = renderShell('/history', store, log)
    expect(sidebarOf(history)).toContain('<span class="sidebar-name">Today</span><span class="sidebar-time tabular-nums"><span aria-hidden="true">24:13</span>')
    expect(topBarOf(history)).toMatch(/<a class="top-clock tabular-nums has-tooltip" data-tone="focus" aria-label="24:13, Go to Today" href="\/"[^>]*>24:13</)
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
    [tagPath, 'AZ-104 study', 'quiet-icon'],
    ['/settings', 'Settings', 'quiet-icon'],
    ['/tags', 'Tags', null],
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

  it('a tag’s page has that tag’s numbers, as the filter gives them on History, and no filter', async () => {
    const { store, log } = await tabWithTags()
    const page = pageOf(renderShell(tagPath, store, log))
    expect(page).toContain('<p class="stats-total-value"><span aria-hidden="true">1h 15m</span>')
    expect(page).not.toContain('1h 55m')
    expect(page).not.toContain('stats-filter')
    expect(pageOf(renderShell('/history', store, log))).toContain('stats-filter')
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

  it('a tag’s page in an out-of-date tab: the name last read above the notice, and no numbers', async () => {
    const { store, log } = await tabWithTags({ closeWith: 'newer_version' })
    const page = pageOf(renderShell(tagPath, store, log))
    expect(page).toContain('>AZ-104 study</h1>')
    expect(page).toContain('class="page-notice"')
    expect(page).not.toContain('stats-totals')
    // Never read here: "Tag".
    const never = await tabWithTags({ failOpen: true })
    expect(pageOf(renderShell(tagPath, never.store, never.log))).toContain('>Tag</h1>')
  })

  it('the theme button works on the Settings page while settings can’t be read (K1)', async () => {
    const { store, log } = await tabWithTags({ failOpen: true })
    const page = pageOf(renderShell('/settings', store, log))
    expect(page).toMatch(
      /<h2 id="settings-appearance-heading" class="settings-heading">Appearance<\/h2><ul class="settings-list"><li class="settings-row"><div class="settings-text"><span class="settings-label">Theme<\/span><\/div><button type="button" class="icon-button has-tooltip" aria-label="Switch to dark theme">/,
    )
  })

  it('no page says Logbook, whatever state the app is in', async () => {
    const states = [
      await tabWithTags(),
      await tabWithTags({ failOpen: true }),
      await tabWithTags({ closeWith: 'newer_version' }),
      await tabWithTags({ closeWith: 'closed_by_browser' }),
    ]
    for (const { store, log } of states) {
      for (const path of ['/', '/history', tagPath, '/settings', '/tags', '/no-such-page']) {
        const html = renderShell(path, store, log, { buttonShown: true, open: true })
        expect(html).toContain('Wellspent')
        expect(html).not.toMatch(/logbook/i)
      }
    }
  })
})

describe('the pop-out (spec 6.5; D-117, D-119)', () => {
  /** The pages with an address of their own; a tag's page needs the tags read. */
  const PAGES = ['/', '/history', '/settings', '/tags', '/no-such-page']

  it('every page shows the pop-out button at the top right, named and with the tooltip "Pop out", outside the timer controls', () => {
    for (const path of PAGES) {
      const html = renderShell(path, storeWithClock().store, undefined, { buttonShown: true, open: false })
      const button = openingTag(html, 'button', 'aria-label="Pop out"')
      expect(button).toBe('<button type="button" class="top-button has-tooltip" aria-label="Pop out" data-open="false">')
      // Not one of the timer's controls (D-77): pressing it leaves focus where it was.
      expect(button).not.toContain('data-timer-control')
      // The last thing in the row at the top, before the page.
      expect(html).toMatch(/aria-label="Pop out"[^>]*><svg[^>]*aria-hidden="true"[^]*?<\/svg><span class="tooltip tooltip-end tooltip-below" aria-hidden="true">Pop out<\/span><\/button><\/div><main/)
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
      expect(html).toMatch(/<div class="top-bar"><div class="top-menu">.*?<\/div><\/div><main/)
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

  it('the switcher: a native select named "Preset", the chip labels in the chips’ order, the selected preset as its value; then the Chime toggle', () => {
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

  it('greyed during a run: aria-disabled, never disabled, the chips’ reason as its tooltip and description (D-90, D-121)', () => {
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
