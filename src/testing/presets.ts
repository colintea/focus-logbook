/**
 * For tests only (the app never imports it): preset records to build timer
 * states from, with fixed times, so tests can compare states exactly.
 */

import { type Preset, pomodoroPreset } from '../timer/presets.ts'
import type { SavedTimer } from '../timer/savedTimer.ts'
import { type PresetLengths, toUtcSecond } from '../timer/validation.ts'

/** When the test presets were added: 1 December 2026, before every test clock. */
export const ADDED_AT = Date.parse('2026-12-01T12:00:00Z')

/** Pomodoro as the presets store adds it, with its fixed ID (D-91). */
export const POMODORO_PRESET: Preset = pomodoroPreset(ADDED_AT)

/** Only Pomodoro: a device that hasn't added a preset. */
export const ONLY_POMODORO: readonly Preset[] = [POMODORO_PRESET]

/** A preset added `order` minutes after Pomodoro, so lists sort in that order. */
export function presetRecord(id: string, name: string, lengths: PresetLengths, order: number): Preset {
  const time = toUtcSecond(ADDED_AT + order * 60_000)
  return { id, name, ...lengths, deleted: false, createdAt: time, updatedAt: time }
}

export const DEEP_WORK_LENGTHS: PresetLengths = { focusMinutes: 50, shortBreakMinutes: 10, longBreakMinutes: 20, longBreakAfter: 2 }

/** Deep work, 50 / 10, long break of 20 after 2 sessions, added after Pomodoro. */
export const DEEP_WORK: Preset = presetRecord('0b9d2f4e-6a1c-4c3e-9f57-2d8e1a7b3c40', 'Deep work', DEEP_WORK_LENGTHS, 1)

/** Pomodoro, then Deep work. */
export const POMODORO_AND_DEEP_WORK: readonly Preset[] = [POMODORO_PRESET, DEEP_WORK]

/**
 * A timer record in the format slice 7b saved (version 1, D-87): the same
 * timer, with no preset ID. Older tabs and databases hold these (D-93).
 */
export function asVersion1(saved: SavedTimer): unknown {
  const { presetId: _presetId, ...state } = saved.state
  return { version: 1, savedAt: saved.savedAt, state }
}
