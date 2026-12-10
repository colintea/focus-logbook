import { describe, expect, it } from 'vitest'
import { lengthButtonPrefix, lengthFieldName, lengthRangeText, parseLengthInput } from './timeEdit.ts'
import type { TimerMode } from './validation.ts'

// Spec 14 (D-35, D-73): the inline edit field takes whole minutes. Boundaries
// 14/15/180/181 (focus), 0/1/30/31 (short break), 4/5/60/61 (long break);
// empty, decimals, negative numbers and letters rejected; spaces around the
// number ignored. Every rejection shows the allowed range.

const RANGE_TEXT: { readonly [M in TimerMode]: string } = {
  focus: 'Focus: 15–180 min',
  short_break: 'Short break: 1–30 min',
  long_break: 'Long break: 5–60 min',
}

describe('parseLengthInput: both sides of each mode’s range', () => {
  it.each([
    { mode: 'focus', below: '14', min: '15', max: '180', above: '181' },
    { mode: 'short_break', below: '0', min: '1', max: '30', above: '31' },
    { mode: 'long_break', below: '4', min: '5', max: '60', above: '61' },
  ] as const)('$mode accepts $min and $max, rejects $below and $above', ({ mode, below, min, max, above }) => {
    expect(parseLengthInput(min, mode)).toEqual({ ok: true, value: Number(min) })
    expect(parseLengthInput(max, mode)).toEqual({ ok: true, value: Number(max) })
    expect(parseLengthInput(below, mode)).toEqual({ ok: false, error: RANGE_TEXT[mode] })
    expect(parseLengthInput(above, mode)).toEqual({ ok: false, error: RANGE_TEXT[mode] })
  })

  it('checks each mode against its own range: 45 is too long for a short break, fine for focus and a long break', () => {
    expect(parseLengthInput('45', 'short_break').ok).toBe(false)
    expect(parseLengthInput('45', 'focus')).toEqual({ ok: true, value: 45 })
    expect(parseLengthInput('45', 'long_break')).toEqual({ ok: true, value: 45 })
  })
})

describe('parseLengthInput: whole minutes, digits only', () => {
  it.each([
    { name: 'empty input', text: '' },
    { name: 'only spaces', text: '   ' },
    { name: 'a decimal', text: '25.5' },
    { name: 'a decimal of a whole number', text: '25.0' },
    { name: 'a decimal comma', text: '25,5' },
    { name: 'a negative number', text: '-25' },
    { name: 'a plus sign', text: '+25' },
    { name: 'letters', text: 'abc' },
    { name: 'a number with a unit', text: '25min' },
    { name: 'a number with a spaced unit', text: '25 min' },
    { name: 'a time', text: '25:00' },
    { name: 'a space inside the number', text: '2 5' },
    { name: 'exponent notation', text: '1e2' },
    { name: 'hexadecimal', text: '0x19' },
    { name: 'full-width digits', text: '２５' },
    { name: 'Arabic-Indic digits', text: '٢٥' },
    { name: 'a number too big for a float', text: '9'.repeat(400) },
  ])('rejects $name ("$text") with the allowed range', ({ text }) => {
    for (const mode of ['focus', 'short_break', 'long_break'] as const) {
      expect(parseLengthInput(text, mode)).toEqual({ ok: false, error: RANGE_TEXT[mode] })
    }
  })

  it.each([
    { text: ' 25 ', value: 25 },
    { text: '25 ', value: 25 },
    { text: '   180', value: 180 },
    { text: '\t50\n', value: 50 },
  ])('ignores spaces around the number: "$text" is $value', ({ text, value }) => {
    expect(parseLengthInput(text, 'focus')).toEqual({ ok: true, value })
  })

  it('reads leading zeros as the same number', () => {
    expect(parseLengthInput('025', 'focus')).toEqual({ ok: true, value: 25 })
    expect(parseLengthInput('05', 'short_break')).toEqual({ ok: true, value: 5 })
  })
})

describe('the words around the edit', () => {
  it('names the allowed range, the field and the time button for each mode', () => {
    expect(lengthRangeText('focus')).toBe('Focus: 15–180 min')
    expect(lengthRangeText('short_break')).toBe('Short break: 1–30 min')
    expect(lengthRangeText('long_break')).toBe('Long break: 5–60 min')
    expect(lengthFieldName('focus')).toBe('Focus length in minutes')
    expect(lengthFieldName('short_break')).toBe('Short break length in minutes')
    expect(lengthFieldName('long_break')).toBe('Long break length in minutes')
    expect(lengthButtonPrefix('focus')).toBe('Focus length')
  })
})
