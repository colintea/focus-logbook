import { describe, expect, it } from 'vitest'
import { DEEP_WORK, DEEP_WORK_LENGTHS, POMODORO_PRESET, presetRecord, withoutOrder } from '../testing/presets.ts'
import { POMODORO, POMODORO_ID, POMODORO_NAME } from './defaults.ts'
import {
  checkPresetDraft,
  checkPresetRecord,
  checkStoredPresets,
  firstError,
  MAX_PRESETS,
  nextCreatedAt,
  nextOrder,
  orderFromTime,
  type Preset,
  type PresetCheck,
  type PresetDraft,
  type PresetForm,
  pomodoroPreset,
  PRESET_WORDS,
  presetInUse,
  presetsInUse,
  readPresetForm,
} from './presets.ts'
import { parseLengthInput } from './timeEdit.ts'
import type { PresetField } from './validation.ts'

/** A UUID for the nth test preset. */
const uuid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

/** A preset like Pomodoro named `name`, added `order` minutes after it. */
const named = (n: number, name: string, extra: Partial<Preset> = {}): Preset => ({
  ...presetRecord(uuid(n), name, POMODORO, n),
  ...extra,
})

/** A draft with Pomodoro's lengths and this name. */
const draft = (name: string, lengths: Partial<Record<PresetField, number>> = {}): PresetDraft => ({ name, ...POMODORO, ...lengths })

/** A form with Pomodoro's lengths typed in, and this name. */
const form = (name: string, lengths: Partial<Record<PresetField, string>> = {}): PresetForm => ({
  name,
  focusMinutes: '25',
  shortBreakMinutes: '5',
  longBreakMinutes: '15',
  longBreakAfter: '4',
  ...lengths,
})

describe('Pomodoro (spec 6.1, D-91)', () => {
  it('has a fixed ID, the same on every device, and the default lengths', () => {
    expect(POMODORO_ID).toBe('33388577-12b5-4dfb-988c-96b3f9950429')
    expect(pomodoroPreset(Date.parse('2026-12-10T14:00:00.750Z'))).toEqual({
      id: POMODORO_ID,
      name: POMODORO_NAME,
      focusMinutes: 25,
      shortBreakMinutes: 5,
      longBreakMinutes: 15,
      longBreakAfter: 4,
      deleted: false,
      order: 1_796_911_200,
      createdAt: '2026-12-10T14:00:00.000Z',
      updatedAt: '2026-12-10T14:00:00.000Z',
    })
    expect(POMODORO_NAME).toBe('Pomodoro')
    expect(Object.isFrozen(POMODORO)).toBe(true)
  })

  it('lists the presets in use in the order given, leaving out deleted ones', () => {
    const deleted = named(2, 'Old', { deleted: true })
    const presets = [POMODORO_PRESET, deleted, DEEP_WORK]
    expect(presetsInUse(presets)).toEqual([POMODORO_PRESET, DEEP_WORK])
    expect(presetInUse(presets, DEEP_WORK.id)).toBe(DEEP_WORK)
    expect(presetInUse(presets, deleted.id)).toBeUndefined()
    expect(presetInUse(presets, uuid(99))).toBeUndefined()
  })
})

describe('preset names (D-91, D-92)', () => {
  const existing = [POMODORO_PRESET, DEEP_WORK]

  it.each([
    ['0 characters', '', PRESET_WORDS.enterName],
    ['only spaces', '    ', PRESET_WORDS.enterName],
    ['1 character', 'A', null],
    ['24 characters', 'A'.repeat(24), null],
    ['25 characters', 'A'.repeat(25), PRESET_WORDS.nameTooLong],
    ['24 characters with spaces at the ends', `  ${'A'.repeat(24)}  `, null],
    ['24 emoji', '📚'.repeat(24), null],
    ['25 emoji', '📚'.repeat(25), PRESET_WORDS.nameTooLong],
  ])('%s: %s', (_name, name, error) => {
    const checked = checkPresetDraft(draft(name), existing, null)
    expect(checked.ok ? null : checked.errors.name).toBe(error)
  })

  it('keeps the name without the spaces at its ends', () => {
    expect(checkPresetDraft(draft('  Reading  '), existing, null)).toEqual({ ok: true, value: draft('Reading') })
  })

  it('refuses a name another preset in use has, ignoring case and the spaces at the ends: "deep work" clashes with "Deep work"', () => {
    for (const name of ['deep work', 'DEEP WORK', ' Deep Work ', 'pomodoro']) {
      expect(checkPresetDraft(draft(name), existing, null)).toEqual({ ok: false, errors: { name: PRESET_WORDS.nameTaken } })
    }
    expect(checkPresetDraft(draft('Deep work 2'), existing, null).ok).toBe(true)
  })

  it("frees a deleted preset's name again", () => {
    const withDeleted = [POMODORO_PRESET, { ...DEEP_WORK, deleted: true }]
    expect(checkPresetDraft(draft('Deep Work'), withDeleted, null)).toEqual({ ok: true, value: draft('Deep Work') })
  })

  it('lets a preset keep its own name when edited, in any case, but not take another one', () => {
    expect(checkPresetDraft(draft('Deep work'), existing, DEEP_WORK.id).ok).toBe(true)
    expect(checkPresetDraft(draft('DEEP WORK'), existing, DEEP_WORK.id)).toEqual({ ok: true, value: draft('DEEP WORK') })
    expect(checkPresetDraft(draft('Pomodoro'), existing, DEEP_WORK.id)).toEqual({ ok: false, errors: { name: PRESET_WORDS.nameTaken } })
  })
})

describe('preset lengths, in the editor\'s words (D-92)', () => {
  it.each([
    ['focusMinutes', 14, 'At least 15 min'],
    ['focusMinutes', 181, 'At most 180 min'],
    ['focusMinutes', 25.5, 'Whole minutes only'],
    ['shortBreakMinutes', 0, 'At least 1 min'],
    ['shortBreakMinutes', 31, 'At most 30 min'],
    ['longBreakMinutes', 4, 'At least 5 min'],
    ['longBreakMinutes', 61, 'At most 60 min'],
    ['longBreakAfter', 1, 'At least 2 sessions'],
    ['longBreakAfter', 9, 'At most 8 sessions'],
    ['longBreakAfter', 2.5, 'Whole numbers only'],
    ['longBreakAfter', Number.NaN, 'Enter a number'],
    ['focusMinutes', Number.POSITIVE_INFINITY, 'At most 180 min'],
  ] as const)('%s of %s: "%s"', (field, value, error) => {
    expect(checkPresetDraft(draft('Reading', { [field]: value }), [POMODORO_PRESET], null)).toEqual({
      ok: false,
      errors: { [field]: error },
    })
  })

  it.each([
    ['focusMinutes', 15],
    ['focusMinutes', 180],
    ['shortBreakMinutes', 1],
    ['shortBreakMinutes', 30],
    ['longBreakMinutes', 5],
    ['longBreakMinutes', 60],
    ['longBreakAfter', 2],
    ['longBreakAfter', 8],
  ] as const)('accepts %s of %s, at the edge of its range', (field, value) => {
    expect(checkPresetDraft(draft('Reading', { [field]: value }), [POMODORO_PRESET], null).ok).toBe(true)
  })

  it('reports every field that fails, and firstError gives the top one in the editor', () => {
    const checked = checkPresetDraft({ name: '', focusMinutes: 10, shortBreakMinutes: 5, longBreakMinutes: 90, longBreakAfter: 1 }, [], null)
    expect(checked).toEqual({
      ok: false,
      errors: { name: 'Enter a name', focusMinutes: 'At least 15 min', longBreakMinutes: 'At most 60 min', longBreakAfter: 'At least 2 sessions' },
    })
    expect(checked.ok ? '' : firstError(checked.errors)).toBe('Enter a name')
    expect(firstError({ longBreakAfter: 'At least 2 sessions', shortBreakMinutes: 'At most 30 min' })).toBe('At most 30 min')
  })
})

describe('readPresetForm: the fields as typed (D-73, D-92)', () => {
  it('reads whole numbers, ignoring spaces around them, and trims the name', () => {
    expect(readPresetForm(form('  Deep work 2 ', { focusMinutes: ' 50 ', longBreakAfter: '2' }), [POMODORO_PRESET], null)).toEqual({
      ok: true,
      value: { name: 'Deep work 2', focusMinutes: 50, shortBreakMinutes: 5, longBreakMinutes: 15, longBreakAfter: 2 },
    })
  })

  it.each(['', '   ', '25.0', '25.5', '-5', '1e2', '٢٥', '25 min', '0x19', '99999999999999999999999', '9'.repeat(400)])(
    'words the minute fields exactly as the time edit does: %j',
    (typed) => {
      const checked = readPresetForm(form('Reading', { focusMinutes: typed, shortBreakMinutes: typed, longBreakMinutes: typed }), [], null)
      expect(checked.ok).toBe(false)
      const errors = checked.ok ? {} : checked.errors
      const timeEdit = (mode: 'focus' | 'short_break' | 'long_break') => {
        const parsed = parseLengthInput(typed, mode)
        return parsed.ok ? undefined : parsed.error
      }
      expect(errors.focusMinutes).toBe(timeEdit('focus'))
      expect(errors.shortBreakMinutes).toBe(timeEdit('short_break'))
      expect(errors.longBreakMinutes).toBe(timeEdit('long_break'))
    },
  )

  it.each([
    ['', 'Enter a number'],
    ['2.5', 'Whole numbers only'],
    ['two', 'Whole numbers only'],
    ['1', 'At least 2 sessions'],
    ['9', 'At most 8 sessions'],
  ])('words "long break after" in sessions: %j gives "%s"', (typed, error) => {
    expect(readPresetForm(form('Reading', { longBreakAfter: typed }), [], null)).toEqual({ ok: false, errors: { longBreakAfter: error } })
  })

  it('checks the name as checkPresetDraft does', () => {
    expect(readPresetForm(form('deep WORK'), [POMODORO_PRESET, DEEP_WORK], null)).toEqual({
      ok: false,
      errors: { name: PRESET_WORDS.nameTaken },
    })
  })
})

describe('nextCreatedAt: presets are listed in the order they were added', () => {
  it('is now, in whole seconds, if that is after every preset', () => {
    expect(nextCreatedAt([POMODORO_PRESET], Date.parse('2026-12-10T14:00:00.900Z'))).toBe('2026-12-10T14:00:00.000Z')
  })

  it('is a second after the latest preset if the clock was set back, or two are added within a second', () => {
    expect(nextCreatedAt([POMODORO_PRESET, DEEP_WORK], Date.parse('2026-11-01T00:00:00Z'))).toBe('2026-12-01T12:01:01.000Z')
    expect(nextCreatedAt([POMODORO_PRESET, DEEP_WORK], Date.parse(DEEP_WORK.createdAt))).toBe('2026-12-01T12:01:01.000Z')
  })
})

describe('nextOrder: a new preset comes after every other (P4, D-151)', () => {
  it('is its own time in seconds, if that is larger than every order', () => {
    expect(nextOrder([POMODORO_PRESET, DEEP_WORK], '2026-12-10T14:00:00.000Z')).toBe(Date.parse('2026-12-10T14:00:00Z') / 1000)
    expect(nextOrder([], '2026-12-10T14:00:00.000Z')).toBe(Date.parse('2026-12-10T14:00:00Z') / 1000)
  })

  it('is one more than the largest order otherwise, a deleted preset\'s included', () => {
    const moved = { ...DEEP_WORK, order: 5_000_000_000.5 }
    expect(nextOrder([moved, POMODORO_PRESET], '2026-12-10T14:00:00.000Z')).toBe(5_000_000_001.5)
    expect(nextOrder([POMODORO_PRESET, { ...moved, deleted: true }], '2026-12-10T14:00:00.000Z')).toBe(5_000_000_001.5)
  })
})

/** A preset record as stored, with one thing changed, loosely typed so a test can break anything. */
function brokenPreset(change: (record: Record<string, unknown>) => void): unknown {
  const record: Record<string, unknown> = structuredClone({ ...DEEP_WORK })
  change(record)
  return record
}

/** One bad record per individual check, each changing one thing in a record that otherwise passes. */
const BAD_PRESETS: readonly [PresetCheck, string, (record: Record<string, unknown>) => void][] = [
  ['fields', 'no ID', (r) => { delete r.id }],
  ['fields', 'a name that is a number', (r) => { r.name = 7 }],
  ['fields', 'a length as text', (r) => { r.focusMinutes = '50' }],
  ['fields', 'no "long break after"', (r) => { delete r.longBreakAfter }],
  ['fields', 'a deleted flag as text', (r) => { r.deleted = 'false' }],
  ['fields', 'no updatedAt', (r) => { delete r.updatedAt }],
  ['fields', 'an order as text', (r) => { r.order = '1' }],
  ['fields', 'an order of null', (r) => { r.order = null }],
  ['fields', 'an order of NaN', (r) => { r.order = Number.NaN }],
  ['fields', 'an order of infinity', (r) => { r.order = Number.POSITIVE_INFINITY }],
  ['fields', 'a time as a number', (r) => { r.createdAt = Date.parse('2026-12-01T12:01:00Z') }],
  ['id', 'an ID that is not a UUID', (r) => { r.id = 'deep-work' }],
  ['id', 'a UUID in braces', (r) => { r.id = `{${DEEP_WORK.id}}` }],
  ['name', 'an empty name', (r) => { r.name = '' }],
  ['name', 'a name with a space at the end', (r) => { r.name = 'Deep work ' }],
  ['name', 'a name of 25 characters', (r) => { r.name = 'A'.repeat(25) }],
  ['lengths', 'a focus length of 200 minutes', (r) => { r.focusMinutes = 200 }],
  ['lengths', 'a short break of 2.5 minutes', (r) => { r.shortBreakMinutes = 2.5 }],
  ['lengths', 'a long break after 1 session', (r) => { r.longBreakAfter = 1 }],
  ['lengths', 'a long break of NaN minutes', (r) => { r.longBreakMinutes = Number.NaN }],
  ['timestamps', 'a time without milliseconds', (r) => { r.createdAt = '2026-12-01T12:01:00Z' }],
  ['timestamps', 'a time that is not a whole second', (r) => { r.updatedAt = '2026-12-01T12:01:00.500Z' }],
  ['timestamps', 'a time in words', (r) => { r.updatedAt = 'yesterday' }],
]

describe('checkPresetRecord: a stored preset is untrusted input (spec 9, D-91)', () => {
  it('passes the unbroken record, returning only the checked fields', () => {
    expect(checkPresetRecord(brokenPreset(() => undefined))).toEqual({ ok: true, value: DEEP_WORK })
    expect(checkPresetRecord(brokenPreset((r) => { r.extra = 'not part of the format' }))).toEqual({ ok: true, value: DEEP_WORK })
  })

  it.each(BAD_PRESETS)('fails "%s": %s', (check, _name, change) => {
    expect(checkPresetRecord(brokenPreset(change))).toEqual({ ok: false, check })
  })

  it.each([
    ['nothing', undefined],
    ['null', null],
    ['text', 'Pomodoro'],
    ['a list', [POMODORO_PRESET]],
  ])('fails "fields" for %s instead of a record', (_name, input) => {
    expect(checkPresetRecord(input)).toEqual({ ok: false, check: 'fields' })
  })

  it.each([0, -5, 0.5, 1_796_911_200.25])('keeps an order of %s: any finite number will do (D-151)', (order) => {
    expect(checkPresetRecord({ ...DEEP_WORK, order })).toEqual({ ok: true, value: { ...DEEP_WORK, order } })
  })

  it('a preset with no order, from a version 5 tab, reads with its createdAt in seconds, as the upgrade gives it (P3)', () => {
    const older = withoutOrder(DEEP_WORK)
    expect(older).not.toHaveProperty('order')
    expect(checkPresetRecord(older)).toEqual({ ok: true, value: { ...DEEP_WORK, order: Date.parse(DEEP_WORK.createdAt) / 1000 } })
    // Its createdAt must be readable for that; one that isn't fails as before.
    expect(checkPresetRecord({ ...older, createdAt: 'yesterday' })).toEqual({ ok: false, check: 'timestamps' })
  })

  it('passes a deleted preset: its deletion is kept, so it can sync in phase 3', () => {
    expect(checkPresetRecord({ ...DEEP_WORK, deleted: true })).toEqual({ ok: true, value: { ...DEEP_WORK, deleted: true } })
  })
})

describe('checkStoredPresets: the rules between presets, read from storage (D-91)', () => {
  const NOW = Date.parse('2026-12-10T14:00:00Z')

  it('keeps presets that pass, in the order they were added, whatever order they are stored in', () => {
    const third = named(3, 'Reading')
    expect(checkStoredPresets([third, DEEP_WORK, POMODORO_PRESET], NOW)).toEqual({
      presets: [POMODORO_PRESET, DEEP_WORK, third],
      leftOut: [],
      pomodoroAdded: false,
    })
  })

  it('lists them by order, smallest first, then by ID, whatever their names, IDs and dates say (P1)', () => {
    // By name: a, b, c, d. By ID: b, c, d, a. By date: d, c, b, a. By order: c, a, then d and b tied.
    const a = named(9, 'Alpha', { order: 2, createdAt: '2026-12-09T12:00:00.000Z' })
    const b = named(4, 'Bravo', { order: 3, createdAt: '2026-12-08T12:00:00.000Z' })
    const c = named(5, 'Charlie', { order: 1.5, createdAt: '2026-12-07T12:00:00.000Z' })
    const d = named(3, 'Delta', { order: 3, createdAt: '2026-12-06T12:00:00.000Z' })
    for (const stored of [[a, b, c, d], [d, c, b, a], [b, d, a, c]]) {
      expect(checkStoredPresets(stored, NOW).presets.map((preset) => preset.name)).toEqual(['Charlie', 'Alpha', 'Delta', 'Bravo'])
    }
  })

  it('one with no order takes its place by its time, among ones that have been moved (P3)', () => {
    const moved = { ...DEEP_WORK, order: POMODORO_PRESET.order - 1 }
    const older = withoutOrder(named(3, 'Reading'))
    const checked = checkStoredPresets([withoutOrder(POMODORO_PRESET), older, moved], NOW)
    expect(checked.presets).toEqual([moved, POMODORO_PRESET, named(3, 'Reading')])
  })

  it('the rules between presets go by that order: the one listed later gives way', () => {
    const clash = named(5, 'DEEP WORK', { order: POMODORO_PRESET.order - 10 })
    const checked = checkStoredPresets([POMODORO_PRESET, DEEP_WORK, clash], NOW)
    expect(checked.presets).toEqual([clash, POMODORO_PRESET])
    expect(checked.leftOut).toEqual([{ index: 1, check: 'name_taken' }])
  })

  it('a Pomodoro put back is listed last, even after a deleted preset with a larger order', () => {
    const deleted = named(5, 'Later', { deleted: true, order: orderFromTime('2027-06-01T00:00:00.000Z') })
    const { presets, pomodoroAdded } = checkStoredPresets([deleted], NOW)
    expect(pomodoroAdded).toBe(true)
    expect(presets).toEqual([deleted, { ...pomodoroPreset(NOW), order: deleted.order + 1 }])
  })

  it('leaves out a record that fails a check, naming its position and the check, never the record', () => {
    const checked = checkStoredPresets([POMODORO_PRESET, brokenPreset((r) => { r.focusMinutes = 200 }), named(3, 'Reading')], NOW)
    expect(checked).toEqual({ presets: [POMODORO_PRESET, named(3, 'Reading')], leftOut: [{ index: 1, check: 'lengths' }], pomodoroAdded: false })
  })

  it('leaves out a second record with the same ID', () => {
    const checked = checkStoredPresets([POMODORO_PRESET, DEEP_WORK, { ...DEEP_WORK, name: 'Other' }], NOW)
    expect(checked.presets).toEqual([POMODORO_PRESET, DEEP_WORK])
    expect(checked.leftOut).toEqual([{ index: 2, check: 'id' }])
  })

  it('leaves out a 13th preset in use, the last added; deleted presets do not count', () => {
    expect(MAX_PRESETS).toBe(12)
    const twelve = Array.from({ length: MAX_PRESETS }, (_unused, n) => named(n + 1, `Preset ${n + 1}`))
    const thirteenth = named(13, 'Preset 13')
    const deleted = Array.from({ length: 5 }, (_unused, n) => named(20 + n, `Deleted ${n}`, { deleted: true }))

    const checked = checkStoredPresets([thirteenth, ...deleted, ...twelve], NOW)
    expect(presetsInUse(checked.presets)).toEqual(twelve)
    expect(checked.presets).toHaveLength(MAX_PRESETS + deleted.length)
    expect(checked.leftOut).toEqual([{ index: 0, check: 'limit' }])

    // With one of the twelve deleted, the thirteenth fits.
    const oneDeleted = [...twelve.slice(0, 11), { ...twelve[11], deleted: true }]
    expect(presetsInUse(checkStoredPresets([...oneDeleted, thirteenth], NOW).presets)).toHaveLength(MAX_PRESETS)
  })

  it('leaves out the later of two presets in use with the same name, ignoring case; a deleted one does not clash', () => {
    const clash = named(5, 'DEEP WORK')
    const checked = checkStoredPresets([clash, POMODORO_PRESET, DEEP_WORK], NOW)
    expect(checked.presets).toEqual([POMODORO_PRESET, DEEP_WORK])
    expect(checked.leftOut).toEqual([{ index: 0, check: 'name_taken' }])

    const deletedFirst = checkStoredPresets([POMODORO_PRESET, { ...DEEP_WORK, deleted: true }, clash], NOW)
    expect(deletedFirst.leftOut).toEqual([])
    expect(presetsInUse(deletedFirst.presets)).toEqual([POMODORO_PRESET, clash])
  })

  it('uses Pomodoro, made new, if none in use passes; a deleted Pomodoro is replaced, other deleted presets kept', () => {
    const broken = brokenPreset((r) => { r.id = 'deep-work' })
    expect(checkStoredPresets([broken], NOW)).toEqual({
      presets: [pomodoroPreset(NOW)],
      leftOut: [{ index: 0, check: 'id' }],
      pomodoroAdded: true,
    })
    expect(checkStoredPresets([], NOW)).toEqual({ presets: [pomodoroPreset(NOW)], leftOut: [], pomodoroAdded: true })

    const allDeleted = [{ ...POMODORO_PRESET, deleted: true }, { ...DEEP_WORK, deleted: true }]
    expect(checkStoredPresets(allDeleted, NOW)).toEqual({
      presets: [{ ...DEEP_WORK, deleted: true }, pomodoroPreset(NOW)],
      leftOut: [],
      pomodoroAdded: true,
    })
  })

  it('does not put Pomodoro back while another preset is in use, even if Pomodoro was deleted', () => {
    const presets = [{ ...POMODORO_PRESET, deleted: true }, DEEP_WORK]
    expect(checkStoredPresets(presets, NOW)).toEqual({ presets, leftOut: [], pomodoroAdded: false })
    expect(checkStoredPresets([DEEP_WORK], NOW)).toEqual({ presets: [DEEP_WORK], leftOut: [], pomodoroAdded: false })
  })

  it('keeps the lengths it read, exactly', () => {
    expect(checkStoredPresets([DEEP_WORK], NOW).presets[0]).toMatchObject(DEEP_WORK_LENGTHS)
  })
})
