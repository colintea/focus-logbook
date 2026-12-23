import type { ReactNode } from 'react'
import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ALL_TAGS, type TagFilter } from '../stats/filter.ts'
import { filterPickerStep, filterPickerView } from '../stats/filterPicker.ts'
import { STATS_WORDS, type StatsPageView, statsPageView } from '../stats/statsPage.ts'
import { minutes, sessionOn } from '../testing/sessions.ts'
import { AZ_104, WRITING } from '../testing/tags.ts'
import type { SessionRecord } from '../timer/session.ts'
import type { Tag } from '../timer/tags.ts'
import { heatMapView } from '../stats/heatMapView.ts'
import { StatsHeatMap } from './StatsHeatMap.tsx'
import { CHART_BAR_MAX_PX, FilterControl, StatsChart, StatsPageContent, StatsStreaks, StatsTotals } from './StatsPage.tsx'

// The Stats page's parts as they render (D-128, D-130, D-131, D-134). These
// tests run in Node without a DOM (D-69): what the page shows and what a
// screen reader gets from the markup. The page as a whole, its focus moves,
// the chart's box as a Tab stop and the accessibility tree are checked in a
// headless browser.

/** Saturday, December 19, 2026, as in the mockup. */
const TODAY = '2026-12-19'
const TAGS: readonly Tag[] = [AZ_104, WRITING]

/** Sessions on the last days: Sunday 1h 35m … Today 25m, and Friday's streak day. */
const WEEK: readonly SessionRecord[] = [
  sessionOn('2026-12-13', { focusedSeconds: minutes(95) }),
  sessionOn('2026-12-14', { focusedSeconds: minutes(50) }),
  sessionOn('2026-12-16', { focusedSeconds: minutes(25), outcome: 'stopped_early' }),
  sessionOn('2026-12-17', { focusedSeconds: minutes(75) }),
  sessionOn('2026-12-18', { focusedSeconds: minutes(30), tagId: AZ_104.id }),
  sessionOn('2026-12-19', { focusedSeconds: minutes(25) }),
]

function shownView(sessions: readonly SessionRecord[] = WEEK, filter: TagFilter = ALL_TAGS) {
  const view = statsPageView({ sessions, today: TODAY, filter, tags: TAGS, lastReadTags: TAGS })
  if (view.state === 'unreadable') {
    throw new Error('Expected the sessions to be readable.')
  }
  return view
}

const VOID = new Set(['input', 'br', 'img', 'meta', 'link', 'hr'])

/**
 * The text a screen reader reads from server-rendered markup, in order: every
 * text node outside an aria-hidden="true" subtree, joined with " | " between
 * elements' text runs. Enough for React's well-formed output.
 */
function readable(html: string): string[] {
  const out: string[] = []
  const stack: boolean[] = []
  const hidden = (): boolean => stack.some(Boolean)
  for (const token of html.match(/<[^>]+>|[^<]+/g) ?? []) {
    if (token.startsWith('</')) {
      stack.pop()
    } else if (token.startsWith('<!--')) {
      continue
    } else if (token.startsWith('<')) {
      const name = /^<([a-zA-Z0-9-]+)/.exec(token)?.[1] ?? ''
      const selfClosing = token.endsWith('/>') || VOID.has(name)
      if (!selfClosing) {
        stack.push(token.includes('aria-hidden="true"'))
      }
    } else if (!hidden()) {
      const text = token.replaceAll('&#x27;', "'").replaceAll('&amp;', '&').replaceAll('&quot;', '"').trim()
      if (text !== '') {
        out.push(text)
      }
    }
  }
  return out
}

/** The visible text: every text node, hidden from screen readers or not. */
function visible(html: string): string[] {
  return (html.match(/>([^<]+)</g) ?? []).map((match) => match.slice(1, -1).replaceAll('&#x27;', "'").trim()).filter((text) => text !== '')
}

describe('the totals row (spec 5, D-134 note)', () => {
  const view = shownView()
  const html = renderToString(<StatsTotals totals={view.totals} />)

  it('is a section named "Focus totals"', () => {
    expect(html).toMatch(/^<section class="stats-totals" aria-label="Focus totals">/)
  })

  it('reads each total as its label and the spoken form, "Today, 1 hour 15 minutes"; the visible value is hidden from screen readers', () => {
    expect(readable(html)).toEqual([
      'Today',
      '25 minutes',
      'This week',
      '5 hours',
      'This month',
      '5 hours',
      'This year',
      '5 hours',
      'All time',
      '5 hours',
    ])
    for (const total of view.totals) {
      expect(html).toContain(`<span aria-hidden="true">${total.text}</span><span class="visually-hidden">${total.spoken}</span>`)
    }
    expect(visible(html)).toContain('5h')
  })
})

describe('Last 7 days (D-128, D-134)', () => {
  const view = shownView()
  const html = renderToString(<StatsChart chart={view.chart} />)

  /** Each list item's markup, in order. */
  const items = (markup: string): string[] => markup.match(/<li [^>]*>.*?<\/li>/g) ?? []

  it('is a list named by its heading, "Last 7 days", of seven items in order, today last, each read as "Sunday, 1 hour 35 minutes" … "Today, 25 minutes"', () => {
    expect(html).toContain('<h2 id="stats-last-seven-days" class="stats-section-title">Last 7 days</h2>')
    expect(html).toContain('<ol class="stats-chart" aria-labelledby="stats-last-seven-days">')
    const days = items(html)
    expect(days).toHaveLength(7)
    expect(days.map((day) => readable(day).join(' | '))).toEqual([
      'Sunday, 1 hour 35 minutes',
      'Monday, 50 minutes',
      'Tuesday, 0 minutes',
      'Wednesday, 25 minutes',
      'Thursday, 1 hour 15 minutes',
      'Friday, 30 minutes',
      'Today, 25 minutes',
    ])
    expect(days.map((day) => /data-today="(\w+)"/.exec(day)?.[1])).toEqual(['false', 'false', 'false', 'false', 'false', 'false', 'true'])
  })

  it('reads the week’s total once, in its spoken form; the visible parts are hidden', () => {
    expect(readable(html)).toEqual([
      'Last 7 days',
      '5 hours total',
      'Sunday, 1 hour 35 minutes',
      'Monday, 50 minutes',
      'Tuesday, 0 minutes',
      'Wednesday, 25 minutes',
      'Thursday, 1 hour 15 minutes',
      'Friday, 30 minutes',
      'Today, 25 minutes',
    ])
    expect(visible(html)).toEqual(expect.arrayContaining(['5h total', '1h 35m', 'Sun', 'Today']))
  })

  it('draws each bar the day’s ratio of 118 px tall, and no bar for a day with no focus', () => {
    const heights = items(html).map((day) => /<span class="stats-chart-bar" style="height:([\d.]+)px"/.exec(day)?.[1] ?? null)
    const expected = view.chart.days.map((day) => (day.ratio === 0 ? null : String(day.ratio * CHART_BAR_MAX_PX)))
    expect(heights).toEqual(expected)
    expect(heights[0]).toBe('118') // Sunday, the busiest day.
    expect(heights[2]).toBeNull() // Tuesday: no focus, no bar.
    expect(Number(heights[1])).toBeCloseTo((50 / 95) * 118, 5)
  })

  it('at full width (as first drawn, before the box is measured) the chart’s box is no Tab stop and has no name', () => {
    const box = /<div class="stats-chart-box"[^>]*>/.exec(html)?.[0]
    expect(box).toBe('<div class="stats-chart-box">')
  })
})

describe('the streak list (D-131, D-134 note)', () => {
  function render(sessions: readonly SessionRecord[]): string {
    const view = shownView(sessions)
    return renderToString(<StatsStreaks streak={view.streak} longestStreak={view.longestStreak} completionRate={view.completionRate} countedSessions={view.countedSessions} />)
  }
  const atRisk = WEEK.filter((session) => session.localDate !== TODAY)

  it('is a section named "Streaks and completion"', () => {
    expect(render(WEEK)).toMatch(/^<section class="stats-streaks" aria-label="Streaks and completion">/)
  })

  it('reads the current streak once, as its one sentence; nothing visible in its row is read', () => {
    const row = /<section[^>]*>(<div class="stats-streak-row">.*?<\/span><\/span><\/div>)/.exec(render(atRisk))?.[1] ?? ''
    expect(readable(row)).toEqual(['Current streak, 3 days, at risk. Focus today to keep it going.'])
    expect(visible(row)).toEqual(['Current streak, 3 days, at risk. Focus today to keep it going.', 'Current streak', '3 days', 'Focus today to keep it going.'])
  })

  it('shows "Focus today to keep it going." only while the streak is at risk, never on its own to screen readers', () => {
    const risky = render(atRisk)
    expect(risky).toContain('<span class="stats-at-risk">Focus today to keep it going.</span>')
    expect(readable(risky).filter((text) => text.includes(STATS_WORDS.keepItGoing))).toEqual(['Current streak, 3 days, at risk. Focus today to keep it going.'])

    const going = render(WEEK)
    expect(going).not.toContain('stats-at-risk')
    expect(going).not.toContain(STATS_WORDS.keepItGoing)
    expect(readable(going)[0]).toBe('Current streak, 4 days')

    const none = render([sessionOn('2026-12-01')])
    expect(none).not.toContain(STATS_WORDS.keepItGoing)
    expect(readable(none)[0]).toBe('Current streak, 0 days')
  })

  it('colors the number by its state: the accent while going or at risk, primary text at 0 (CSS on data-state)', () => {
    expect(render(WEEK)).toContain('<span class="stats-streak-current" data-state="going">4 days</span>')
    expect(render(atRisk)).toContain('<span class="stats-streak-current" data-state="at_risk">3 days</span>')
    expect(render([sessionOn('2026-12-01')])).toContain('<span class="stats-streak-current" data-state="none">0 days</span>')
  })

  it('reads the other three rows as their label and the value’s spoken form', () => {
    expect(readable(render(WEEK)).slice(1)).toEqual(['Longest streak', '4 days', 'Completion rate', '83%', 'Counted sessions', '6'])
    expect(readable(render([])).slice(1)).toEqual(['Longest streak', '0 days', 'Completion rate', 'no sessions yet', 'Counted sessions', '0'])
    expect(visible(render([]))).toContain('—')
  })
})

describe('the tag filter’s pill (D-108, D-130)', () => {
  const pillOf = (html: string): string => /<button[^>]*class="tag-pill stats-filter-pill"[^>]*>.*?<\/button>/.exec(html)?.[0] ?? ''
  function render(filter: TagFilter, open = false): string {
    const view = shownView(WEEK, filter)
    const picker = open ? filterPickerStep(null, { type: 'open' }, view.filter).picker : null
    return renderToString(
      <FilterControl
        filter={view.filter}
        picker={picker === null ? null : filterPickerView(picker, view.filter)}
        pill={null}
        panel={{ current: null }}
        field={null}
        onOpen={() => undefined}
        onEvent={() => undefined}
      />,
    )
  }

  it('has an accessible name that contains its visible words, and says it opens a dialog', () => {
    for (const [filter, words] of [
      [ALL_TAGS, 'All tags'],
      [{ kind: 'tag', tagId: AZ_104.id }, 'AZ-104 study'],
      [{ kind: 'none' }, 'No tag'],
    ] as const) {
      const pill = pillOf(render(filter))
      const name = /aria-label="([^"]*)"/.exec(pill)?.[1] ?? ''
      expect(name).toBe(`Filter by tag: ${words}`)
      expect(visible(pill)).toEqual([words])
      expect(name).toContain(visible(pill)[0])
      expect(pill).toContain('aria-haspopup="dialog"')
      expect(pill).toContain('aria-expanded="false"')
    }
  })

  it('is quiet for All tags and filled for a choice, with a chevron, and is no timer control', () => {
    expect(pillOf(render(ALL_TAGS))).toContain('data-chosen="false"')
    expect(pillOf(render({ kind: 'none' }))).toContain('data-chosen="true"')
    expect(pillOf(render(ALL_TAGS))).toContain('class="tag-pill-chevron"')
    expect(render(ALL_TAGS, true)).not.toContain('data-timer-control')
  })

  it('opens its own picker, named "Filter by tag", with its own ids and no Create row', () => {
    const html = render({ kind: 'tag', tagId: AZ_104.id }, true)
    expect(pillOf(html)).toContain('aria-expanded="true"')
    expect(pillOf(html)).toContain('aria-controls="stats-filter-picker"')
    expect(html).toContain('<div id="stats-filter-picker" class="tag-picker stats-filter-picker" popover="manual" role="dialog" aria-modal="true" aria-label="Filter by tag" tabindex="-1">')
    expect(html).toContain('aria-label="Find a tag"')
    expect(html).toContain('aria-controls="stats-filter-list"')
    expect(html).toContain(`id="stats-filter-option-${AZ_104.id}"`)
    expect(html).toContain('aria-label="AZ-104 study, current"')
    expect(html).not.toContain('data-kind="create"')
    expect(html).not.toContain('tag-picker-option-')
  })
})

describe('the page in each state (D-128, D-134)', () => {
  const FILTER = <span className="the-filter">filter</span>
  const HEAT_MAP = <span className="the-heat-map">heat map</span>
  function render(loading: boolean, view: StatsPageView, spoken = '', trouble: ReactNode = null): string {
    return renderToString(
      <StatsPageContent loading={loading} view={view} trouble={trouble} hasTrouble={trouble !== null} filter={FILTER} heatMap={HEAT_MAP} spoken={spoken} />,
    )
  }
  const unreadable = statsPageView({ sessions: null, today: TODAY, filter: ALL_TAGS, tags: TAGS, lastReadTags: TAGS })

  it('loading: only the title; the status region is there, empty', () => {
    const html = render(true, unreadable)
    expect(visible(html)).toEqual(['History'])
    expect(html).not.toContain('the-filter')
    expect(html).not.toContain('the-heat-map')
    expect(html).not.toContain('page-notice')
    // The line about trouble is read out by the shell (R4: S3), so the page has only its own.
    expect(html.match(/<p class="visually-hidden" role="status"><\/p>/g)).toHaveLength(1)
  })

  it('loading never says that the sessions can’t be read, even with a view that says so: the page is the same as with any other view', () => {
    expect(render(true, unreadable)).toBe(render(true, shownView()))
  })

  it("can't read: only the title and the line, right under it; no filter, no numbers, no box (R4: H1)", () => {
    const html = render(false, unreadable, '', <p>the line</p>)
    expect(html).toContain('</header><p>the line</p></div>')
    expect(visible(html)).toEqual(['History', 'the line'])
    expect(readable(html)).toEqual(['History', 'the line'])
    expect(html).not.toContain('page-notice')
    expect(html).not.toContain('the-filter')
    expect(html).not.toContain('stats-totals')
    expect(html).not.toContain('the-heat-map')
  })

  it('empty: the line under the title, the filter, zeros and "—"', () => {
    const html = render(false, shownView([]))
    expect(html).toContain('<p class="stats-empty">Your stats fill in as you finish focus sessions of 15 minutes or more.</p>')
    expect(html).toContain('the-filter')
    expect(html).toContain('the-heat-map')
    expect(visible(html)).toEqual(expect.arrayContaining(['0m', '0 days', '—', '0']))
  })

  it('with something wrong the line is above the numbers, and takes the place of the empty line: never two (R4: H1, spec 6.10)', () => {
    const line = <p>the line</p>
    const empty = render(false, shownView([]), '', line)
    expect(empty).toContain('</header><p>the line</p></div><section class="stats-totals"')
    expect(empty).not.toContain('stats-empty')
    expect(render(false, shownView(), '', line)).toContain('</header><p>the line</p></div><section class="stats-totals"')
  })

  it('ready: the filter, the totals, the chart and the streak list, and no empty line', () => {
    const html = render(false, shownView(), 'Showing all tags')
    expect(html).toContain('the-filter')
    expect(html).toContain('stats-totals')
    expect(html).toContain('stats-chart')
    expect(html).toContain('stats-streaks')
    expect(html.indexOf('stats-streaks')).toBeLessThan(html.indexOf('the-heat-map'))
    expect(html).not.toContain('stats-empty')
    expect(html).toContain('<p class="visually-hidden" role="status">Showing all tags</p>')
  })
})

describe('the heat map (D-123, D-124, D-126, D-132, D-136)', () => {
  function heat(sessions: readonly SessionRecord[], today = TODAY, yearShown: number | null = null) {
    const page = statsPageView({ sessions, today, filter: ALL_TAGS, tags: TAGS, lastReadTags: TAGS })
    if (page.state === 'unreadable') {
      throw new Error('Expected readable sessions.')
    }
    return heatMapView({ sessions, totals: page.dayTotals, today, yearShown })
  }
  const render = (view: ReturnType<typeof heat>): string => renderToString(<StatsHeatMap view={view} onYear={() => undefined} />)
  /** The opening tag of the first element whose class list starts with `className`. */
  const tagOf = (html: string, className: string): string => new RegExp(`<[a-z]+ [^>]*class="${className}[^"]*"[^>]*>`).exec(html)?.[0] ?? ''

  const view = heat(WEEK)
  const html = render(view)

  it('one ARIA grid named for its year, read-only, with 7 rows of a cell per week', () => {
    expect(html.match(/role="grid"/g)).toHaveLength(1)
    expect(tagOf(html, 'heat-grid')).toContain('aria-label="Focus per day in 2026"')
    expect(tagOf(html, 'heat-grid')).toContain('aria-readonly="true"')
    expect(html.match(/role="row"/g)).toHaveLength(7)
    expect(html.match(/role="gridcell"/g)).toHaveLength(7 * 53)
  })

  it("each day is named by its spoken name; only today's is a Tab stop", () => {
    expect(html).toContain('aria-label="Saturday, December 19, 2026, 25 minutes" tabindex="0"')
    expect(html).toContain('aria-label="Sunday, December 13, 2026, 1 hour 35 minutes" tabindex="-1"')
    expect(html).toContain('aria-label="Tuesday, December 15, 2026, no focus" tabindex="-1"')
    expect(html.match(/tabindex="0"/g)).toHaveLength(1)
    expect(html.match(/class="heat-day"/g)).toHaveLength(353) // January 1 to December 19
  })

  it('blank cells have no name and can’t be focused', () => {
    const blanks = html.match(/<div role="gridcell" class="heat-blank"[^>]*>/g) ?? []
    expect(blanks).toHaveLength(7 * 53 - 353)
    expect(blanks.every((tag) => !tag.includes('aria-label') && !tag.includes('tabindex'))).toBe(true)
  })

  it('the shades are levels of the heat tokens', () => {
    expect(html).toContain('data-date="2026-12-13" data-level="3"')
    expect(html).toContain('data-date="2026-12-15" data-level="0"')
    expect(html).toContain('data-date="2026-12-18" data-level="1"')
  })

  it('month and weekday labels are hidden from screen readers; so is the tooltip', () => {
    expect(tagOf(html, 'heat-months')).toContain('aria-hidden="true"')
    expect(tagOf(html, 'heat-weekdays')).toContain('aria-hidden="true"')
    expect(tagOf(html, 'heat-tooltip')).toContain('aria-hidden="true"')
    expect(tagOf(html, 'heat-tooltip')).toContain('popover="manual"')
    // Read: the year, and nothing else in text; the grid's days are read through their names.
    expect(readable(html)).toEqual(['2026'])
  })

  it('the legend is one image with its name, and no tooltips on its squares', () => {
    expect(tagOf(html, 'heat-legend')).toContain('role="img"')
    expect(tagOf(html, 'heat-legend')).toContain('aria-label="Shades: no focus, up to 30 minutes, 31 to 60 minutes, 61 to 120 minutes, over 120 minutes"')
    expect(html.match(/class="heat-legend-square"/g)).toHaveLength(5)
    expect(html).not.toContain('title=')
  })

  it('the section is labelled by the year, an h2', () => {
    expect(html).toContain('<section class="heat-section" aria-labelledby="stats-heat-year">')
    expect(html).toContain('<h2 id="stats-heat-year" class="stats-section-title heat-year">2026</h2>')
  })

  it('greyed arrows use aria-disabled, never disabled, and are described by their reason', () => {
    const previous = tagOf(html, 'heat-arrow')
    expect(previous).toContain('aria-label="Previous year"')
    expect(previous).toContain('aria-disabled="true"')
    expect(previous).toContain('aria-describedby="stats-heat-previous-tooltip"')
    expect(html).toContain('<span id="stats-heat-previous-tooltip" class="tooltip" aria-hidden="true">No earlier years</span>')
    expect(html).toContain('aria-describedby="stats-heat-next-tooltip"')
    expect(html).toContain('<span id="stats-heat-next-tooltip" class="tooltip" aria-hidden="true">This is the current year</span>')
    expect(html).not.toMatch(/\sdisabled=""/)
  })

  it('an arrow that can act is neither greyed nor described; its tooltip is its name', () => {
    const middle = render(heat([sessionOn('2024-05-01'), ...WEEK], TODAY, 2025))
    expect(middle).not.toContain('aria-disabled')
    expect(middle).not.toContain('aria-describedby')
    expect(middle).toContain('<span id="stats-heat-previous-tooltip" class="tooltip" aria-hidden="true">Previous year</span>')
  })

  it('2028: one-letter weekday labels and 54 columns (D-136)', () => {
    const leap = render(heat([sessionOn('2028-03-01')], '2028-06-01'))
    expect(tagOf(leap, 'heat-map')).toContain('data-weekdays="letters"')
    expect(tagOf(leap, 'heat-map')).toContain('--heat-weeks:54')
    expect(/<div class="heat-weekdays" aria-hidden="true">(.*?)<\/div>/.exec(leap)?.[1]).toBe('<span></span><span>M</span><span></span><span>W</span><span></span><span>F</span><span></span>')
    expect(/<div class="heat-weekdays" aria-hidden="true">(.*?)<\/div>/.exec(html)?.[1]).toBe('<span></span><span>Mon</span><span></span><span>Wed</span><span></span><span>Fri</span><span></span>')
  })

  it('a later year with nothing to focus has no Tab stop', () => {
    const later = render(heat([...WEEK, sessionOn('2028-03-01', { tagId: AZ_104.id })], TODAY, 2027))
    expect(later).not.toContain('tabindex="0"')
  })
})
