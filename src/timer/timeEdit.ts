/**
 * The time edit popover (spec 6.2; D-35, D-73, D-78): reading what was typed
 * into its field, and the words in and around it. Pure functions; the ranges
 * come from validation.ts (spec 3.3), so they are written only once.
 */

import { modeName } from './display.ts'
import { plannedLengthRange, type TimerMode, type Validation, validatePlannedMinutes } from './validation.ts'

/** The words of the edit: the tooltip on the time (D-29), the unit after the field, the popover's buttons and what's wrong with a value. */
export const EDIT_WORDS = {
  tooltip: 'Click to edit',
  unit: 'min',
  ok: 'OK',
  cancel: 'Cancel',
  empty: 'Enter a number',
  notWhole: 'Whole minutes only',
  tooShort: 'Too short',
  tooLong: 'Too long',
} as const

/** The allowed range, always shown under the field: "Focus: 15–180 min". */
export function lengthRangeText(mode: TimerMode): string {
  const { min, max } = plannedLengthRange(mode)
  return `${modeName(mode)}: ${min}–${max} ${EDIT_WORDS.unit}`
}

/**
 * The popover's accessible name, also read by screen readers before the time
 * on the button that opens it: "Focus length", so that button is named
 * "Focus length 25:00".
 */
export function lengthName(mode: TimerMode): string {
  return `${modeName(mode)} length`
}

/** The field's accessible name: "Focus length in minutes". */
export function lengthFieldName(mode: TimerMode): string {
  return `${lengthName(mode)} in minutes`
}

/** Whole minutes: ASCII digits only. */
const DIGITS_ONLY = /^[0-9]+$/

/**
 * Reads the field's text as the length of a run in `mode`, in whole minutes
 * (D-73). Spaces around the number are ignored. Anything else that isn't
 * digits (empty input, decimals, signs, letters, spaces inside the number)
 * and any value outside the mode's range is rejected, never corrected. The
 * error is the range line as it then reads: what's wrong, then the allowed
 * range ("Too short. Focus: 15–180 min", D-78).
 */
export function parseLengthInput(text: string, mode: TimerMode): Validation<number> {
  const trimmed = text.trim()
  let problem: string
  if (trimmed === '') {
    problem = EDIT_WORDS.empty
  } else if (!DIGITS_ONLY.test(trimmed)) {
    problem = EDIT_WORDS.notWhole
  } else {
    const minutes = Number(trimmed)
    const checked = validatePlannedMinutes(mode, minutes)
    if (checked.ok) {
      return checked
    }
    // Digits only, so the number is whole, and out of range: too long beyond the top (a number too big for a float included).
    problem = minutes < plannedLengthRange(mode).min ? EDIT_WORDS.tooShort : EDIT_WORDS.tooLong
  }
  return { ok: false, error: `${problem}. ${lengthRangeText(mode)}` }
}
