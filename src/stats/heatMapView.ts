/**
 * The heat map's view (spec 5; D-123, D-124, D-126, D-132, D-136): one year
 * of the Stats page's heat map as the page draws it, the keys that move
 * through its grid, and the rules for the year shown and the grid's day.
 * Pure functions, like the other page modules (D-69): no clock, no storage,
 * no machine time zone. Weekdays come from dates.ts, never from a Date
 * object (in Toronto, a date read as a Date falls on the day before).
 * Every word is in STATS_WORDS.
 */

import type { SessionRecord } from '../timer/session.ts'
import { addDays, dayNumber, dayOfMonth, monthOf, weekdayOf, yearEnd, yearOf } from './dates.ts'
import type { DayTotals } from './dayTotals.ts'
import { type HeatLevel, heatMapGrid, heatMapYears } from './heatMap.ts'
import { STATS_WORDS } from './statsPage.ts'
import { formatTotal, spokenTotal } from './today.ts'

/** A square of the grid. Blank days (the neighboring years, days after today with nothing dated) draw nothing and can't be focused. */
export type HeatCellView =
  | { readonly focusable: false; readonly date: string; readonly level: null }
  | {
      readonly focusable: true
      readonly date: string
      readonly level: HeatLevel
      /** Its accessible name: "Saturday, December 19, 2026, 1 hour 15 minutes", or "…, no focus" (D-126). */
      readonly name: string
      /** "Sat, Dec 19 · 1h 15m", or "Sat, Dec 19 · No focus" (D-126). */
      readonly tooltip: string
    }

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

export interface HeatMapView {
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
  /** Seven rows, Sunday to Saturday (D-31), each with a cell per week: the DOM draws rows as rows (D-126). */
  readonly rows: readonly (readonly HeatCellView[])[]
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
  /** The first and last days that can be focused (Home and End), or null if none can. */
  readonly firstDay: string | null
  readonly lastDay: string | null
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

/** "Saturday, December 19, 2026, 1 hour 15 minutes", or "Saturday, December 19, 2026, no focus". */
export function heatDayName(date: string, seconds: number): string {
  const time = Math.floor(seconds / 60) === 0 ? STATS_WORDS.noFocusSpoken : spokenTotal(seconds)
  return `${STATS_WORDS.days[weekdayOf(date)]}, ${STATS_WORDS.months[monthOf(date) - 1]} ${dayOfMonth(date)}, ${yearOf(date)}, ${time}`
}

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

// --- Keys (D-126) ---------------------------------------------------------------

/** The keys the grid handles: everything else does nothing, and goes on to the browser. */
const GRID_KEYS: ReadonlySet<string> = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'])

/** Is this one of the grid's keys? The page keeps its default (scrolling) from happening. */
export function isHeatMapKey(key: string): boolean {
  return GRID_KEYS.has(key)
}

/** A cell by its row and column, or null off the grid. */
function cellAt(view: HeatMapView, row: number, column: number): HeatCellView | null {
  return view.rows[row]?.[column] ?? null
}

/** The row (its weekday) and column (its week) of a date in the year's grid; the column may be off the grid. */
function positionOf(view: HeatMapView, date: string): { readonly row: number; readonly column: number } {
  return { row: weekdayOf(date), column: Math.floor((dayNumber(date) - dayNumber(view.rows[0][0].date)) / 7) }
}

/** The cell of a date, or null if the date isn't in the grid. */
export function heatMapCell(view: HeatMapView, date: string): HeatCellView | null {
  const { row, column } = positionOf(view, date)
  const cell = cellAt(view, row, column)
  return cell !== null && cell.date === date ? cell : null
}

/**
 * The grid's next day after a key (D-126), or null for no change. Up and
 * Down move a day, across a week's edge too (Down from a Saturday reaches
 * the Sunday after, Up from a Sunday the Saturday before, PR #23 review);
 * Left and Right move a week. A move onto a blank day or off the grid does
 * nothing: it never skips ahead. Home and End go to the first and
 * last day that can be focused. Any other key does nothing.
 */
export function heatMapKey(view: HeatMapView, day: string | null, key: string): string | null {
  if (day === null || !GRID_KEYS.has(key)) {
    return null
  }
  let next: string | null
  if (key === 'Home') {
    next = view.firstDay
  } else if (key === 'End') {
    next = view.lastDay
  } else if (key === 'ArrowUp' || key === 'ArrowDown') {
    // The day before or after, wherever it sits: across a week's edge, Down from a Saturday reaches the Sunday after.
    const target = heatMapCell(view, addDays(day, key === 'ArrowUp' ? -1 : 1))
    next = target?.focusable === true ? target.date : null
  } else {
    const { row, column } = positionOf(view, day)
    const target = cellAt(view, row, column + (key === 'ArrowLeft' ? -1 : 1))
    next = target !== null && target.focusable ? target.date : null
  }
  return next === day ? null : next
}

// --- The tooltip (D-126, D-134 notes) -------------------------------------------

/**
 * The one tooltip of the grid. It shows the day last hovered or moved to.
 * Hover changes it only once the pointer settles (HOVER_SETTLE_MS), so the
 * pointer can cross the 8 px between a day and its tooltip, over the day
 * above it, without the tooltip moving away (WCAG 1.4.13); the first hover
 * shows at once.
 */
export interface HeatTooltipState {
  /** What the pointer is over now: a day that can be focused, the tooltip, or neither. */
  readonly pointer: string | 'tooltip' | null
  /** The day the hover tooltip is for, once the pointer settled; null when none is. */
  readonly hovered: string | null
  /** What came last: a hover or a key move (a Tab into the grid counts as a key move). */
  readonly last: 'hover' | 'key'
  /** Esc hid it, until the next key move or hover. */
  readonly escaped: boolean
  /** The grid has keyboard focus (focus-visible). */
  readonly keyboard: boolean
}

export type HeatTooltipEvent =
  | { readonly type: 'pointer_day'; readonly date: string }
  | { readonly type: 'pointer_tooltip' }
  | { readonly type: 'pointer_none' }
  /** The pointer stayed HOVER_SETTLE_MS where it is. */
  | { readonly type: 'settle' }
  | { readonly type: 'key_move' }
  | { readonly type: 'escape' }
  | { readonly type: 'focus'; readonly keyboard: boolean }
  | { readonly type: 'blur' }

/** How long the pointer rests before a hover moves the tooltip, in ms. */
export const HOVER_SETTLE_MS = 120

export const HEAT_TOOLTIP_START: HeatTooltipState = { pointer: null, hovered: null, last: 'key', escaped: false, keyboard: false }

export function heatTooltipStep(state: HeatTooltipState, event: HeatTooltipEvent): HeatTooltipState {
  switch (event.type) {
    case 'pointer_day':
      // The first hover shows at once; a move to another day waits for the pointer to settle.
      return state.hovered === null ? { ...state, pointer: event.date, hovered: event.date, last: 'hover', escaped: false } : { ...state, pointer: event.date }
    case 'pointer_tooltip':
      return { ...state, pointer: 'tooltip' }
    case 'pointer_none':
      return { ...state, pointer: null }
    case 'settle':
      if (state.pointer === 'tooltip' || state.pointer === state.hovered) {
        return state
      }
      return state.pointer === null ? { ...state, hovered: null } : { ...state, hovered: state.pointer, last: 'hover', escaped: false }
    case 'key_move':
      return { ...state, last: 'key', escaped: false }
    case 'escape':
      return { ...state, escaped: true }
    case 'focus':
      return event.keyboard ? { ...state, keyboard: true, last: 'key' } : { ...state, keyboard: false }
    case 'blur':
      return { ...state, keyboard: false }
  }
}

/** Is a hover change waiting for the pointer to settle? */
export function heatTooltipWaiting(state: HeatTooltipState): boolean {
  return state.pointer !== 'tooltip' && state.pointer !== state.hovered
}

/**
 * The day the tooltip shows, or null: none after Esc; the day hovered if a
 * hover came last; otherwise the grid's day while the grid has keyboard
 * focus, else the day hovered. So when the pointer leaves, it goes back to
 * the grid's day if the grid has keyboard focus, and hides otherwise.
 */
export function heatTooltipDay(state: HeatTooltipState, gridDay: string | null): string | null {
  if (state.escaped) {
    return null
  }
  if (state.last === 'hover' && state.hovered !== null) {
    return state.hovered
  }
  return state.keyboard ? gridDay : state.hovered
}

/** A rectangle in the window's coordinates, in CSS px. */
export interface HeatRect {
  readonly left: number
  readonly top: number
  readonly right: number
  readonly bottom: number
}

/** Between the day and its tooltip, and the least room between the tooltip and either side of the window (D-109), in px. */
const TOOLTIP_GAP = 8
const WINDOW_EDGE = 16

/**
 * Where the tooltip goes (D-134 note), measured from the day's rectangle, so
 * no anchor positioning is needed: above the day, 8 px from it, its right
 * edge on the day's right edge; below the day when there isn't room above;
 * moved in to keep 16 px from both sides of the window.
 */
export function heatTooltipPlace(day: HeatRect, size: { readonly width: number; readonly height: number }, windowWidth: number): { readonly left: number; readonly top: number } {
  const above = day.top - TOOLTIP_GAP - size.height
  const top = above >= 0 ? above : day.bottom + TOOLTIP_GAP
  const left = Math.max(WINDOW_EDGE, Math.min(day.right - size.width, windowWidth - WINDOW_EDGE - size.width))
  return { left, top }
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
