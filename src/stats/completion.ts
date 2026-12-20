/**
 * Counted sessions and the completion rate (spec 5, D-127): all time, after
 * the tag filter, whatever year the heat map shows. Overlap doesn't change
 * either: each saved session counts once, overlapping or not.
 */

import type { SessionRecord } from '../timer/session.ts'

export interface Completion {
  /** Saved sessions: every saved session is a counted one (D-07). */
  readonly counted: number
  /** Sessions that ended as `completed`, rounded down to a whole percent; null with no sessions ("—"). */
  readonly ratePercent: number | null
}

/**
 * Rounded down, so 199 of 200 is 99 and 100 means every session completed.
 * Integer arithmetic, so no fraction is lost to floating point.
 */
export function completion(sessions: readonly Pick<SessionRecord, 'outcome'>[]): Completion {
  const counted = sessions.length
  if (counted === 0) {
    return { counted, ratePercent: null }
  }
  const completed = sessions.filter((session) => session.outcome === 'completed').length
  return { counted, ratePercent: Math.floor((completed * 100) / counted) }
}
