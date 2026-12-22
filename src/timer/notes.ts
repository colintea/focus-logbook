/**
 * Living notes (spec 3.7, D-147): one note per task name, kept as the task is
 * picked up again on other days. A finished session has its own copy, in the
 * session record.
 *
 * Pure functions over plain data, like the rest of src/timer: the record, and
 * the check for records read from storage. When a living note is written,
 * copied, moved or cleared comes with the notes on the card (slice R6).
 */

import type { Instant } from './countdown.ts'
import { nameKey, trimName } from './names.ts'
import { isNote, isTaskName, parseUtcSecond, toUtcSecond } from './validation.ts'

/** A living note as stored. */
export interface LivingNote {
  /**
   * The task name in the form names are compared in (nameKey), so "Reply to
   * emails" and " reply to EMAILS " have one note. '' is the note of a session
   * without a name.
   */
  readonly key: string
  /** The task name as typed, with no spaces at the ends; '' for a session without a name. */
  readonly name: string
  /**
   * The text, exactly as typed. An emptied or deleted note is kept with empty
   * text, so that can sync in phase 3, and counts as no note everywhere
   * (D-173): read notes with noteFor.
   */
  readonly text: string
  /** When it last changed, UTC, ISO 8601, whole seconds, by this device's clock for now. */
  readonly updatedAt: string
}

/** The record for the living note of the task `name`, changed at `now`. The name's ends are trimmed; its key comes from it. */
export function livingNote(name: string, text: string, now: Instant): LivingNote {
  const kept = trimName(name)
  return { key: nameKey(kept), name: kept, text, updatedAt: toUtcSecond(now) }
}

/** The living note of the task `name`, or null if it has none. One with empty text is none (D-173). */
export function noteFor(notes: readonly LivingNote[], name: string): LivingNote | null {
  const key = nameKey(name)
  return notes.find((note) => note.key === key && note.text !== '') ?? null
}

/**
 * The checks a living note read from storage must pass (spec 9), in the order
 * they run. The console names the one that failed, never the record.
 */
export type NoteCheck =
  /** Not a plain object, or a field is missing or has the wrong type. */
  | 'fields'
  /** The task name is over 120 characters, or has spaces at its ends. */
  | 'task_name'
  /** The text is over 5,000 characters. */
  | 'note'
  /** The key isn't the one its name has. */
  | 'key'
  /** The time isn't an exact UTC time in whole seconds. */
  | 'timestamps'

export type NoteRecordCheck = { readonly ok: true; readonly value: LivingNote } | { readonly ok: false; readonly check: NoteCheck }

/** Checks one living note record. Returns a record built from the checked fields only, or the first check that failed. */
export function checkNoteRecord(input: unknown): NoteRecordCheck {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { ok: false, check: 'fields' }
  }
  const fields = input as Readonly<Record<string, unknown>>
  const own = (name: string): unknown => (Object.hasOwn(fields, name) ? fields[name] : undefined)
  const key = own('key')
  const name = own('name')
  const text = own('text')
  const updatedAt = own('updatedAt')
  if (typeof key !== 'string' || typeof name !== 'string' || typeof text !== 'string' || typeof updatedAt !== 'string') {
    return { ok: false, check: 'fields' }
  }
  if (!isTaskName(name)) {
    return { ok: false, check: 'task_name' }
  }
  if (!isNote(text)) {
    return { ok: false, check: 'note' }
  }
  if (key !== nameKey(name)) {
    return { ok: false, check: 'key' }
  }
  if (parseUtcSecond(updatedAt) === null) {
    return { ok: false, check: 'timestamps' }
  }
  return { ok: true, value: { key, name, text, updatedAt } }
}

export interface CheckedNotes {
  /** The notes that passed, in the order given, ones with empty text included. */
  readonly notes: readonly LivingNote[]
  /** The check each of the others failed. Never the record itself. */
  readonly failedChecks: readonly NoteCheck[]
}

/** Checks every living note read from storage. One that fails stays stored and is left out here. */
export function checkStoredNotes(records: readonly unknown[]): CheckedNotes {
  const notes: LivingNote[] = []
  const failedChecks: NoteCheck[] = []
  for (const record of records) {
    const checked = checkNoteRecord(record)
    if (checked.ok) {
      notes.push(checked.value)
    } else {
      failedChecks.push(checked.check)
    }
  }
  return { notes, failedChecks }
}
