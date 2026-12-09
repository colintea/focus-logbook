import type { PresetLengths } from './validation.ts'

/**
 * Defaults, in one place. The timer screen starts on this preset, and slice
 * 8's preset chips will use the same constant, so the default lengths are
 * written only once.
 */

/** The default preset, Pomodoro: 25 min focus, 5 min short break, 15 min long break after 4 sessions (spec 6.1, D-30). */
export const POMODORO: PresetLengths = Object.freeze({
  focusMinutes: 25,
  shortBreakMinutes: 5,
  longBreakMinutes: 15,
  longBreakAfter: 4,
})
