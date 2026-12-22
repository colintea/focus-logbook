/**
 * Changing a finished session (spec 3.5, D-148): what it is called can change
 * (its task name, tag and note), and it can be deleted. What happened never
 * does: its times, length, day, running stretches and outcome.
 *
 * A pure function over plain data. The storage layer runs it inside the
 * transaction that reads the stored record and writes the new one (db.ts), so
 * the rules are checked against what is stored at that moment.
 */

import type { Instant } from './countdown.ts'
import type { SessionRecord } from './session.ts'
import { checkSessionRecord, type SessionCheck, toUtcSecond } from './validation.ts'

/** What can change in a finished session. Fields left out, or undefined, stay as they are. */
export interface SessionChange {
  readonly taskName?: string
  readonly tagId?: string | null
  readonly note?: string
  /** True deletes the session: it is kept with the flag set and counts nowhere. False brings it back (Undo). */
  readonly deleted?: boolean
}

/** The only fields a change can write, besides changedAt. */
const CHANGEABLE = ['taskName', 'tagId', 'note', 'deleted'] as const satisfies readonly (keyof SessionChange)[]

export type ChangedSession =
  | {
      readonly ok: true
      /** The record to write in place of the stored one, or null if the change changes nothing. */
      readonly record: SessionRecord | null
      /** The session as it is after the change, checked. */
      readonly session: SessionRecord
    }
  /** The stored record, or the record with the change, fails this check: nothing may be written. */
  | { readonly ok: false; readonly check: SessionCheck }

/**
 * Applies `change` to a session record as stored, at `now`. Only the four
 * changeable fields are read from `change`, whatever else the caller passes,
 * and only those that differ from the stored ones are written, with changedAt.
 * Everything else in the record to write is exactly what was stored. The
 * stored record must pass the session checks, and so must the changed one
 * (a name over 120 characters, say, is refused).
 */
export function changedSession(stored: unknown, change: SessionChange, now: Instant): ChangedSession {
  const before = checkSessionRecord(stored)
  if (!before.ok) {
    return before
  }
  const changes: Record<string, unknown> = {}
  for (const field of CHANGEABLE) {
    const value: unknown = Object.hasOwn(change, field) ? change[field] : undefined
    if (value !== undefined && value !== before.value[field]) {
      changes[field] = value
    }
  }
  if (Object.keys(changes).length === 0) {
    return { ok: true, record: null, session: before.value }
  }
  const record = { ...(stored as SessionRecord), ...changes, changedAt: toUtcSecond(now) }
  const after = checkSessionRecord(record)
  return after.ok ? { ok: true, record, session: after.value } : after
}
