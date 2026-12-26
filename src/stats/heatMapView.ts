/**
 * The old heat map's view (spec 5; D-123, D-124, D-126, D-132, D-136), which
 * only a tag's page has now, until slice R8: one year as the page draws it,
 * and the rules for the year shown and the grid's day. What it shares with
 * History's grid, the keys and the tooltip included, is in heatGrid.ts.
 * Pure functions, like the other page modules (D-69): no clock, no storage,
 * no machine time zone. Weekdays come from dates.ts, never from a Date
 * object (in Toronto, a date read as a Date falls on the day before).
 * Every word is in STATS_WORDS.
 */

import type { SessionRecord } from '../timer/session.ts'
import { dayOfMonth, monthOf, weekdayOf, yearEnd, yearOf } from './dates.ts'
import type { DayTotals } from './dayTotals.ts'
import { type HeatCellView, heatDayName, type HeatDays, heatMapCell } from './heatGrid.ts'
import { heatMapGrid, heatMapYears } from './heatMap.ts'
import { STATS_WORDS } from './statsPage.ts'
import { formatTotal } from './today.ts'

/** One of the year arrows (D-123, D-132). */
export interface HeatArrowView {
  /** "Previous year", "Next year". */
  readonly name: string
  /** At the end of the range: greyed, but focusable (aria-disabled), and a press does nothing. */
  readonly greyed: boolean
  /** Its tooltip: the reason while greyed, otherwise its name. */
  readonly tooltip: string
  /** While greyed, the reason, which also describes it (aria-describedby); otherwise null. */
  readonly description: string | null
}

export interface HeatMapView extends HeatDays {
  /** The year shown, its title. */
  readonly year: number
  /** The current year, by today's local date. */
  readonly currentYear: number
  /** The years the arrows move between, oldest first, from every usable session whatever the filter (D-123). */
  readonly years: readonly number[]
  /** The grid's name: "Focus per day in 2026". */
  readonly name: string
  /** The legend's name, read as one image (D-124 note). */
  readonly legendName: string
  /** 53, or 54 in a leap year that starts on a Saturday (2028). */
  readonly columnCount: number
  /** Above the grid, each over the column whose week holds the month's 1st. */
  readonly monthLabels: readonly { readonly text: string; readonly column: number }[]
  /** 'words' ("Mon", "Wed", "Fri" in a 28 px column), or 'letters' ("M", "W", "F" in a 13 px column) in a 54-week year (D-136). */
  readonly weekdayForm: 'words' | 'letters'
  /** One per row; null on the rows without a label (all but Monday, Wednesday and Friday). */
  readonly weekdayLabels: readonly (string | null)[]
  readonly previous: HeatArrowView
  readonly next: HeatArrowView
  /**
   * Where the grid's day starts: today in the current year, December 31 in
   * a past year, a later year's first day that can be focused; null if it
   * has none (possible with a tag filter), and then the grid is no Tab stop.
   */
  readonly startDay: string | null
  /** The last day shown, which the box starts scrolled to: today in the current year, else December 31 (D-128). */
  readonly lastShownDay: string
}

export interface HeatMapInput {
  /** Every usable session (the session log's checked list), whatever the filter: the years come from these (D-123). */
  readonly sessions: readonly Pick<SessionRecord, 'localDate'>[]
  /** The filtered day totals that statsPageView builds: the days come from these (D-125). */
  readonly totals: DayTotals
  /** The device's current local date. */
  readonly today: string
  /** The year picked with an arrow, or null to follow the current year (D-123 note). */
  readonly yearShown: number | null
}

/** The rows that carry a weekday label: Monday, Wednesday and Friday. */
const LABEL_ROWS: ReadonlySet<number> = new Set([1, 3, 5])

/** "Sat, Dec 19 · 1h 15m", or "Sat, Dec 19 · No focus". */
export function heatDayTooltip(date: string, seconds: number): string {
  const time = Math.floor(seconds / 60) === 0 ? STATS_WORDS.noFocusTooltip : formatTotal(seconds)
  return `${STATS_WORDS.shortDays[weekdayOf(date)]}, ${STATS_WORDS.shortMonths[monthOf(date) - 1]} ${dayOfMonth(date)}${STATS_WORDS.tooltipSeparator}${time}`
}

/**
 * The year shown: the one picked, or the current year when none is (so a
 * page open on the current year moves to the new one on January 1, D-123),
 * kept inside the range.
 */
export function heatMapYear(yearShown: number | null, years: readonly number[], today: string): number {
  const year = yearShown ?? yearOf(today)
  return Math.min(Math.max(year, years[0]), years[years.length - 1])
}

function arrow(name: string, reason: string | null): HeatArrowView {
  return { name, greyed: reason !== null, tooltip: reason ?? name, description: reason }
}

/** The view of one year (D-123, D-124, D-126, D-132, D-136). */
export function heatMapView({ sessions, totals, today, yearShown }: HeatMapInput): HeatMapView {
  const years = heatMapYears(
    sessions.map((session) => session.localDate),
    today,
  )
  const currentYear = yearOf(today)
  const year = heatMapYear(yearShown, years, today)
  const grid = heatMapGrid(year, totals, today)
  const columnCount = grid.weeks.length
  const rows = Array.from({ length: 7 }, (_, row) =>
    grid.weeks.map((week): HeatCellView => {
      const cell = week[row]
      if (cell.kind !== 'day') {
        return { focusable: false, date: cell.date, level: null }
      }
      return { focusable: true, date: cell.date, level: cell.level, name: heatDayName(cell.date, cell.seconds), tooltip: heatDayTooltip(cell.date, cell.seconds) }
    }),
  )
  // In date order: down each column, then the next column.
  const days = grid.weeks.flat().filter((cell) => cell.kind === 'day')
  const firstDay = days.length > 0 ? days[0].date : null
  const lastDay = days.length > 0 ? days[days.length - 1].date : null
  const letters = columnCount > 53
  const first = years[0]
  const last = years[years.length - 1]
  return {
    year,
    currentYear,
    years,
    name: `${STATS_WORDS.focusPerDayIn} ${year}`,
    legendName: STATS_WORDS.legendName,
    rows,
    columnCount,
    monthLabels: grid.monthColumns.map(({ month, column }) => ({ text: STATS_WORDS.shortMonths[month - 1], column })),
    weekdayForm: letters ? 'letters' : 'words',
    weekdayLabels: Array.from({ length: 7 }, (_, row) => (LABEL_ROWS.has(row) ? (letters ? STATS_WORDS.weekdayLetters : STATS_WORDS.shortDays)[row] : null)),
    previous: arrow(STATS_WORDS.previousYear, year <= first ? STATS_WORDS.noEarlierYears : null),
    next: arrow(STATS_WORDS.nextYear, year >= last ? (last > currentYear ? STATS_WORDS.noLaterYears : STATS_WORDS.thisIsTheCurrentYear) : null),
    startDay: year === currentYear ? today : year < currentYear ? yearEnd(year) : firstDay,
    lastShownDay: year === currentYear ? today : yearEnd(year),
    firstDay,
    lastDay,
  }
}

// --- The page's state (D-123, D-126 notes) -------------------------------------

export type HeatArrow = 'previous' | 'next'

/** What a press on an arrow does: the year to keep (null follows the current year), and what is read out. */
export interface HeatYearPick {
  readonly yearShown: number | null
  /** "Showing 2025", through the page's status region. */
  readonly announcement: string
}

/**
 * A press on an arrow (D-123, D-132): the year before or after the one
 * shown, or null while the arrow is greyed (a press does nothing). Picking
 * the current year follows it again (null), so a page left on it moves to
 * the new year on January 1; any other year stays. The page puts the grid's
 * day back on the new year's starting day.
 */
export function heatMapArrow(view: HeatMapView, which: HeatArrow): HeatYearPick | null {
  if ((which === 'previous' ? view.previous : view.next).greyed) {
    return null
  }
  const year = view.year + (which === 'previous' ? -1 : 1)
  return { yearShown: year === view.currentYear ? null : year, announcement: `${STATS_WORDS.showing} ${year}` }
}

/** The grid's day as the page keeps it: a day, and the year it was in. */
export interface HeatGridDay {
  readonly year: number
  readonly day: string
}

/**
 * The day to keep when keyboard focus lands on a day (D-126, PR #23 review):
 * it becomes the grid's day, so a date change at midnight while the grid has
 * focus leaves the Tab stop, the ring and the tooltip on the focused day.
 * Null (keep what is kept) unless the date's cell can be focused.
 */
export function heatMapFocusedDay(view: HeatMapView, date: string): HeatGridDay | null {
  return heatMapCell(view, date)?.focusable === true ? { year: view.year, day: date } : null
}

/**
 * The grid's day now (D-126 note). In another year than the one kept (an
 * arrow, or January 1 on a page following the current year), the starting
 * day. In the same year (a filter change, a new session), the day kept while
 * it can still be focused, otherwise the starting day. Null: no Tab stop.
 */
export function heatMapGridDay(kept: HeatGridDay | null, view: HeatMapView): string | null {
  if (kept === null || kept.year !== view.year) {
    return view.startDay
  }
  return heatMapCell(view, kept.day)?.focusable === true ? kept.day : view.startDay
}
