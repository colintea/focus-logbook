import type { BreakMode, TimerMode } from './validation.ts'

/**
 * The long-break cycle behind the session dots (spec 3.4; D-60, D-62).
 *
 * The count is kept with the local date it belongs to, so "each day starts
 * with empty dots" needs no midnight timer: a count from another date reads
 * as zero, and the next counted session starts again from one.
 */
export interface Cycle {
  /** The local date (YYYY-MM-DD) the count belongs to; null before the first counted session. */
  readonly localDate: string | null
  /** Counted sessions on that date since the last long break. */
  readonly count: number
}

export const NEW_CYCLE: Cycle = { localDate: null, count: 0 }

/**
 * Adds a counted session (15+ minutes focused, however it ended) on its local
 * date: the start date, so a session that crossed midnight fills a dot on the
 * day it started (D-11).
 */
export function addCountedSession(cycle: Cycle, localDate: string): Cycle {
  return cycle.localDate === localDate ? { localDate, count: cycle.count + 1 } : { localDate, count: 1 }
}

/**
 * The break to offer after a counted session. `>=` rather than `===`, so the
 * long break still comes after switching to a preset with a smaller
 * "long break after" in the middle of a cycle.
 */
export function nextBreakMode(cycle: Cycle, longBreakAfter: number): BreakMode {
  return cycle.count >= longBreakAfter ? 'long_break' : 'short_break'
}

/**
 * After a break, taken or skipped, or after an auto-ended session whose
 * 60-minute pause counts as the break that was due (D-65): a long break
 * empties the dots, a short break keeps them (D-62).
 */
export function afterBreak(cycle: Cycle, mode: BreakMode): Cycle {
  return mode === 'long_break' ? { localDate: cycle.localDate, count: 0 } : cycle
}

/** The count to show on a local date: zero on any other date than the count's own. */
export function countOn(cycle: Cycle, localDate: string): number {
  return cycle.localDate === localDate ? cycle.count : 0
}

/**
 * The dots the timer screen shows (D-67). During focus: the count on today's
 * local date. During a break: the count as the focus session before it left
 * it, whatever the date is now, so a long break offered just after midnight
 * still shows the dots that earned it. The cycle only changes when the break
 * ends, so the dots update when the next focus timer appears.
 */
export function dotsShown(cycle: Cycle, mode: TimerMode, today: string): number {
  return mode === 'focus' ? countOn(cycle, today) : cycle.count
}

/**
 * The focus session's number in the cycle: during focus, the session at
 * hand; during a break, the one that comes next. One more than the counted
 * sessions before it on today's local date, at most longBreakAfter (after a
 * switch to a preset with a smaller "long break after" mid-cycle, never
 * "session 3 of 2"). After a long break, or once the local date has changed,
 * the count starts again (D-62), so the session after a break isn't always
 * the frozen dots (D-67) plus one.
 */
export function focusSessionNumber(cycle: Cycle, mode: TimerMode, today: string, longBreakAfter: number): number {
  const before = mode === 'focus' ? cycle : afterBreak(cycle, mode)
  return Math.min(countOn(before, today) + 1, longBreakAfter)
}
