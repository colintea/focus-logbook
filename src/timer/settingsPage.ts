/**
 * The Settings page (spec 6.7; handoff 4.8; D-155, D-185, D-187): its words,
 * and what each part shows. Pure functions, so these rules are tested here and
 * the page stays thin (D-69). Its one line about trouble comes from
 * src/shell/troubleLine.ts, and a press on a switch goes through
 * src/storage/settingEdits.ts.
 */

import type { NotificationState } from './alerts.ts'
import type { SettingName, Settings } from './settings.ts'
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

/** What the switch turns off. */
const SHORTCUT_KEYS = [
  ['Space', 'Start or pause'],
  ['S', 'Stop, or skip a break'],
  ['E', 'Pick a preset'],
  ['T', 'Pick a tag'],
  ['N', 'Open the notes'],
  ['D', 'Distraction-free'],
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
