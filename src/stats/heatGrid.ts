/**
 * What a grid of days is, whichever days it shows (spec 5; D-124, D-126): a
 * day's square and its spoken name, the keys that move through the days, and
 * the rules of the tooltip. History's half year (history.ts) and the old
 * year on a tag's page (heatMapView.ts, until slice R8) both use it, and
 * HeatGrid.tsx draws both. Pure functions (D-69): no clock, no storage, no
 * machine time zone. Weekdays come from dates.ts, never from a Date object.
 */

import { addDays, dayNumber, dayOfMonth, monthOf, weekdayOf, yearOf } from './dates.ts'
import type { HeatLevel } from './heatMap.ts'
import { STATS_WORDS } from './statsPage.ts'
import { spokenTotal } from './today.ts'

/** A square of the grid. Blank days (days after today with nothing dated, and in the old year the neighboring years) draw nothing and can't be focused. */
export type HeatCellView =
  | { readonly focusable: false; readonly date: string; readonly level: null }
  | {
      readonly focusable: true
      readonly date: string
      readonly level: HeatLevel
      /** Its accessible name: "Saturday, December 19, 2026, 1 hour 15 minutes", or "…, no focus" (D-126). */
      readonly name: string
      /** "Dec 4, 50m" in History (D-153); "Sat, Dec 19 · 1h 15m" in the old year (D-126). */
      readonly tooltip: string
    }

/** The days a grid shows. */
export interface HeatDays {
  /** Seven rows, Sunday to Saturday (D-31), each with a cell per week: the DOM draws rows as rows (D-126). */
  readonly rows: readonly (readonly HeatCellView[])[]
  /** The first and last days that can be focused (Home and End), or null if none can. */
  readonly firstDay: string | null
  readonly lastDay: string | null
}

/** "Saturday, December 19, 2026, 1 hour 15 minutes", or "Saturday, December 19, 2026, no focus". */
export function heatDayName(date: string, seconds: number): string {
  const time = Math.floor(seconds / 60) === 0 ? STATS_WORDS.noFocusSpoken : spokenTotal(seconds)
  return `${STATS_WORDS.days[weekdayOf(date)]}, ${STATS_WORDS.months[monthOf(date) - 1]} ${dayOfMonth(date)}, ${yearOf(date)}, ${time}`
}

// --- Keys (D-126) ---------------------------------------------------------------

/** The keys the grid handles: everything else does nothing, and goes on to the browser. */
const GRID_KEYS: ReadonlySet<string> = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'])

/** Is this one of the grid's keys? The page keeps its default (scrolling) from happening. */
export function isHeatMapKey(key: string): boolean {
  return GRID_KEYS.has(key)
}

/** A cell by its row and column, or null off the grid. */
function cellAt(view: HeatDays, row: number, column: number): HeatCellView | null {
  return view.rows[row]?.[column] ?? null
}

/** The row (its weekday) and column (its week) of a date in the grid; the column may be off the grid. */
function positionOf(view: HeatDays, date: string): { readonly row: number; readonly column: number } {
  return { row: weekdayOf(date), column: Math.floor((dayNumber(date) - dayNumber(view.rows[0][0].date)) / 7) }
}

/** The cell of a date, or null if the date isn't in the grid. */
export function heatMapCell(view: HeatDays, date: string): HeatCellView | null {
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
export function heatMapKey(view: HeatDays, day: string | null, key: string): string | null {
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
