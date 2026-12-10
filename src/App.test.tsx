import { renderToString } from 'react-dom/server'
import { StaticRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import App from './App.tsx'
import { Sidebar } from './components/Sidebar.tsx'
import { TimerPage } from './pages/TimerPage.tsx'
import type { LogbookStorage } from './storage/db.ts'
import { createSessionLog, type SessionLog, STORAGE_WORDS } from './storage/sessionLog.ts'
import { SessionLogContext } from './storage/useSessionLog.ts'
import { POMODORO } from './timer/defaults.ts'
import { createTimerStore, type TimerStore } from './timer/timerStore.ts'
import { TimerStoreContext } from './timer/useTimer.ts'

/** Server-renders the app at a URL. StaticRouter is the router made for server rendering. */
function renderAt(location: string): string {
  return renderToString(
    <StaticRouter location={location}>
      <App />
    </StaticRouter>,
  )
}

/** A timer store on a clock the test moves, in Toronto. */
function storeWithClock() {
  const clock = { now: Date.parse('2026-12-08T14:00:00Z') }
  const store = createTimerStore(POMODORO, () => ({
    now: clock.now,
    timeZone: 'America/Toronto',
    newSessionId: () => 'session-id',
  }))
  return { store, clock }
}

/**
 * A started session log on a stand-in database that holds `todaySeconds` of
 * sessions for any day asked, and whose saves fail if `failSaves`; with
 * `failOpen`, the database can't be opened at all.
 */
async function startedLog(
  store: TimerStore,
  { todaySeconds = 0, failSaves = false, failOpen = false } = {},
): Promise<SessionLog> {
  const storage: LogbookStorage = {
    saveSession: async () => {
      if (failSaves) {
        throw new DOMException('The disk is full.', 'QuotaExceededError')
      }
    },
    sessionsOn: async (localDate) => [
      {
        id: 'saved',
        tagId: null,
        startedAt: '2026-12-08T13:00:00.000Z',
        endedAt: new Date(Date.parse('2026-12-08T13:00:00Z') + todaySeconds * 1000).toISOString(),
        localDate,
        timeZone: 'America/Toronto',
        utcOffsetMinutes: -300,
        plannedMinutes: 180,
        focusedSeconds: todaySeconds,
        stretches: [],
        outcome: 'completed',
      },
    ],
    persistRequestedAt: async () => null,
    setPersistRequestedAt: async () => undefined,
    close: () => undefined,
  }
  const log = createSessionLog({
    timer: store,
    open: async () => {
      if (failOpen) {
        throw new DOMException('IndexedDB is not available.', 'InvalidStateError')
      }
      return storage
    },
    storageManager: undefined,
    now: () => 0,
  })
  log.start()
  await log.settled()
  return log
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

/** The opening <a> tag of the link to a path. */
function linkTo(html: string, path: string): string | undefined {
  return html.match(/<a\b[^>]*>/g)?.find((tag) => tag.includes(`href="${path}"`))
}

describe('App', () => {
  it('renders the shell with the Logbook wordmark and the timer page on a fresh focus timer', () => {
    const html = renderAt('/')

    expect(html).toContain('Logbook')
    // The mode label and the time, each as an element's whole text.
    expect(html).toMatch(/>Focus · Session 1 of 4</)
    expect(html).toMatch(/>25:00</)
    // Each button holds all its faces for a fixed width, each with its icon; only the current one is visible.
    expect(html).toMatch(/data-current="true"><svg[^]*?<\/svg>Start focus</)
    expect(html).toMatch(/data-current="false" aria-hidden="true"><svg[^]*?<\/svg>Start break</)
    expect(html).toMatch(/data-current="true"><svg[^]*?<\/svg>Stop</)
    expect(html).toMatch(/data-current="false" aria-hidden="true"><svg[^]*?<\/svg>Skip break</)
    // During focus the line under the time is empty: the tag picker goes there (slice 9).
    expect(html).not.toContain('Up next')
  })

  it('makes the time a button that opens the edit popover before the timer starts (D-29, D-78)', () => {
    const html = renderAt('/')

    // Named "Focus length 25:00", described by the "Click to edit" tooltip; it opens a dialog, closed for now.
    expect(html).toMatch(
      /<button type="button" class="timer-time timer-time-button[^"]*" aria-describedby="timer-time-tooltip" aria-haspopup="dialog" aria-expanded="false" data-timer-control="">/,
    )
    expect(html).toMatch(/<span class="visually-hidden">Focus length <\/span>25:00/)
    expect(html).toMatch(/<span id="timer-time-tooltip" class="tooltip" aria-hidden="true">Click to edit<\/span>/)
    // The popover is in the page only while it is open.
    expect(html).not.toContain('role="dialog"')
  })

  it('lists the shortcuts built so far in the footer: Space, E and S (D-75)', () => {
    const html = renderAt('/')
    const shortcuts = html.match(/<ul class="timer-shortcuts" aria-label="Keyboard shortcuts">.*?<\/ul>/)?.[0]

    expect(shortcuts).toBeDefined()
    expect(shortcuts?.match(/<kbd>[^<]*<\/kbd>/g)).toEqual(['<kbd>Space</kbd>', '<kbd>E</kbd>', '<kbd>S</kbd>'])
    expect(shortcuts).toContain('Start / pause')
    expect(shortcuts).toContain('Edit time')
    expect(shortcuts).toContain('Stop')
    // No shortcuts footer on other pages.
    expect(renderAt('/stats')).not.toContain('Keyboard shortcuts')
  })

  it('shows a running time as a timer, not a button', () => {
    const { store, clock } = storeWithClock()
    store.act('start')
    clock.now += 61 * 1000
    store.tick()

    const html = renderTimerPage(store)

    expect(html).toMatch(/<p class="timer-time tabular-nums" role="timer">23:59<\/p>/)
    expect(html).not.toContain('timer-time-button')
    expect(html).not.toContain('Click to edit')
  })

  it('renders the timer page with a break on offer and what comes next under the time', () => {
    // The real store on a clock the test moves: one 25-minute focus session, run to the end.
    const { store, clock } = storeWithClock()
    store.act('start')
    clock.now += 25 * 60 * 1000
    store.tick()

    const html = renderTimerPage(store)

    expect(html).toMatch(/>Short break · 1 of 4 sessions done</)
    expect(html).toMatch(/>05:00</)
    expect(html).toMatch(/>Up next: Focus · Session 2 · 25:00</)
    expect(html).toMatch(/data-current="true"><svg[^]*?<\/svg>Start break</)
    expect(html).toMatch(/data-current="false" aria-hidden="true"><svg[^]*?<\/svg>Stop</)
  })

  it('shows no Today total until the saved sessions are read, and the sidebar says "On this device"', () => {
    const html = renderAt('/')

    expect(html).not.toContain('timer-today')
    expect(html).toMatch(/<span class="sidebar-label">On this device<\/span>/)
    expect(html).not.toContain('Not saving')
  })

  it("shows Today's total on the right of the footer, the value in its own element for the accent color (D-82)", async () => {
    const { store } = storeWithClock()
    const html = renderTimerPage(store, await startedLog(store, { todaySeconds: 75 * 60 }))
    const footer = html.match(/<footer class="timer-footer">.*?<\/footer>/)?.[0]

    // After the shortcuts, so it sits on the right.
    expect(footer).toMatch(/<\/ul><p class="timer-today">Today <strong class="timer-today-value">1h 15m<\/strong><\/p><\/footer>$/)
    expect(html).not.toContain(STORAGE_WORDS.saveFailed)
  })

  it('says in words, near the footer, that a session could not be saved (D-85)', async () => {
    const { store, clock } = storeWithClock()
    const log = await startedLog(store, { failSaves: true })
    store.act('start')
    clock.now += 25 * 60 * 1000
    store.tick()
    await log.settled()

    const html = renderTimerPage(store, log)

    expect(html).toContain(
      `<footer class="timer-footer"><p class="timer-save-message" aria-hidden="true">${STORAGE_WORDS.saveFailed.replace("'", '&#x27;')}</p>`,
    )
    expect(html).toContain(`<p class="visually-hidden" role="status">${STORAGE_WORDS.saveFailed.replace("'", '&#x27;')}</p>`)
  })

  it('says "Not saving on this device" in the sidebar when the database cannot be opened (D-85)', async () => {
    const { store } = storeWithClock()
    const log = await startedLog(store, { failOpen: true })

    const html = renderToString(
      <StaticRouter location="/">
        <SessionLogContext value={log}>
          <Sidebar />
        </SessionLogContext>
      </StaticRouter>,
    )

    expect(html).toMatch(/<span class="sidebar-label">Not saving on this device<\/span>/)
    expect(html).toContain("This browser&#x27;s storage can&#x27;t be opened, so sessions aren&#x27;t saved.")
  })

  it('marks only the current page in the sidebar', () => {
    const html = renderAt('/stats')

    expect(html).toContain('Stats arrive in phase 2.')
    expect(linkTo(html, '/stats')).toContain('aria-current="page"')
    expect(linkTo(html, '/')).not.toContain('aria-current')
  })

  it('shows "Page not found" with a link back to the timer for unknown paths', () => {
    const html = renderAt('/no-such-page')

    expect(html).toContain('Page not found')
    expect(html).toContain('Back to the timer')
  })
})
