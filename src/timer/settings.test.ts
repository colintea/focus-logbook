import { describe, expect, it } from 'vitest'
import {
  checkSettingRecord,
  checkStoredSettings,
  DEFAULT_SETTINGS,
  SETTING_NAMES,
  SETTINGS_WORDS,
  sameSettings,
  settingRecord,
  settingsInEffect,
} from './settings.ts'

// Spec 14, "Settings" (D-114): Chime and Keyboard shortcuts start on; a
// stored value that isn't true or false is ignored and the default used (the
// record kept and never logged: the storage tests check that part).

const AT = '2026-12-10T14:00:00.000Z'

describe('settings and their defaults (D-114)', () => {
  it('has two settings, Chime and Keyboard shortcuts, both on by default', () => {
    expect(SETTING_NAMES).toEqual(['chime', 'keyboardShortcuts'])
    expect(DEFAULT_SETTINGS).toEqual({ chime: true, keyboardShortcuts: true })
    expect(Object.isFrozen(DEFAULT_SETTINGS)).toBe(true)
  })

  it('with no records at all, every setting has its default', () => {
    expect(checkStoredSettings([])).toEqual({ settings: DEFAULT_SETTINGS, leftOut: [] })
  })

  it('a record per setting: its name, its value, and when it changed, UTC in whole seconds', () => {
    expect(settingRecord('keyboardShortcuts', false, Date.parse('2026-12-10T14:00:00.987Z'))).toEqual({
      name: 'keyboardShortcuts',
      value: false,
      updatedAt: AT,
    })
  })

  it('the words', () => {
    expect(SETTINGS_WORDS).toEqual({
      saveFailed: "Couldn't save the setting. Try again.",
      unreadable: "Settings can't be changed in this tab right now.",
    })
  })
})

describe('checking setting records read from storage (spec 9, D-114)', () => {
  it('reads each stored value; a setting with no record keeps its default', () => {
    expect(checkStoredSettings([{ name: 'keyboardShortcuts', value: false, updatedAt: AT }])).toEqual({
      settings: { chime: true, keyboardShortcuts: false },
      leftOut: [],
    })
    expect(
      checkStoredSettings([
        { name: 'chime', value: false, updatedAt: AT },
        { name: 'keyboardShortcuts', value: true, updatedAt: AT },
      ]).settings,
    ).toEqual({ chime: false, keyboardShortcuts: true })
  })

  it.each([
    ['the string "false"', 'false'],
    ['the string "true"', 'true'],
    ['0', 0],
    ['1', 1],
    ['null', null],
    ['an empty string', ''],
    ['an object', { value: false }],
  ])('a value that is %s is ignored, and the default used', (_name, value) => {
    const checked = checkStoredSettings([{ name: 'keyboardShortcuts', value, updatedAt: AT }])
    expect(checked.settings).toEqual(DEFAULT_SETTINGS)
    expect(checked.leftOut).toEqual([{ index: 0, check: 'value' }])
  })

  it('a missing value is ignored too', () => {
    expect(checkStoredSettings([{ name: 'chime', updatedAt: AT }]).leftOut).toEqual([{ index: 0, check: 'value' }])
  })

  it.each([
    ['a name this version doesn’t know', { name: 'volume', value: false, updatedAt: AT }, 'name'],
    ['a name in other letters', { name: 'Chime', value: false, updatedAt: AT }, 'name'],
    ['an inherited name', Object.create({ name: 'chime', value: false, updatedAt: AT }), 'fields'],
    ['no time', { name: 'chime', value: false }, 'fields'],
    ['a time with milliseconds', { name: 'chime', value: false, updatedAt: '2026-12-10T14:00:00.500Z' }, 'timestamps'],
    ['a time that isn’t one', { name: 'chime', value: false, updatedAt: 'yesterday' }, 'timestamps'],
    ['not an object', 'chime=false', 'fields'],
    ['a list', ['chime', false], 'fields'],
    ['null', null, 'fields'],
  ])('a record with %s is ignored, naming the check', (_name, record, check) => {
    const checked = checkStoredSettings([record])
    expect(checked.settings).toEqual(DEFAULT_SETTINGS)
    expect(checked.leftOut).toEqual([{ index: 0, check }])
  })

  it('one bad record leaves the others alone, and says which it was by position only', () => {
    const checked = checkStoredSettings([
      { name: 'chime', value: 'no', updatedAt: AT },
      { name: 'keyboardShortcuts', value: false, updatedAt: AT },
    ])
    expect(checked).toEqual({ settings: { chime: true, keyboardShortcuts: false }, leftOut: [{ index: 0, check: 'value' }] })
    expect(JSON.stringify(checked.leftOut)).not.toContain('no')
  })

  it('a record that passes is built from its checked fields only', () => {
    expect(checkSettingRecord({ name: 'chime', value: false, updatedAt: AT, extra: 'kept out' })).toEqual({
      ok: true,
      value: { name: 'chime', value: false, updatedAt: AT },
    })
  })
})

describe('the settings in effect (D-114)', () => {
  const off = { chime: false, keyboardShortcuts: false }

  it('are the latest read; while settings can’t be read, the last values read; else the defaults', () => {
    expect(settingsInEffect({ settings: off, lastReadSettings: off })).toBe(off)
    expect(settingsInEffect({ settings: null, lastReadSettings: off })).toBe(off)
    expect(settingsInEffect({ settings: null, lastReadSettings: null })).toBe(DEFAULT_SETTINGS)
  })

  it('compares values, not objects', () => {
    expect(sameSettings({ ...off }, { ...off })).toBe(true)
    expect(sameSettings(off, DEFAULT_SETTINGS)).toBe(false)
    expect(sameSettings(null, null)).toBe(true)
    expect(sameSettings(null, off)).toBe(false)
  })
})
