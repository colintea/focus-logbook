/**
 * What Today shows around the card (spec 6.2, 6.10; handoff 4.2, 4.13, 4.15;
 * D-159, D-162, D-170, D-175): the one line under it, whether the Finished
 * list and today's total can show, and when the page goes quiet. Pure
 * functions over the session log and the timer, so these rules are tested
 * here and the page and the shell only render the result (D-69).
 */

import { daysText, STATS_WORDS } from '../stats/statsPage.ts'
import { isOutOfDate, type SessionLogSnapshot, type TimerPagePhase } from '../storage/sessionLog.ts'
import type { TimerView } from '../timer/timer.ts'
import type { ShownPage } from './pages.ts'
import { NOTHING_SLOW, type SlowLoading, type TroubleLine, troubleLine, type TroubleLog } from './troubleLine.ts'

export const AROUND_CARD_WORDS = {
  /** Before the first finished session ever. */
  firstVisit: 'Finished sessions show up here.',
  /** After "3 days": "3 days in a row. Focus today to keep it going." */
  inARow: `in a row. ${STATS_WORDS.keepItGoing}`,
} as const

/** The quiet line under the card: where sessions will show up, or the streak that needs you today. */
export type CardLine =
  | { readonly kind: 'first_visit' }
  /** `days` is "3 days", which is semibold. */
  | { readonly kind: 'streak'; readonly days: string }

/** The streak is worth a reminder, and a mention at all, from this many days (D-159). */
const STREAK_FROM = 2

export interface AroundCard {
  /** What is wrong, under the card (troubleLine.ts), or null. It wins over `line`: only one shows at a time. */
  readonly trouble: TroubleLine | null
  /** The words of `trouble`, or null. */
  readonly message: string | null
  readonly line: CardLine | null
  /**
   * The sessions for the Finished list, or null while there is none: they
   * can't be read, they are being loaded again, or this tab is out of date.
   * Out of date with the timer, it lists only what finished here and isn't
   * saved (D-170).
   */
  readonly sessions: SessionLogSnapshot['sessions']
  /** Today's total can show: `sessions` are all of today's, and not only what finished here. */
  readonly totalShown: boolean
  /**
   * The card shows, or the notice in its place. The sessions are read before
   * the saved timer, so the list and the line wait for this: shown first, they
   * would be pushed down by the card.
   */
  readonly cardShown: boolean
}

/** What the page reads from the session log. */
export type AroundCardLog = TroubleLog & Pick<SessionLogSnapshot, 'streak' | 'finishedHere'>

function cardLine({ sessions, streak }: Pick<AroundCardLog, 'sessions' | 'streak'>): CardLine | null {
  if (sessions === null) {
    return null
  }
  if (sessions.length === 0) {
    return { kind: 'first_visit' }
  }
  // At risk only while no session dated today is saved, or dated a day or two ahead (D-127): it changes when one is saved, not when one starts.
  return streak?.state === 'at_risk' && streak.days >= STREAK_FROM ? { kind: 'streak', days: daysText(streak.days) } : null
}

/**
 * The sessions as a page may show them, or null for none: in an out-of-date
 * tab the last ones read could be old, and while Try again says "Loading your
 * sessions" there are none yet (D-170, D-176).
 */
export function shownSessions(log: Pick<SessionLogSnapshot, 'status' | 'tab' | 'trying' | 'sessions'>): SessionLogSnapshot['sessions'] {
  return isOutOfDate(log) || log.trying === 'loading' ? null : log.sessions
}

export function aroundCard(log: AroundCardLog, phase: TimerPagePhase, slow: SlowLoading = NOTHING_SLOW): AroundCard {
  const trouble = troubleLine(log, 'today', phase, slow)
  const isOld = isOutOfDate(log)
  const sessions = isOld && phase === 'ready' ? log.finishedHere : shownSessions(log)
  const cardShown = phase !== 'loading'
  return {
    trouble,
    message: trouble?.text ?? null,
    line: cardShown && trouble === null ? cardLine({ sessions, streak: log.streak }) : null,
    sessions,
    totalShown: sessions !== null && !isOld,
    cardShown,
  }
}

/**
 * The page goes quiet: on Today, while the clock of the timer in this tab
 * runs, on a break too (D-156, D-175). Not while it is paused or hasn't
 * started, on another page, or for another tab's clock. Which parts fade is
 * in quiet.css.
 */
export function isQuiet(page: ShownPage, phase: TimerPagePhase, view: Pick<TimerView, 'status'>): boolean {
  return page.kind === 'today' && phase === 'ready' && view.status === 'running'
}
