/**
 * What the shell's region for the timer holds (spec 6.8, D-190): everything
 * the timer says in the main window, on every page and in distraction-free,
 * and the shell's own "Undone" and "Distraction-free on". There is one such
 * region, always in the page, so each thing is said once, also when it happens
 * on one page and shows on another.
 *
 * One thing waits. After an hour on pause Today shows a line about it, which
 * is read out from the region for trouble, a moment after the timer noticed.
 * Where that line shows it is all that is said. Anywhere else, or when another
 * line takes its place, the timer says it in its own words, LINE_WAIT_MS later.
 */

import { pauseEndOf } from '../storage/sessionLog.ts'
import type { TimerSnapshot } from '../timer/timerStore.ts'

/** How long the timer's words about an hour on pause wait for the line: the session has to be saved first, and Today may only just open. */
export const LINE_WAIT_MS = 1000

export interface Said {
  readonly text: string
  /** One more with everything that is said, so the same words are read out again (statusRegion.ts). */
  readonly count: number
  /** The timer's words about an hour on pause, while its line may still come; or null. */
  readonly waits: string | null
}

export type SaidEvent =
  | { readonly type: 'timer_says'; readonly text: string }
  /** The same about an hour on pause. */
  | { readonly type: 'timer_says_unless_line'; readonly text: string }
  /** The timer left this tab: its last words go. */
  | { readonly type: 'timer_gone' }
  /** The shell's own words. */
  | { readonly type: 'say'; readonly text: string }
  /** The line about an hour on pause shows. */
  | { readonly type: 'line_shows' }
  /** LINE_WAIT_MS went by without it. */
  | { readonly type: 'time_up' }

type SaidByTimer = Pick<TimerSnapshot, 'announcement' | 'announcementCount' | 'loaded' | 'endCount' | 'lastEnd'>

/** The region as the app opens. */
export function saidAtStart({ announcement, loaded }: Pick<SaidByTimer, 'announcement' | 'loaded'>): Said {
  return { text: loaded ? announcement : '', count: 0, waits: null }
}

/** What a change of the timer means for the region, or null when it said nothing. */
export function timerSays(before: SaidByTimer, after: SaidByTimer): SaidEvent | null {
  if (!after.loaded) {
    return before.loaded ? { type: 'timer_gone' } : null
  }
  if (after.announcementCount === before.announcementCount) {
    return null
  }
  const isPauseEnd = after.endCount !== before.endCount && pauseEndOf(after.lastEnd) !== null
  return { type: isPauseEnd ? 'timer_says_unless_line' : 'timer_says', text: after.announcement }
}

/** The region after something happened; the same object when nothing changes. */
export function saidStep(said: Said, event: SaidEvent): Said {
  switch (event.type) {
    case 'timer_says':
      return { text: event.text, count: said.count + 1, waits: null }
    case 'timer_says_unless_line':
      return { ...said, waits: event.text }
    case 'timer_gone':
      return { ...said, text: '', waits: null }
    case 'say':
      return { ...said, text: event.text, count: said.count + 1 }
    case 'line_shows':
      return said.waits === null ? said : { ...said, waits: null }
    case 'time_up':
      return said.waits === null ? said : { text: said.waits, count: said.count + 1, waits: null }
  }
}
