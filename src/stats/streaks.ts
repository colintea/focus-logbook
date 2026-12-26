/**
 * Current and longest streak (spec 4; D-12, D-125, D-127). A streak day is a
 * local date with at least one counted session; every saved session is
 * counted (D-07), so the dates of the (filtered) sessions are the streak days.
 */

import { dayNumber } from './dates.ts'

/** going: the latest streak day is today; at_risk: it is yesterday; none: older, or no streak days. */
export type StreakState = 'going' | 'at_risk' | 'none'

export interface CurrentStreak {
  readonly days: number
  readonly state: StreakState
}

export interface Streaks {
  readonly current: CurrentStreak
  readonly longest: number
}

/** A streak is mentioned at all, and worth a reminder, from this many days (D-159). */
export const STREAK_SHOWN_FROM = 2

/** Length of the run of consecutive day numbers in `days` that ends at `last`. */
function runEndingAt(days: ReadonlySet<number>, last: number): number {
  let length = 0
  while (days.has(last - length)) {
    length += 1
  }
  return length
}

/**
 * How many days after today a streak day can be dated and still count as
 * today for the current streak (D-127). Time zones run from UTC+14 to
 * UTC−12, 26 hours apart, so a session saved before flying west can be dated
 * at most 2 days after the device's current local date. A date further ahead
 * can only come from a wrong clock: counted as today, it would fill "today"
 * every day until its date, and the streak could never break.
 */
const MAX_DAYS_AHEAD_AS_TODAY = 2

/**
 * The current streak: consecutive streak days counted back from today, if
 * today is one (going), or from yesterday (at risk); otherwise 0. A streak
 * day dated 1 or 2 days after today counts as today (spec 4, D-127), so it
 * keeps the streak going; one dated further ahead is left out of the current
 * streak (it still counts on its own date everywhere else).
 */
export function currentStreak(dates: Iterable<string>, today: string): CurrentStreak {
  const todayNumber = dayNumber(today)
  const days = new Set<number>()
  for (const date of dates) {
    const day = dayNumber(date)
    if (day - todayNumber <= MAX_DAYS_AHEAD_AS_TODAY) {
      days.add(Math.min(day, todayNumber))
    }
  }
  if (days.has(todayNumber)) {
    return { days: runEndingAt(days, todayNumber), state: 'going' }
  }
  if (days.has(todayNumber - 1)) {
    return { days: runEndingAt(days, todayNumber - 1), state: 'at_risk' }
  }
  return { days: 0, state: 'none' }
}

/**
 * The longest run of consecutive streak days ever, each on its own date,
 * future-dated days included. Never shorter than the current streak: a
 * future-dated day that counts as today can make the current run one longer
 * than any run of stored dates.
 */
export function streaks(dates: Iterable<string>, today: string): Streaks {
  const dateList = [...dates]
  const dayNumbers = [...new Set(dateList.map(dayNumber))].sort((a, b) => a - b)
  let longest = 0
  let run = 0
  for (let index = 0; index < dayNumbers.length; index += 1) {
    run = index > 0 && dayNumbers[index] === dayNumbers[index - 1] + 1 ? run + 1 : 1
    longest = Math.max(longest, run)
  }
  const current = currentStreak(dateList, today)
  return { current, longest: Math.max(longest, current.days) }
}
