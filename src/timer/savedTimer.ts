/**
 * The saved timer record (D-86, D-87): the in-progress timer, kept in this
 * browser so that a reload or reopen carries on where it left off.
 *
 * Pure functions over plain data, like the rest of src/timer: no storage and
 * no clock. src/storage keeps the record; this module says what it holds,
 * checks a stored one before use, and replays it at the current time.
 *
 * - toSavedTimer: the record for a timer state, saved at each timer step.
 * - checkSavedTimer: a stored record is untrusted input, checked like any
 *   outside input (spec 9). It names the first check that fails, so the app
 *   can say which without ever printing the record.
 * - restoreTimer: a checked record, replayed through the timer logic at the
 *   current time, so a run that ended while the app was closed ends at the
 *   moment it really ended (D-64), and what comes next follows D-61, D-62 and
 *   D-65. The presets, the tags and the living notes come from their own
 *   stores (D-93, D-104, D-178).
 * - endSavedTimer: a checked record ended at an earlier moment, for a tab that
 *   couldn't read it and started a session of its own (D-172).
 * - sameOnReload: whether two states restore the same timer, which is what
 *   counts as saved at Use here (D-172).
 */

import { copyForSession, withHandedOnCard, withNotesAround } from './cardNote.ts'
import { type Instant, type OpenCountdown, settle, stopCountdown, type Stretch } from './countdown.ts'
import type { Cycle } from './cycle.ts'
import { POMODORO_ID } from './defaults.ts'
import { isTimeZone, localDateIn } from './localTime.ts'
import type { LivingNote } from './notes.ts'
import type { Preset } from './presets.ts'
import { endFocusSession, type SessionRecord } from './session.ts'
import type { Tag } from './tags.ts'
import { type EarlierTasks, finishedTask } from './taskName.ts'
import {
  advanceTimer,
  dropMissingTag,
  sessionTag,
  settleSelection,
  type Timer,
  type TimerContext,
  type TimerEnd,
  type TimerState,
  usualMinutes,
} from './timer.ts'
import {
  type BreakMode,
  isLocalDate,
  isNote,
  isTaskName,
  isUuid,
  LIMITS,
  parseUtcSecond,
  type PresetLengths,
  type TimerMode,
  validatePlannedMinutes,
  validatePresetLengths,
} from './validation.ts'

/**
 * The record's format version. A later slice that changes the format adds a
 * new version on purpose (D-87), and a database upgrade with it (D-95).
 * Version 2 (slice 8a) names the selected preset (D-93). Version 3 (slice 9a,
 * database version 4) keeps the chosen tag with the timer as a whole, not
 * with the focus run, so it survives breaks (D-104). Version 4 (slice R1,
 * database version 6) adds the task name (D-147). Version 5 (slice R6a,
 * database version 7) adds whose note is on the card, a name that waits to be
 * looked up, and the session a break follows (D-178).
 */
export const SAVED_TIMER_VERSION = 5

/**
 * Version 4 (slice R1): a timer with a task name, from before there was a note
 * on the card. Still read, whether stored or handed over by an older tab
 * (D-89): the note is that name's, no name waits, and it isn't known which
 * session a break follows (D-178). Saved as version 5 at the next step.
 */
const NOTELESS_VERSION = 4

/**
 * Version 3 (slice 9a): a timer with no task name. Still read, as version 4
 * is, and saved as version 5 at the next step (D-147).
 */
const NAMELESS_VERSION = 3

/**
 * Version 2 (slice 8a): the tag, if any, is the focus run's; a break has
 * none. Still read, as version 3 is, and saved as version 5 at the next step
 * (D-104).
 */
const RUN_TAG_VERSION = 2

/**
 * Version 1 (slice 7b), from when Pomodoro was the only preset: still read,
 * as Pomodoro, whether stored or handed over by a 7b tab (D-89), with its tag
 * as in version 2, and saved as version 5 at the next step (D-93, D-104).
 */
const PRESETLESS_VERSION = 1

const KNOWN_VERSIONS: readonly unknown[] = [SAVED_TIMER_VERSION, NOTELESS_VERSION, NAMELESS_VERSION, RUN_TAG_VERSION, PRESETLESS_VERSION]

/** The versions with a task name. */
const NAMED_VERSIONS: readonly unknown[] = [SAVED_TIMER_VERSION, NOTELESS_VERSION]

/** The versions that keep the chosen tag on the focus run. */
const RUN_TAG_VERSIONS: readonly unknown[] = [RUN_TAG_VERSION, PRESETLESS_VERSION]

/**
 * How far in the future a saved time may be, for a device clock that was
 * corrected backwards since the save. Five minutes, the usual allowance for
 * clock skew when checking sign-in tokens.
 */
export const CLOCK_ALLOWANCE_MS = 5 * 60 * 1000

/** A running stretch in UTC, ISO 8601. */
export interface SavedStretch {
  readonly start: string
  readonly end: string
}

/** A countdown that hasn't ended, with its times in UTC, ISO 8601, whole seconds. */
export type SavedCountdown =
  | { readonly status: 'idle'; readonly plannedMinutes: number }
  | {
      readonly status: 'running'
      readonly plannedMinutes: number
      readonly startedAt: string
      readonly stretches: readonly SavedStretch[]
      readonly runningSince: string
    }
  | {
      readonly status: 'paused'
      readonly plannedMinutes: number
      readonly startedAt: string
      readonly stretches: readonly SavedStretch[]
      readonly pausedAt: string
    }

export type SavedRun =
  | {
      readonly mode: 'focus'
      readonly countdown: SavedCountdown
      readonly timeZone: string | null
    }
  | {
      readonly mode: BreakMode
      readonly countdown: SavedCountdown
      /** The session it follows, so what is written in the break goes to it, or null if that isn't known (D-178). */
      readonly follows: string | null
    }

/** A name that waits to be looked up, as saved: the one on the card (D-178). */
export interface SavedWaiting {
  /** What is in the note on the card. */
  readonly text: string
  /** The stored notes couldn't be read when it came onto the card. */
  readonly notesUnread: boolean
  /** A tag was picked since the name was entered. */
  readonly tagPicked: boolean
}

/**
 * The record as stored: a format version, the timer logic's state and when it
 * was saved (spec 10.1, D-87). The presets and the tags themselves have their
 * own stores; the record names the selected preset (D-93), the chosen tag
 * (D-104), the task on the card (D-147) and the task whose note is on it
 * (D-178). The text of a note is only in its own record, except while a name
 * waits.
 */
export interface SavedTimer {
  readonly version: typeof SAVED_TIMER_VERSION
  /** When the record was saved, UTC, ISO 8601. */
  readonly savedAt: string
  readonly state: {
    /** The selected preset's ID (D-93). */
    readonly presetId: string
    /** The lengths in use: for a run in progress, kept if its preset is gone (D-93). */
    readonly preset: PresetLengths
    /** The chosen tag's ID, or null for no tag (D-100, D-104). */
    readonly tagId: string | null
    /** The task name on the card, or '' for none (D-147). */
    readonly taskName: string
    /** The task whose note is on the card, or '' for none. Another name than taskName, with none waiting, was never finished (D-178). */
    readonly noteName: string
    /** The name on the card waits to be looked up, or null (D-178). */
    readonly waiting: SavedWaiting | null
    readonly timer: SavedRun
    readonly cycle: Cycle
  }
}

/**
 * What a record holds of the timer state: all of it but the presets, which are
 * read from their own store, as the living notes are (D-178), and what is only
 * ever in memory (D-177). The tags aren't part of the state.
 */
export type SavedState = Omit<TimerState, 'presets' | 'justOnce' | 'untouched' | 'notes' | 'notesUnread' | 'followsName'>

/** A record that passed every check, with its times as instants again. */
export interface CheckedSavedTimer {
  readonly savedAt: Instant
  readonly state: SavedState
}

/**
 * The checks a stored record must pass (D-87), in the order they run. The
 * console names the first one that fails.
 */
export type SavedTimerCheck =
  /** Not a format version this code knows. */
  | 'version'
  /** A field is missing or has the wrong type. */
  | 'fields'
  /** A time or a date doesn't parse: not an exact UTC time in whole seconds, or not a real calendar date. */
  | 'timestamps'
  /** A preset length, the planned length or the dots count is outside spec 3.3. */
  | 'lengths'
  /** A focus session that has started has no known IANA time zone. */
  | 'time_zone'
  /** The selected preset's ID isn't in UUID format (version 2 and later). */
  | 'preset_id'
  /** The chosen tag isn't a UUID or null (any version, D-104). */
  | 'tag_id'
  /** The task name, or the name whose note is on the card, is over 120 characters or has spaces at its ends (version 4 and later, D-147, D-178). */
  | 'task_name'
  /** What is in the note while a name waits is over 100,000 characters (version 5, D-178). */
  | 'note'
  /** The session a break follows isn't a UUID or null (version 5, D-178). */
  | 'session_id'
  /** A time is later than now, beyond the clock allowance. */
  | 'future'
  /** Running stretches overlap each other, or one ends before it starts. */
  | 'stretch_overlap'
  /** A running stretch lies outside the session: before it started, or after its latest pause or resume. */
  | 'stretch_outside'
  /** More focused time than the planned length. */
  | 'focused_time'

export type SavedTimerCheckResult =
  | { readonly ok: true; readonly value: CheckedSavedTimer }
  | { readonly ok: false; readonly check: SavedTimerCheck }

const iso = (instant: Instant): string => new Date(instant).toISOString()

function saveStretches(stretches: readonly Stretch[]): SavedStretch[] {
  return stretches.map((stretch) => ({ start: iso(stretch.start), end: iso(stretch.end) }))
}

function saveCountdown(countdown: OpenCountdown): SavedCountdown {
  const { plannedMinutes } = countdown
  switch (countdown.status) {
    case 'idle':
      return { status: 'idle', plannedMinutes }
    case 'running':
      return {
        status: 'running',
        plannedMinutes,
        startedAt: iso(countdown.startedAt),
        stretches: saveStretches(countdown.stretches),
        runningSince: iso(countdown.runningSince),
      }
    case 'paused':
      return {
        status: 'paused',
        plannedMinutes,
        startedAt: iso(countdown.startedAt),
        stretches: saveStretches(countdown.stretches),
        pausedAt: iso(countdown.pausedAt),
      }
  }
}

/**
 * The record to save for a timer state, at `savedAt` (Date.now() in the app),
 * rounded down to the second like every stored time (spec 10.1). Plain data,
 * so IndexedDB stores it as it is.
 */
export function toSavedTimer(state: SavedState, savedAt: Instant): SavedTimer {
  const { presetId, preset, tagId, taskName, noteName, waiting, follows, timer, cycle } = state
  const countdown = saveCountdown(timer.countdown)
  const run: SavedRun = timer.mode === 'focus' ? { mode: 'focus', countdown, timeZone: timer.timeZone } : { mode: timer.mode, countdown, follows }
  return {
    version: SAVED_TIMER_VERSION,
    savedAt: iso(Math.floor(savedAt / 1000) * 1000),
    state: {
      presetId,
      preset: {
        focusMinutes: preset.focusMinutes,
        shortBreakMinutes: preset.shortBreakMinutes,
        longBreakMinutes: preset.longBreakMinutes,
        longBreakAfter: preset.longBreakAfter,
      },
      tagId,
      taskName,
      noteName,
      waiting: waiting === null ? null : { text: waiting.text, notesUnread: waiting.notesUnread, tagPicked: waiting.tagPicked },
      timer: run,
      cycle: { localDate: cycle.localDate, count: cycle.count },
    },
  }
}

// --- Checking a stored record --------------------------------------------

/** Thrown inside checkSavedTimer at the first failed check, and caught there. */
class CheckFailed {
  readonly check: SavedTimerCheck
  constructor(check: SavedTimerCheck) {
    this.check = check
  }
}

function fail(check: SavedTimerCheck): never {
  throw new CheckFailed(check)
}

type Fields = Readonly<Record<string, unknown>>

/** A plain object. Anything else, arrays included, fails 'fields'. */
function object(value: unknown): Fields {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    fail('fields')
  }
  return value as Fields
}

/** A field the record must have. Only own properties count. */
function field(fields: Fields, name: string): unknown {
  if (!Object.hasOwn(fields, name)) {
    fail('fields')
  }
  return fields[name]
}

function number(value: unknown): number {
  if (typeof value !== 'number') {
    fail('fields')
  }
  return value
}

function text(value: unknown): string {
  if (typeof value !== 'string') {
    fail('fields')
  }
  return value
}

function trueOrFalse(value: unknown): boolean {
  if (typeof value !== 'boolean') {
    fail('fields')
  }
  return value
}

function stringOrNull(value: unknown): string | null {
  if (value !== null && typeof value !== 'string') {
    fail('fields')
  }
  return value
}

function oneOf<T extends string>(value: unknown, options: readonly T[]): T {
  if (typeof value !== 'string' || !options.includes(value as T)) {
    fail('fields')
  }
  return value as T
}

/** A UTC time as saved: a string in toISOString's own form, a real date and time, whole seconds. */
function instant(value: unknown): Instant {
  if (typeof value !== 'string') {
    fail('fields')
  }
  const at = parseUtcSecond(value)
  if (at === null) {
    fail('timestamps')
  }
  return at
}

/** A local calendar date, YYYY-MM-DD, that exists. */
function localDate(value: unknown): string {
  if (typeof value !== 'string') {
    fail('fields')
  }
  if (!isLocalDate(value)) {
    fail('timestamps')
  }
  return value
}

const PRESET_FIELDS = ['focusMinutes', 'shortBreakMinutes', 'longBreakMinutes', 'longBreakAfter'] as const

function readPreset(value: unknown): PresetLengths {
  const fields = object(value)
  const preset = Object.fromEntries(PRESET_FIELDS.map((name) => [name, number(field(fields, name))]))
  const checked = validatePresetLengths(preset)
  if (!checked.ok) {
    fail('lengths')
  }
  return checked.value
}

function readCycle(value: unknown): Cycle {
  const fields = object(value)
  const date = field(fields, 'localDate')
  const count = number(field(fields, 'count'))
  // The count never goes past the largest "long break after" (spec 3.3).
  if (!Number.isInteger(count) || count < 0 || count > LIMITS.longBreakAfter.max) {
    fail('lengths')
  }
  return { localDate: date === null ? null : localDate(date), count }
}

function readStretches(value: unknown): Stretch[] {
  if (!Array.isArray(value)) {
    fail('fields')
  }
  return value.map((item: unknown) => {
    const stretch = object(item)
    return { start: instant(field(stretch, 'start')), end: instant(field(stretch, 'end')) }
  })
}

function readCountdown(value: unknown, mode: TimerMode): OpenCountdown {
  const fields = object(value)
  const status = oneOf(field(fields, 'status'), ['idle', 'running', 'paused'])
  const planned = validatePlannedMinutes(mode, number(field(fields, 'plannedMinutes')))
  if (!planned.ok) {
    fail('lengths')
  }
  const plannedMinutes = planned.value
  if (status === 'idle') {
    return { status, plannedMinutes }
  }
  const startedAt = instant(field(fields, 'startedAt'))
  const stretches = readStretches(field(fields, 'stretches'))
  if (status === 'running') {
    return { status, plannedMinutes, startedAt, stretches, runningSince: instant(field(fields, 'runningSince')) }
  }
  return { status, plannedMinutes, startedAt, stretches, pausedAt: instant(field(fields, 'pausedAt')) }
}

/** A name that waits, as saved. */
function readWaiting(value: unknown): SavedWaiting | null {
  if (value === null) {
    return null
  }
  const fields = object(value)
  return { text: text(field(fields, 'text')), notesUnread: trueOrFalse(field(fields, 'notesUnread')), tagPicked: trueOrFalse(field(fields, 'tagPicked')) }
}

/**
 * The current run, with the session it follows if it is a break (from version
 * 5 on, D-178), and the tag a version 1 or 2 record kept on it: the focus
 * run's, or null for a break (D-104). From version 3 on, a run has no tag of
 * its own; a tag field in one is ignored, like any field the format doesn't
 * have.
 */
function readTimer(
  value: unknown,
  runHasTag: boolean,
  breakFollows: boolean,
): { readonly timer: Timer; readonly follows: string | null; readonly runTagId: string | null } {
  const fields = object(value)
  const mode = oneOf(field(fields, 'mode'), ['focus', 'short_break', 'long_break'])
  const countdown = readCountdown(field(fields, 'countdown'), mode)
  if (mode !== 'focus') {
    return { timer: { mode, countdown }, follows: breakFollows ? stringOrNull(field(fields, 'follows')) : null, runTagId: null }
  }
  const runTagId = runHasTag ? stringOrNull(field(fields, 'tagId')) : null
  const timeZone = stringOrNull(field(fields, 'timeZone'))
  // A session that has started is saved with the zone it started in (D-10).
  if (countdown.status !== 'idle' && (timeZone === null || !isTimeZone(timeZone))) {
    fail('time_zone')
  }
  return { timer: { mode, countdown, timeZone }, follows: null, runTagId }
}

/** The times a started countdown holds, in the order they happened: start, the stretches, and its latest pause or resume. */
function checkTimes(countdown: OpenCountdown, savedAt: Instant, now: Instant): void {
  if (savedAt > now + CLOCK_ALLOWANCE_MS) {
    fail('future')
  }
  if (countdown.status === 'idle') {
    return
  }
  const latest = countdown.status === 'running' ? countdown.runningSince : countdown.pausedAt
  const times = [countdown.startedAt, latest, ...countdown.stretches.flatMap((stretch) => [stretch.start, stretch.end])]
  if (times.some((time) => time > now + CLOCK_ALLOWANCE_MS)) {
    fail('future')
  }
  // In order and not overlapping (D-63).
  let previousEnd = Number.NEGATIVE_INFINITY
  for (const stretch of countdown.stretches) {
    if (stretch.end < stretch.start || stretch.start < previousEnd) {
      fail('stretch_overlap')
    }
    previousEnd = stretch.end
  }
  // Inside the session: from its start to its latest pause or resume (D-63).
  const first = countdown.stretches.at(0)
  const last = countdown.stretches.at(-1)
  if (latest < countdown.startedAt || (first !== undefined && first.start < countdown.startedAt) || (last !== undefined && last.end > latest)) {
    fail('stretch_outside')
  }
  const focusedMs = countdown.stretches.reduce((sum, stretch) => sum + (stretch.end - stretch.start), 0)
  if (focusedMs > countdown.plannedMinutes * 60_000) {
    fail('focused_time')
  }
}

/**
 * Checks a record read from storage, or handed over by another tab, before
 * anything uses it (D-87, D-89): a known version, every field present with
 * the right type, times that parse, lengths within spec 3.3, a known time
 * zone for a session that has started, a selected preset ID in UUID format,
 * a chosen tag that is a UUID or null, task names of at most 120 characters
 * with no spaces at their ends, a waiting note that can be stored, a break that
 * follows a UUID or null, nothing later than now beyond the clock
 * allowance, stretches in order, inside the session and not overlapping, and
 * focused time no more than the planned length. A version 1 record names no
 * preset, so it is read as Pomodoro (D-93); a version 1 or 2 record's tag is
 * its focus run's, or none during a break (D-104); a version 1 to 3 record is
 * a timer with no task name (D-147); in one before version 5, the note is the
 * name's on the card, and none waits (D-178). Returns the state it holds,
 * built from the checked fields only, or the first check that failed.
 */
export function checkSavedTimer(input: unknown, now: Instant): SavedTimerCheckResult {
  try {
    const record = object(input)
    const version = Object.hasOwn(record, 'version') ? record.version : undefined
    if (!KNOWN_VERSIONS.includes(version)) {
      fail('version')
    }
    const savedAt = instant(field(record, 'savedAt'))
    const state = object(field(record, 'state'))
    const presetId = version === PRESETLESS_VERSION ? POMODORO_ID : text(field(state, 'presetId'))
    const preset = readPreset(field(state, 'preset'))
    const runHasTag = RUN_TAG_VERSIONS.includes(version)
    const current = version === SAVED_TIMER_VERSION
    const { timer, follows, runTagId } = readTimer(field(state, 'timer'), runHasTag, current)
    const cycle = readCycle(field(state, 'cycle'))
    const tagId = runHasTag ? runTagId : stringOrNull(field(state, 'tagId'))
    const taskName = NAMED_VERSIONS.includes(version) ? text(field(state, 'taskName')) : ''
    const noteName = current ? text(field(state, 'noteName')) : taskName
    const waits = current ? readWaiting(field(state, 'waiting')) : null
    if (!isUuid(presetId)) {
      fail('preset_id')
    }
    if (tagId !== null && !isUuid(tagId)) {
      fail('tag_id')
    }
    if (!isTaskName(taskName) || !isTaskName(noteName)) {
      fail('task_name')
    }
    if (waits !== null && !isNote(waits.text)) {
      fail('note')
    }
    if (follows !== null && !isUuid(follows)) {
      fail('session_id')
    }
    checkTimes(timer.countdown, savedAt, now)
    // What the note said when the name began to wait, and whether a session has what was written since, is worked out once the notes are here.
    const waiting = waits === null ? null : { ...waits, name: taskName, from: null, copiedTo: null }
    return { ok: true, value: { savedAt, state: { presetId, preset, tagId, taskName, noteName, waiting, follows, timer, cycle } } }
  } catch (error) {
    if (error instanceof CheckFailed) {
      return { ok: false, check: error.check }
    }
    throw error
  }
}

export type SavedTimeCheckResult =
  | { readonly ok: true; readonly value: Instant }
  | { readonly ok: false; readonly check: Extract<SavedTimerCheck, 'fields' | 'timestamps' | 'future'> }

/**
 * Checks one time that came from outside this tab the way the times in a
 * saved timer are checked (D-87): text, an exact UTC time in whole seconds,
 * and not later than now beyond the clock allowance. For the moment that
 * comes with a hand-over (D-172).
 */
export function checkSavedTime(input: unknown, now: Instant): SavedTimeCheckResult {
  if (typeof input !== 'string') {
    return { ok: false, check: 'fields' }
  }
  const at = parseUtcSecond(input)
  if (at === null) {
    return { ok: false, check: 'timestamps' }
  }
  return at > now + CLOCK_ALLOWANCE_MS ? { ok: false, check: 'future' } : { ok: true, value: at }
}

/**
 * The tag of the session in progress, as the saved timer record tells it
 * (D-102, refined in the PR #12 review), for a tab that doesn't run the
 * timer: the record is checked as on load first (checkSavedTimer). Null when
 * there is no record, when it fails a check, and when it holds no focus
 * session running or paused with a tag (sessionTag). The tab running the
 * timer saves at every step, choosing a tag included, so the record is
 * current. The record is never logged.
 */
export function savedSessionTag(input: unknown, now: Instant): string | null {
  if (input === undefined) {
    return null
  }
  const checked = checkSavedTimer(input, now)
  return checked.ok ? sessionTag(checked.value.state) : null
}

// --- Replaying a checked record ------------------------------------------

/** A restored timer, ready to run. */
export interface RestoredTimer {
  readonly state: TimerState
  /** The run that ended while the app was closed, if one did: a focus session's record is saved at load. */
  readonly ended: TimerEnd | null
  /** The state differs from the saved one (a run ended, or an offered break was dropped), so it is saved again. */
  readonly changed: boolean
  /** The tag that came back with a name that was looked up now, if one did (D-178). */
  readonly tag?: Tag
}

/** What a restored timer needs of the stored notes and sessions (D-178). */
export interface StoredForNotes {
  /** Every living note as stored, with what was done to it here or in the tab before. */
  readonly notes: readonly LivingNote[]
  /** They couldn't be read. */
  readonly notesUnread: boolean
  /** The same notes as the saved timer last had them, if more was added to them since: what a name that waits goes by (withNotesAround). */
  readonly known?: readonly LivingNote[]
  /** What a name is looked up in. */
  readonly earlier: EarlierTasks
}

/** No living notes and no earlier tasks: a device with nothing stored. */
export const NOTHING_STORED: StoredForNotes = { notes: [], notesUnread: false, earlier: { sessions: [], tags: [] } }

/** A break on offer that hasn't started. */
function isOfferedBreak(timer: Timer): boolean {
  return timer.mode !== 'focus' && timer.countdown.status === 'idle'
}

/**
 * A run that hasn't started takes its mode's preset length: a one-off length
 * set before Start is not restored (D-86). One that has started keeps its
 * length, which is part of that run.
 */
function withoutOneOffLength(timer: Timer, preset: PresetLengths): Timer {
  if (timer.countdown.status !== 'idle') {
    return timer
  }
  return { ...timer, countdown: { status: 'idle', plannedMinutes: usualMinutes(preset, timer.mode) } }
}

/**
 * A fresh focus timer on the state's preset, keeping the cycle: its count
 * belongs to its own date, so on a new day the dots read empty (D-62). The
 * chosen tag and the task name stay, on a new day too (D-100, D-147).
 */
function freshFocus(state: TimerState): TimerState {
  const countdown: OpenCountdown = { status: 'idle', plannedMinutes: state.preset.focusMinutes }
  return { ...state, follows: null, followsName: undefined, timer: { mode: 'focus', countdown, timeZone: null } }
}

/**
 * Replays a checked record at the current time (D-64, D-86), with the
 * presets and the tags read from their stores (D-93, D-103):
 *
 * - A running or paused focus session or break carries on. One that reached
 *   zero, or whose pause ran out, while the app was closed ends at that
 *   moment, however long ago; the session is recorded with its start day's
 *   local date, and what comes next follows D-61, D-62 and D-65.
 * - A break on offer that hasn't started is dropped if the local date has
 *   changed since it was offered: a new day starts with a fresh focus timer
 *   and empty dots. A break already on offer was offered when the record was
 *   saved; one that the replay offers was offered when the session ended.
 * - A one-off length set before Start is not restored. That of a session under
 *   way is, and is still marked as one, so it stays after an early Stop here too.
 * - The record's lengths are used only for a run in progress; the runs after
 *   it use the selected preset from the store. If that preset is missing or
 *   deleted, a run in progress carries on with its lengths, and once nothing
 *   is running, the first preset in use is selected.
 * - The chosen tag is kept, unless it isn't one of `tags` in use (deleted
 *   since): then it is dropped (dropMissingTag), even from a run in progress.
 *   `tags` null means they couldn't be read, and the tag is kept. A session
 *   that ended while the app was closed keeps the tag it had.
 * - A name that was being typed when the page went is finished by that, and
 *   one that waited is looked up now if it can be: its task's tag and note come
 *   onto the card (D-178). That comes before the replay, so a session that
 *   ended while the app was closed has them too.
 */
export function restoreTimer(
  saved: CheckedSavedTimer,
  presets: readonly Preset[],
  tags: readonly Tag[] | null,
  context: TimerContext,
  stored: StoredForNotes = NOTHING_STORED,
): RestoredTimer {
  const replayed = replay(saved, presets, context, stored)
  const state = dropMissingTag(settleSelection(replayed.state), tags)
  return { ...replayed, state, changed: replayed.changed || state !== replayed.state }
}

function replay(saved: CheckedSavedTimer, presets: readonly Preset[], context: TimerContext, stored: StoredForNotes): RestoredTimer {
  const { presetId, preset, tagId, taskName, noteName, waiting, follows, cycle } = saved.state
  const today = localDateIn(context.now, context.timeZone)
  const timer = withoutOneOffLength(saved.state.timer, preset)
  // The record doesn't say so of a session's length, but no preset can change while one is under way, so there the two can be compared (D-177).
  const justOnce = timer.countdown.status !== 'idle' && timer.countdown.plannedMinutes !== usualMinutes(preset, timer.mode) ? true : undefined
  const notesUnread = stored.notesUnread ? true : undefined
  const asSaved: TimerState = {
    presets,
    presetId,
    preset,
    tagId,
    taskName,
    noteName,
    waiting,
    follows,
    followsName: follows === null ? undefined : stored.earlier.sessions?.find(({ id }) => id === follows)?.taskName,
    notes: stored.notes,
    notesUnread,
    timer,
    cycle,
    justOnce,
  }
  const known = stored.known ?? stored.notes
  const held = withNotesAround(withHandedOnCard(asSaved, known), known, stored.notes)
  const { state, tag } = finishedTask(held, stored.earlier, context.now)
  const cameBack = tag === null ? {} : { tag }
  if (isOfferedBreak(timer) && localDateIn(saved.savedAt, context.timeZone) !== today) {
    return { state: freshFocus(state), ended: null, changed: true, ...cameBack }
  }
  const step = advanceTimer(state, context)
  const { ended } = step
  if (ended === null) {
    return { state: step.state, ended: null, changed: state !== held, ...cameBack }
  }
  // Only a completed focus session that counted is followed by an offered break (D-61, D-65).
  const offeredOn = ended.type === 'focus_saved' ? localDateIn(Date.parse(ended.record.endedAt), context.timeZone) : today
  if (isOfferedBreak(step.state.timer) && offeredOn !== today) {
    return { state: freshFocus(step.state), ended, changed: true, ...cameBack }
  }
  return { state: step.state, ended, changed: true, ...cameBack }
}

/**
 * Do two states come back as the same timer after a reload (D-172)? A one-off
 * length set before Start doesn't, so it makes no difference (D-86). When a
 * timer's state and the saved one are the same in this sense, nothing in it
 * is unsaved.
 */
export function sameOnReload(a: SavedState, b: SavedState): boolean {
  const restored = (state: SavedState): string =>
    JSON.stringify(toSavedTimer({ ...state, timer: withoutOneOffLength(state.timer, state.preset) }, 0).state)
  return restored(a) === restored(b)
}

// --- Ending a checked record ----------------------------------------------

/**
 * Ends a checked saved timer at the moment `at` (D-172): a session was
 * started then in a tab that couldn't read this timer, and that one carries
 * on instead. Returns the session to save, or null for none:
 *
 * - A focus session, running or paused, ends as if Stop was pressed at that
 *   moment, and counts with at least 15 minutes focused (D-07).
 * - One that had already ended by itself by then, at zero or after 60 minutes
 *   paused, ends when it really ended (D-64).
 * - A break, and a timer that hasn't started, just end.
 *
 * The session keeps the task name, the tag and the time zone it was saved
 * with, and gets its copy of the note as stored in `notes` (D-178), if they
 * can be read. Nothing here alerts: the caller saves the session and no more.
 */
export function endSavedTimer(
  saved: CheckedSavedTimer,
  at: Instant,
  newSessionId: () => string,
  notes: readonly LivingNote[] | null = null,
): SessionRecord | null {
  const { timer, taskName, tagId } = saved.state
  if (timer.mode !== 'focus' || timer.timeZone === null) {
    return null
  }
  const settled = settle(timer.countdown, at)
  if (settled.status === 'idle') {
    return null
  }
  const countdown = settled.status === 'ended' ? settled : stopCountdown(settled, at)
  const note = notes === null ? null : copyForSession(withNotesAround({ ...saved.state, notes }, notes, notes))
  const ended = endFocusSession(countdown, { taskName, tagId, note: note ?? '', timeZone: timer.timeZone, newSessionId })
  return ended.type === 'focus_saved' ? ended.record : null
}
