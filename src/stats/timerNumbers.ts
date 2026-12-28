/**
 * The numbers around the timer: today's total at the top of the Today page
 * and in the sidebar, and the streak under the card (spec 6.2, 3.5; D-82,
 * D-131, D-137). One pure function works them out from the checked sessions
 * History uses too (D-135), with the same code as that page, so the two
 * always match; the session log calls it after each read of the sessions and
 * when the local date changes, never at a tick. They always count all tags, a
 * deleted or unknown one like any other (D-125).
 */

import type { SessionRecord } from '../timer/session.ts'
import { type CurrentStreak, currentStreak } from './streaks.ts'
import { todayTotalSeconds } from './today.ts'

export interface TimerNumbers {
  /** Today's total in seconds, overlap counted once (D-82, D-135). */
  readonly todaySeconds: number
  /** The current streak, as in History. */
  readonly streak: CurrentStreak
}

/**
 * The numbers for `today`, the device's current local date. A session belongs
 * to the day it started (D-11), so one started at 23:50 and saved at 00:20
 * leaves the new day without a streak day. The sessions are assumed checked
 * (usableSessions), as dayTotals assumes.
 */
export function timerNumbers(sessions: readonly Pick<SessionRecord, 'localDate' | 'stretches'>[], today: string): TimerNumbers {
  return {
    todaySeconds: todayTotalSeconds(sessions, today),
    streak: currentStreak(
      sessions.map((session) => session.localDate),
      today,
    ),
  }
}
