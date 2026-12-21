/**
 * The numbers beside the timer: the footer's Today and Streak and the
 * pop-out's Today, This week, Streak and Sessions today (spec 6.2, 6.5; D-82,
 * D-121, D-131, D-133, D-137). One pure function works them out from the
 * checked sessions the Stats page uses too (D-135), with the same code as
 * that page on All tags, so the two always match; the session log calls it
 * after each read of the sessions and when the local date changes, never at a
 * tick. There is no tag filter here: they always count all tags, a deleted or
 * unknown one like any other (D-125).
 */

import type { SessionRecord } from '../timer/session.ts'
import { dayTotals, periodTotals } from './dayTotals.ts'
import { daysText, spokenStreak } from './statsPage.ts'
import { type CurrentStreak, currentStreak } from './streaks.ts'
import { todaySessionCount, todayTotalSeconds } from './today.ts'

export interface TimerNumbers {
  /** Today's total in seconds, overlap counted once (D-82, D-135). */
  readonly todaySeconds: number
  /** How many sessions have today's local date (D-121). */
  readonly todaySessions: number
  /** This week's seconds, Sunday to Saturday, as the Stats page's This week on All tags. */
  readonly weekSeconds: number
  /** The current streak, as the Stats page's on All tags. */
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
    todaySessions: todaySessionCount(sessions, today),
    weekSeconds: periodTotals(dayTotals(sessions), today).week,
    streak: currentStreak(
      sessions.map((session) => session.localDate),
      today,
    ),
  }
}

/** The streak's words beside the timer (D-131, D-137). */
export const TIMER_STREAK_WORDS = {
  /** Its label, in the footer and the pop-out, and the start of what screen readers hear. */
  streak: 'Streak',
  /** Only while the streak is at risk: after its value in the footer, after its label in the pop-out. */
  focusToday: 'focus today',
  /** Between Today and Streak, and before "focus today". Never read out. */
  separator: '·',
} as const

/** The streak beside the timer, for the footer and the pop-out. */
export interface TimerStreakView {
  /** "Streak". */
  readonly label: string
  /** "12 days", "1 day", "0 days". */
  readonly value: string
  /** The value is in the accent, going or at risk; in primary text at 0 (D-137). */
  readonly accent: boolean
  /** "· focus today", only while the streak is at risk; otherwise null (D-131). */
  readonly atRiskWords: string | null
  /** "Streak, 12 days", or "Streak, 11 days, at risk. Focus today to keep it going." */
  readonly spoken: string
}

export function timerStreakView({ days, state }: CurrentStreak): TimerStreakView {
  return {
    label: TIMER_STREAK_WORDS.streak,
    value: daysText(days),
    accent: state !== 'none',
    atRiskWords: state === 'at_risk' ? `${TIMER_STREAK_WORDS.separator} ${TIMER_STREAK_WORDS.focusToday}` : null,
    spoken: spokenStreak(TIMER_STREAK_WORDS.streak, days, state),
  }
}
