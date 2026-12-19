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

/**
 * How many sessions are saved with today's local date (D-121): the pop-out's
 * Sessions today. The same day rule as the total: a session belongs to the
 * day it started, so one that crossed midnight isn't counted on the new day.
 */
export function todaySessionCount(sessions: readonly Pick<SessionRecord, 'localDate'>[], today: string): number {
  return sessions.filter((session) => session.localDate === today).length
}

/** Whole hours and the minutes left over, with the seconds rounded down. */
function hoursAndMinutes(seconds: number): { readonly hours: number; readonly minutes: number } {
  const minutes = Math.floor(seconds / 60)
  return { hours: Math.floor(minutes / 60), minutes: minutes % 60 }
}

/** A total as shown in the footer: whole minutes, rounded down. `0m`, `59m`, `1h`, `1h 5m`, `1h 15m` (D-82). */
export function formatTotal(seconds: number): string {
  const { hours, minutes } = hoursAndMinutes(seconds)
  if (hours === 0) {
    return `${minutes}m`
  }
  return minutes === 0 ? `${hours}h` : `${hours}h ${minutes}m`
}

const count = (value: number, unit: string): string => `${value} ${unit}${value === 1 ? '' : 's'}`

/**
 * The same total in words, for screen readers, which would read `1h 15m` as
 * letters: `0 minutes`, `1 minute`, `1 hour 15 minutes`, `2 hours`.
 */
export function spokenTotal(seconds: number): string {
  const { hours, minutes } = hoursAndMinutes(seconds)
  if (hours === 0) {
    return count(minutes, 'minute')
  }
  return minutes === 0 ? count(hours, 'hour') : `${count(hours, 'hour')} ${count(minutes, 'minute')}`
}
