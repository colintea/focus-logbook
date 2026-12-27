/**
 * The Settings page (spec 6.7; handoff 4.8; D-155, D-185, D-187): its words,
 * and what each part shows. Pure functions, so these rules are tested here and
 * the page stays thin (D-69). Its one line about trouble comes from
 * src/shell/troubleLine.ts, and a press on a switch goes through
 * src/storage/settingEdits.ts.
 *
 * At the end is what the old pop-out's Chime still needs, until slice R11.
 */

import type { NotificationState } from './alerts.ts'
import { type SettingName, type Settings, SETTINGS_WORDS, settingsInEffect } from './settings.ts'
import type { ThemeChoice } from '../theme/theme.ts'

/** The words of the page that belong to no row below. */
export const SETTINGS_PAGE_WORDS = {
  title: 'Settings',
  alerts: 'Alerts',
  appearance: 'Appearance',
  theme: 'Theme',
  keyboard: 'Keyboard',
  yourData: 'Your data',
  /** Until accounts (phase 3) there is no button here, and never an Import (D-168). */
  savedHere: 'Saved in this browser',
  savedHereHint: "Clearing your browser's data erases it.",
} as const

/** The two switches: the word on screen, the name a screen reader says, and the hint under the word, which describes the switch. */
export const SETTING_ROWS: { readonly [Name in SettingName]: { readonly label: string; readonly name: string; readonly hint: string } } = {
  chime: { label: 'Chime', name: 'Chime', hint: 'A soft sound when a session or break ends.' },
  keyboardShortcuts: {
    label: 'Shortcuts',
    name: 'Keyboard shortcuts',
    hint: 'Turn these off if you use speech control, which can press them by accident.',
  },
}

/** The button beside the chime's switch: it plays the sound of a session that ends, with the chime off too. */
export const PLAY_WORDS = { label: 'Play', name: 'Play the chime' } as const

/** The ids that tie a control to the words that describe it. */
export const SETTINGS_IDS = {
  hint: (name: SettingName | 'notifications'): string => `setting-${name}-hint`,
  /** The line under the title. */
  line: 'settings-line',
  theme: 'settings-theme-label',
} as const

export interface SwitchView {
  readonly checked: boolean
  /** An outline: it can't be changed right now, but it can still be reached with Tab, and says why. */
  readonly still: boolean
  readonly describedBy: string
}

/**
 * A switch: the value being saved, or the one in effect. While the page has a
 * line (`hasLine`) it is an outline with the value in effect, and the line is
 * part of its description (D-116, D-185).
 */
export function switchView(name: SettingName, inEffect: Settings, saving: { readonly [Name in SettingName]?: boolean }, hasLine: boolean): SwitchView {
  const hint = SETTINGS_IDS.hint(name)
  return hasLine
    ? { checked: inEffect[name], still: true, describedBy: `${hint} ${SETTINGS_IDS.line}` }
    : { checked: saving[name] ?? inEffect[name], still: false, describedBy: hint }
}

// --- Notifications (D-113) ---------------------------------------------------

export const NOTIFICATION_WORDS = {
  label: 'Notifications',
  on: 'On',
  blocked: 'Blocked',
  turnOn: 'Turn on',
  /** What a screen reader says for Turn on. */
  turnOnName: 'Turn on notifications',
} as const

/** The hint for each state. 'default': not asked yet, or the question was dismissed. */
export const NOTIFICATION_HINTS: { readonly [State in NotificationState]: string } = {
  granted: "Shown while you're in another window. Your browser can turn them off.",
  default: "Tells you when a session ends while you're in another window.",
  denied: 'Your browser is blocking these. Allow them from the icon beside the address.',
  unsupported: 'Not available in this browser.',
}

/** What is at the right of the Notifications row. There is no switch, because the browser holds the permission. */
export type NotificationsControl = 'turn_on' | 'on' | 'blocked' | null

export function notificationsControl(permission: NotificationState): NotificationsControl {
  switch (permission) {
    case 'default':
      return 'turn_on'
    case 'granted':
      return 'on'
    case 'denied':
      return 'blocked'
    case 'unsupported':
      return null
  }
}

// --- The theme (D-155) ---------------------------------------------------------

/** The three parts of the theme's control, in order. */
export const THEME_PARTS: readonly { readonly choice: ThemeChoice; readonly label: string }[] = [
  { choice: 'light', label: 'Light' },
  { choice: 'dark', label: 'Dark' },
  { choice: 'auto', label: 'Auto' },
]

// --- The list of keys (D-187) ----------------------------------------------------

export interface KeyRow {
  readonly key: string
  readonly does: string
  /** It does nothing now: the shortcuts are off, and it is one of those. */
  readonly faded: boolean
}

/** What the switch turns off. D, distraction-free, comes in slice R10, after N. */
const SHORTCUT_KEYS = [
  ['Space', 'Start or pause'],
  ['S', 'Stop, or skip a break'],
  ['E', 'Pick a preset'],
  ['T', 'Pick a tag'],
  ['N', 'Open the notes'],
] as const

/** The list under Shortcuts, row by row. Esc and Undo work with the shortcuts off too, so they never fade. */
export function keyRows(shortcutsOn: boolean, isApple: boolean): readonly KeyRow[] {
  return [
    ...SHORTCUT_KEYS.map(([key, does]) => ({ key, does, faded: !shortcutsOn })),
    { key: 'Esc', does: "Close what's open", faded: false },
    { key: isApple ? '⌘Z' : 'Ctrl+Z', does: 'Undo', faded: false },
  ]
}

/** A Mac, an iPhone or an iPad, whose keyboards have ⌘ (an iPad can say it is a Mac). From navigator.platform. */
export function isAppleDevice(platform: string): boolean {
  return /^(?:Mac|iPhone|iPad|iPod)/.test(platform)
}

// --- The old pop-out's Chime, until slice R11 (D-121) ----------------------------

/** The session log's snapshot as the toggle reads it. */
export interface SettingsLog {
  /** The storage status ('opening', 'ready', …). */
  readonly status: string
  readonly settings: Settings | null
  readonly lastReadSettings: Settings | null
  readonly settingsPending: boolean
}

export interface SettingsPageContext {
  /** The settings from a fresh read, or null while they can't be read (D-114). */
  readonly settings: Settings | null
  /** What applies: settingsInEffect. */
  readonly inEffect: Settings
  /** The database is opening, or the first read is under way. Not to be mistaken for settings that can't be read. */
  readonly loading: boolean
}

export function settingsPageContext(log: SettingsLog): SettingsPageContext {
  const loading = log.settings === null && (log.status === 'opening' || (log.status === 'ready' && log.settingsPending))
  return { settings: log.settings, inEffect: settingsInEffect(log), loading }
}

/** What its status region reads out: the latest words, and how many announcements so far (D-109). */
export interface Spoken {
  readonly text: string
  readonly count: number
}

export interface SettingsPage {
  /** The value a setting is being saved with, while its save is under way. */
  readonly saving: { readonly [Name in SettingName]?: boolean }
  /** Why its last change didn't happen, until its next press (D-114). */
  readonly problems: { readonly [Name in SettingName]?: string }
  readonly spoken: Spoken
}

/** As the pop-out opens: nothing saving, no message, nothing said. */
export const SETTINGS_PAGE_AT_REST: SettingsPage = { saving: {}, problems: {}, spoken: { text: '', count: 0 } }

/** What became of a change, as the session log reports it (its SettingChangeResult). */
export type SettingChangeOutcome = { readonly type: 'applied' } | { readonly type: 'failed' }

export type SettingsPageEvent =
  /** A press: Space, Enter, a click or a tap. */
  | { readonly type: 'toggle'; readonly name: SettingName }
  /** A save has settled. */
  | { readonly type: 'saved'; readonly name: SettingName; readonly result: SettingChangeOutcome }

/** Save this setting with this value (the session log saves it in one transaction, D-114). */
export type SettingsPageCommand = { readonly type: 'save'; readonly name: SettingName; readonly value: boolean }

export interface SettingsPageStep {
  readonly page: SettingsPage
  readonly command: SettingsPageCommand | null
}

function without<T>(record: { readonly [Name in SettingName]?: T }, name: SettingName): { readonly [Name in SettingName]?: T } {
  const { [name]: _dropped, ...rest } = record
  return rest
}

/**
 * The next state after an event, and the change to save (D-114). A press
 * flips the setting and saves the new value, its message going away; a press
 * while settings can't be read, or while that setting's save is under way,
 * does nothing. A failed save puts it back and shows the message, read out
 * again even if it repeats (D-109).
 */
export function settingsPageStep(page: SettingsPage, event: SettingsPageEvent, context: SettingsPageContext): SettingsPageStep {
  const { name } = event
  if (event.type === 'saved') {
    if (page.saving[name] === undefined) {
      return { page, command: null }
    }
    const saving = without(page.saving, name)
    if (event.result.type === 'applied') {
      // The session log has the saved value by now, so it shows from there.
      return { page: { ...page, saving }, command: null }
    }
    const problem = SETTINGS_WORDS.saveFailed
    return {
      page: { saving, problems: { ...page.problems, [name]: problem }, spoken: { text: problem, count: page.spoken.count + 1 } },
      command: null,
    }
  }
  if (context.loading || context.settings === null || page.saving[name] !== undefined) {
    return { page, command: null }
  }
  const value = !context.inEffect[name]
  return {
    page: { ...page, saving: { ...page.saving, [name]: value }, problems: without(page.problems, name) },
    command: { type: 'save', name, value },
  }
}

/** Runs a save, and sends its result back as an event. */
export function runSettingsPageCommand(
  changeSetting: (name: SettingName, value: boolean) => Promise<SettingChangeOutcome>,
  { name, value }: SettingsPageCommand,
  dispatch: (event: SettingsPageEvent) => void,
): void {
  void changeSetting(name, value).then((result) => dispatch({ type: 'saved', name, result }))
}
