import { renderToString } from 'react-dom/server'
import { StaticRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import App from './App.tsx'
import { TimerPage } from './pages/TimerPage.tsx'
import { POMODORO } from './timer/defaults.ts'
import { createTimerStore } from './timer/timerStore.ts'
import { TimerStoreContext } from './timer/useTimer.ts'

/** Server-renders the app at a URL. StaticRouter is the router made for server rendering. */
function renderAt(location: string): string {
  return renderToString(
    <StaticRouter location={location}>
      <App />
    </StaticRouter>,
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

  it('renders the timer page with a break on offer and what comes next under the time', () => {
    // The real store on a clock the test moves: one 25-minute focus session, run to the end.
    let now = Date.parse('2026-12-08T14:00:00Z')
    const store = createTimerStore(POMODORO, () => ({
      now,
      timeZone: 'America/Toronto',
      newSessionId: () => 'session-id',
    }))
    store.act('start')
    now += 25 * 60 * 1000
    store.tick()

    const html = renderToString(
      <TimerStoreContext value={store}>
        <TimerPage />
      </TimerStoreContext>,
    )

    expect(html).toMatch(/>Short break · 1 of 4 sessions done</)
    expect(html).toMatch(/>05:00</)
    expect(html).toMatch(/>Up next: Focus · Session 2 · 25:00</)
    expect(html).toMatch(/data-current="true"><svg[^]*?<\/svg>Start break</)
    expect(html).toMatch(/data-current="false" aria-hidden="true"><svg[^]*?<\/svg>Stop</)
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
