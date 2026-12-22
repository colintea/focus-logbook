/**
 * What the sidebar shows (spec 6.6; handoff 4.1, 4.13): its rows, the time
 * beside each, and which one is the page you're on. A pure function over the
 * session log, the timer and the page, so these rules are tested here and the
 * sidebar only renders them (D-69).
 *
 * The times come from the session log, which works them out after a read of
 * the sessions or a date change, never at each second; only the clock changes
 * with the timer.
 */

import { formatTotal, spokenTotal } from '../stats/today.ts'
import { isOutOfDate, type SessionLogSnapshot, type TimerPagePhase } from '../storage/sessionLog.ts'
import { formatClock, tabTitle } from '../timer/display.ts'
import type { TimerView } from '../timer/timer.ts'
import type { ShownPage } from './pages.ts'

/** The words of the sidebar and the buttons at the top of every page. */
export const SHELL_WORDS = {
  /** The sidebar's accessible name. */
  navigation: 'Main',
  /** The list of tags. */
  tags: 'Tags',
  newTag: 'New tag',
  /** The button at the top left of a narrow window: its name and its tooltip. */
  openSidebar: 'Open the sidebar',
  sidebar: 'Sidebar',
  /** The dimmed page behind the panel. */
  closeSidebar: 'Close the sidebar',
} as const

/** A session or break running or paused in this tab. */
export interface RunningClock {
  /** The remaining time as the timer shows it: "24:13". */
  readonly time: string
  /** Blue for focus, green for a break (D-33). */
  readonly tone: 'focus' | 'break'
  /** The browser tab's title: "24:13 · Focus", "Paused · 24:13 · Focus" (D-68). */
  readonly tabTitle: string
}

/**
 * The clock the sidebar, the button's neighbor and the browser tab show, so
 * the three always agree. Null when nothing is under way here: before a
 * session, with a break only on offer, and in a tab without the timer.
 */
export function runningClock(phase: TimerPagePhase, view: Pick<TimerView, 'mode' | 'status' | 'remainingSeconds'>): RunningClock | null {
  if (phase !== 'ready' || view.status === 'idle') {
    return null
  }
  return { time: formatClock(view.remainingSeconds), tone: view.mode === 'focus' ? 'focus' : 'break', tabTitle: tabTitle(view) }
}

/** A time beside a row, as shown and as screen readers hear it: "1h 55m", "1 hour 55 minutes". */
export interface RowTime {
  readonly text: string
  readonly spoken: string
}

export interface SidebarTag {
  readonly tagId: string
  readonly name: string
  readonly current: boolean
  /** Its time today, or null for none. */
  readonly time: RowTime | null
}

export interface SidebarView {
  /** `time` is today's total, or the clock while it runs and you're on another page; null for a blank. */
  readonly today: { readonly current: boolean; readonly time: RowTime | null }
  readonly history: { readonly current: boolean }
  /** A to Z (D-102). */
  readonly tags: readonly SidebarTag[]
  readonly newTag: boolean
  readonly settings: { readonly current: boolean }
}

/** What the sidebar reads from the session log. */
export type SidebarLog = Pick<SessionLogSnapshot, 'status' | 'tab' | 'sessions' | 'todaySeconds' | 'tagSecondsToday' | 'tags' | 'lastReadTags'>

/** A total beside a row: blank at zero, and while the sessions can't be read. */
function totalTime(seconds: number | null | undefined): RowTime | null {
  return seconds === null || seconds === undefined || seconds === 0 ? null : { text: formatTotal(seconds), spoken: spokenTotal(seconds) }
}

/**
 * - Today: the clock while a session or break is under way in this tab and
 *   you're on another page, otherwise today's total.
 * - The tags and New tag are left out while the sessions or the tags can't be
 *   read. An out-of-date tab keeps the tags it last read, without their times
 *   and without New tag, since it can't change them (handoff 4.13).
 * - New tag stays at 30 tags for now: it opens the old Tags page, the only
 *   place to rename and delete tags until slice R8.
 */
export function sidebarView(page: ShownPage, clock: RunningClock | null, log: SidebarLog): SidebarView {
  const onToday = page.kind === 'today'
  const outOfDate = isOutOfDate(log)
  const readable = !outOfDate && log.sessions !== null && log.tags !== null
  const listed = outOfDate ? (log.tags ?? log.lastReadTags) : readable ? log.tags : null
  return {
    today: { current: onToday, time: clock !== null && !onToday ? { text: clock.time, spoken: clock.time } : totalTime(log.todaySeconds) },
    history: { current: page.kind === 'history' },
    tags: (listed ?? []).map((tag) => ({
      tagId: tag.id,
      name: tag.name,
      current: page.kind === 'tag' && page.tagId === tag.id,
      time: readable ? totalTime(log.tagSecondsToday?.get(tag.id)) : null,
    })),
    newTag: readable,
    settings: { current: page.kind === 'settings' },
  }
}
