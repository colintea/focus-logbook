/**
 * Stored sessions are untrusted (spec 9, D-127): every stat uses only the
 * records that pass the session checks. One that fails stays stored and is
 * left out of every stat. The caller warns in the console with the names of
 * the failed checks, never the records (slice 14).
 */

import type { SessionRecord } from '../timer/session.ts'
import { checkSessionRecord, type SessionCheck } from '../timer/validation.ts'

export interface UsableSessions {
  /** The records that passed, each rebuilt from its checked fields only. */
  readonly sessions: readonly SessionRecord[]
  /** One entry per record that failed: the first check it broke. No record data. */
  readonly failedChecks: readonly SessionCheck[]
}

/** Splits the records read from storage into usable sessions and the names of the checks the rest failed. */
export function usableSessions(records: readonly unknown[]): UsableSessions {
  const sessions: SessionRecord[] = []
  const failedChecks: SessionCheck[] = []
  for (const record of records) {
    const result = checkSessionRecord(record)
    if (result.ok) {
      sessions.push(result.value)
    } else {
      failedChecks.push(result.check)
    }
  }
  return { sessions, failedChecks }
}
