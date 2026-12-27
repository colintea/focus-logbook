/**
 * Settings (spec 6.7, 10.1; D-76, D-114, D-115): their names and defaults,
 * the record each is stored as, the words about them, and the check for
 * records read from storage.
 *
 * Pure functions over plain data, like tags.ts: no storage and no clock.
 * src/storage saves a change in one transaction, then tells the other tabs,
 * which read the settings again (D-114).
 */

import { APP_NAME } from '../appName.ts'
import type { Instant } from './countdown.ts'
import { parseUtcSecond, toUtcSecond } from './validation.ts'

/** The settings in phase 1 (D-114), each stored as its own record under this name. */
export type SettingName = 'chime' | 'keyboardShortcuts'

/** In the order the Settings page shows them. */
export const SETTING_NAMES: readonly SettingName[] = ['chime', 'keyboardShortcuts']

/** Every setting's value. Both are switches. */
export type Settings = { readonly [Name in SettingName]: boolean }

/**
 * Both on (D-114). A setting with no record has its default: a default is
 * never written just because the record is missing, so phase 3 never uploads
 * a default as if someone had changed it (the reason D-91 gives for presets).
 */
export const DEFAULT_SETTINGS: Settings = Object.freeze({ chime: true, keyboardShortcuts: true })

/**
 * One setting as stored (spec 10.1, D-114): keyed by its name, with its value
 * and when this device last changed it (UTC, ISO 8601, whole seconds), so
 * phase 3 can sync each one with most-recent-change-wins (D-16).
 */
export interface SettingRecord {
  readonly name: SettingName
  readonly value: boolean
  readonly updatedAt: string
}

/** The record for a change made at `now`. */
export function settingRecord(name: SettingName, value: boolean, now: Instant): SettingRecord {
  return { name, value, updatedAt: toUtcSecond(now) }
}

/** The one line under the title of Settings: why its two switches can't be changed (spec 6.7, handoff 4.8, D-185). Which one shows is in src/shell/troubleLine.ts. */
export const SETTINGS_LINE_WORDS = {
  /** This tab is out of date. */
  reload: "Some settings can't be changed until you reload this tab.",
  /** An older tab is holding up an update. */
  closeOthers: `Some settings can't be changed until you close other ${APP_NAME} tabs.`,
  loading: 'Loading your settings',
  cantRead: "Some settings can't be changed right now.",
} as const

/** The words of the old pop-out's Chime (popOut.ts), until slice R11. The message of Settings itself is the one at the bottom (settingEdits.ts). */
export const SETTINGS_WORDS = {
  /** A change that couldn't be saved. */
  saveFailed: "Couldn't save the setting. Try again.",
  /** Its tooltip while settings can't be read. */
  unreadable: "Settings can't be changed in this tab right now.",
} as const

// --- Settings read from storage (spec 9, D-114) ----------------------------

/**
 * The checks a setting record read from storage must pass, in the order they
 * run. The console names the one that failed, never the record.
 */
export type SettingCheck =
  /** Not a plain object, or a field is missing or has the wrong type (other than the value). */
  | 'fields'
  /** Not the name of a setting this version knows. */
  | 'name'
  /** The value isn't true or false: the string "false", say. */
  | 'value'
  /** The time isn't an exact UTC time in whole seconds. */
  | 'timestamps'

export interface CheckedSettings {
  /** Each setting's value: the stored one where its record passed, otherwise the default. */
  readonly settings: Settings
  /** Each record left out: its position in the input and the check it failed. Never the record itself. */
  readonly leftOut: readonly { readonly index: number; readonly check: SettingCheck }[]
}

function isSettingName(value: unknown): value is SettingName {
  return typeof value === 'string' && (SETTING_NAMES as readonly string[]).includes(value)
}

type Fields = Readonly<Record<string, unknown>>

/** A field the record has as its own property, or undefined: inherited properties never count. */
function own(fields: Fields, name: string): unknown {
  return Object.hasOwn(fields, name) ? fields[name] : undefined
}

/** The first check one record fails, or its name and value if it passes. */
export function checkSettingRecord(input: unknown): { readonly ok: true; readonly value: SettingRecord } | { readonly ok: false; readonly check: SettingCheck } {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { ok: false, check: 'fields' }
  }
  const fields = input as Fields
  const name = own(fields, 'name')
  const value = own(fields, 'value')
  const updatedAt = own(fields, 'updatedAt')
  if (typeof name !== 'string' || typeof updatedAt !== 'string') {
    return { ok: false, check: 'fields' }
  }
  if (!isSettingName(name)) {
    return { ok: false, check: 'name' }
  }
  // Only true or false: "false", 0 or null would read as one or the other by accident.
  if (typeof value !== 'boolean') {
    return { ok: false, check: 'value' }
  }
  if (parseUtcSecond(updatedAt) === null) {
    return { ok: false, check: 'timestamps' }
  }
  return { ok: true, value: { name, value, updatedAt } }
}

/**
 * Checks the setting records read from storage before use (spec 9, D-114).
 * A record that fails is left out, and its setting keeps its default; it
 * stays stored. A setting with no record has its default. The store is keyed
 * by name, so two records never share one.
 */
export function checkStoredSettings(records: readonly unknown[]): CheckedSettings {
  const settings: { [Name in SettingName]: boolean } = { ...DEFAULT_SETTINGS }
  const leftOut: { index: number; check: SettingCheck }[] = []
  records.forEach((record, index) => {
    const checked = checkSettingRecord(record)
    if (checked.ok) {
      settings[checked.value.name] = checked.value.value
    } else {
      leftOut.push({ index, check: checked.check })
    }
  })
  return { settings, leftOut }
}

/** Do the two hold the same values? */
export function sameSettings(a: Settings | null, b: Settings | null): boolean {
  if (a === null || b === null) {
    return a === b
  }
  return SETTING_NAMES.every((name) => a[name] === b[name])
}

/**
 * The settings in effect (D-114): the latest read; while settings can't be
 * read, the last values read; else the defaults.
 */
export function settingsInEffect(log: { readonly settings: Settings | null; readonly lastReadSettings: Settings | null }): Settings {
  return log.settings ?? log.lastReadSettings ?? DEFAULT_SETTINGS
}
