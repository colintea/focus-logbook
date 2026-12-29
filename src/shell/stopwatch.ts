/**
 * The stopwatch beside Focus, in the sidebar and in the page's title (spec
 * 6.2; handoff 3.5, 4.1; D-193): its color, and how much of its face is still
 * filled. One pure function for both places, so they always show the same,
 * and it goes by the share of the length that the progress bar shows, so it
 * agrees with that too (D-69).
 *
 * Here and not in src/timer, because which tab has the timer comes from the
 * session log (D-84).
 */

import type { TimerPagePhase } from '../storage/sessionLog.ts'
import type { TimerView } from '../timer/timer.ts'

export interface Stopwatch {
  /** Green, from the moment a break is on offer; gold otherwise. */
  readonly isBreak: boolean
  /** The part of the face that is still filled, as a path in the icon's box of 18 by 18, or null for nothing left. */
  readonly face: string | null
}

/** The face's center and radius in the icon's box. */
const X = 9
const Y = 10.4
const R = 3.75

const FULL_FACE = `M${X} ${Y - R}a${R} ${R} 0 1 1 0 ${2 * R}a${R} ${R} 0 1 1 0-${2 * R}z`

/** What is left, from the hand around to the top: the hand sweeps clockwise and clears the face behind it. */
function faceWith(left: number): string | null {
  if (left > 0.999) {
    return FULL_FACE
  }
  if (left < 0.004) {
    return null
  }
  const angle = (1 - left) * 2 * Math.PI
  const handX = (X + R * Math.sin(angle)).toFixed(2)
  const handY = (Y - R * Math.cos(angle)).toFixed(2)
  return `M${X} ${Y}L${handX} ${handY}A${R} ${R} 0 ${left > 0.5 ? 1 : 0} 1 ${X} ${Y - R}z`
}

/**
 * Full and gold unless this tab has the timer and has read it: the page's
 * phase comes first, because a tab without the timer still holds a timer's
 * state, and it isn't the one that runs.
 */
export function stopwatchOf(phase: TimerPagePhase, view: Pick<TimerView, 'mode' | 'progress'>): Stopwatch {
  if (phase !== 'ready') {
    return { isBreak: false, face: FULL_FACE }
  }
  return { isBreak: view.mode !== 'focus', face: faceWith(1 - view.progress) }
}
