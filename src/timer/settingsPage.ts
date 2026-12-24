/**
 * The Settings page (spec 6.7; D-114, D-116): what it shows, what each press
 * does, which change to save and what is read out.
 *
 * A pure reducer, like tagsPage.ts, so these rules are tested here and the
 * page stays thin (D-69): each press, and each result the session log sends
 * back, gives the page's next state and the change to save, if any. The page
 * renders what settingsPageView returns and runs each command with
 * runSettingsPageCommand. Every word it shows is here or in settings.ts.
 *
 * The values come from the session log: the latest read, or while settings
 * can't be read, the last values read, else the defaults (settingsInEffect).
 * A switch shows its new value while its save is under way; if the save
 * fails, it goes back and its row says so (D-114). Keyboard focus never
 * moves: it stays on the switch that was pressed.
 *
 * Under the Chime description, Play the chime plays the focus-done sound,
 * even with the chime off (D-116). The Desktop notifications row has no
 * switch, because the browser holds the permission (D-113): it shows the
 * permission as it is now, with Turn on while the browser hasn't been asked
 * (or the prompt was dismissed). It doesn't depend on storage, so it shows
 * as usual while settings can't be read.
 */

import type { NotificationState } from './alerts.ts'
import { type SettingName, type Settings, SETTINGS_WORDS, settingsInEffect } from './settings.ts'

/** The words of the Settings page (spec 6.7, D-116). The messages are SETTINGS_WORDS'. */
export const SETTINGS_PAGE_WORDS = {
  title: 'Settings',
  /** The section with the theme button, which isn't one of the settings below: its choice is the browser's own (D-53). */
  appearance: 'Appearance',
  theme: 'Theme',
} as const

/** Each setting's row: its name and its description (spec 6.7, D-116). */
export const SETTING_ROWS: { readonly [Name in SettingName]: { readonly label: string; readonly description: string } } = {
  chime: {
    label: 'Chime',
    description: 'A soft sound when a focus session or a break ends.',
  },
  keyboardShortcuts: {
    label: 'Keyboard shortcuts',
    description:
      'Space starts or pauses, E opens presets, N opens notes, S stops or skips the break, T picks a tag. Turn them off if you use speech control, which can press them by accident.',
  },
}

/** The Chime row's text button, under its description (D-116): it plays the focus-done sound. The ▶ is an icon, not read out. */
export const PLAY_CHIME_LABEL = 'Play the chime'

/** The Desktop notifications row's words, for each permission state (spec 6.7, D-113). */
export const NOTIFICATION_WORDS = {
  label: 'Desktop notifications',
  /** Not asked yet, or the prompt was dismissed: with Turn on. */
  ask: "Get a notification when a session or break ends while you're in another window.",
  on: "Shown when a session or break ends while you're in another window. To turn them off, use your browser's site settings.",
  blocked: 'Blocked in this browser. To allow them, open the site settings next to the address bar. The chime still plays.',
  unsupported: 'Not available in this browser.',
  onStatus: 'On',
  blockedStatus: 'Blocked',
  turnOn: 'Turn on',
  /** Turn on's accessible name, which contains its visible words. */
  turnOnName: 'Turn on notifications',
} as const

/** A row of the page: a setting's switch, or the Desktop notifications row. */
export type SettingsRowName = SettingName | 'notifications'

/** The page's sections, in order, each with its 15 px heading and its rows (D-116). */
export const SETTINGS_SECTIONS: readonly { readonly id: string; readonly heading: string; readonly rows: readonly SettingsRowName[] }[] = [
  { id: 'alerts', heading: 'Alerts', rows: ['chime', 'notifications'] },
  { id: 'keyboard', heading: 'Keyboard', rows: ['keyboardShortcuts'] },
]

/**
 * The ids that tie each switch to the words around it (D-116): its label
 * names it; its description, and while they show the read-only notice and
 * its row's failed-save message, describe it.
 */
export const SETTINGS_IDS = {
  label: (name: SettingName) => `setting-${name}-label`,
  description: (name: SettingName) => `setting-${name}-description`,
  message: (name: SettingName) => `setting-${name}-message`,
  unreadable: 'settings-unreadable-notice',
  notificationsLabel: 'setting-notifications-label',
  notificationsDescription: 'setting-notifications-description',
} as const

// --- What the page needs ---------------------------------------------------

/** The session log's snapshot as the Settings page reads it. */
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
  /** What the switches show: settingsInEffect. */
  readonly inEffect: Settings
  /**
   * Nothing to show yet but the title: the database is opening, or the first
   * read is under way. Not to be mistaken for settings that can't be read.
   */
  readonly loading: boolean
  /** The notification permission as the browser has it now (D-113). */
  readonly notifications: NotificationState
}

/** The page's context from the session log's snapshot and the notification permission. */
export function settingsPageContext(log: SettingsLog, notifications: NotificationState): SettingsPageContext {
  const loading = log.settings === null && (log.status === 'opening' || (log.status === 'ready' && log.settingsPending))
  return { settings: log.settings, inEffect: settingsInEffect(log), loading, notifications }
}

// --- The page's state -------------------------------------------------------

/** What the page's polite status region reads out: the latest words, and how many announcements so far (D-109). */
export interface Spoken {
  readonly text: string
  readonly count: number
}

export interface SettingsPage {
  /** The value each switch is being saved with, while its save is under way. */
  readonly saving: { readonly [Name in SettingName]?: boolean }
  /** Why a switch's last change didn't happen, under its row until its next press (D-114). */
  readonly problems: { readonly [Name in SettingName]?: string }
  readonly spoken: Spoken
}

/** The page as it opens: nothing saving, no message, nothing said. */
export const SETTINGS_PAGE_AT_REST: SettingsPage = { saving: {}, problems: {}, spoken: { text: '', count: 0 } }

// --- What the page shows ----------------------------------------------------

export interface SettingRowView {
  readonly kind: 'switch'
  readonly name: SettingName
  readonly label: string
  readonly description: string
  /** The switch's state: the value being saved, or the one in effect. */
  readonly checked: boolean
  /** Settings can't be read: the switch is greyed out, still focusable, and a press does nothing (D-114). */
  readonly greyed: boolean
  /** The greyed switch's tooltip, or null. */
  readonly tooltip: string | null
  /** Under the row: why its last change didn't happen, or null. */
  readonly problem: string | null
  readonly labelId: string
  readonly descriptionId: string
  /** The id of the problem under the row, or null when there is none. */
  readonly problemId: string | null
  /**
   * The switch's aria-describedby: its description, then the read-only notice
   * while it is greyed, or its row's problem while that shows (D-116). Both
   * are aria-hidden on the page, as their words are also read out from a
   * status region when they appear (D-109); a description still reads them,
   * so a switch focused later says why it is greyed or what went wrong.
   */
  readonly describedBy: string
  /** The text button under the description, or null: Play the chime, on the Chime row only (D-116). */
  readonly play: string | null
}

/**
 * The Desktop notifications row (D-113): its name, a description for the
 * permission state, and on the right either Turn on (not asked yet, or
 * dismissed), a status ("On", with a check, or "Blocked"), or nothing (not
 * available).
 */
export interface NotificationsRowView {
  readonly kind: 'notifications'
  readonly name: 'notifications'
  readonly label: string
  readonly description: string
  readonly labelId: string
  readonly descriptionId: string
  /** The status on the right, or null. `on` shows the check. */
  readonly status: { readonly text: string; readonly on: boolean } | null
  /** Turn on, with its visible words and accessible name, or null when it isn't offered. */
  readonly turnOn: { readonly label: string; readonly name: string } | null
}

export type SettingsRowView = SettingRowView | NotificationsRowView

/** The Desktop notifications row for a permission state (D-113). */
export function notificationsRow(permission: NotificationState): NotificationsRowView {
  const common = {
    kind: 'notifications',
    name: 'notifications',
    label: NOTIFICATION_WORDS.label,
    labelId: SETTINGS_IDS.notificationsLabel,
    descriptionId: SETTINGS_IDS.notificationsDescription,
  } as const
  switch (permission) {
    case 'default':
      return {
        ...common,
        description: NOTIFICATION_WORDS.ask,
        status: null,
        turnOn: { label: NOTIFICATION_WORDS.turnOn, name: NOTIFICATION_WORDS.turnOnName },
      }
    case 'granted':
      return { ...common, description: NOTIFICATION_WORDS.on, status: { text: NOTIFICATION_WORDS.onStatus, on: true }, turnOn: null }
    case 'denied':
      return {
        ...common,
        description: NOTIFICATION_WORDS.blocked,
        status: { text: NOTIFICATION_WORDS.blockedStatus, on: false },
        turnOn: null,
      }
    case 'unsupported':
      return { ...common, description: NOTIFICATION_WORDS.unsupported, status: null, turnOn: null }
  }
}

export interface SettingsPageView {
  /** Nothing to show yet but the title. */
  readonly loading: boolean
  /** Settings can't be read: the message above the greyed switches (D-114), with the id that describes them (D-116). */
  readonly readOnly: boolean
  readonly sections: readonly { readonly id: string; readonly heading: string; readonly rows: readonly SettingsRowView[] }[]
  readonly spoken: Spoken
}

/** What the page shows for the settings as they are now. */
export function settingsPageView(page: SettingsPage, context: SettingsPageContext): SettingsPageView {
  const readOnly = !context.loading && context.settings === null
  const rowOf = (name: SettingName): SettingRowView => {
    const problem = readOnly ? null : (page.problems[name] ?? null)
    const problemId = problem === null ? null : SETTINGS_IDS.message(name)
    const extra = readOnly ? SETTINGS_IDS.unreadable : problemId
    return {
      kind: 'switch',
      name,
      ...SETTING_ROWS[name],
      checked: readOnly ? context.inEffect[name] : (page.saving[name] ?? context.inEffect[name]),
      greyed: readOnly,
      tooltip: readOnly ? SETTINGS_WORDS.unreadable : null,
      problem,
      labelId: SETTINGS_IDS.label(name),
      descriptionId: SETTINGS_IDS.description(name),
      problemId,
      describedBy: extra === null ? SETTINGS_IDS.description(name) : `${SETTINGS_IDS.description(name)} ${extra}`,
      play: name === 'chime' ? PLAY_CHIME_LABEL : null,
    }
  }
  // Not a setting: the permission is the browser's, so the row is the same while settings can't be read.
  const anyRow = (name: SettingsRowName): SettingsRowView => (name === 'notifications' ? notificationsRow(context.notifications) : rowOf(name))
  return {
    loading: context.loading,
    readOnly,
    sections: context.loading ? [] : SETTINGS_SECTIONS.map(({ id, heading, rows }) => ({ id, heading, rows: rows.map(anyRow) })),
    spoken: page.spoken,
  }
}

// --- Events and commands ----------------------------------------------------

/** What became of a change, as the session log reports it (its SettingChangeResult). */
export type SettingChangeOutcome = { readonly type: 'applied' } | { readonly type: 'failed' }

export type SettingsPageEvent =
  /** A press on a switch: Space, Enter, a click or a tap. */
  | { readonly type: 'toggle'; readonly name: SettingName }
  /** A save has settled. */
  | { readonly type: 'saved'; readonly name: SettingName; readonly result: SettingChangeOutcome }
  /** A press on Play the chime. */
  | { readonly type: 'play_chime' }
  /** A press on Turn on. */
  | { readonly type: 'turn_on_notifications' }

export type SettingsPageCommand =
  /** Save this setting with this value (the session log saves it in one transaction, D-114). */
  | { readonly type: 'save'; readonly name: SettingName; readonly value: boolean }
  /** Play the focus-done chime now, even with the Chime setting off (D-116), unlocking the audio first: this is a press. */
  | { readonly type: 'play_chime' }
  /** Ask the browser for the notification permission, inside this press (D-113). */
  | { readonly type: 'ask_notifications' }

export interface SettingsPageStep {
  readonly page: SettingsPage
  readonly command: SettingsPageCommand | null
}

function without<T>(record: { readonly [Name in SettingName]?: T }, name: SettingName): { readonly [Name in SettingName]?: T } {
  const { [name]: _dropped, ...rest } = record
  return rest
}

/**
 * The page's next state after an event, and the change to save (spec 6.7,
 * D-114). A press flips its switch and saves the new value, its row's message
 * going away; a press while settings can't be read, or while that switch's
 * save is under way, does nothing. A failed save puts the switch back and
 * shows the message under its row, read out again even if it repeats (D-109).
 * Play the chime always plays, whatever the Chime setting and even while
 * settings can't be read; Turn on asks only while the browser hasn't been
 * asked (or the prompt was dismissed).
 */
export function settingsPageStep(page: SettingsPage, event: SettingsPageEvent, context: SettingsPageContext): SettingsPageStep {
  if (event.type === 'play_chime') {
    return { page, command: { type: 'play_chime' } }
  }
  if (event.type === 'turn_on_notifications') {
    return { page, command: context.notifications === 'default' ? { type: 'ask_notifications' } : null }
  }
  const { name } = event
  if (event.type === 'saved') {
    if (page.saving[name] === undefined) {
      return { page, command: null }
    }
    const saving = without(page.saving, name)
    if (event.result.type === 'applied') {
      // The session log has read the settings again, so the switch shows the saved value from there.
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

/** What the page's commands are run with: the session log's change, and this tab's chime player and notifier. */
export interface SettingsPageHandlers {
  readonly changeSetting: (name: SettingName, value: boolean) => Promise<SettingChangeOutcome>
  /** Unlocks the audio and plays the focus-done chime (called inside the press). */
  readonly playChime: () => void
  /** Marks that Logbook asked and asks the browser (called inside the press). */
  readonly askNotifications: () => void
}

/**
 * Runs a command, synchronously for the two that need the press (Play the
 * chime, Turn on), and sends a save's result back as an event.
 */
export function runSettingsPageCommand(handlers: SettingsPageHandlers, command: SettingsPageCommand, dispatch: (event: SettingsPageEvent) => void): void {
  switch (command.type) {
    case 'save':
      void handlers.changeSetting(command.name, command.value).then((result) => dispatch({ type: 'saved', name: command.name, result }))
      return
    case 'play_chime':
      handlers.playChime()
      return
    case 'ask_notifications':
      handlers.askNotifications()
  }
}
