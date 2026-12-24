import { describe, expect, it } from 'vitest'
import type { SessionRecord } from './session.ts'
import {
  checkSessionRecord,
  isLocalDate,
  NOTE_MAX_CHARACTERS,
  STORED_NOTE_MAX_CHARACTERS,
  parseUtcSecond,
  type SessionCheck,
  TASK_NAME_MAX_CHARACTERS,
  validateField,
  validatePlannedMinutes,
  validatePresetLengths,
} from './validation.ts'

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

describe('stored times and dates (spec 10.1)', () => {
  it('parses a UTC time only in toISOString form, whole seconds, on a real date', () => {
    expect(parseUtcSecond('2026-12-10T14:00:00.000Z')).toBe(Date.UTC(2026, 11, 10, 14))
    expect(parseUtcSecond('2026-12-10T14:00:00Z')).toBeNull()
    expect(parseUtcSecond('2026-12-10T14:00:00.500Z')).toBeNull()
    expect(parseUtcSecond('2026-12-10T09:00:00.000-05:00')).toBeNull()
    expect(parseUtcSecond('2026-02-30T14:00:00.000Z')).toBeNull()
    expect(parseUtcSecond('yesterday')).toBeNull()
  })

  it('accepts a local date only if it exists', () => {
    expect(isLocalDate('2026-12-10')).toBe(true)
    expect(isLocalDate('2028-02-29')).toBe(true)
    expect(isLocalDate('2026-02-29')).toBe(false)
    expect(isLocalDate('2026-12-1')).toBe(false)
    expect(isLocalDate('2026-12-10T00:00')).toBe(false)
  })
})

describe('checkSessionRecord: the session rules (spec 9, D-89)', () => {
  /** Stopped early at 20 minutes, with a 5-minute pause: 09:00–09:10 and 09:15–09:25 in Toronto. */
  const GOOD: SessionRecord = {
    id: '3f1c2a4e-8b7d-4c6a-9e2f-1a2b3c4d5e6f',
    taskName: 'Reply to emails',
    tagId: null,
    note: '- Ask Sam about the invoice\n',
    deleted: false,
    changedAt: '2026-12-10T14:30:00.000Z',
    startedAt: '2026-12-10T14:00:00.000Z',
    endedAt: '2026-12-10T14:25:00.000Z',
    localDate: '2026-12-10',
    timeZone: 'America/Toronto',
    utcOffsetMinutes: -300,
    plannedMinutes: 25,
    focusedSeconds: 1200,
    stretches: [
      { start: '2026-12-10T14:00:00.000Z', end: '2026-12-10T14:10:00.000Z' },
      { start: '2026-12-10T14:15:00.000Z', end: '2026-12-10T14:25:00.000Z' },
    ],
    outcome: 'stopped_early',
  }

  const withChanges = (changes: Partial<Record<keyof SessionRecord, unknown>>): unknown => ({ ...GOOD, ...changes })
  const without = (name: keyof SessionRecord): unknown => {
    const copy: Partial<SessionRecord> = { ...GOOD }
    delete copy[name]
    return copy
  }

  it('a good session passes, and comes back built from its checked fields only', () => {
    const result = checkSessionRecord({ ...GOOD, extra: 'not kept' })
    expect(result).toEqual({ ok: true, value: GOOD })
    const tagId = '00000000-0000-4000-8000-000000000001'
    expect(checkSessionRecord({ ...GOOD, tagId })).toEqual({ ok: true, value: { ...GOOD, tagId } })
  })

  it('accepts any tag ID in UUID form, in either case, whether or not it names a tag: a deleted or unknown tag reads as no tag (D-102)', () => {
    expect(checkSessionRecord({ ...GOOD, tagId: '0B9D2F4E-6A1C-4C3E-9F57-2D8E1A7B3C40' })).toMatchObject({ ok: true })
  })

  it('a session saved before version 6, without the four new fields, passes as no name, no note, not deleted, never changed (S2, D-148)', () => {
    const { taskName: _taskName, note: _note, deleted: _deleted, changedAt: _changedAt, ...older } = GOOD
    expect(checkSessionRecord(older)).toEqual({ ok: true, value: { ...older, taskName: '', note: '', deleted: false, changedAt: null } })
    // Any one of them may be missing on its own: a change writes only what it changes.
    expect(checkSessionRecord(without('note'))).toEqual({ ok: true, value: { ...GOOD, note: '' } })
    expect(checkSessionRecord(without('changedAt'))).toEqual({ ok: true, value: { ...GOOD, changedAt: null } })
    // The other fields are still needed.
    expect(checkSessionRecord({ ...older, tagId: undefined })).toEqual({ ok: false, check: 'fields' })
  })

  it('a deleted session passes: its deletion is kept, so it can be undone and can sync (D-148)', () => {
    expect(checkSessionRecord(withChanges({ deleted: true }))).toEqual({ ok: true, value: { ...GOOD, deleted: true } })
  })

  it.each([
    ['no name', ''],
    ['120 characters', 'a'.repeat(120)],
    ['120 emoji', '📚'.repeat(120)],
    ['120 accented letters, each typed as a letter and an accent', 'e\u0301'.repeat(120)],
  ])('accepts a task name of %s, exactly as it is', (_what, taskName) => {
    expect(checkSessionRecord(withChanges({ taskName }))).toEqual({ ok: true, value: { ...GOOD, taskName } })
  })

  it.each([
    ['no text', ''],
    ['5,000 characters', 'a'.repeat(5000)],
    ['5,000 emoji', '📚'.repeat(5000)],
    ['5,001 characters: two notes that were kept as one (D-178)', 'a'.repeat(5001)],
    ['100,000 characters', 'a'.repeat(100_000)],
    ['100,000 emoji', '📚'.repeat(100_000)],
    ['spaces and line breaks at the ends, kept as typed', '\n  - one\n  - two \n\n'],
  ])('accepts a note with %s, exactly as it is', (_what, note) => {
    expect(checkSessionRecord(withChanges({ note }))).toEqual({ ok: true, value: { ...GOOD, note } })
  })

  it('counts emoji as one character each: 121 in a name and 100,001 in a note are too many (S3)', () => {
    expect(checkSessionRecord(withChanges({ taskName: '📚'.repeat(121) }))).toEqual({ ok: false, check: 'task_name' })
    expect(checkSessionRecord(withChanges({ note: '📚'.repeat(100_001) }))).toEqual({ ok: false, check: 'note' })
    expect(TASK_NAME_MAX_CHARACTERS).toBe(120)
    // What you can type, and what is stored (D-178).
    expect(NOTE_MAX_CHARACTERS).toBe(5000)
    expect(STORED_NOTE_MAX_CHARACTERS).toBe(100_000)
  })

  it('accepts the bounds: exactly 15 minutes focused, and focused time equal to the planned length', () => {
    const fifteen = withChanges({
      endedAt: '2026-12-10T14:15:00.000Z',
      focusedSeconds: 900,
      plannedMinutes: 15,
      stretches: [{ start: '2026-12-10T14:00:00.000Z', end: '2026-12-10T14:15:00.000Z' }],
      outcome: 'completed',
    })
    expect(checkSessionRecord(fifteen)).toMatchObject({ ok: true })
  })

  const BAD: readonly (readonly [SessionCheck, string, unknown])[] = [
    ['fields', 'not an object', null],
    ['fields', 'a list', [GOOD]],
    ['fields', 'a missing field', without('outcome')],
    ['fields', 'an inherited field', Object.create(GOOD)],
    ['fields', 'a number as text', withChanges({ focusedSeconds: '1200' })],
    ['fields', 'a tag that is neither text nor null', withChanges({ tagId: 5 })],
    ['fields', 'an offset that is not a number', withChanges({ utcOffsetMinutes: Number.NaN })],
    ['fields', 'stretches that are not a list', withChanges({ stretches: 'all morning' })],
    ['fields', 'a stretch with no end', withChanges({ stretches: [{ start: '2026-12-10T14:00:00.000Z' }] })],
    ['id', 'an ID that is not a UUID', withChanges({ id: 'session-1' })],
    ['tag_id', 'a tag ID that is not a UUID (D-104)', withChanges({ tagId: 'tag-reading' })],
    ['tag_id', 'an empty tag ID', withChanges({ tagId: '' })],
    ['tag_id', "a tag's name instead of its ID", withChanges({ tagId: 'AZ-104 study' })],
    ['fields', 'a task name that is a number', withChanges({ taskName: 7 })],
    ['fields', 'a task name of null', withChanges({ taskName: null })],
    ['fields', 'a note that is a list', withChanges({ note: ['one', 'two'] })],
    ['fields', 'a deleted flag as text', withChanges({ deleted: 'false' })],
    ['fields', 'a time of change that is a number', withChanges({ changedAt: Date.parse('2026-12-10T14:30:00Z') })],
    ['task_name', 'a task name of 121 characters', withChanges({ taskName: 'a'.repeat(121) })],
    ['task_name', 'a task name with a space at the start', withChanges({ taskName: ' Reply to emails' })],
    ['task_name', 'a task name with a space at the end', withChanges({ taskName: 'Reply to emails ' })],
    ['task_name', 'a task name of spaces', withChanges({ taskName: '  ' })],
    ['note', 'a note of 100,001 characters', withChanges({ note: 'a'.repeat(100_001) })],
    ['timestamps', 'a time of change not in toISOString form', withChanges({ changedAt: '2026-12-10T14:30:00Z' })],
    ['timestamps', 'a time of change that is not a whole second', withChanges({ changedAt: '2026-12-10T14:30:00.500Z' })],
    ['timestamps', 'a start not in toISOString form', withChanges({ startedAt: '2026-12-10T14:00:00Z' })],
    ['timestamps', 'an end with milliseconds', withChanges({ endedAt: '2026-12-10T14:25:00.500Z' })],
    [
      'timestamps',
      'a stretch on a date that does not exist',
      withChanges({
        stretches: [
          { start: '2026-02-30T14:00:00.000Z', end: '2026-12-10T14:10:00.000Z' },
          { start: '2026-12-10T14:15:00.000Z', end: '2026-12-10T14:25:00.000Z' },
        ],
      }),
    ],
    ['local_date', 'a local date that does not exist', withChanges({ localDate: '2026-02-30' })],
    ['time_zone', 'an unknown time zone', withChanges({ timeZone: 'Mars/Olympus_Mons' })],
    ['time_zone', 'an offset instead of a zone', withChanges({ timeZone: '+05:30' })],
    ['outcome', 'an unknown outcome', withChanges({ outcome: 'finished' })],
    ['lengths', 'a planned length over 180 minutes', withChanges({ plannedMinutes: 181 })],
    ['lengths', 'a planned length that is not whole', withChanges({ plannedMinutes: 25.5 })],
    ['start_end', 'an end before the start', withChanges({ endedAt: '2026-12-10T13:00:00.000Z' })],
    [
      'stretch_overlap',
      'stretches that overlap',
      withChanges({
        stretches: [
          { start: '2026-12-10T14:00:00.000Z', end: '2026-12-10T14:12:00.000Z' },
          { start: '2026-12-10T14:10:00.000Z', end: '2026-12-10T14:18:00.000Z' },
        ],
      }),
    ],
    [
      'stretch_overlap',
      'a stretch that ends before it starts',
      withChanges({
        stretches: [
          { start: '2026-12-10T14:10:00.000Z', end: '2026-12-10T14:00:00.000Z' },
          { start: '2026-12-10T14:15:00.000Z', end: '2026-12-10T14:25:00.000Z' },
        ],
      }),
    ],
    [
      'stretch_outside',
      'a stretch before the start',
      withChanges({
        stretches: [
          { start: '2026-12-10T13:59:00.000Z', end: '2026-12-10T14:09:00.000Z' },
          { start: '2026-12-10T14:15:00.000Z', end: '2026-12-10T14:25:00.000Z' },
        ],
      }),
    ],
    [
      'stretch_outside',
      'a stretch after the end',
      withChanges({
        endedAt: '2026-12-10T14:24:00.000Z',
      }),
    ],
    ['stretch_sum', 'stretches that do not add up to the focused seconds', withChanges({ focusedSeconds: 1260 })],
    [
      'focused_time',
      'under 15 minutes focused',
      withChanges({
        endedAt: '2026-12-10T14:14:00.000Z',
        focusedSeconds: 840,
        stretches: [{ start: '2026-12-10T14:00:00.000Z', end: '2026-12-10T14:14:00.000Z' }],
      }),
    ],
    ['focused_time', 'more focused time than the planned length', withChanges({ plannedMinutes: 15 })],
  ]

  it.each(BAD)('fails "%s": %s', (check, _what, input) => {
    expect(checkSessionRecord(input)).toEqual({ ok: false, check })
  })

  it('has a bad session for every check', () => {
    const checks: readonly SessionCheck[] = [
      'fields',
      'id',
      'tag_id',
      'task_name',
      'note',
      'timestamps',
      'local_date',
      'time_zone',
      'outcome',
      'lengths',
      'start_end',
      'stretch_overlap',
      'stretch_outside',
      'stretch_sum',
      'focused_time',
    ]
    expect(new Set(BAD.map(([check]) => check))).toEqual(new Set(checks))
  })
})
