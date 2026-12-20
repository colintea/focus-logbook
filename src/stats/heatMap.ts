/**
 * The heat map's data (spec 5; D-123, D-124): which years it can show, and
 * one year as a grid of weeks. Drawing, names, tooltips and keys come in
 * slice 15.
 */

import { addDays, dateOf, dayNumber, weekEnd, weekStart, yearEnd, yearOf, yearStart } from './dates.ts'
import type { DayTotals } from './dayTotals.ts'

/** Shade steps: 0 none, then up to 30, 31–60, 61–120 and over 120 minutes (D-124). */
export type HeatLevel = 0 | 1 | 2 | 3 | 4

export type HeatCell =
  /** A day of the neighboring year, in the first or last week: drawn blank. */
  | { readonly kind: 'outside'; readonly date: string }
  /** A day after today with no session dated on it: drawn blank. */
  | { readonly kind: 'future'; readonly date: string }
  /** A day of the year up to today, or a later one with a session dated on it. */
  | { readonly kind: 'day'; readonly date: string; readonly seconds: number; readonly minutes: number; readonly level: HeatLevel }

export interface HeatMapGrid {
  readonly year: number
  /** Columns, oldest first; each holds 7 cells, Sunday to Saturday (D-31). */
  readonly weeks: readonly (readonly HeatCell[])[]
  /** For each month (1–12), the column whose week holds its 1st, for the month labels. */
  readonly monthColumns: readonly { readonly month: number; readonly column: number }[]
}

/**
 * A day's shade from its focused time in whole minutes, rounded down: the
 * number its tooltip shows, so 30 min 59 s is the first step (D-124).
 */
export function heatLevel(wholeMinutes: number): HeatLevel {
  if (wholeMinutes <= 0) return 0
  if (wholeMinutes <= 30) return 1
  if (wholeMinutes <= 60) return 2
  if (wholeMinutes <= 120) return 3
  return 4
}

/**
 * The years the arrows move between (D-123), oldest first: from the earliest
 * session's year to the later of this year and the latest session's year (a
 * session can be dated in a later year, D-127). Always includes this year,
 * where the heat map opens. The caller passes every usable session's date,
 * whatever the tag filter (D-123), so the range and the year shown don't
 * change with the filter; a year with no sessions for the chosen tag shows
 * empty.
 */
export function heatMapYears(dates: Iterable<string>, today: string): readonly number[] {
  const thisYear = yearOf(today)
  let first = thisYear
  let last = thisYear
  for (const date of dates) {
    const year = yearOf(date)
    first = Math.min(first, year)
    last = Math.max(last, year)
  }
  return Array.from({ length: last - first + 1 }, (_, index) => first + index)
}

/**
 * One calendar year as weeks (D-123): from the Sunday on or before January 1
 * to the Saturday on or after December 31. Usually 53 columns; 54 in a leap
 * year that starts on a Saturday (2028), and 52 never.
 */
export function heatMapGrid(year: number, totals: DayTotals, today: string): HeatMapGrid {
  const first = weekStart(yearStart(year))
  const columnCount = (dayNumber(weekEnd(yearEnd(year))) - dayNumber(first) + 1) / 7
  const weeks = Array.from({ length: columnCount }, (_, column) =>
    Array.from({ length: 7 }, (_, row): HeatCell => {
      const date = addDays(first, column * 7 + row)
      if (yearOf(date) !== year) {
        return { kind: 'outside', date }
      }
      const seconds = totals.get(date) ?? 0
      if (date > today && seconds === 0) {
        return { kind: 'future', date }
      }
      const minutes = Math.floor(seconds / 60)
      return { kind: 'day', date, seconds, minutes, level: heatLevel(minutes) }
    }),
  )
  const monthColumns = Array.from({ length: 12 }, (_, index) => ({
    month: index + 1,
    column: Math.floor((dayNumber(dateOf(year, index + 1, 1)) - dayNumber(first)) / 7),
  }))
  return { year, weeks, monthColumns }
}
