import { useState } from 'react'
import { sessionsToCount } from '../stats/history.ts'
import type { SessionRecord } from '../timer/session.ts'

/** The sessions a page's numbers are worked out from: the same ones as before until a session's times change (sessionsToCount). */
export function useSessionsToCount(sessions: readonly SessionRecord[] | null): readonly SessionRecord[] | null {
  const [last, setLast] = useState<readonly SessionRecord[] | null>(null)
  const counted = sessionsToCount(last, sessions)
  if (counted !== last) {
    setLast(counted)
  }
  return counted
}
