/**
 * The inline time edit (spec 6.2; D-35, D-73): reading what was typed into the
 * field, and the words around it. Pure functions; the ranges come from
 * validation.ts (spec 3.3), so they are written only once.
 */

import { modeName } from './display.ts'
import { plannedLengthRange, type TimerMode, type Validation, validatePlannedMinutes } from './validation.ts'

/** The words of the edit: the unit after the field and the tooltip on the time (D-29). */
export const EDIT_WORDS = {
  unit: 'min',
  tooltip: 'Click to edit',
} as const

/** The allowed range, shown when Enter is pressed on a value that can't be used: "Focus: 15–180 min". */
export function lengthRangeText(mode: TimerMode): string {
  const { min, max } = plannedLengthRange(mode)
  return `${modeName(mode)}: ${min}–${max} ${EDIT_WORDS.unit}`
}

/** The edit field's accessible name: "Focus length in minutes". */
export function lengthFieldName(mode: TimerMode): string {
  return `${modeName(mode)} length in minutes`
}

/**
 * Read by screen readers before the time on the button that opens the edit:
 * "Focus length", so the button is named "Focus length 25:00".
 */
export function lengthButtonPrefix(mode: TimerMode): string {
  return `${modeName(mode)} length`
}

/** Whole minutes: ASCII digits only. */
const DIGITS_ONLY = /^[0-9]+$/

/**
 * Reads the field's text as the length of a run in `mode`, in whole minutes
 * (D-73). Spaces around the number are ignored. Anything else that isn't
 * digits (empty input, decimals, signs, letters, spaces inside the number)
 * and any value outside the mode's range is rejected, never corrected, and the
 * error is the allowed range.
 */
export function parseLengthInput(text: string, mode: TimerMode): Validation<number> {
  const trimmed = text.trim()
  if (DIGITS_ONLY.test(trimmed)) {
    const checked = validatePlannedMinutes(mode, Number(trimmed))
    if (checked.ok) {
      return checked
    }
  }
  return { ok: false, error: lengthRangeText(mode) }
}
