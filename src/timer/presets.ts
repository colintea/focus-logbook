/**
 * Presets (spec 6.1; D-90 to D-93): the preset record and its rules, the
 * words the preset editor shows, and the check for presets read from
 * storage.
 *
 * Pure functions over plain data, like the rest of src/timer: no storage and
 * no clock. Changing presets is a timer operation (timer.ts), because whether
 * presets can change depends on the timer (D-90).
 */

import type { Instant } from './countdown.ts'
import { POMODORO, POMODORO_ID, POMODORO_NAME } from './defaults.ts'
import { cutName, NAME_MAX_CHARACTERS, nameLength, sameName, trimName } from './names.ts'
import { EDIT_WORDS } from './timeEdit.ts'
import {
  isUuid,
  LIMITS,
  parseUtcSecond,
  type PresetField,
  type PresetLengths,
  toUtcSecond,
  validatePresetLengths,
} from './validation.ts'

/**
 * A preset on this device: the spec 10.1 shape (the user ID comes with
 * accounts in phase 3), and when it was added.
 */
export interface Preset extends PresetLengths {
  /** A UUID. Pomodoro's is fixed, the same on every device (D-91). */
  readonly id: string
  /** 1–24 characters with no spaces at the ends, unique among presets not deleted, ignoring case (D-91). */
  readonly name: string
  /** A deleted preset is kept with this flag set, hidden and not counted, so the deletion can sync in phase 3 (D-16, D-91). */
  readonly deleted: boolean
  /**
   * Its place in the list (D-151): presets are listed by this number, smallest
   * first, then by ID. A new preset's starts as its createdAt in seconds since
   * 1970, so presets nobody moved are listed in the order they were added; a
   * moved one gets a number between its neighbors', which needn't be whole.
   */
  readonly order: number
  /** When it was added on this device, UTC, ISO 8601, whole seconds. */
  readonly createdAt: string
  /** When it last changed, UTC, ISO 8601, whole seconds, by this device's clock for now. */
  readonly updatedAt: string
}

/** At most this many presets that aren't deleted (D-91, D-151). */
export const MAX_PRESETS = 12

/** The words about presets (D-90, D-92). The screen shows them as they are. */
export const PRESET_WORDS = {
  /** Presets can't change while a focus session is running or paused (D-90). */
  focusUnderWay: 'Stop or finish the session to change presets.',
  /** Presets can't change during a break, nor while one is on offer (D-90, D-150). */
  breakUnderWay: 'Skip or finish the break to change presets.',
  /** Never shown: at 12 there is no plus (handoff 4.3, D-151). */
  tooMany: `You can have up to ${MAX_PRESETS} presets.`,
  enterName: 'Enter a name',
  nameTooLong: 'At most 24 characters',
  nameTaken: 'You already have a preset with this name',
  /** "Long break after" counts sessions, so its messages say so: "At least 2 sessions". */
  sessions: 'sessions',
  wholeNumbers: 'Whole numbers only',
  /** Never shown: the last preset has no Delete (handoff 4.3). */
  onlyPreset: "Your only preset can't be deleted.",
  /** Never shown: the screen only ever names presets in use. */
  unknownPreset: "That preset doesn't exist.",
} as const

/** What a new preset is called until you name it (handoff 4.3). */
export const NEW_PRESET_NAME = 'New preset'

/** The unit each length is counted in, as its messages say it. */
const UNITS: { readonly [F in PresetField]: string } = {
  focusMinutes: EDIT_WORDS.unit,
  shortBreakMinutes: EDIT_WORDS.unit,
  longBreakMinutes: EDIT_WORDS.unit,
  longBreakAfter: PRESET_WORDS.sessions,
}

/** The message for a length that isn't whole. */
const WHOLE_ONLY: { readonly [F in PresetField]: string } = {
  focusMinutes: EDIT_WORDS.notWhole,
  shortBreakMinutes: EDIT_WORDS.notWhole,
  longBreakMinutes: EDIT_WORDS.notWhole,
  longBreakAfter: PRESET_WORDS.wholeNumbers,
}

const LENGTH_FIELDS: readonly PresetField[] = ['focusMinutes', 'shortBreakMinutes', 'longBreakMinutes', 'longBreakAfter']

/** Pomodoro as a new record at `at`: the default preset with its fixed ID (spec 6.1, D-91). */
export function pomodoroPreset(at: Instant): Preset {
  const time = toUtcSecond(at)
  return {
    id: POMODORO_ID,
    name: POMODORO_NAME,
    ...lengthsOf(POMODORO),
    deleted: false,
    order: orderFromTime(time),
    createdAt: time,
    updatedAt: time,
  }
}

/** A preset's four lengths, and nothing else. */
export function lengthsOf(preset: PresetLengths): PresetLengths {
  return {
    focusMinutes: preset.focusMinutes,
    shortBreakMinutes: preset.shortBreakMinutes,
    longBreakMinutes: preset.longBreakMinutes,
    longBreakAfter: preset.longBreakAfter,
  }
}

export function sameLengths(a: PresetLengths, b: PresetLengths): boolean {
  return LENGTH_FIELDS.every((field) => a[field] === b[field])
}

/** The presets in use (not deleted), in the order given, the list's own (D-151): one chip each (spec 6.1). */
export function presetsInUse(presets: readonly Preset[]): Preset[] {
  return presets.filter((preset) => !preset.deleted)
}

/** The preset in use with this ID, or undefined if it is missing or deleted. */
export function presetInUse(presets: readonly Preset[], id: string): Preset | undefined {
  return presets.find((preset) => preset.id === id && !preset.deleted)
}

/** The preset in use that has this name, ignoring case, other than the one with the ID `except`; undefined if the name is free. */
export function presetNamed(presets: readonly Preset[], name: string, except: string | null): Preset | undefined {
  return presets.find((preset) => !preset.deleted && preset.id !== except && sameName(preset.name, name))
}

/**
 * `name` if no preset in use has it, otherwise with the first number that
 * makes it free: "New preset 2" (handoff 4.3), or "Short 2" for one that Undo
 * brings back after its name was taken (D-177). Never longer than a name may
 * be: the name is cut to make room for the number.
 */
export function freeName(name: string, presets: readonly Preset[]): string {
  let free = name
  for (let number = 2; presetNamed(presets, free, null) !== undefined; number += 1) {
    const ending = ` ${number}`
    free = trimName(cutName(name, NAME_MAX_CHARACTERS - ending.length)) + ending
  }
  return free
}

// --- What the editor saves (D-91, D-92) ----------------------------------

/** What the preset editor saves: a name and the four lengths. */
export interface PresetDraft extends PresetLengths {
  readonly name: string
}

export type PresetDraftField = 'name' | PresetField

/** The editor's fields, as typed (D-92). */
export type PresetForm = { readonly [F in PresetDraftField]: string }

/** How to fix each field that can't be saved, in the words the editor shows. */
export type PresetDraftErrors = { readonly [F in PresetDraftField]?: string }

export type PresetDraftCheck =
  | { readonly ok: true; readonly value: PresetDraft }
  | { readonly ok: false; readonly errors: PresetDraftErrors }

/** The editor's fields, top to bottom. */
const DRAFT_FIELDS: readonly PresetDraftField[] = ['name', ...LENGTH_FIELDS]

/**
 * How to fix a name, or null if it can be saved: 1–24 characters once the
 * spaces at the ends are removed, and not the name of another preset in use,
 * ignoring case. A deleted preset's name is free again. `editing` is the
 * preset being edited, which may keep its own name.
 */
function nameError(name: string, presets: readonly Preset[], editing: string | null): string | null {
  const trimmed = trimName(name)
  if (trimmed === '') {
    return PRESET_WORDS.enterName
  }
  if (nameLength(trimmed) > NAME_MAX_CHARACTERS) {
    return PRESET_WORDS.nameTooLong
  }
  return presetNamed(presets, trimmed, editing) === undefined ? null : PRESET_WORDS.nameTaken
}

/**
 * How to fix a length that validatePresetLengths refused, in the editor's
 * words: the slice 6 wording for minutes ("At least 15 min", "At most 180
 * min", "Whole minutes only", "Enter a number"; D-80, D-92), and the same in
 * sessions for "long break after" ("At least 2 sessions", "Whole numbers
 * only").
 */
function lengthWording(field: PresetField, value: unknown): string {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    return EDIT_WORDS.empty
  }
  if (Number.isFinite(value) && !Number.isInteger(value)) {
    return WHOLE_ONLY[field]
  }
  const { min, max } = LIMITS[field]
  return value < min ? `${EDIT_WORDS.atLeast} ${min} ${UNITS[field]}` : `${EDIT_WORDS.atMost} ${max} ${UNITS[field]}`
}

/**
 * The lengths that can't be saved, each with how to fix it: which ones is
 * validatePresetLengths's call (spec 3.3), the same check as everywhere
 * else; only the words are the editor's. Fields left out of `lengths` are
 * not reported.
 */
function lengthErrors(lengths: Partial<Record<PresetField, unknown>>): { [F in PresetField]?: string } {
  const checked = validatePresetLengths(lengths)
  const errors: { [F in PresetField]?: string } = {}
  if (checked.ok) {
    return errors
  }
  for (const field of LENGTH_FIELDS) {
    if (Object.hasOwn(lengths, field) && checked.errors[field] !== undefined) {
      errors[field] = lengthWording(field, lengths[field])
    }
  }
  return errors
}

function draftCheck(errors: PresetDraftErrors, draft: () => PresetDraft): PresetDraftCheck {
  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, value: draft() }
}

/**
 * Checks what the editor would save against the preset rules (D-91), with
 * the message for each field that fails (D-92). The name is kept without the
 * spaces at its ends. `editing` is the ID of the preset being edited, or null
 * for a new one. The limit is not checked here: adding a preset checks it
 * (timer.ts).
 */
export function checkPresetDraft(draft: PresetDraft, presets: readonly Preset[], editing: string | null): PresetDraftCheck {
  const errors: { [F in PresetDraftField]?: string } = {}
  const name = nameError(draft.name, presets, editing)
  if (name !== null) {
    errors.name = name
  }
  Object.assign(errors, lengthErrors(lengthsOf(draft)))
  return draftCheck(errors, () => ({ name: trimName(draft.name), ...lengthsOf(draft) }))
}

/** Whole numbers: ASCII digits only, as in the time edit (D-73). */
const DIGITS_ONLY = /^[0-9]+$/

/**
 * Reads a length as typed, like the time edit field (D-73): spaces around the
 * number are ignored; anything that isn't digits is rejected, never
 * corrected. Returns the number, or the message for text that isn't one; the
 * range is checked afterwards, with the other lengths.
 */
function readLength(field: PresetField, text: string): number | string {
  const trimmed = text.trim()
  if (trimmed === '') {
    return EDIT_WORDS.empty
  }
  return DIGITS_ONLY.test(trimmed) ? Number(trimmed) : WHOLE_ONLY[field]
}

/**
 * Reads the editor's fields as typed (D-92) and checks them like
 * checkPresetDraft, with the message for each field that can't be saved.
 */
export function readPresetForm(form: PresetForm, presets: readonly Preset[], editing: string | null): PresetDraftCheck {
  const errors: { [F in PresetDraftField]?: string } = {}
  const lengths: { [F in PresetField]?: number } = {}
  const name = nameError(form.name, presets, editing)
  if (name !== null) {
    errors.name = name
  }
  for (const field of LENGTH_FIELDS) {
    const read = readLength(field, form[field])
    if (typeof read === 'string') {
      errors[field] = read
    } else {
      lengths[field] = read
    }
  }
  Object.assign(errors, lengthErrors(lengths))
  return draftCheck(errors, () => ({ name: trimName(form.name), ...(lengths as PresetLengths) }))
}

/** The first message, in the editor's field order, for a refusal that names one reason. */
export function firstError(errors: PresetDraftErrors): string {
  const field = DRAFT_FIELDS.find((name) => errors[name] !== undefined)
  return field === undefined ? '' : (errors[field] ?? '')
}

/**
 * When a new preset is added: now, in whole seconds, but always after every
 * preset already here, even if the clock was set back or two are added within
 * a second (D-91).
 */
export function nextCreatedAt(presets: readonly Preset[], now: Instant): string {
  const latest = Math.max(Number.NEGATIVE_INFINITY, ...presets.map((preset) => parseUtcSecond(preset.createdAt) ?? Number.NEGATIVE_INFINITY))
  return toUtcSecond(Math.max(now, latest + 1000))
}

// --- The order of the presets (D-151) ------------------------------------

/** The place a preset starts with: its createdAt, a stored time, in seconds since 1970. */
export function orderFromTime(createdAt: string): number {
  return Date.parse(createdAt) / 1000
}

/** Lists presets by `order`, smallest first. The ID settles a tie, so the order is always the same. */
export function comparePresets(a: Preset, b: Preset): number {
  return a.order - b.order || compareText(a.id, b.id)
}

/**
 * The order of a preset added at `createdAt`, which puts it after every other,
 * deleted ones included: the larger of its own time in seconds and one more
 * than the largest order there is.
 */
export function nextOrder(presets: readonly Preset[], createdAt: string): number {
  return Math.max(orderFromTime(createdAt), ...presets.map((preset) => preset.order + 1))
}

/**
 * The presets with `presetId`, one in use, moved to place `toIndex` among the
 * presets in use, counted from 0 (D-151). It gets the number halfway between
 * its new neighbors, or one less than the first, or one more than the last,
 * so only its own record changes, with its time. Moving it to where it
 * already is returns the same list.
 *
 * Halving a gap can't go on for ever: after a few dozen moves into the same
 * one there is no number left between the two. Then, and when both neighbors
 * have the same number, this one step numbers every preset again, deleted ones
 * included so each keeps its place, in whole steps up from the first.
 */
export function movedPreset(presets: readonly Preset[], presetId: string, toIndex: number, now: Instant): readonly Preset[] {
  const inUse = presetsInUse(presets)
  const from = inUse.findIndex((preset) => preset.id === presetId)
  if (from === -1 || !Number.isInteger(toIndex) || toIndex < 0 || toIndex >= inUse.length) {
    throw new RangeError('A preset can only be moved to a place among the presets in use.')
  }
  if (toIndex === from) {
    return presets
  }
  const moved = inUse[from]
  const others = inUse.filter((preset) => preset !== moved)
  const before = toIndex === 0 ? undefined : others[toIndex - 1]
  const after = others.at(toIndex)
  const updatedAt = toUtcSecond(now)
  const order = orderBetween(before, after)
  if (order !== null) {
    return presets.map((preset) => (preset === moved ? { ...moved, order, updatedAt } : preset)).sort(comparePresets)
  }

  const listed = presets.filter((preset) => preset !== moved)
  listed.splice(after === undefined ? listed.length : listed.indexOf(after), 0, moved)
  const first = Math.floor(Math.min(...listed.map((preset) => preset.order)))
  // Numbers this large can't be counted up from one by one; no preset of this app has one.
  const start = Number.isSafeInteger(first) && Number.isSafeInteger(first + listed.length) ? first : 0
  return listed.map((preset, index) => (preset.order === start + index ? preset : { ...preset, order: start + index, updatedAt }))
}

/** A number that sorts strictly between two neighbors, or null if none fits. A missing neighbor is an end of the list. */
function orderBetween(before: Preset | undefined, after: Preset | undefined): number | null {
  const low = before?.order ?? Number.NEGATIVE_INFINITY
  const high = after?.order ?? Number.POSITIVE_INFINITY
  // Halved first, so two very large numbers don't add up to infinity.
  const order = before === undefined ? high - 1 : after === undefined ? low + 1 : low / 2 + high / 2
  return Number.isFinite(order) && order > low && order < high ? order : null
}

// --- Presets read from storage (spec 9, D-91) ----------------------------

/**
 * The checks a preset read from storage must pass, in the order they run.
 * The console names the one that failed, never the record.
 */
export type PresetCheck =
  /** Not a plain object, or a field is missing or has the wrong type. */
  | 'fields'
  /** The ID isn't in UUID format, or an earlier record has the same one. */
  | 'id'
  /** The name is empty, over 24 characters, or has spaces at its ends. */
  | 'name'
  /** A length is outside spec 3.3. */
  | 'lengths'
  /** A time isn't an exact UTC time in whole seconds. */
  | 'timestamps'
  /** It would be a 13th preset in use (D-151). */
  | 'limit'
  /** A preset in use that is listed earlier has the same name, ignoring case. */
  | 'name_taken'

export type PresetRecordCheck = { readonly ok: true; readonly value: Preset } | { readonly ok: false; readonly check: PresetCheck }

/** Thrown inside checkPresetRecord at the first failed check, and caught there. */
class PresetCheckFailed {
  readonly check: PresetCheck
  constructor(check: PresetCheck) {
    this.check = check
  }
}

function fail(check: PresetCheck): never {
  throw new PresetCheckFailed(check)
}

type Fields = Readonly<Record<string, unknown>>

/** A field the record must have as its own property, of the type `is` accepts; anything else fails 'fields'. */
function own<T>(fields: Fields, name: string, is: (value: unknown) => value is T): T {
  const value = Object.hasOwn(fields, name) ? fields[name] : undefined
  if (!is(value)) {
    fail('fields')
  }
  return value
}

const isString = (value: unknown): value is string => typeof value === 'string'
const isNumber = (value: unknown): value is number => typeof value === 'number'
const isFiniteNumber = (value: unknown): value is number => Number.isFinite(value)
const isBoolean = (value: unknown): value is boolean => typeof value === 'boolean'

/**
 * Checks one preset record from outside this tab's memory: read from
 * storage, or handed over by another tab (spec 9). A preset with no order,
 * from a tab older than database version 6, gets the one the upgrade gives:
 * its createdAt in seconds (D-151). Returns a record built from the checked
 * fields only, or the first check that failed. The rules between presets (the
 * limit, unique names) are checkStoredPresets's.
 */
export function checkPresetRecord(input: unknown): PresetRecordCheck {
  try {
    if (typeof input !== 'object' || input === null || Array.isArray(input)) {
      fail('fields')
    }
    const fields = input as Fields
    const id = own(fields, 'id', isString)
    const name = own(fields, 'name', isString)
    const lengths = {
      focusMinutes: own(fields, 'focusMinutes', isNumber),
      shortBreakMinutes: own(fields, 'shortBreakMinutes', isNumber),
      longBreakMinutes: own(fields, 'longBreakMinutes', isNumber),
      longBreakAfter: own(fields, 'longBreakAfter', isNumber),
    }
    const deleted = own(fields, 'deleted', isBoolean)
    const order = Object.hasOwn(fields, 'order') ? own(fields, 'order', isFiniteNumber) : null
    const createdAt = own(fields, 'createdAt', isString)
    const updatedAt = own(fields, 'updatedAt', isString)

    if (!isUuid(id)) {
      fail('id')
    }
    // Stored exactly as the editor keeps it: trimmed, 1–24 characters.
    if (name === '' || trimName(name) !== name || nameLength(name) > NAME_MAX_CHARACTERS) {
      fail('name')
    }
    if (!validatePresetLengths(lengths).ok) {
      fail('lengths')
    }
    if (parseUtcSecond(createdAt) === null || parseUtcSecond(updatedAt) === null) {
      fail('timestamps')
    }
    return { ok: true, value: { id, name, ...lengths, deleted, order: order ?? orderFromTime(createdAt), createdAt, updatedAt } }
  } catch (error) {
    if (error instanceof PresetCheckFailed) {
      return { ok: false, check: error.check }
    }
    throw error
  }
}

export interface CheckedPresets {
  /** The presets that passed, in the list's order (D-151). Always at least one in use. */
  readonly presets: readonly Preset[]
  /** Each record left out: its position in the input and the check it failed. Never the record itself. */
  readonly leftOut: readonly { readonly index: number; readonly check: PresetCheck }[]
  /** No preset in use passed, so Pomodoro was put back, to be saved again (D-91). */
  readonly pomodoroAdded: boolean
}

/**
 * Checks the presets read from storage before use (spec 9, D-91): each record
 * with checkPresetRecord, then, in the list's order (D-151), the rules between
 * them: at most 12 in use, and no two in use with the same name. A record that
 * fails is left out; the earlier one of a clashing pair is kept. Deleted
 * presets are kept, but neither counted nor compared. If no preset in use is
 * left, Pomodoro is used, made new at `now` and listed last, and is to be
 * saved again.
 */
export function checkStoredPresets(records: readonly unknown[], now: Instant): CheckedPresets {
  const leftOut: { index: number; check: PresetCheck }[] = []
  const passed: { readonly index: number; readonly preset: Preset }[] = []
  const ids = new Set<string>()
  records.forEach((record, index) => {
    const checked = checkPresetRecord(record)
    if (!checked.ok) {
      leftOut.push({ index, check: checked.check })
    } else if (ids.has(checked.value.id)) {
      leftOut.push({ index, check: 'id' })
    } else {
      ids.add(checked.value.id)
      passed.push({ index, preset: checked.value })
    }
  })

  passed.sort((a, b) => comparePresets(a.preset, b.preset))
  const kept: Preset[] = []
  for (const { index, preset } of passed) {
    if (!preset.deleted) {
      const inUse = presetsInUse(kept)
      if (inUse.length >= MAX_PRESETS) {
        leftOut.push({ index, check: 'limit' })
        continue
      }
      if (inUse.some((other) => sameName(other.name, preset.name))) {
        leftOut.push({ index, check: 'name_taken' })
        continue
      }
    }
    kept.push(preset)
  }

  if (presetsInUse(kept).length > 0) {
    return { presets: kept, leftOut, pomodoroAdded: false }
  }
  const rest = kept.filter((preset) => preset.id !== POMODORO_ID)
  const pomodoro = pomodoroPreset(now)
  return { presets: [...rest, { ...pomodoro, order: nextOrder(rest, pomodoro.createdAt) }], leftOut, pomodoroAdded: true }
}

/** Orders two texts, such as IDs, by their characters, the same way in every language. */
function compareText(a: string, b: string): number {
  if (a === b) {
    return 0
  }
  return a < b ? -1 : 1
}
