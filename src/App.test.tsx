import { renderToString } from 'react-dom/server'
import { StaticRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import App from './App.tsx'
import { Sidebar } from './components/Sidebar.tsx'
import { TimerPage } from './pages/TimerPage.tsx'
import type { ClosedReason, LogbookStorage } from './storage/db.ts'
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
 * `failOpen`, the database can't be opened at all; with `closeWith`, the
 * connection then closes under the app for that reason.
 */
async function startedLog(
  store: TimerStore,
  { todaySeconds = 0, failSaves = false, failOpen = false, closeWith = undefined as ClosedReason | undefined } = {},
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
  let closeUnderTheApp: (reason: ClosedReason) => void = () => undefined
  const log = createSessionLog({
    timer: store,
    open: async (onClosed) => {
      if (failOpen) {
        throw new DOMException('IndexedDB is not available.', 'InvalidStateError')
      }
      closeUnderTheApp = onClosed
      return storage
    },
    storageManager: undefined,
    now: () => 0,
  })
  log.start()
  await log.settled()
  if (closeWith !== undefined) {
    closeUnderTheApp(closeWith)
  }
  return log
}

/** Server-renders the sidebar on the given session log. */
function renderSidebar(log: SessionLog): string {
  return renderToString(
    <StaticRouter location="/">
      <SessionLogContext value={log}>
        <Sidebar />
      </SessionLogContext>
    </StaticRouter>,
  )
}

/** The storage status line in the sidebar. */
function deviceStatusLine(html: string): string | undefined {
  return html.match(/<p class="device-status has-tooltip">.*?<\/p>/)?.[0]
}

/** Text as React's server renderer escapes it. */
const escaped = (text: string): string => text.replaceAll("'", '&#x27;')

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

  it('shows no Today total until the saved sessions are read, and the sidebar says "On this device" with the laptop', () => {
    const html = renderAt('/')

    expect(html).not.toContain('timer-today')
    const status = deviceStatusLine(html)
    expect(status).toMatch(/<span class="sidebar-label">On this device<\/span>/)
    expect(status).toContain('<rect x="4" y="5" width="16" height="11" rx="1.5"></rect>')
    expect(status).not.toContain('<mask')
    expect(html).not.toContain('Not saving')
  })

  it("shows Today's total on the right of the footer, the value in its own element for the accent color (D-82)", async () => {
    const { store } = storeWithClock()
    const html = renderTimerPage(store, await startedLog(store, { todaySeconds: 75 * 60 }))
    const footer = html.match(/<footer class="timer-footer">.*?<\/footer>/)?.[0]

    // After the shortcuts, so it sits on the right. "1h 15m" is for the eye; screen readers get it in words.
    expect(footer).toMatch(
      /<\/ul><p class="timer-today">Today <strong class="timer-today-value"><span aria-hidden="true">1h 15m<\/span><span class="visually-hidden">1 hour 15 minutes<\/span><\/strong><\/p><\/footer>$/,
    )
    expect(html).not.toContain(escaped(STORAGE_WORDS.saveFailed))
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
      `<footer class="timer-footer"><p class="timer-save-message" aria-hidden="true">${escaped(STORAGE_WORDS.saveFailed)}</p>`,
    )
    expect(html).toContain(`<p class="visually-hidden" role="status">${escaped(STORAGE_WORDS.saveFailed)}</p>`)
  })

  it('says "Not saving" with the struck-through laptop, and hides Today, when the database cannot be opened (D-82, D-85)', async () => {
    const { store } = storeWithClock()
    const log = await startedLog(store, { todaySeconds: 75 * 60, failOpen: true })

    const status = deviceStatusLine(renderSidebar(log))
    expect(status).toMatch(/<span class="sidebar-label">Not saving<\/span>/)
    // Its own icon, so the icon rail shows the state without the label or tooltip.
    expect(status).toMatch(/<svg [^>]*aria-hidden="true"><mask id="[^"]+">.*<\/mask><g mask="url\(#[^)]+\)">.*<\/g><path d="M3 3l18 18"><\/path><\/svg>/)
    expect(status).toContain(
      `<span class="tooltip">${escaped("This browser's storage can't be opened, so sessions aren't saved. The timer still works.")}</span>`,
    )
    expect(renderTimerPage(store, log)).not.toContain('timer-today')
  })

  it.each([
    ['newer_version', 'Logbook was updated in another tab. Reload this tab to keep saving sessions.'],
    ['closed_by_browser', "This browser closed Logbook's storage. Reload this tab to keep saving sessions."],
  ] as const)(
    'after the connection closes (%s): "Not saving" with its reason, Today hidden, and a session ending afterwards is reported not saved (D-85)',
    async (reason, tooltip) => {
      const { store, clock } = storeWithClock()
      const log = await startedLog(store, { todaySeconds: 75 * 60, closeWith: reason })

      const status = deviceStatusLine(renderSidebar(log))
      expect(status).toMatch(/<span class="sidebar-label">Not saving<\/span>/)
      expect(status).toContain('<mask')
      expect(status).toContain(`<span class="tooltip">${escaped(tooltip)}</span>`)
      expect(renderTimerPage(store, log)).not.toContain('timer-today')
      expect(renderTimerPage(store, log)).not.toContain('timer-save-message')

      store.act('start')
      clock.now += 25 * 60 * 1000
      store.tick()
      await log.settled()

      const html = renderTimerPage(store, log)
      expect(html).toContain(`<p class="timer-save-message" aria-hidden="true">${escaped(STORAGE_WORDS.stoppedSaving)}</p>`)
      expect(html).toContain(`<p class="visually-hidden" role="status">${escaped(STORAGE_WORDS.stoppedSaving)}</p>`)
      expect(html).not.toContain('Trying again')
      expect(html).not.toContain('timer-today')
    },
  )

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
