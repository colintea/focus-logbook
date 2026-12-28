import { describe, expect, it } from 'vitest'
import type { Settings } from './settings.ts'
import {
  isAppleDevice,
  keyRows,
  NOTIFICATION_HINTS,
  NOTIFICATION_WORDS,
  notificationsControl,
  PLAY_WORDS,
  SETTING_ROWS,
  SETTINGS_IDS,
  SETTINGS_PAGE_WORDS,
  switchView,
  THEME_PARTS,
} from './settingsPage.ts'

// Spec 6.7 and 14, "Settings" (D-116, D-185, D-187): the words, and what each
// part shows. The numbers (P1 to P7, L3) are slice R9's checks. When there is
// a line is in src/shell/troubleLine.test.ts, a change to a switch in
// src/storage/settingEdits.test.ts, and the page itself in
// src/pages/SettingsPage.test.tsx.

describe('the words of the page (P1, P2)', () => {
  it('the headings, the rows and their hints', () => {
    expect(SETTINGS_PAGE_WORDS).toEqual({
      title: 'Settings',
      alerts: 'Alerts',
      appearance: 'Appearance',
      theme: 'Theme',
      keyboard: 'Keyboard',
      yourData: 'Your data',
      savedHere: 'Saved in this browser',
      savedHereHint: "Clearing your browser's data erases it.",
    })
    expect(SETTING_ROWS).toEqual({
      chime: { label: 'Chime', name: 'Chime', hint: 'A soft sound when a session or break ends.' },
      keyboardShortcuts: { label: 'Shortcuts', name: 'Keyboard shortcuts', hint: 'Turn these off if you use speech control, which can press them by accident.' },
    })
    expect(PLAY_WORDS).toEqual({ label: 'Play', name: 'Play the chime' })
  })

  it('Notifications: four hints, and Turn on, On, Blocked or nothing beside them', () => {
    expect(NOTIFICATION_WORDS).toEqual({ label: 'Notifications', on: 'On', blocked: 'Blocked', turnOn: 'Turn on', turnOnName: 'Turn on notifications' })
    expect((['default', 'granted', 'denied', 'unsupported'] as const).map((state) => [notificationsControl(state), NOTIFICATION_HINTS[state]])).toEqual([
      ['turn_on', "Tells you when a session ends while you're in another window."],
      ['on', "Shown while you're in another window. Your browser can turn them off."],
      ['blocked', 'Your browser is blocking these. Allow them from the icon beside the address.'],
      [null, 'Not available in this browser.'],
    ])
  })

  it('the theme: Light, Dark, Auto (P7)', () => {
    expect(THEME_PARTS).toEqual([
      { choice: 'light', label: 'Light' },
      { choice: 'dark', label: 'Dark' },
      { choice: 'auto', label: 'Auto' },
    ])
  })
})

describe('the two switches (L3, P2, P3)', () => {
  const OFF: Settings = { chime: false, keyboardShortcuts: true }

  it('without a line: the value in effect, or the one being saved, described by its hint', () => {
    expect(switchView('chime', OFF, {}, false)).toEqual({ checked: false, still: false, describedBy: 'setting-chime-hint' })
    expect(switchView('chime', OFF, { chime: true }, false).checked).toBe(true)
    expect(switchView('keyboardShortcuts', OFF, { chime: true }, false)).toEqual({ checked: true, still: false, describedBy: 'setting-keyboardShortcuts-hint' })
  })

  it('with one: an outline with the value in effect, whatever was being saved, described by the line as well', () => {
    expect(switchView('chime', OFF, { chime: true }, true)).toEqual({ checked: false, still: true, describedBy: 'setting-chime-hint settings-line' })
    expect(switchView('keyboardShortcuts', OFF, {}, true)).toEqual({ checked: true, still: true, describedBy: 'setting-keyboardShortcuts-hint settings-line' })
    expect(SETTINGS_IDS.line).toBe('settings-line')
  })
})

describe('the list of keys (P6)', () => {
  const words = (rows: ReturnType<typeof keyRows>): string[] => rows.map(({ key, does }) => `${key}: ${does}`)

  it('row by row, with Undo as this keyboard has it', () => {
    const rows = ['Space: Start or pause', 'S: Stop, or skip a break', 'E: Pick a preset', 'T: Pick a tag', 'N: Open the notes', 'D: Distraction-free', "Esc: Close what's open"]
    expect(words(keyRows(true, false))).toEqual([...rows, 'Ctrl+Z: Undo'])
    expect(words(keyRows(true, true))).toEqual([...rows, '⌘Z: Undo'])
  })

  it('with the shortcuts off all but Esc and Undo fade, which go on working', () => {
    expect(keyRows(true, false).filter(({ faded }) => faded)).toEqual([])
    expect(keyRows(false, false).filter(({ faded }) => !faded).map(({ key }) => key)).toEqual(['Esc', 'Ctrl+Z'])
    expect(words(keyRows(false, false))).toEqual(words(keyRows(true, false)))
  })

  it.each([
    ['MacIntel', true],
    ['iPhone', true],
    ['iPad', true],
    ['Win32', false],
    ['Linux x86_64', false],
    ['Linux armv8l', false],
    ['', false],
  ])('%s has a ⌘ key: %s', (platform, isApple) => {
    expect(isAppleDevice(platform)).toBe(isApple)
  })
})
