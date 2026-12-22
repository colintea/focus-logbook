/**
 * Stored sessions are untrusted (spec 9, D-127): every stat uses only the
 * records that pass the session checks. One that fails stays stored and is
 * left out of every stat. The session log warns in the console with how many
 * and the names of the failed checks (leftOutWarning), never a record or any
 * field of one (D-135).
 *
 * A deleted session passes the checks and stays stored, but counts nowhere:
 * not in a total, a bar, the heat map, a streak or a tag (D-148). It is left
 * out here, so nothing that counts sessions ever sees one, and without a
 * warning, because nothing is wrong with it.
 */

import type { SessionRecord } from '../timer/session.ts'
import { checkSessionRecord, type SessionCheck } from '../timer/validation.ts'

export interface UsableSessions {
  /** The records that passed and aren't deleted, each rebuilt from its checked fields only. */
  readonly sessions: readonly SessionRecord[]
  /** One entry per record that failed: the first check it broke. No record data. */
  readonly failedChecks: readonly SessionCheck[]
}

/** Splits the records read from storage into usable sessions and the names of the checks the rest failed. Deleted ones are in neither. */
export function usableSessions(records: readonly unknown[]): UsableSessions {
  const sessions: SessionRecord[] = []
  const failedChecks: SessionCheck[] = []
  for (const record of records) {
    const result = checkSessionRecord(record)
    if (!result.ok) {
      failedChecks.push(result.check)
    } else if (!result.value.deleted) {
      sessions.push(result.value)
    }
  }
  return { sessions, failedChecks }
}

/** "a", "a" and "b", "a", "b" and "c": check names in quotes, joined as a sentence lists them. */
function quotedList(names: readonly string[]): string {
  const quoted = names.map((name) => `"${name}"`)
  return quoted.length <= 1 ? quoted.join('') : `${quoted.slice(0, -1).join(', ')} and ${quoted[quoted.length - 1]}`
}

/**
 * The console warning for the records left out (D-135), or null when none
 * was: how many, and the names of the checks they failed, each once, A–Z.
 * Built from the check names alone, so no record, and no field of one, can
 * reach it. `2 saved sessions were left out of the stats: they failed the
 * "stretch_sum" and "timestamps" checks.`
 */
export function leftOutWarning(failedChecks: readonly SessionCheck[]): string | null {
  const count = failedChecks.length
  if (count === 0) {
    return null
  }
  const names = [...new Set(failedChecks)].sort()
  const checks = `the ${quotedList(names)} check${names.length === 1 ? '' : 's'}`
  return count === 1
    ? `1 saved session was left out of the stats: it failed ${checks}.`
    : `${count} saved sessions were left out of the stats: they failed ${checks}.`
}
