import type { PresetLengths } from './validation.ts'

/**
 * Defaults, in one place, so the default preset is written only once: the
 * database upgrade that creates the presets store adds it (D-91), and the
 * preset editor fills in its lengths for a new preset (D-92).
 */

/** The default preset, Pomodoro: 25 min focus, 5 min short break, 15 min long break after 4 sessions (spec 6.1, D-30). */
export const POMODORO: PresetLengths = Object.freeze({
  focusMinutes: 25,
  shortBreakMinutes: 5,
  longBreakMinutes: 15,
  longBreakAfter: 4,
})

/** Pomodoro's name (spec 6.1). */
export const POMODORO_NAME = 'Pomodoro'

/**
 * Pomodoro's ID: fixed, the same on every device, so phase 3 sync merges
 * every device's Pomodoro into one record by its ID (D-16, D-91).
 */
export const POMODORO_ID = '33388577-12b5-4dfb-988c-96b3f9950429'
