import { renderToString } from 'react-dom/server'
import { StaticRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import App from './App.tsx'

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
