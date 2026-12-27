/**
 * Focused time per local date, and the totals built from it (spec 5; D-15,
 * D-34, D-63, D-127): today, this week, this month, this year, all time and
 * the last 7 days. The grid in History reads the same day totals.
 */

import type { SessionRecord } from '../timer/session.ts'
import { parseUtcSecond } from '../timer/validation.ts'
import { addDays, isWithin, monthEnd, monthStart, weekEnd, weekStart, yearEnd, yearOf, yearStart } from './dates.ts'

/** Seconds of focus per local date. A date with no sessions has no entry. */
export type DayTotals = ReadonlyMap<string, number>

type DaySession = Pick<SessionRecord, 'localDate' | 'stretches'>

/** Total length of a set of spans, in milliseconds, counting time covered by more than one only once. */
function unionLength(spans: { start: number; end: number }[]): number {
  spans.sort((a, b) => a.start - b.start)
  let total = 0
  let blockStart = Number.NaN
  let blockEnd = Number.NEGATIVE_INFINITY
  for (const { start, end } of spans) {
    // A span that starts where the block ends just touches it: no overlap.
    if (start >= blockEnd) {
      if (blockEnd > blockStart) {
        total += blockEnd - blockStart
      }
      blockStart = start
      blockEnd = end
    } else {
      blockEnd = Math.max(blockEnd, end)
    }
  }
  if (blockEnd > blockStart) {
    total += blockEnd - blockStart
  }
  return total
}

/**
 * Each local date's focused seconds: the length of the union of the running
 * stretches (D-63) of that date's sessions, so time from sessions that overlap
 * (two devices at once, D-15) counts once. Stretches are merged only between
 * sessions with the same local date, so time never moves to another day
 * (D-11, D-127). Without overlap a date's total is exactly the sum of its
 * sessions' focused seconds, since stretches add up to it (checked, spec 9).
 *
 * The sessions are assumed checked (usableSessions) and already filtered.
 */
export function dayTotals(sessions: readonly DaySession[]): DayTotals {
  const spansByDate = new Map<string, { start: number; end: number }[]>()
  for (const session of sessions) {
    let spans = spansByDate.get(session.localDate)
    if (spans === undefined) {
      spans = []
      spansByDate.set(session.localDate, spans)
    }
    for (const stretch of session.stretches) {
      const start = parseUtcSecond(stretch.start)
      const end = parseUtcSecond(stretch.end)
      if (start !== null && end !== null) {
        spans.push({ start, end })
      }
    }
  }
  const totals = new Map<string, number>()
  for (const [date, spans] of spansByDate) {
    totals.set(date, unionLength(spans) / 1000)
  }
  return totals
}

/** The seconds on one date (0 with no sessions). */
export function secondsOn(totals: DayTotals, date: string): number {
  return totals.get(date) ?? 0
}

/** The seconds on the dates from `first` to `last`, both included. */
export function secondsWithin(totals: DayTotals, first: string, last: string): number {
  let sum = 0
  for (const [date, seconds] of totals) {
    if (isWithin(date, first, last)) {
      sum += seconds
    }
  }
  return sum
}

export interface PeriodTotals {
  readonly today: number
  /** Sunday to Saturday, the week holding today (D-31). */
  readonly week: number
  /** The calendar month holding today. */
  readonly month: number
  /** The calendar year holding today. */
  readonly year: number
  readonly allTime: number
}

/**
 * The totals row (spec 5), in seconds, by stored local date compared with
 * `today`, the device's current local date. A session dated after today
 * counts on its own date: in this week, month or year if its date is in it,
 * and always in all time (D-127).
 */
export function periodTotals(totals: DayTotals, today: string): PeriodTotals {
  const year = yearOf(today)
  return {
    today: secondsOn(totals, today),
    week: secondsWithin(totals, weekStart(today), weekEnd(today)),
    month: secondsWithin(totals, monthStart(today), monthEnd(today)),
    year: secondsWithin(totals, yearStart(year), yearEnd(year)),
    allTime: [...totals.values()].reduce((sum, seconds) => sum + seconds, 0),
  }
}

export interface ChartDay {
  readonly date: string
  readonly seconds: number
  readonly isToday: boolean
}

/** The Last 7 days chart (D-34): the seven dates ending today, oldest first, days with no focus included. */
export function lastSevenDays(totals: DayTotals, today: string): readonly ChartDay[] {
  return Array.from({ length: 7 }, (_, index) => {
    const date = addDays(today, index - 6)
    return { date, seconds: secondsOn(totals, date), isToday: index === 6 }
  })
}
