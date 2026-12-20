import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { minutes, sessionOn } from '../testing/sessions.ts'
import { AZ_104, WRITING } from '../testing/tags.ts'
import type { SessionRecord } from '../timer/session.ts'
import { ALL_TAGS, type TagFilter } from './filter.ts'
import { heatMapGrid } from './heatMap.ts'
import { dayTotals } from './dayTotals.ts'
import {
  HEAT_TOOLTIP_START,
  type HeatMapView,
  type HeatTooltipEvent,
  type HeatTooltipState,
  heatDayName,
  heatDayTooltip,
  heatMapArrow,
  heatMapCell,
  heatMapFocusedDay,
  heatMapGridDay,
  heatMapKey,
  heatMapView,
  heatMapYear,
  heatTooltipDay,
  heatTooltipPlace,
  heatTooltipStep,
  heatTooltipWaiting,
  isHeatMapKey,
} from './heatMapView.ts'
import { statsPageView } from './statsPage.ts'

// The heat map's view, keys and page rules (spec 5, spec 14 "Heat map",
// "Heat map keyboard", "Year arrows"; D-123, D-124, D-126, D-132, D-136).
// This file runs under America/Toronto, where new Date('2026-12-19') is the
// evening of December 18, so a weekday taken from Date would be a day early.
// The first test proves the zone took effect.
const machineZone = process.env.TZ

beforeAll(() => {
  process.env.TZ = 'America/Toronto'
})

afterAll(() => {
  if (machineZone === undefined) {
    delete process.env.TZ
  } else {
    process.env.TZ = machineZone
  }
})

/** Saturday, December 19, 2026, as in the mockup. */
const TODAY = '2026-12-19'
const TAGS = [AZ_104, WRITING]

/** The heat map's view as the page builds it: the filtered day totals from statsPageView, every session for the years. */
function viewOf(
  sessions: readonly SessionRecord[],
  { today = TODAY, filter = ALL_TAGS, yearShown = null }: { today?: string; filter?: TagFilter; yearShown?: number | null } = {},
): HeatMapView {
  const page = statsPageView({ sessions, today, filter, tags: TAGS, lastReadTags: TAGS })
  if (page.state === 'unreadable') {
    throw new Error('Expected readable sessions.')
  }
  return heatMapView({ sessions, totals: page.dayTotals, today, yearShown })
}

const cell = (view: HeatMapView, date: string) => heatMapCell(view, date)

describe('the machine time zone for this file', () => {
  it('is America/Toronto, so new Date(date) falls on the day before', () => {
    expect(new Date(Date.UTC(2026, 6, 1, 12)).getTimezoneOffset()).toBe(240)
    expect(new Date(Date.UTC(2026, 0, 1, 12)).getTimezoneOffset()).toBe(300)
    expect(new Date('2026-12-19').getDay()).toBe(5) // Friday: what the heat map must not do
  })
})

describe('spoken names and tooltips (D-126)', () => {
  it('Saturday, December 19, 2026, 1 hour 15 minutes', () => {
    expect(heatDayName('2026-12-19', minutes(75))).toBe('Saturday, December 19, 2026, 1 hour 15 minutes')
    expect(heatDayTooltip('2026-12-19', minutes(75))).toBe('Sat, Dec 19 · 1h 15m')
  })

  it('February 29, 2028 is a Tuesday, January 1, 2028 a Saturday', () => {
    expect(heatDayName('2028-02-29', minutes(25))).toBe('Tuesday, February 29, 2028, 25 minutes')
    expect(heatDayTooltip('2028-02-29', minutes(25))).toBe('Tue, Feb 29 · 25m')
    expect(heatDayName('2028-01-01', minutes(120))).toBe('Saturday, January 1, 2028, 2 hours')
    expect(heatDayTooltip('2028-01-01', minutes(120))).toBe('Sat, Jan 1 · 2h')
  })

  it('a day with no focus: "…, no focus" and "No focus"', () => {
    expect(heatDayName('2026-12-19', 0)).toBe('Saturday, December 19, 2026, no focus')
    expect(heatDayTooltip('2026-12-19', 0)).toBe('Sat, Dec 19 · No focus')
  })

  it("the view's cells carry them, with the shade from whole minutes (30 min 59 s is the first step)", () => {
    const view = viewOf([sessionOn('2026-12-19', { focusedSeconds: minutes(75) }), sessionOn('2026-12-18', { focusedSeconds: minutes(30, 59) })])
    expect(cell(view, '2026-12-19')).toEqual({
      focusable: true,
      date: '2026-12-19',
      level: 3,
      name: 'Saturday, December 19, 2026, 1 hour 15 minutes',
      tooltip: 'Sat, Dec 19 · 1h 15m',
    })
    expect(cell(view, '2026-12-18')).toMatchObject({ level: 1, tooltip: 'Fri, Dec 18 · 30m' })
    expect(cell(view, '2026-12-17')).toMatchObject({ focusable: true, level: 0, name: 'Thursday, December 17, 2026, no focus', tooltip: 'Thu, Dec 17 · No focus' })
  })

  it('blank days (the neighboring years, after today) have no name and no level, and draw nothing', () => {
    const view = viewOf([])
    expect(cell(view, '2025-12-28')).toEqual({ focusable: false, date: '2025-12-28', level: null })
    expect(cell(view, '2026-12-20')).toEqual({ focusable: false, date: '2026-12-20', level: null })
    expect(cell(view, '2027-01-02')).toEqual({ focusable: false, date: '2027-01-02', level: null })
  })
})

describe('the grid (D-123, D-126, D-136)', () => {
  it('seven rows, Sunday to Saturday, each with a cell per week; the rows read the grid across', () => {
    const view = viewOf([])
    expect(view.rows).toHaveLength(7)
    expect(view.rows.every((row) => row.length === 53)).toBe(true)
    expect(view.columnCount).toBe(53)
    expect(view.rows[0].slice(0, 3).map((c) => c.date)).toEqual(['2025-12-28', '2026-01-04', '2026-01-11'])
    expect(view.rows.map((row) => row[0].date)).toEqual(['2025-12-28', '2025-12-29', '2025-12-30', '2025-12-31', '2026-01-01', '2026-01-02', '2026-01-03'])
  })

  it('month labels over the column of each 1st', () => {
    const view = viewOf([])
    expect(view.monthLabels.map((label) => label.text)).toEqual(['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'])
    expect(view.monthLabels.map((label) => label.column)).toEqual(heatMapGrid(2026, dayTotals([]), TODAY).monthColumns.map((m) => m.column))
    // January 1 (a Thursday) is in the first column; February 1 (a Sunday) starts the sixth; December 1 is in column 48.
    expect(view.monthLabels[0]).toEqual({ text: 'Jan', column: 0 })
    expect(view.monthLabels[1]).toEqual({ text: 'Feb', column: 5 })
    expect(view.monthLabels[11]).toEqual({ text: 'Dec', column: 48 })
  })

  it('2026 (53 weeks): "Mon", "Wed", "Fri" on their rows', () => {
    const view = viewOf([])
    expect(view.weekdayForm).toBe('words')
    expect(view.weekdayLabels).toEqual([null, 'Mon', null, 'Wed', null, 'Fri', null])
  })

  it('2028 (54 weeks): "M", "W", "F" (D-136)', () => {
    const view = viewOf([], { today: '2028-06-01' })
    expect(view.columnCount).toBe(54)
    expect(view.weekdayForm).toBe('letters')
    expect(view.weekdayLabels).toEqual([null, 'M', null, 'W', null, 'F', null])
  })

  it('the grid is named for its year, and the legend for its steps', () => {
    const view = viewOf([])
    expect(view.name).toBe('Focus per day in 2026')
    expect(view.legendName).toBe('Shades: no focus, up to 30 minutes, 31 to 60 minutes, 61 to 120 minutes, over 120 minutes')
  })
})

describe('the years and the arrows (D-123, D-132)', () => {
  it('a single year: both arrows greyed, with their reasons', () => {
    const view = viewOf([sessionOn('2026-03-04')])
    expect(view.years).toEqual([2026])
    expect(view.previous).toEqual({ name: 'Previous year', greyed: true, tooltip: 'No earlier years', description: 'No earlier years' })
    expect(view.next).toEqual({ name: 'Next year', greyed: true, tooltip: 'This is the current year', description: 'This is the current year' })
  })

  it('in the middle of the range: the arrows are named "Previous year" and "Next year", with no description', () => {
    const view = viewOf([sessionOn('2024-05-01'), sessionOn('2026-03-04')], { yearShown: 2025 })
    expect(view.previous).toEqual({ name: 'Previous year', greyed: false, tooltip: 'Previous year', description: null })
    expect(view.next).toEqual({ name: 'Next year', greyed: false, tooltip: 'Next year', description: null })
  })

  it('a later last year: on it, the next arrow says "No later years"; on the current year, it can go on', () => {
    const sessions = [sessionOn('2026-03-04'), sessionOn('2028-03-01')]
    expect(viewOf(sessions).years).toEqual([2026, 2027, 2028])
    expect(viewOf(sessions).next.greyed).toBe(false)
    expect(viewOf(sessions, { yearShown: 2028 }).next).toEqual({ name: 'Next year', greyed: true, tooltip: 'No later years', description: 'No later years' })
  })

  it('come from every session, whatever the filter; the days follow the filter', () => {
    const sessions = [sessionOn('2025-06-02'), sessionOn('2026-03-04', { tagId: AZ_104.id, focusedSeconds: minutes(45) })]
    const filtered = viewOf(sessions, { filter: { kind: 'tag', tagId: AZ_104.id }, yearShown: 2025 })
    expect(filtered.years).toEqual([2025, 2026])
    expect(filtered.year).toBe(2025)
    expect(filtered.previous.greyed).toBe(true)
    expect(filtered.next.greyed).toBe(false)
    expect(cell(filtered, '2025-06-02')).toMatchObject({ level: 0 })
    expect(cell(viewOf(sessions, { yearShown: 2025 }), '2025-06-02')).toMatchObject({ level: 1 })
    expect(cell(viewOf(sessions, { filter: { kind: 'tag', tagId: AZ_104.id } }), '2026-03-04')).toMatchObject({ level: 2 })
  })
})

describe('the starting day and the last day shown (D-126, D-128)', () => {
  const sessions = [sessionOn('2024-05-01'), sessionOn('2028-03-01', { tagId: AZ_104.id }), sessionOn('2028-03-05')]

  it('the current year: today, and the box starts on today', () => {
    const view = viewOf(sessions)
    expect([view.startDay, view.lastShownDay]).toEqual([TODAY, TODAY])
  })

  it('a past year: December 31', () => {
    const view = viewOf(sessions, { yearShown: 2024 })
    expect([view.startDay, view.lastShownDay]).toEqual(['2024-12-31', '2024-12-31'])
  })

  it('a later year: its first day that can be focused; the box starts at the year’s end', () => {
    const view = viewOf(sessions, { yearShown: 2028 })
    expect([view.startDay, view.lastShownDay]).toEqual(['2028-03-01', '2028-12-31'])
    expect(viewOf(sessions, { yearShown: 2028, filter: { kind: 'none' } }).startDay).toBe('2028-03-05')
  })

  it('a later year with nothing that can be focused (a tag filter): null, so the grid is no Tab stop', () => {
    const view = viewOf(sessions, { yearShown: 2027, filter: { kind: 'tag', tagId: WRITING.id } })
    expect(view.startDay).toBeNull()
    expect([view.firstDay, view.lastDay]).toEqual([null, null])
    expect(view.rows.flat().some((c) => c.focusable)).toBe(false)
    expect(heatMapGridDay(null, view)).toBeNull()
  })
})

describe('keys (D-126)', () => {
  const view = viewOf([])
  const past = viewOf([sessionOn('2025-03-04')], { yearShown: 2025 })

  it('Up and Down move a day, Left and Right a week', () => {
    // Wednesday, June 17, 2026.
    expect(heatMapKey(view, '2026-06-17', 'ArrowUp')).toBe('2026-06-16')
    expect(heatMapKey(view, '2026-06-17', 'ArrowDown')).toBe('2026-06-18')
    expect(heatMapKey(view, '2026-06-17', 'ArrowLeft')).toBe('2026-06-10')
    expect(heatMapKey(view, '2026-06-17', 'ArrowRight')).toBe('2026-06-24')
  })

  it('a move onto a blank day does nothing, and never skips ahead: the first week', () => {
    expect(heatMapKey(view, '2026-01-01', 'ArrowUp')).toBeNull() // December 31, 2025
    expect(heatMapKey(view, '2026-01-07', 'ArrowLeft')).toBeNull() // December 31, 2025
  })

  it('… the last week of a past year', () => {
    expect(heatMapKey(past, '2025-12-31', 'ArrowDown')).toBeNull() // January 1, 2026
    expect(heatMapKey(past, '2025-12-26', 'ArrowRight')).toBeNull() // January 2, 2026
  })

  it('… after today', () => {
    expect(heatMapKey(view, '2026-12-14', 'ArrowRight')).toBeNull() // December 21
    expect(heatMapKey(view, '2026-12-19', 'ArrowRight')).toBeNull()
    expect(heatMapKey(view, '2026-12-18', 'ArrowDown')).toBe('2026-12-19')
  })

  describe('Up and Down move one day across a week’s edge (PR #23 review)', () => {
    /** Today is Sunday, December 20, 2026. */
    const sunday = viewOf([], { today: '2026-12-20' })

    it('Down from Saturday, December 19, 2026 reaches Sunday, December 20 (the next column, top row)', () => {
      expect(heatMapKey(sunday, '2026-12-19', 'ArrowDown')).toBe('2026-12-20')
    })

    it('Up from Sunday, December 20 goes back to Saturday, December 19', () => {
      expect(heatMapKey(sunday, '2026-12-20', 'ArrowUp')).toBe('2026-12-19')
    })

    it('Up from Sunday, January 4, 2026 reaches Saturday, January 3, in the first column', () => {
      expect(heatMapKey(sunday, '2026-01-04', 'ArrowUp')).toBe('2026-01-03')
    })

    it('Up from Thursday, January 1, 2026 does nothing: December 31, 2025 is blank', () => {
      expect(heatMapKey(sunday, '2026-01-01', 'ArrowUp')).toBeNull()
    })

    it('Down from Thursday, December 31, 2026, viewed as a past year, does nothing', () => {
      const lastYear = viewOf([sessionOn('2026-05-01')], { today: '2027-03-01', yearShown: 2026 })
      expect(lastYear.year).toBe(2026)
      expect(heatMapKey(lastYear, '2026-12-31', 'ArrowDown')).toBeNull()
    })

    it('in 2028, Down from Sunday, December 31 does nothing', () => {
      const leap = viewOf([], { today: '2028-12-31' })
      expect(leap.rows[0].at(-1)?.date).toBe('2028-12-31')
      expect(heatMapKey(leap, '2028-12-31', 'ArrowDown')).toBeNull()
    })

    it('Down from today does nothing when tomorrow is blank', () => {
      expect(heatMapKey(sunday, '2026-12-20', 'ArrowDown')).toBeNull()
    })
  })

  it('Left and Right stop at the grid’s edges', () => {
    expect(heatMapKey(view, '2026-01-03', 'ArrowLeft')).toBeNull() // the first column
    expect(heatMapKey(past, '2025-12-28', 'ArrowRight')).toBeNull() // the last column
  })

  it('Home and End go to the first and last day that can be focused, with blank cells at both ends', () => {
    expect(view.rows[0][0]).toMatchObject({ focusable: false, date: '2025-12-28' })
    expect(heatMapKey(view, '2026-06-17', 'Home')).toBe('2026-01-01')
    expect(heatMapKey(view, '2026-06-17', 'End')).toBe(TODAY)
    expect(heatMapKey(past, '2025-06-17', 'End')).toBe('2025-12-31')
    expect(heatMapKey(view, '2026-01-01', 'Home')).toBeNull() // already there: no change
  })

  it('any other key does nothing', () => {
    for (const key of ['a', 'Enter', ' ', 'Tab', 'PageUp', 'PageDown', 'Escape']) {
      expect(heatMapKey(view, '2026-06-17', key)).toBeNull()
      expect(isHeatMapKey(key)).toBe(false)
    }
    expect(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].every(isHeatMapKey)).toBe(true)
  })

  it('with no grid day (no Tab stop), keys do nothing', () => {
    expect(heatMapKey(view, null, 'Home')).toBeNull()
  })
})

describe('the page’s state (D-123, D-126 notes)', () => {
  const sessions = [sessionOn('2025-03-04'), sessionOn('2026-06-17')]

  it('null follows the current year, so on January 1 the heat map moves to the new year', () => {
    const december = viewOf(sessions, { today: '2026-12-31' })
    const january = viewOf(sessions, { today: '2027-01-01' })
    expect(december.year).toBe(2026)
    expect(january.year).toBe(2027)
    expect(heatMapGridDay({ year: 2026, day: '2026-12-31' }, january)).toBe('2027-01-01')
  })

  it('a picked year stays on January 1', () => {
    expect(viewOf(sessions, { today: '2026-12-31', yearShown: 2025 }).year).toBe(2025)
    expect(viewOf(sessions, { today: '2027-01-01', yearShown: 2025 }).year).toBe(2025)
  })

  it('a year outside the range is kept inside it', () => {
    expect(heatMapYear(2019, [2025, 2026], TODAY)).toBe(2025)
    expect(heatMapYear(2031, [2025, 2026], TODAY)).toBe(2026)
    expect(heatMapYear(null, [2025, 2026], TODAY)).toBe(2026)
  })

  it('a press on a greyed arrow changes nothing', () => {
    expect(heatMapArrow(viewOf(sessions), 'next')).toBeNull()
    expect(heatMapArrow(viewOf(sessions, { yearShown: 2025 }), 'previous')).toBeNull()
  })

  it('a year change picks the year, says "Showing 2025", and puts the grid’s day back on the starting day', () => {
    const now = viewOf(sessions)
    expect(heatMapArrow(now, 'previous')).toEqual({ yearShown: 2025, announcement: 'Showing 2025' })
    const before = viewOf(sessions, { yearShown: 2025 })
    expect(heatMapGridDay({ year: 2026, day: '2026-06-17' }, before)).toBe('2025-12-31')
  })

  it('picking the current year follows it again (null)', () => {
    expect(heatMapArrow(viewOf(sessions, { yearShown: 2025 }), 'next')).toEqual({ yearShown: null, announcement: 'Showing 2026' })
  })

  it('a filter change keeps the year shown and the grid’s day', () => {
    const all = viewOf(sessions, { yearShown: 2025 })
    const tagged = viewOf(sessions, { yearShown: 2025, filter: { kind: 'tag', tagId: AZ_104.id } })
    expect([all.year, tagged.year]).toEqual([2025, 2025])
    expect(tagged.years).toEqual(all.years)
    expect(heatMapGridDay({ year: 2025, day: '2025-03-04' }, tagged)).toBe('2025-03-04')
  })

  it('… and falls back to the starting day when the day can no longer be focused', () => {
    const later = [sessionOn('2028-03-01', { tagId: AZ_104.id }), sessionOn('2028-03-05')]
    const tagged = viewOf(later, { yearShown: 2028, filter: { kind: 'tag', tagId: AZ_104.id } })
    expect(heatMapGridDay({ year: 2028, day: '2028-03-05' }, viewOf(later, { yearShown: 2028 }))).toBe('2028-03-05')
    expect(heatMapGridDay({ year: 2028, day: '2028-03-05' }, tagged)).toBe('2028-03-01')
  })

  describe('a day that gets keyboard focus becomes the grid’s day (PR #23 review)', () => {
    it('focus on December 20 with nothing kept stays there when today becomes December 21', () => {
      const before = viewOf([], { today: '2026-12-20' })
      const after = viewOf([], { today: '2026-12-21' })
      const kept = heatMapFocusedDay(before, '2026-12-20')
      expect(kept).toEqual({ year: 2026, day: '2026-12-20' })
      expect(heatMapGridDay(kept, after)).toBe('2026-12-20')
      expect(heatMapGridDay(null, after)).toBe('2026-12-21') // without it, the Tab stop would move to the new today
    })

    it('focus on December 31 on a page following the current year: at New Year, the new year’s starting day', () => {
      const december = viewOf([], { today: '2026-12-31' })
      const january = viewOf([], { today: '2027-01-01' })
      expect(january.year).toBe(2027)
      expect(heatMapGridDay(heatMapFocusedDay(december, '2026-12-31'), january)).toBe('2027-01-01')
    })

    it('only a day that can be focused is kept', () => {
      const view = viewOf([], { today: '2026-12-20' })
      expect(heatMapFocusedDay(view, '2026-12-21')).toBeNull() // after today, blank
      expect(heatMapFocusedDay(view, '2025-12-31')).toBeNull() // the year before, blank
      expect(heatMapFocusedDay(view, '2030-01-01')).toBeNull() // not in the grid
    })
  })

  it('a new session keeps the year and the day', () => {
    const more = [...sessions, sessionOn('2025-03-05')]
    const view = viewOf(more, { yearShown: 2025 })
    expect(view.year).toBe(2025)
    expect(heatMapGridDay({ year: 2025, day: '2025-07-01' }, view)).toBe('2025-07-01')
  })
})

describe('the tooltip (D-126, D-134 notes)', () => {
  const run = (events: readonly HeatTooltipEvent[], start: HeatTooltipState = HEAT_TOOLTIP_START): HeatTooltipState => events.reduce(heatTooltipStep, start)
  const GRID_DAY = '2026-12-19'

  it('hidden until a hover or keyboard focus', () => {
    expect(heatTooltipDay(HEAT_TOOLTIP_START, GRID_DAY)).toBeNull()
    expect(heatTooltipDay(run([{ type: 'focus', keyboard: false }]), GRID_DAY)).toBeNull()
    expect(heatTooltipDay(run([{ type: 'focus', keyboard: true }]), GRID_DAY)).toBe(GRID_DAY)
  })

  it('the first hover shows at once; another day waits for the pointer to settle', () => {
    const first = run([{ type: 'pointer_day', date: '2026-06-01' }])
    expect(heatTooltipDay(first, GRID_DAY)).toBe('2026-06-01')
    expect(heatTooltipWaiting(first)).toBe(false)
    const moving = heatTooltipStep(first, { type: 'pointer_day', date: '2026-06-02' })
    expect(heatTooltipDay(moving, GRID_DAY)).toBe('2026-06-01')
    expect(heatTooltipWaiting(moving)).toBe(true)
    expect(heatTooltipDay(heatTooltipStep(moving, { type: 'settle' }), GRID_DAY)).toBe('2026-06-02')
  })

  it('the pointer can move onto the tooltip, across another day, without it moving or closing', () => {
    const onTooltip = run([{ type: 'pointer_day', date: '2026-06-02' }, { type: 'pointer_day', date: '2026-06-01' }, { type: 'pointer_none' }, { type: 'pointer_tooltip' }, { type: 'settle' }])
    expect(heatTooltipDay(onTooltip, GRID_DAY)).toBe('2026-06-02')
  })

  it('when the pointer leaves: back to the grid’s day with keyboard focus, else hidden', () => {
    const hovered = [{ type: 'pointer_day', date: '2026-06-01' }, { type: 'pointer_none' }, { type: 'settle' }] as const
    expect(heatTooltipDay(run(hovered), GRID_DAY)).toBeNull()
    expect(heatTooltipDay(run([{ type: 'focus', keyboard: true }, ...hovered]), GRID_DAY)).toBe(GRID_DAY)
  })

  it('one at a time: the day last hovered or moved to', () => {
    const hoveredThenMoved = run([{ type: 'focus', keyboard: true }, { type: 'pointer_day', date: '2026-06-01' }, { type: 'key_move' }])
    expect(heatTooltipDay(hoveredThenMoved, '2026-06-08')).toBe('2026-06-08')
    expect(heatTooltipDay(run([{ type: 'pointer_day', date: '2026-06-03' }, { type: 'settle' }], hoveredThenMoved), '2026-06-08')).toBe('2026-06-03')
  })

  it('Esc hides it until the next key move or hover', () => {
    const escaped = run([{ type: 'focus', keyboard: true }, { type: 'escape' }])
    expect(heatTooltipDay(escaped, GRID_DAY)).toBeNull()
    expect(heatTooltipDay(heatTooltipStep(escaped, { type: 'key_move' }), GRID_DAY)).toBe(GRID_DAY)
    expect(heatTooltipDay(heatTooltipStep(escaped, { type: 'pointer_day', date: '2026-06-01' }), GRID_DAY)).toBe('2026-06-01')
  })

  it('leaving the grid with the keyboard hides it', () => {
    expect(heatTooltipDay(run([{ type: 'focus', keyboard: true }, { type: 'blur' }]), GRID_DAY)).toBeNull()
  })

  describe('its place, from the day’s rectangle', () => {
    const size = { width: 120, height: 28 }
    const day = (left: number, top: number) => ({ left, top, right: left + 12, bottom: top + 12 })

    it('above the day, 8 px from it, its right edge on the day’s right edge', () => {
      expect(heatTooltipPlace(day(600, 400), size, 1280)).toEqual({ left: 492, top: 364 })
    })

    it('below the day where there isn’t room above', () => {
      expect(heatTooltipPlace(day(600, 20), size, 1280)).toEqual({ left: 492, top: 40 })
    })

    it('never closer than 16 px to either side of the window', () => {
      expect(heatTooltipPlace(day(40, 400), size, 320).left).toBe(16)
      expect(heatTooltipPlace(day(310, 400), size, 320).left).toBe(320 - 16 - 120)
    })
  })
})
