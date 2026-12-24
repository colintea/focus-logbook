import { describe, expect, it, vi } from 'vitest'
import { heard } from '../testing/statusRegion.ts'
import type { NotificationState } from './alerts.ts'
import { DEFAULT_SETTINGS, type SettingName, type Settings, SETTINGS_WORDS } from './settings.ts'
import {
  PLAY_CHIME_LABEL,
  runSettingsPageCommand,
  SETTING_ROWS,
  SETTINGS_IDS,
  SETTINGS_PAGE_AT_REST,
  SETTINGS_PAGE_WORDS,
  SETTINGS_SECTIONS,
  type SettingsLog,
  type SettingsPage,
  type SettingsPageEvent,
  settingsPageContext,
  settingsPageStep,
  settingsPageView,
} from './settingsPage.ts'

// Spec 6.7 and 14, "Settings" (D-114, D-116): the rows and their words; a
// change flips the switch and is saved; a failed save puts the switch back and
// shows "Couldn't save the setting. Try again.", read out again when a retry
// fails the same way, and gone at the next press; while settings can't be
// read, the last values read (or the defaults) show, greyed out, read-only.

const SHORTCUTS_OFF: Settings = { chime: true, keyboardShortcuts: false }
const CHIME_OFF: Settings = { chime: false, keyboardShortcuts: true }

/** The session log as the page reads it: settings read and ready, unless given. */
function log(more: Partial<SettingsLog> = {}): SettingsLog {
  return { status: 'ready', settings: DEFAULT_SETTINGS, lastReadSettings: DEFAULT_SETTINGS, settingsPending: false, ...more }
}

/** The page after these events, each against `context`. Returns every command too. */
function run(events: readonly SettingsPageEvent[], from: SettingsLog = log(), page: SettingsPage = SETTINGS_PAGE_AT_REST) {
  const context = settingsPageContext(from, 'default')
  const commands = []
  let current = page
  for (const event of events) {
    const result = settingsPageStep(current, event, context)
    current = result.page
    if (result.command !== null) {
      commands.push(result.command)
    }
  }
  return { page: current, commands, view: settingsPageView(current, context) }
}

/** A row of the view, by setting. */
function rowOf(view: ReturnType<typeof settingsPageView>, name: SettingName) {
  const row = view.sections.flatMap((section) => section.rows).find((candidate) => candidate.name === name)
  if (row?.kind !== 'switch') {
    throw new Error(`No row for ${name}.`)
  }
  return row
}

const toggle = (name: SettingName): SettingsPageEvent => ({ type: 'toggle', name })
const failed = (name: SettingName): SettingsPageEvent => ({ type: 'saved', name, result: { type: 'failed' } })
const applied = (name: SettingName): SettingsPageEvent => ({ type: 'saved', name, result: { type: 'applied' } })

describe('what the Settings page shows (spec 6.7, D-116)', () => {
  it('the title, then "Alerts" with Chime and Desktop notifications, and "Keyboard" with Keyboard shortcuts, in their exact words', () => {
    expect(SETTINGS_PAGE_WORDS.title).toBe('Settings')
    const { view } = run([])
    expect(view.loading).toBe(false)
    expect(view.readOnly).toBe(false)
    expect(view.sections.map((section) => [section.heading, section.rows.map((row) => row.label)])).toEqual([
      ['Alerts', ['Chime', 'Desktop notifications']],
      ['Keyboard', ['Keyboard shortcuts']],
    ])
    expect(SETTINGS_SECTIONS.map((section) => section.id)).toEqual(['alerts', 'keyboard'])
    expect(SETTING_ROWS.chime.description).toBe('A soft sound when a focus session or a break ends.')
    expect(SETTING_ROWS.keyboardShortcuts.description).toBe(
      'Space starts or pauses, E opens presets, N opens notes, S stops or skips the break, T picks a tag. Turn them off if you use speech control, which can press them by accident.',
    )
  })

  it('each switch shows the value in effect: on by default', () => {
    expect(rowOf(run([]).view, 'chime')).toMatchObject({ checked: true, greyed: false, tooltip: null, problem: null })
    expect(rowOf(run([], log({ settings: SHORTCUTS_OFF })).view, 'keyboardShortcuts').checked).toBe(false)
    expect(rowOf(run([], log({ settings: CHIME_OFF })).view, 'chime').checked).toBe(false)
  })

  it('shows only the title while the database opens or the first read is under way, never the read-only message', () => {
    for (const opening of [log({ status: 'opening', settings: null, lastReadSettings: null, settingsPending: true }), log({ settings: null, lastReadSettings: null, settingsPending: true })]) {
      const { view } = run([], opening)
      expect(view).toMatchObject({ loading: true, readOnly: false, sections: [] })
    }
  })
})

describe('changing a setting (D-114)', () => {
  it('a press flips the switch at once and saves the new value', () => {
    const { commands, view } = run([toggle('keyboardShortcuts')])
    expect(commands).toEqual([{ type: 'save', name: 'keyboardShortcuts', value: false }])
    expect(rowOf(view, 'keyboardShortcuts').checked).toBe(false)
    expect(rowOf(view, 'chime').checked).toBe(true)
  })

  it('from off, a press saves on', () => {
    expect(run([toggle('keyboardShortcuts')], log({ settings: SHORTCUTS_OFF })).commands).toEqual([{ type: 'save', name: 'keyboardShortcuts', value: true }])
  })

  it('once saved, the switch shows what the session log read back', () => {
    const saving = run([toggle('chime')]).page
    const after = settingsPageStep(saving, applied('chime'), settingsPageContext(log({ settings: CHIME_OFF }), 'default'))
    expect(after.command).toBeNull()
    const view = settingsPageView(after.page, settingsPageContext(log({ settings: CHIME_OFF }), 'default'))
    expect(rowOf(view, 'chime')).toMatchObject({ checked: false, problem: null })
    expect(view.spoken.text).toBe('')
  })

  it('a second press while that switch saves does nothing; the other switch still works', () => {
    const { commands } = run([toggle('chime'), toggle('chime'), toggle('keyboardShortcuts')])
    expect(commands).toEqual([
      { type: 'save', name: 'chime', value: false },
      { type: 'save', name: 'keyboardShortcuts', value: false },
    ])
  })

  it('a change made in another tab shows at once: the switch follows the session log', () => {
    const page = run([]).page
    expect(rowOf(settingsPageView(page, settingsPageContext(log({ settings: SHORTCUTS_OFF }), 'default')), 'keyboardShortcuts').checked).toBe(false)
  })
})

describe('a save that fails (D-114, D-109)', () => {
  it('puts the switch back and says "Couldn\'t save the setting. Try again." under its row only, read out', () => {
    const { page, view } = run([toggle('keyboardShortcuts'), failed('keyboardShortcuts')])
    expect(rowOf(view, 'keyboardShortcuts')).toMatchObject({ checked: true, problem: SETTINGS_WORDS.saveFailed })
    expect(rowOf(view, 'chime').problem).toBeNull()
    expect(page.spoken).toEqual({ text: SETTINGS_WORDS.saveFailed, count: 1 })
  })

  it('a retry that fails the same way is read out again', () => {
    const { page } = run([toggle('chime'), failed('chime')])
    const again = run([toggle('chime'), failed('chime')], log(), page)
    expect(again.page.spoken).toEqual({ text: SETTINGS_WORDS.saveFailed, count: 2 })
    expect(heard([{ text: '', count: 0 }, page.spoken, again.page.spoken])).toEqual([SETTINGS_WORDS.saveFailed, SETTINGS_WORDS.saveFailed])
  })

  it('the message goes away at that switch’s next press', () => {
    const { page } = run([toggle('chime'), failed('chime')])
    const pressed = run([toggle('chime')], log(), page)
    expect(rowOf(pressed.view, 'chime')).toMatchObject({ checked: false, problem: null })
    expect(pressed.commands).toEqual([{ type: 'save', name: 'chime', value: false }])
  })

  it('a result for a switch that isn’t saving changes nothing', () => {
    const { page } = run([failed('chime'), applied('keyboardShortcuts')])
    expect(page).toEqual(SETTINGS_PAGE_AT_REST)
  })
})

describe('while settings can’t be read (D-114)', () => {
  const unreadable = (lastReadSettings: Settings | null) => log({ status: 'stepped_aside', settings: null, lastReadSettings })

  it('shows the last values read, greyed out, with the reason as each switch’s tooltip', () => {
    const { view } = run([], unreadable(SHORTCUTS_OFF))
    expect(view.readOnly).toBe(true)
    expect(rowOf(view, 'keyboardShortcuts')).toMatchObject({ checked: false, greyed: true, tooltip: SETTINGS_WORDS.unreadable })
    expect(rowOf(view, 'chime')).toMatchObject({ checked: true, greyed: true })
  })

  it('shows the defaults if none were ever read (the database never opened)', () => {
    const { view } = run([], log({ status: 'unavailable', settings: null, lastReadSettings: null }))
    expect(view.readOnly).toBe(true)
    expect(rowOf(view, 'keyboardShortcuts')).toMatchObject({ checked: true, greyed: true })
    expect(rowOf(view, 'chime')).toMatchObject({ checked: true, greyed: true })
  })

  it('a press does nothing and saves nothing', () => {
    const { commands, view, page } = run([toggle('keyboardShortcuts'), toggle('chime')], unreadable(SHORTCUTS_OFF))
    expect(commands).toEqual([])
    expect(page).toEqual(SETTINGS_PAGE_AT_REST)
    expect(rowOf(view, 'keyboardShortcuts').checked).toBe(false)
  })

  it('a save that was under way when the tab went read-only shows the last values read, and no row message', () => {
    const saving = run([toggle('keyboardShortcuts')]).page
    const failedNow = settingsPageStep(saving, failed('keyboardShortcuts'), settingsPageContext(unreadable(DEFAULT_SETTINGS), 'default'))
    const view = settingsPageView(failedNow.page, settingsPageContext(unreadable(DEFAULT_SETTINGS), 'default'))
    expect(rowOf(view, 'keyboardShortcuts')).toMatchObject({ checked: true, greyed: true, problem: null })
  })
})

describe('what describes each switch (D-116, refined in the PR #15 review)', () => {
  const unreadable = log({ status: 'stepped_aside', settings: null, lastReadSettings: SHORTCUTS_OFF })

  it('the ids that tie a switch to its words', () => {
    expect(SETTINGS_IDS.label('chime')).toBe('setting-chime-label')
    expect(SETTINGS_IDS.description('chime')).toBe('setting-chime-description')
    expect(SETTINGS_IDS.message('keyboardShortcuts')).toBe('setting-keyboardShortcuts-message')
    expect(SETTINGS_IDS.unreadable).toBe('settings-unreadable-notice')
  })

  it('normally: named by its label, described by its description only', () => {
    const { view } = run([])
    for (const name of ['chime', 'keyboardShortcuts'] as const) {
      expect(rowOf(view, name)).toMatchObject({
        labelId: `setting-${name}-label`,
        descriptionId: `setting-${name}-description`,
        problemId: null,
        describedBy: `setting-${name}-description`,
      })
    }
  })

  it('while its save is under way: still its description only', () => {
    const { view } = run([toggle('chime')])
    expect(rowOf(view, 'chime').describedBy).toBe('setting-chime-description')
  })

  it('greyed (settings can’t be read): its description, then the read-only notice, on every switch', () => {
    const { view } = run([], unreadable)
    for (const name of ['chime', 'keyboardShortcuts'] as const) {
      expect(rowOf(view, name)).toMatchObject({ problemId: null, describedBy: `setting-${name}-description settings-unreadable-notice` })
    }
  })

  it('greyed with nothing ever read (no database): the same', () => {
    const { view } = run([], log({ status: 'unavailable', settings: null, lastReadSettings: null }))
    expect(rowOf(view, 'keyboardShortcuts').describedBy).toBe('setting-keyboardShortcuts-description settings-unreadable-notice')
  })

  it('after a failed save: its description, then that row’s message; the other switch keeps its description only', () => {
    const { view } = run([toggle('keyboardShortcuts'), failed('keyboardShortcuts')])
    expect(rowOf(view, 'keyboardShortcuts')).toMatchObject({
      problem: SETTINGS_WORDS.saveFailed,
      problemId: 'setting-keyboardShortcuts-message',
      describedBy: 'setting-keyboardShortcuts-description setting-keyboardShortcuts-message',
    })
    expect(rowOf(view, 'chime')).toMatchObject({ problemId: null, describedBy: 'setting-chime-description' })
  })

  it('a retry that fails the same way keeps the message in the description', () => {
    const { view } = run([toggle('chime'), failed('chime'), toggle('chime'), failed('chime')])
    expect(rowOf(view, 'chime').describedBy).toBe('setting-chime-description setting-chime-message')
  })

  it('the message leaves the description when it goes, at that switch’s next press, and stays gone once saved', () => {
    const pressedAgain = run([toggle('chime'), failed('chime'), toggle('chime')])
    expect(rowOf(pressedAgain.view, 'chime')).toMatchObject({ problem: null, problemId: null, describedBy: 'setting-chime-description' })
    const savedNow = run([toggle('chime'), failed('chime'), toggle('chime'), applied('chime')])
    expect(rowOf(savedNow.view, 'chime').describedBy).toBe('setting-chime-description')
  })

  it('a failed save in a tab that then goes read-only: the notice, not the hidden message', () => {
    const failedPage = run([toggle('chime'), failed('chime')]).page
    const view = settingsPageView(failedPage, settingsPageContext(unreadable, 'default'))
    expect(rowOf(view, 'chime')).toMatchObject({ problemId: null, describedBy: 'setting-chime-description settings-unreadable-notice' })
  })
})

describe('runSettingsPageCommand', () => {
  it('saves through the session log and sends the result back as an event', async () => {
    const changeSetting = vi.fn(async () => ({ type: 'failed' }) as const)
    const dispatch = vi.fn()
    runSettingsPageCommand({ changeSetting, playChime: vi.fn(), askNotifications: vi.fn() }, { type: 'save', name: 'chime', value: false }, dispatch)
    await vi.waitFor(() => expect(dispatch).toHaveBeenCalledOnce())
    expect(changeSetting).toHaveBeenCalledExactlyOnceWith('chime', false)
    expect(dispatch).toHaveBeenCalledWith(failed('chime'))
  })
})

/** Settings that can't be read: a tab that stepped aside, with these last read. */
const cantRead = (lastReadSettings: Settings) => log({ status: 'stepped_aside', settings: null, lastReadSettings })

describe('Play the chime (spec 6.7, D-116)', () => {
  it('sits on the Chime row only, as "Play the chime"', () => {
    const { view } = run([])
    expect(rowOf(view, 'chime').play).toBe('Play the chime')
    expect(PLAY_CHIME_LABEL).toBe('Play the chime')
    expect(rowOf(view, 'keyboardShortcuts').play).toBeNull()
  })

  it('a press plays the chime, even with the chime off, and even while settings can’t be read', () => {
    expect(run([{ type: 'play_chime' }]).commands).toEqual([{ type: 'play_chime' }])
    expect(run([{ type: 'play_chime' }], log({ settings: CHIME_OFF, lastReadSettings: CHIME_OFF })).commands).toEqual([{ type: 'play_chime' }])
    expect(run([{ type: 'play_chime' }], cantRead(CHIME_OFF)).commands).toEqual([{ type: 'play_chime' }])
    // Nothing else changes: no message, nothing said.
    expect(run([{ type: 'play_chime' }]).page).toEqual(SETTINGS_PAGE_AT_REST)
  })

  it('runs the player inside the press', () => {
    const playChime = vi.fn()
    runSettingsPageCommand({ changeSetting: vi.fn(), playChime, askNotifications: vi.fn() }, { type: 'play_chime' }, vi.fn())
    expect(playChime).toHaveBeenCalledOnce()
  })
})

describe('the Desktop notifications row (spec 6.7, D-113)', () => {
  /** The notifications row for a permission. */
  function notificationsRowFor(permission: NotificationState, from: SettingsLog = log()) {
    const view = settingsPageView(SETTINGS_PAGE_AT_REST, settingsPageContext(from, permission))
    const row = view.sections.flatMap((section) => section.rows).find((candidate) => candidate.kind === 'notifications')
    if (row?.kind !== 'notifications') {
      throw new Error('No notifications row.')
    }
    return row
  }

  it('comes after Chime in Alerts, with no switch', () => {
    expect(SETTINGS_SECTIONS[0].rows).toEqual(['chime', 'notifications'])
    expect(notificationsRowFor('default')).not.toHaveProperty('checked')
  })

  it('not asked yet, or dismissed: the description and Turn on, named "Turn on notifications"', () => {
    expect(notificationsRowFor('default')).toEqual({
      kind: 'notifications',
      name: 'notifications',
      label: 'Desktop notifications',
      description: "Get a notification when a session or break ends while you're in another window.",
      labelId: 'setting-notifications-label',
      descriptionId: 'setting-notifications-description',
      status: null,
      turnOn: { label: 'Turn on', name: 'Turn on notifications' },
    })
  })

  it('allowed: "On", with the check, and how to turn them off', () => {
    expect(notificationsRowFor('granted')).toMatchObject({
      description: "Shown when a session or break ends while you're in another window. To turn them off, use your browser's site settings.",
      status: { text: 'On', on: true },
      turnOn: null,
    })
  })

  it('blocked: "Blocked", how to allow them, and that the chime still plays; never "On"', () => {
    const row = notificationsRowFor('denied')
    expect(row).toMatchObject({
      description: 'Blocked in this browser. To allow them, open the site settings next to the address bar. The chime still plays.',
      status: { text: 'Blocked', on: false },
      turnOn: null,
    })
    expect(row.status?.text).not.toBe('On')
  })

  it('not supported: "Not available in this browser." and no control', () => {
    expect(notificationsRowFor('unsupported')).toMatchObject({ description: 'Not available in this browser.', status: null, turnOn: null })
  })

  it('follows the permission given: the same page shows a change made in the browser', () => {
    expect(notificationsRowFor('default').turnOn).not.toBeNull()
    expect(notificationsRowFor('denied').status?.text).toBe('Blocked')
  })

  it('shows as usual while settings can’t be read: it doesn’t depend on storage', () => {
    expect(notificationsRowFor('default', cantRead(DEFAULT_SETTINGS))).toEqual(notificationsRowFor('default'))
    expect(notificationsRowFor('granted', cantRead(DEFAULT_SETTINGS)).status?.text).toBe('On')
  })

  it('Turn on asks the browser only while it hasn’t been asked (or the prompt was dismissed)', () => {
    const press = { type: 'turn_on_notifications' } as const
    const step = (permission: NotificationState) => settingsPageStep(SETTINGS_PAGE_AT_REST, press, settingsPageContext(log(), permission))
    expect(step('default').command).toEqual({ type: 'ask_notifications' })
    expect(step('granted').command).toBeNull()
    expect(step('denied').command).toBeNull()
    expect(step('unsupported').command).toBeNull()
    expect(settingsPageStep(SETTINGS_PAGE_AT_REST, press, settingsPageContext(cantRead(DEFAULT_SETTINGS), 'default')).command).toEqual({
      type: 'ask_notifications',
    })
  })

  it('runs the request inside the press', () => {
    const askNotifications = vi.fn()
    runSettingsPageCommand({ changeSetting: vi.fn(), playChime: vi.fn(), askNotifications }, { type: 'ask_notifications' }, vi.fn())
    expect(askNotifications).toHaveBeenCalledOnce()
  })
})
