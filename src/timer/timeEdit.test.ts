import { describe, expect, it } from 'vitest'
import { lengthFieldName, lengthName, lengthRangeText, parseLengthInput } from './timeEdit.ts'
import type { TimerMode } from './validation.ts'

// Spec 14 (D-35, D-73, D-78, D-80): the edit popover's field takes whole
// minutes. Boundaries 14/15/180/181 (focus), 0/1/30/31 (short break),
// 4/5/60/61 (long break); empty, decimals, negative numbers and letters
// rejected; spaces around the number ignored. Every rejection says how to fix
// the value, with the limit for the mode: "At least 15 min", "At most 180
// min", "Whole minutes only", "Enter a number".

const RANGE_TEXT: { readonly [M in TimerMode]: string } = {
  focus: 'Focus: 15–180 min',
  short_break: 'Short break: 1–30 min',
  long_break: 'Long break: 5–60 min',
}

const MODES = ['focus', 'short_break', 'long_break'] as const

/** The range line after OK or Enter on a value that can't be used. */
const refused = (error: string) => ({ ok: false, error })

describe('parseLengthInput: both sides of each mode’s range', () => {
  it.each([
    { mode: 'focus', below: '14', min: '15', max: '180', above: '181' },
    { mode: 'short_break', below: '0', min: '1', max: '30', above: '31' },
    { mode: 'long_break', below: '4', min: '5', max: '60', above: '61' },
  ] as const)('$mode accepts $min and $max; $below says "At least $min min", $above says "At most $max min"', ({ mode, below, min, max, above }) => {
    expect(parseLengthInput(min, mode)).toEqual({ ok: true, value: Number(min) })
    expect(parseLengthInput(max, mode)).toEqual({ ok: true, value: Number(max) })
    expect(parseLengthInput(below, mode)).toEqual(refused(`At least ${min} min`))
    expect(parseLengthInput(above, mode)).toEqual(refused(`At most ${max} min`))
  })

  it('names the limit of the mode at hand: 45 is past the short break’s 30, fine for focus and a long break', () => {
    expect(parseLengthInput('45', 'short_break')).toEqual(refused('At most 30 min'))
    expect(parseLengthInput('45', 'focus')).toEqual({ ok: true, value: 45 })
    expect(parseLengthInput('45', 'long_break')).toEqual({ ok: true, value: 45 })
    expect(parseLengthInput('3', 'short_break')).toEqual({ ok: true, value: 3 })
    expect(parseLengthInput('3', 'long_break')).toEqual(refused('At least 5 min'))
    expect(parseLengthInput('3', 'focus')).toEqual(refused('At least 15 min'))
  })

  it('reads zero and a number too big for a float by their size', () => {
    expect(parseLengthInput('000', 'focus')).toEqual(refused('At least 15 min'))
    expect(parseLengthInput('0', 'short_break')).toEqual(refused('At least 1 min'))
    expect(parseLengthInput('9'.repeat(400), 'focus')).toEqual(refused('At most 180 min'))
    expect(parseLengthInput('9'.repeat(400), 'long_break')).toEqual(refused('At most 60 min'))
  })
})

describe('parseLengthInput: whole minutes, digits only', () => {
  it.each(['', '   ', '\t'])('asks for a number when the field is empty ("%s")', (text) => {
    for (const mode of MODES) {
      expect(parseLengthInput(text, mode)).toEqual(refused('Enter a number'))
    }
  })

  it.each([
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
  ])('refuses $name ("$text"): whole minutes only', ({ text }) => {
    for (const mode of MODES) {
      expect(parseLengthInput(text, mode)).toEqual(refused('Whole minutes only'))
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
  it('names the allowed range, the popover and its field for each mode', () => {
    expect(MODES.map(lengthRangeText)).toEqual(MODES.map((mode) => RANGE_TEXT[mode]))
    expect(MODES.map(lengthName)).toEqual(['Focus length', 'Short break length', 'Long break length'])
    expect(MODES.map(lengthFieldName)).toEqual([
      'Focus length in minutes',
      'Short break length in minutes',
      'Long break length in minutes',
    ])
  })
})
