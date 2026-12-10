/**
 * Timer and preset limits (spec 3.3; D-14, D-30, D-35).
 *
 * Plain TypeScript with no browser APIs, so the phase 3 API can apply the
 * same rules to whatever a client sends (spec 9, input validation).
 */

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
