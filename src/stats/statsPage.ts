/**
 * The words that more than one page's numbers use (spec 5; D-128, D-131), and
 * whether the sessions are still being read. Each page's own words and numbers
 * are in its own module: history.ts, tagPage.ts, today.ts and timerNumbers.ts.
 * Pure functions, so these rules are tested here (D-69).
 */

import type { SessionRecord } from '../timer/session.ts'
import type { StreakState } from './streaks.ts'

export const STATS_WORDS = {
  title: 'History',
  /** The title of a tag's page while the tag's name was never read (D-106), as the timer's pill says it. */
  unknownTag: 'Tag',
  today: 'Today',
  thisWeek: 'This week',
  shortDays: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
  days: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
  atRisk: 'at risk',
  /** While a streak is at risk (D-131). */
  keepItGoing: 'Focus today to keep it going.',
  /** A streak's length: "1 day", "12 days", "0 days". */
  day: 'day',
  daysUnit: 'days',
  months: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  shortMonths: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  /** A day's name in the grid ends "…, no focus" (D-126). */
  noFocusSpoken: 'no focus',
} as const

// --- Loading (D-134) ---------------------------------------------------------

/** What the page reads from the session log to know whether it can say anything yet. */
export interface StatsLog {
  /** The session log's status: 'opening', 'ready', 'unavailable', 'stepped_aside', and so on. */
  readonly status: string
  readonly sessions: readonly SessionRecord[] | null
  /** True until the first read of the sessions has settled. */
  readonly sessionsPending: boolean
}

/**
 * Nothing to show yet but the title (D-134): the sessions aren't read and
 * the database is still opening, or it is open and the first read is under
 * way. The line about trouble shows only once the database didn't open, the
 * first read failed or the tab stepped aside, so it never flashes at a normal
 * load. As Settings waits.
 */
export function statsPageLoading(log: StatsLog): boolean {
  return log.sessions === null && (log.status === 'opening' || (log.status === 'ready' && log.sessionsPending))
}

/** "1 day", "12 days", "0 days". */
export function daysText(days: number): string {
  return `${days} ${days === 1 ? STATS_WORDS.day : STATS_WORDS.daysUnit}`
}

/**
 * A streak as screen readers hear it, after `label`: "Current streak, 12
 * days", or while it is at risk "Current streak, 11 days, at risk. Focus today
 * to keep it going." (D-131). The pop-out says the same with the label
 * "Streak" (timerNumbers.ts, D-137).
 */
export function spokenStreak(label: string, days: number, state: StreakState): string {
  const spoken = `${label}, ${daysText(days)}`
  return state === 'at_risk' ? `${spoken}, ${STATS_WORDS.atRisk}. ${STATS_WORDS.keepItGoing}` : spoken
}
