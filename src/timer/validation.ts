/**
 * Timer and preset limits (spec 3.3; D-14, D-30, D-35), the limits of a task
 * name and a note (spec 3.7, D-147), the form of stored times and dates (spec
 * 10.1), and the session record rules (spec 9; D-63).
 *
 * Plain TypeScript with no browser APIs, so the phase 3 API can apply the
 * same rules to whatever a client sends (spec 9, input validation).
 */

import { isTimeZone } from './localTime.ts'
import { cutName, nameLength, trimName } from './names.ts'
import { type FocusOutcome, MIN_COUNTED_SECONDS, type SessionRecord } from './session.ts'

/** The three kinds of timer run. */
export type TimerMode = 'focus' | 'short_break' | 'long_break'
export type BreakMode = Exclude<TimerMode, 'focus'>

/** The lengths a preset sets (spec 6.1): minutes, except longBreakAfter, which counts focus sessions. */
export interface PresetLengths {
  readonly focusMinutes: number
  readonly shortBreakMinutes: number
  readonly longBreakMinutes: number
  readonly longBreakAfter: number
}

export type PresetField = keyof PresetLengths

interface Limit {
  readonly label: string
  readonly min: number
  readonly max: number
  readonly unit: string
}

/** Allowed values, inclusive, in whole units (spec 3.3). */
export const LIMITS: { readonly [F in PresetField]: Limit } = {
  focusMinutes: { label: 'Focus length', min: 15, max: 180, unit: 'minutes' },
  shortBreakMinutes: { label: 'Short break', min: 1, max: 30, unit: 'minutes' },
  longBreakMinutes: { label: 'Long break', min: 5, max: 60, unit: 'minutes' },
  longBreakAfter: { label: '"Long break after"', min: 2, max: 8, unit: 'focus sessions' },
}

const PRESET_FIELDS: readonly PresetField[] = ['focusMinutes', 'shortBreakMinutes', 'longBreakMinutes', 'longBreakAfter']

/** The field that limits a run's planned length in each mode. */
const PLANNED_LENGTH_FIELD: { readonly [M in TimerMode]: PresetField } = {
  focus: 'focusMinutes',
  short_break: 'shortBreakMinutes',
  long_break: 'longBreakMinutes',
}

export type Validation<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: string }

/** Checks one preset value: a number, whole, and inside its range. */
export function validateField(field: PresetField, value: unknown): Validation<number> {
  const { label, min, max, unit } = LIMITS[field]
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return { ok: false, error: `${label} must be a number.` }
  }
  if (!Number.isInteger(value)) {
    return { ok: false, error: `${label} must be a whole number of ${unit}.` }
  }
  if (value < min || value > max) {
    return { ok: false, error: `${label} must be from ${min} to ${max} ${unit}.` }
  }
  return { ok: true, value }
}

/** Checks a planned length for one run against its mode's range (the inline edit, D-35). */
export function validatePlannedMinutes(mode: TimerMode, value: unknown): Validation<number> {
  return validateField(PLANNED_LENGTH_FIELD[mode], value)
}

/** The allowed planned length for one run in a mode, in whole minutes, inclusive (spec 3.3). */
export function plannedLengthRange(mode: TimerMode): { readonly min: number; readonly max: number } {
  const { min, max } = LIMITS[PLANNED_LENGTH_FIELD[mode]]
  return { min, max }
}

export type PresetValidation =
  | { readonly ok: true; readonly value: PresetLengths }
  | { readonly ok: false; readonly errors: { readonly [F in PresetField]?: string } }

/** Checks all four preset lengths and reports every field that fails, each with its own message. */
export function validatePresetLengths(input: unknown): PresetValidation {
  const source = typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : {}
  const value: Partial<Record<PresetField, number>> = {}
  const errors: { [F in PresetField]?: string } = {}
  for (const field of PRESET_FIELDS) {
    const result = validateField(field, source[field])
    if (result.ok) {
      value[field] = result.value
    } else {
      errors[field] = result.error
    }
  }
  return Object.keys(errors).length === 0 ? { ok: true, value: value as PresetLengths } : { ok: false, errors }
}

// --- Task names and notes (spec 3.7, D-147) ------------------------------

/** The longest task name, in characters as nameLength counts them. */
export const TASK_NAME_MAX_CHARACTERS = 120

/** The longest note you can type, in characters as nameLength counts them (takeNote, typedText.ts). */
export const NOTE_MAX_CHARACTERS = 5000

/**
 * The longest note that can be stored, a session's or a living one: two notes
 * of one task are kept as one in full, so it can be over what you can type
 * (D-178).
 */
export const STORED_NOTE_MAX_CHARACTERS = 100_000

/** A task name as it is kept: no spaces at its ends, and not too long. '' is no name. */
export function isTaskName(value: string): boolean {
  return trimName(value) === value && nameLength(value) <= TASK_NAME_MAX_CHARACTERS
}

/** A task name on one line, cut at 120 characters (cutName). The field itself never cuts off the end of a full one (takeTaskName, typedText.ts). */
export function typedTaskName(text: string): string {
  return cutName(text, TASK_NAME_MAX_CHARACTERS)
}

/** The task name to keep of what was typed: without the spaces at its ends. It always passes isTaskName. */
export function keptTaskName(text: string): string {
  return trimName(typedTaskName(text))
}

/** A note that can be stored: exactly as typed, spaces and all, if it isn't too long (D-178). '' is no note. */
export function isNote(value: string): boolean {
  return nameLength(value) <= STORED_NOTE_MAX_CHARACTERS
}

// --- Stored times and session records (spec 9, spec 10.1) ----------------

/** Exactly what toISOString writes for a whole second. */
const UTC_SECOND = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.000Z$/

/**
 * A UTC time as Logbook stores it (spec 10.1): toISOString's own form, a real
 * date and time, in whole seconds. Returns it in milliseconds since the
 * epoch, or null if it isn't one.
 */
export function parseUtcSecond(value: string): number | null {
  const at = Date.parse(value)
  // The round trip refuses dates that Date.parse would roll over, such as February 30.
  return UTC_SECOND.test(value) && Number.isFinite(at) && new Date(at).toISOString() === value ? at : null
}

const LOCAL_DATE = /^\d{4}-\d{2}-\d{2}$/

/** A local calendar date, YYYY-MM-DD, that exists. */
export function isLocalDate(value: string): boolean {
  const at = Date.parse(`${value}T00:00:00.000Z`)
  return LOCAL_DATE.test(value) && Number.isFinite(at) && new Date(at).toISOString().slice(0, 10) === value
}

/** A UUID in its usual text form: hex digits in groups of 8-4-4-4-12. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Is `value` a UUID in its usual text form (a session's, a preset's, a tag's)? */
export function isUuid(value: string): boolean {
  return UUID.test(value)
}

/** A time as Logbook stores it (spec 10.1): UTC, ISO 8601, rounded down to the whole second. */
export function toUtcSecond(at: number): string {
  return new Date(Math.floor(at / 1000) * 1000).toISOString()
}

const FOCUS_OUTCOMES: readonly FocusOutcome[] = ['completed', 'stopped_early', 'auto_ended']

/**
 * The rules a session record must meet (spec 9, spec 10.1; D-07, D-63), in
 * the order they are checked. A failure names the first one broken.
 */
export type SessionCheck =
  /** Not an object, or a field is missing or has the wrong type. */
  | 'fields'
  /** The ID isn't in UUID format. */
  | 'id'
  /** The tag ID isn't a UUID or null (D-104). */
  | 'tag_id'
  /** The task name is over 120 characters, or has spaces at its ends (D-147). */
  | 'task_name'
  /** The note is over 100,000 characters (D-147, D-178). */
  | 'note'
  /** A time doesn't parse: not an exact UTC time in whole seconds. */
  | 'timestamps'
  /** The local date isn't a real calendar date. */
  | 'local_date'
  /** The time zone isn't a known IANA zone. */
  | 'time_zone'
  /** Not one of the three outcomes. */
  | 'outcome'
  /** The planned length is outside spec 3.3. */
  | 'lengths'
  /** The session doesn't start before it ends. */
  | 'start_end'
  /** Running stretches overlap each other, or one ends before it starts. */
  | 'stretch_overlap'
  /** A running stretch lies outside the session: before its start or after its end. */
  | 'stretch_outside'
  /** The running stretches don't add up to the focused seconds. */
  | 'stretch_sum'
  /** Focused for under 15 minutes, so it wouldn't count, or for longer than the planned length. */
  | 'focused_time'

export type SessionCheckResult =
  | { readonly ok: true; readonly value: SessionRecord }
  | { readonly ok: false; readonly check: SessionCheck }

/** Thrown inside checkSessionRecord at the first failed check, and caught there. */
class SessionCheckFailed {
  readonly check: SessionCheck
  constructor(check: SessionCheck) {
    this.check = check
  }
}

function failSession(check: SessionCheck): never {
  throw new SessionCheckFailed(check)
}

type Fields = Readonly<Record<string, unknown>>

/** A plain object. Anything else, arrays included, fails 'fields'. */
function plainObject(value: unknown): Fields {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    failSession('fields')
  }
  return value as Fields
}

/** A field the record must have, as its own property; any other fails 'fields'. */
function own(fields: Fields, name: string): unknown {
  if (!Object.hasOwn(fields, name)) {
    failSession('fields')
  }
  return fields[name]
}

/**
 * A field a session saved before database version 6 doesn't have (D-147,
 * D-148): `missing` stands in for it. One that is there must have the right
 * type, like any other.
 */
function ownOr(fields: Fields, name: string, missing: unknown): unknown {
  return Object.hasOwn(fields, name) ? fields[name] : missing
}

function text(value: unknown): string {
  if (typeof value !== 'string') {
    failSession('fields')
  }
  return value
}

function finiteNumber(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    failSession('fields')
  }
  return value
}

/** A stored time in milliseconds; one that doesn't parse fails 'timestamps'. */
function utcSecond(value: string): number {
  const at = parseUtcSecond(value)
  if (at === null) {
    failSession('timestamps')
  }
  return at
}

/**
 * Checks a session record from outside this tab's own memory, such as one
 * handed over by another tab (D-89), against the session rules (spec 9): an
 * ID in UUID format, a tag ID that is a UUID or null (D-104; whether it names
 * a tag in use doesn't matter, since a deleted or unknown tag reads as no tag,
 * D-102), a task name and a note within their limits (D-147), times that parse
 * in whole seconds, start before end,
 * stretches inside the session, not overlapping and adding up to the focused
 * seconds, focused time at least 15 minutes and no more than the planned
 * length, a planned length within spec 3.3, a known outcome, a real local
 * date and a known time zone. A session saved before database version 6 has no
 * task name, note, deleted flag or time of change, and passes as one with no
 * name and no note, not deleted and never changed (D-148). A deleted session
 * passes too: usableSessions leaves it out of the numbers. Returns a record
 * built from the checked fields only, or the first check that failed.
 */
export function checkSessionRecord(input: unknown): SessionCheckResult {
  try {
    const fields = plainObject(input)
    const id = text(own(fields, 'id'))
    const taskName = text(ownOr(fields, 'taskName', ''))
    const tagIdField = own(fields, 'tagId')
    const tagId = tagIdField === null ? null : text(tagIdField)
    const note = text(ownOr(fields, 'note', ''))
    const deleted = ownOr(fields, 'deleted', false)
    if (typeof deleted !== 'boolean') {
      failSession('fields')
    }
    const changedAtField = ownOr(fields, 'changedAt', null)
    const changedAt = changedAtField === null ? null : text(changedAtField)
    const startedAt = text(own(fields, 'startedAt'))
    const endedAt = text(own(fields, 'endedAt'))
    const localDate = text(own(fields, 'localDate'))
    const timeZone = text(own(fields, 'timeZone'))
    const utcOffsetMinutes = finiteNumber(own(fields, 'utcOffsetMinutes'))
    const plannedMinutes = finiteNumber(own(fields, 'plannedMinutes'))
    const focusedSeconds = finiteNumber(own(fields, 'focusedSeconds'))
    const outcome = text(own(fields, 'outcome'))
    const stretchesField = own(fields, 'stretches')
    if (!Array.isArray(stretchesField)) {
      failSession('fields')
    }
    const stretches = stretchesField.map((item: unknown) => {
      const stretch = plainObject(item)
      return { start: text(own(stretch, 'start')), end: text(own(stretch, 'end')) }
    })

    if (!isUuid(id)) {
      failSession('id')
    }
    if (tagId !== null && !isUuid(tagId)) {
      failSession('tag_id')
    }
    if (!isTaskName(taskName)) {
      failSession('task_name')
    }
    if (!isNote(note)) {
      failSession('note')
    }
    if (changedAt !== null) {
      utcSecond(changedAt)
    }
    const start = utcSecond(startedAt)
    const end = utcSecond(endedAt)
    const spans = stretches.map((stretch) => ({ start: utcSecond(stretch.start), end: utcSecond(stretch.end) }))
    if (!isLocalDate(localDate)) {
      failSession('local_date')
    }
    if (!isTimeZone(timeZone)) {
      failSession('time_zone')
    }
    if (!FOCUS_OUTCOMES.includes(outcome as FocusOutcome)) {
      failSession('outcome')
    }
    if (!validatePlannedMinutes('focus', plannedMinutes).ok) {
      failSession('lengths')
    }
    if (start >= end) {
      failSession('start_end')
    }
    // In order and not overlapping (D-63).
    let previousEnd = Number.NEGATIVE_INFINITY
    for (const span of spans) {
      if (span.end < span.start || span.start < previousEnd) {
        failSession('stretch_overlap')
      }
      previousEnd = span.end
    }
    if (spans.some((span) => span.start < start || span.end > end)) {
      failSession('stretch_outside')
    }
    if (spans.reduce((sum, span) => sum + (span.end - span.start), 0) !== focusedSeconds * 1000) {
      failSession('stretch_sum')
    }
    if (focusedSeconds < MIN_COUNTED_SECONDS || focusedSeconds > plannedMinutes * 60) {
      failSession('focused_time')
    }
    return {
      ok: true,
      value: {
        id,
        taskName,
        tagId,
        note,
        deleted,
        changedAt,
        startedAt,
        endedAt,
        localDate,
        timeZone,
        utcOffsetMinutes,
        plannedMinutes,
        focusedSeconds,
        stretches,
        outcome: outcome as FocusOutcome,
      },
    }
  } catch (error) {
    if (error instanceof SessionCheckFailed) {
      return { ok: false, check: error.check }
    }
    throw error
  }
}
