import { describe, expect, it, vi } from 'vitest'
import { heard } from '../testing/statusRegion.ts'
import { DEFAULT_SETTINGS, type SettingName, type Settings, SETTINGS_WORDS } from './settings.ts'
import {
  isAppleDevice,
  keyRows,
  NOTIFICATION_HINTS,
  NOTIFICATION_WORDS,
  notificationsControl,
  PLAY_WORDS,
  runSettingsPageCommand,
  SETTING_ROWS,
  SETTINGS_IDS,
  SETTINGS_PAGE_AT_REST,
  SETTINGS_PAGE_WORDS,
  type SettingsLog,
  type SettingsPage,
  type SettingsPageEvent,
  settingsPageContext,
  settingsPageStep,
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

// --- The old pop-out's Chime, until slice R11 (C3) ---------------------------------
//
// These rules were the old Settings page's too. How the pop-out draws them is
// in popOut.test.ts.

/** The session log as the toggle reads it: settings read and ready, unless given. */
function log(more: Partial<SettingsLog> = {}): SettingsLog {
  return { status: 'ready', settings: DEFAULT_SETTINGS, lastReadSettings: DEFAULT_SETTINGS, settingsPending: false, ...more }
}

/** The state after these events, each against `from`, and every command. */
function run(events: readonly SettingsPageEvent[], from: SettingsLog = log(), page: SettingsPage = SETTINGS_PAGE_AT_REST) {
  const context = settingsPageContext(from)
  const commands = []
  let current = page
  for (const event of events) {
    const result = settingsPageStep(current, event, context)
    current = result.page
    if (result.command !== null) {
      commands.push(result.command)
    }
  }
  return { page: current, commands }
}

const toggle = (name: SettingName): SettingsPageEvent => ({ type: 'toggle', name })
const failed = (name: SettingName): SettingsPageEvent => ({ type: 'saved', name, result: { type: 'failed' } })
const applied = (name: SettingName): SettingsPageEvent => ({ type: 'saved', name, result: { type: 'applied' } })

describe('a change in the old pop-out (D-114)', () => {
  it('a press saves the other value, and shows it meanwhile', () => {
    expect(run([toggle('chime')])).toEqual({
      page: { ...SETTINGS_PAGE_AT_REST, saving: { chime: false } },
      commands: [{ type: 'save', name: 'chime', value: false }],
    })
    expect(run([toggle('chime')], log({ settings: { ...DEFAULT_SETTINGS, chime: false } })).commands).toEqual([{ type: 'save', name: 'chime', value: true }])
  })

  it('once saved, the session log has the value', () => {
    expect(run([toggle('chime'), applied('chime')]).page).toEqual(SETTINGS_PAGE_AT_REST)
  })

  it('a second press while it saves does nothing', () => {
    expect(run([toggle('chime'), toggle('chime')]).commands).toHaveLength(1)
  })

  it('a press while the settings load or can’t be read does nothing', () => {
    for (const from of [log({ status: 'opening', settings: null, lastReadSettings: null, settingsPending: true }), log({ status: 'stepped_aside', settings: null })]) {
      expect(run([toggle('chime')], from)).toEqual({ page: SETTINGS_PAGE_AT_REST, commands: [] })
    }
  })

  it('one that fails goes back and says so, in its own words, until the next press', () => {
    const { page } = run([toggle('chime'), failed('chime')])
    expect(page).toEqual({ saving: {}, problems: { chime: "Couldn't save the setting. Try again." }, spoken: { text: SETTINGS_WORDS.saveFailed, count: 1 } })
    expect(run([toggle('chime')], log(), page).page.problems).toEqual({})
  })

  it('a second failure is read out again', () => {
    const { page } = run([toggle('chime'), failed('chime')])
    const again = run([toggle('chime'), failed('chime')], log(), page).page
    expect(heard([{ text: '', count: 0 }, page.spoken, again.spoken])).toEqual([SETTINGS_WORDS.saveFailed, SETTINGS_WORDS.saveFailed])
  })

  it('a result for a change that isn’t being saved changes nothing', () => {
    expect(run([failed('chime'), applied('keyboardShortcuts')]).page).toEqual(SETTINGS_PAGE_AT_REST)
  })

  it('saves through the session log and sends the result back as an event', async () => {
    const changeSetting = vi.fn(async () => ({ type: 'failed' }) as const)
    const dispatch = vi.fn()
    runSettingsPageCommand(changeSetting, { type: 'save', name: 'chime', value: false }, dispatch)
    await vi.waitFor(() => expect(dispatch).toHaveBeenCalledOnce())
    expect(changeSetting).toHaveBeenCalledExactlyOnceWith('chime', false)
    expect(dispatch).toHaveBeenCalledWith(failed('chime'))
  })
})
