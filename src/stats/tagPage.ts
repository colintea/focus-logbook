/**
 * The top of a tag's page (handoff 4.7; spec 5, 6.6; D-154, D-184): its
 * sentence and the last 7 days. Pure functions (D-69), over the same numbers
 * as History's (historyNumbers), worked out from this tag's sessions alone.
 *
 * Unlike History it never says "Focus today to keep it going.": you may
 * already have focused today on something else.
 */

import type { SessionRecord } from '../timer/session.ts'
import type { TimerView } from '../timer/timer.ts'
import { addDays, dayOfMonth, monthOf, yearOf } from './dates.ts'
import { HISTORY_WORDS, type HistoryNumbers, historyNumbers, type LinePart, strong, time, words } from './history.ts'
import { daysText, STATS_WORDS } from './statsPage.ts'
import { STREAK_SHOWN_FROM } from './streaks.ts'

/** The words only a tag's page has. */
export const TAG_PAGE_WORDS = {
  inAll: 'in all',
  lastUsed: 'last used',
  /** Before the first session with this tag. */
  empty: (name: string): string => `Nothing here yet. Sessions you tag with ${name} show up on this page.`,
  /** The title's field, for screen readers. */
  name: 'Tag name',
  start: 'Start a session',
  /** The button with the three dots: its name and its tooltip. */
  options: 'Tag options',
  rename: 'Rename',
  delete: 'Delete tag',
} as const

/**
 * Start a session shows (D-172, D-186): only while the tags can be read, in the
 * tab with the timer, and not while a session runs or is paused. On a break it
 * does: it skips it.
 */
export function startShown(readable: boolean, { hasTimer, view }: { readonly hasTimer: boolean; readonly view: Pick<TimerView, 'mode' | 'status'> }): boolean {
  return readable && hasTimer && !(view.mode === 'focus' && view.status !== 'idle')
}

/** The sessions with exactly this tag. */
export function sessionsWithTag(sessions: readonly SessionRecord[], tagId: string): readonly SessionRecord[] {
  return sessions.filter((session) => session.tagId === tagId)
}

export interface TagNumbers extends Pick<HistoryNumbers, 'totals' | 'weekSeconds' | 'streak' | 'bars'> {
  /** Everything ever, in focused seconds, overlap between its sessions counted once. */
  readonly allSeconds: number
  /** The date of its last session, one dated after today included. */
  readonly lastDate: string
  /** Its last session is in the last 7 days, today included, or dated after today, however far ahead (D-184). */
  readonly isRecent: boolean
}

/** The numbers of a tag's own sessions, or null before the first one. */
export function tagNumbers(sessions: readonly SessionRecord[], today: string): TagNumbers | null {
  const numbers = historyNumbers(sessions, today)
  if (numbers === null) {
    return null
  }
  const { totals, weekSeconds, streak, bars } = numbers
  const lastDate = [...totals.keys()].reduce((last, date) => (date > last ? date : last))
  return {
    totals,
    weekSeconds,
    streak,
    bars,
    allSeconds: [...totals.values()].reduce((sum, seconds) => sum + seconds, 0),
    lastDate,
    isRecent: lastDate >= addDays(today, -6),
  }
}

/** "October 14", or "December 14, 2026" when that isn't this year (D-184). */
function dateText(date: string, today: string): string {
  const day = `${STATS_WORDS.months[monthOf(date) - 1]} ${dayOfMonth(date)}`
  return yearOf(date) === yearOf(today) ? day : `${day}, ${yearOf(date)}`
}

/**
 * The line under the title:
 * - "2h 5m this week, and 2 days in a row. 55h 25m in all.", or without a
 *   streak of 2 days "15m this week, 12h 5m in all.". Nothing this week is
 *   "Nothing yet", in place of the time.
 * - Not used in the last 7 days: "2h 5m in all, last used October 14."
 * - Never used: "Nothing here yet. Sessions you tag with Piano show up on this page."
 */
export function tagSentence(name: string, numbers: Omit<TagNumbers, 'totals' | 'bars'> | null, today: string): readonly LinePart[] {
  if (numbers === null) {
    return [words(TAG_PAGE_WORDS.empty(name))]
  }
  const { weekSeconds, streak, allSeconds, lastDate, isRecent } = numbers
  if (!isRecent) {
    return [time(allSeconds), words(` ${TAG_PAGE_WORDS.inAll}, ${TAG_PAGE_WORDS.lastUsed} ${dateText(lastDate, today)}.`)]
  }
  const week = weekSeconds === 0 ? strong(HISTORY_WORDS.nothingYet) : time(weekSeconds)
  const inAll = [time(allSeconds), words(` ${TAG_PAGE_WORDS.inAll}.`)]
  return streak.days < STREAK_SHOWN_FROM
    ? [week, words(` ${HISTORY_WORDS.thisWeek}, `), ...inAll]
    : [week, words(` ${HISTORY_WORDS.thisWeek}, ${HISTORY_WORDS.and} `), strong(daysText(streak.days)), words(` ${HISTORY_WORDS.inARow} `), ...inAll]
}
