/**
 * For tests only (the app never imports it): preset records to build timer
 * states from, with fixed times, so tests can compare states exactly.
 */

import { orderFromTime, type Preset, pomodoroPreset } from '../timer/presets.ts'
import type { SavedTimer } from '../timer/savedTimer.ts'
import { type PresetLengths, toUtcSecond } from '../timer/validation.ts'

/** When the test presets were added: 1 December 2026, before every test clock. */
export const ADDED_AT = Date.parse('2026-12-01T12:00:00Z')

/** Pomodoro as the presets store adds it, with its fixed ID (D-91). */
export const POMODORO_PRESET: Preset = pomodoroPreset(ADDED_AT)

/** Only Pomodoro: a device that hasn't added a preset. */
export const ONLY_POMODORO: readonly Preset[] = [POMODORO_PRESET]

/** A preset added `minutesLater` minutes after Pomodoro and never moved, so lists sort in that order. */
export function presetRecord(id: string, name: string, lengths: PresetLengths, minutesLater: number): Preset {
  const time = toUtcSecond(ADDED_AT + minutesLater * 60_000)
  return { id, name, ...lengths, deleted: false, order: orderFromTime(time), createdAt: time, updatedAt: time }
}

/** A preset as databases before version 6 stored it, and older tabs hand it over: with no order (D-151). */
export function withoutOrder(preset: Preset): Omit<Preset, 'order'> {
  const { order: _order, ...older } = preset
  return older
}

export const DEEP_WORK_LENGTHS: PresetLengths = { focusMinutes: 50, shortBreakMinutes: 10, longBreakMinutes: 20, longBreakAfter: 2 }

/** Deep work, 50 / 10, long break of 20 after 2 sessions, added after Pomodoro. */
export const DEEP_WORK: Preset = presetRecord('0b9d2f4e-6a1c-4c3e-9f57-2d8e1a7b3c40', 'Deep work', DEEP_WORK_LENGTHS, 1)

/** Pomodoro, then Deep work. */
export const POMODORO_AND_DEEP_WORK: readonly Preset[] = [POMODORO_PRESET, DEEP_WORK]

/**
 * A timer record in the format slices 9a to 16 saved (version 3, D-104): the
 * same timer with no task name (D-147). Older tabs and databases hold these.
 */
export function asVersion3(saved: SavedTimer): unknown {
  const { taskName: _taskName, ...state } = saved.state
  return { version: 3, savedAt: saved.savedAt, state }
}

/**
 * A timer record in the format slices 8a and 8b saved (version 2, D-93): the
 * same timer, with the chosen tag kept on the focus run instead of the state,
 * and none during a break, where version 2 had nowhere to keep it (D-104).
 * Older tabs and databases hold these.
 */
export function asVersion2(saved: SavedTimer): unknown {
  const { tagId, timer, presetId, preset, cycle } = saved.state
  const run = timer.mode === 'focus' ? { mode: timer.mode, countdown: timer.countdown, tagId, timeZone: timer.timeZone } : timer
  return { version: 2, savedAt: saved.savedAt, state: { presetId, preset, timer: run, cycle } }
}

/**
 * A timer record in the format slice 7b saved (version 1, D-87): as version
 * 2, with no preset ID. Older tabs and databases hold these (D-93).
 */
export function asVersion1(saved: SavedTimer): unknown {
  const v2 = asVersion2(saved) as { readonly savedAt: string; readonly state: Record<string, unknown> }
  const { presetId: _presetId, ...state } = v2.state
  return { version: 1, savedAt: v2.savedAt, state }
}
