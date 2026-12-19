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
 * Not here yet (slice 10b): Play the chime, and the Desktop notifications
 * row (D-112, D-113). The Chime switch is stored now and takes effect then.
 */

import { type SettingName, type Settings, SETTINGS_WORDS, settingsInEffect } from './settings.ts'

/** The words of the Settings page (spec 6.7, D-116). The messages are SETTINGS_WORDS'. */
export const SETTINGS_PAGE_WORDS = {
  title: 'Settings',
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
      'Space starts or pauses, E edits the time, S stops or skips the break, T picks a tag. Turn them off if you use speech control, which can press them by accident.',
  },
}

/** The page's sections, in order, each with its 15 px heading and its rows (D-116). Desktop notifications joins Alerts in slice 10b. */
export const SETTINGS_SECTIONS: readonly { readonly id: string; readonly heading: string; readonly rows: readonly SettingName[] }[] = [
  { id: 'alerts', heading: 'Alerts', rows: ['chime'] },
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
}

/** The page's context from the session log's snapshot. */
export function settingsPageContext(log: SettingsLog): SettingsPageContext {
  const loading = log.settings === null && (log.status === 'opening' || (log.status === 'ready' && log.settingsPending))
  return { settings: log.settings, inEffect: settingsInEffect(log), loading }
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
}

export interface SettingsPageView {
  /** Nothing to show yet but the title. */
  readonly loading: boolean
  /** Settings can't be read: the message above the greyed switches (D-114), with the id that describes them (D-116). */
  readonly readOnly: boolean
  readonly sections: readonly { readonly id: string; readonly heading: string; readonly rows: readonly SettingRowView[] }[]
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
    }
  }
  return {
    loading: context.loading,
    readOnly,
    sections: context.loading ? [] : SETTINGS_SECTIONS.map(({ id, heading, rows }) => ({ id, heading, rows: rows.map(rowOf) })),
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

/** Save this setting with this value (the session log saves it in one transaction, D-114). */
export interface SettingsPageCommand {
  readonly type: 'save'
  readonly name: SettingName
  readonly value: boolean
}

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
 */
export function settingsPageStep(page: SettingsPage, event: SettingsPageEvent, context: SettingsPageContext): SettingsPageStep {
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

/** Runs a command through the session log, and sends its result back as an event. */
export function runSettingsPageCommand(
  log: { readonly changeSetting: (name: SettingName, value: boolean) => Promise<SettingChangeOutcome> },
  command: SettingsPageCommand,
  dispatch: (event: SettingsPageEvent) => void,
): void {
  void log.changeSetting(command.name, command.value).then((result) => dispatch({ type: 'saved', name: command.name, result }))
}
