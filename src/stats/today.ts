/**
 * Today's total in the timer footer (spec 6.2, D-82): the focused time of the
 * sessions saved with today's local date. Pure functions: the sessions and
 * today's date are passed in, so tests pick both.
 *
 * Stats are calculated from stored sessions, never kept as running counters
 * (spec 5), so this is a sum over saved records each time.
 */

import type { SessionRecord } from '../timer/session.ts'

/**
 * The focused seconds of the sessions whose local date is `today`, the
 * device's current local date (D-10, D-11). A session belongs to the day it
 * started, so one that crossed midnight isn't in the new day's total. Seconds
 * are summed first; rounding happens only when the total is shown, so no
 * session loses part of a minute (two 15:30 sessions make 31:00).
 */
export function todayTotalSeconds(
  sessions: readonly Pick<SessionRecord, 'localDate' | 'focusedSeconds'>[],
  today: string,
): number {
  return sessions
    .filter((session) => session.localDate === today)
    .reduce((sum, session) => sum + session.focusedSeconds, 0)
}

/** A total as shown in the footer: whole minutes, rounded down. `0m`, `59m`, `1h`, `1h 5m`, `1h 15m` (D-82). */
export function formatTotal(seconds: number): string {
  const minutes = Math.floor(seconds / 60)
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  if (hours === 0) {
    return `${rest}m`
  }
  return rest === 0 ? `${hours}h` : `${hours}h ${rest}m`
}
