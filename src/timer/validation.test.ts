import { describe, expect, it } from 'vitest'
import { validateField, validatePlannedMinutes, validatePresetLengths } from './validation.ts'

// Spec 3.3 and 14: focus 15–180 minutes, short break 1–30, long break 5–60,
// long break after 2–8 sessions; whole numbers only.

describe('validateField: both sides of every range', () => {
  it.each([
    { field: 'focusMinutes', below: 14, min: 15, max: 180, above: 181, error: 'Focus length must be from 15 to 180 minutes.' },
    { field: 'shortBreakMinutes', below: 0, min: 1, max: 30, above: 31, error: 'Short break must be from 1 to 30 minutes.' },
    { field: 'longBreakMinutes', below: 4, min: 5, max: 60, above: 61, error: 'Long break must be from 5 to 60 minutes.' },
    { field: 'longBreakAfter', below: 1, min: 2, max: 8, above: 9, error: '"Long break after" must be from 2 to 8 focus sessions.' },
  ] as const)('$field accepts $min and $max, rejects $below and $above', ({ field, below, min, max, above, error }) => {
    expect(validateField(field, min)).toEqual({ ok: true, value: min })
    expect(validateField(field, max)).toEqual({ ok: true, value: max })
    expect(validateField(field, below)).toEqual({ ok: false, error })
    expect(validateField(field, above)).toEqual({ ok: false, error })
  })
})

describe('validateField: whole numbers only', () => {
  it.each([
    { field: 'focusMinutes', value: 25.5, error: 'Focus length must be a whole number of minutes.' },
    { field: 'focusMinutes', value: 14.9, error: 'Focus length must be a whole number of minutes.' },
    { field: 'shortBreakMinutes', value: 1.5, error: 'Short break must be a whole number of minutes.' },
    { field: 'longBreakMinutes', value: 59.99, error: 'Long break must be a whole number of minutes.' },
    { field: 'longBreakAfter', value: 3.5, error: '"Long break after" must be a whole number of focus sessions.' },
  ] as const)('$field rejects $value', ({ field, value, error }) => {
    expect(validateField(field, value)).toEqual({ ok: false, error })
  })
})

describe('validateField: non-numbers', () => {
  it.each([
    { name: 'a numeric string', value: '25' },
    { name: 'an empty string', value: '' },
    { name: 'null', value: null },
    { name: 'undefined', value: undefined },
    { name: 'NaN', value: Number.NaN },
    { name: 'Infinity', value: Number.POSITIVE_INFINITY },
    { name: 'a boolean', value: true },
    { name: 'an array', value: [25] },
  ])('rejects $name', ({ value }) => {
    expect(validateField('focusMinutes', value)).toEqual({ ok: false, error: 'Focus length must be a number.' })
  })
})

describe('validatePlannedMinutes', () => {
  it('checks each mode against its own range', () => {
    expect(validatePlannedMinutes('focus', 14)).toEqual({ ok: false, error: 'Focus length must be from 15 to 180 minutes.' })
    expect(validatePlannedMinutes('focus', 50).ok).toBe(true)
    expect(validatePlannedMinutes('short_break', 31)).toEqual({ ok: false, error: 'Short break must be from 1 to 30 minutes.' })
    expect(validatePlannedMinutes('short_break', 30).ok).toBe(true)
    // 45 is too long for a short break but fine for a long one.
    expect(validatePlannedMinutes('short_break', 45).ok).toBe(false)
    expect(validatePlannedMinutes('long_break', 45).ok).toBe(true)
    expect(validatePlannedMinutes('long_break', 4)).toEqual({ ok: false, error: 'Long break must be from 5 to 60 minutes.' })
  })
})

describe('validatePresetLengths', () => {
  it('accepts the default Pomodoro preset and returns only the four lengths', () => {
    const preset = { name: 'Pomodoro', focusMinutes: 25, shortBreakMinutes: 5, longBreakMinutes: 15, longBreakAfter: 4 }
    expect(validatePresetLengths(preset)).toEqual({
      ok: true,
      value: { focusMinutes: 25, shortBreakMinutes: 5, longBreakMinutes: 15, longBreakAfter: 4 },
    })
  })

  it('reports every failing field with its own message', () => {
    expect(validatePresetLengths({ focusMinutes: 200, shortBreakMinutes: 5, longBreakMinutes: 2.5, longBreakAfter: '4' })).toEqual({
      ok: false,
      errors: {
        focusMinutes: 'Focus length must be from 15 to 180 minutes.',
        longBreakMinutes: 'Long break must be a whole number of minutes.',
        longBreakAfter: '"Long break after" must be a number.',
      },
    })
  })

  it('rejects input that is not an object', () => {
    const result = validatePresetLengths(null)
    expect(result.ok).toBe(false)
    expect(result.ok ? {} : result.errors).toEqual({
      focusMinutes: 'Focus length must be a number.',
      shortBreakMinutes: 'Short break must be a number.',
      longBreakMinutes: 'Long break must be a number.',
      longBreakAfter: '"Long break after" must be a number.',
    })
  })
})
