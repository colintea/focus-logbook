import { type ReactNode, useCallback, useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import { useAlerts, useNotificationPermission } from '../alerts/useAlerts.ts'
import { focusIsLost, focusPageTitle } from '../components/focus.ts'
import { PlayChimeIcon, SettingsIcon, TickIcon } from '../components/icons.tsx'
import { PageHeader } from '../components/PageHeader.tsx'
import type { TroubleLine } from '../shell/troubleLine.ts'
import { TroubleRow } from '../shell/TroubleRow.tsx'
import { useSessionLog, useSessionLogActions } from '../storage/useSessionLog.ts'
import { useSettingEdits } from '../storage/useSettingEdits.ts'
import { useThemeChoice } from '../theme/useTheme.ts'
import type { NotificationState } from '../timer/alerts.ts'
import { chimeTones } from '../timer/chime.ts'
import { type SettingName, settingsInEffect } from '../timer/settings.ts'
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
  type SwitchView,
  switchView,
  THEME_PARTS,
} from '../timer/settingsPage.ts'
import './SettingsPage.css'

function Section({ id, heading, children }: { readonly id: string; readonly heading: string; readonly children: ReactNode }) {
  return (
    <section className="settings-section" aria-labelledby={`settings-${id}-heading`}>
      <h2 id={`settings-${id}-heading`} className="settings-heading">
        {heading}
      </h2>
      {children}
    </section>
  )
}

/** What a row is called, with a hint under it. */
function RowWords({ label, hint, hintId }: { readonly label: string; readonly hint: string; readonly hintId?: string }) {
  return (
    <div className="settings-words">
      {label}
      <p id={hintId} className="settings-hint">
        {hint}
      </p>
    </div>
  )
}

/**
 * A switch (D-116, D-185). While it can't be changed it is an outline of the
 * same element: Tab still reaches it, and it says why, but a press does
 * nothing. It keeps Space then too (data-keeps-space), so that doesn't start
 * the timer instead.
 */
export function SettingSwitch({ name, view, onPress }: { readonly name: SettingName; readonly view: SwitchView; readonly onPress: (name: SettingName) => void }) {
  return (
    <button
      type="button"
      role="switch"
      className="settings-switch"
      aria-label={SETTING_ROWS[name].name}
      aria-checked={view.checked}
      aria-describedby={view.describedBy}
      aria-disabled={view.still ? true : undefined}
      data-keeps-space=""
      onClick={view.still ? undefined : () => onPress(name)}
    />
  )
}

/**
 * The Notifications row (D-113): Turn on, or the state in a word, or nothing.
 *
 * The browser's answer takes the button away, or a change in its settings
 * brings it back. If what went had keyboard focus, what came in its place
 * gets it (D-187). The word is no Tab stop.
 */
export function NotificationsRow({ permission, onTurnOn }: { readonly permission: NotificationState; readonly onTurnOn: () => void }) {
  const control = notificationsControl(permission)
  const shown = useRef<HTMLElement | null>(null)
  const hadFocus = useRef(false)

  // Runs while the old one is still in the page, so it still has the focus it is about to lose.
  const hold = useCallback((element: HTMLElement | null) => {
    shown.current = element
    return () => {
      shown.current = null
      hadFocus.current = document.activeElement === element
    }
  }, [])

  useLayoutEffect(() => {
    if (hadFocus.current && focusIsLost()) {
      if (shown.current === null) {
        focusPageTitle()
      } else {
        shown.current.focus({ preventScroll: true })
      }
    }
    hadFocus.current = false
  }, [control])

  const hintId = SETTINGS_IDS.hint('notifications')
  return (
    <div className="settings-row">
      <RowWords label={NOTIFICATION_WORDS.label} hint={NOTIFICATION_HINTS[permission]} hintId={hintId} />
      {control === 'turn_on' && (
        <button ref={hold} type="button" className="settings-button settings-turn-on" aria-label={NOTIFICATION_WORDS.turnOnName} aria-describedby={hintId} onClick={onTurnOn}>
          {NOTIFICATION_WORDS.turnOn}
        </button>
      )}
      {(control === 'on' || control === 'blocked') && (
        <span ref={hold} className="settings-state" data-state={control} tabIndex={-1}>
          {control === 'on' && <TickIcon />}
          {NOTIFICATION_WORDS[control]}
        </span>
      )}
    </div>
  )
}

/** Light, Dark or Auto (D-155). It has nothing to do with the settings in the database, so it always works. */
function ThemeRow() {
  const { choice, pick } = useThemeChoice()
  return (
    <div className="settings-row settings-theme-row">
      <span id={SETTINGS_IDS.theme} className="settings-words">
        {SETTINGS_PAGE_WORDS.theme}
      </span>
      <div className="settings-theme" role="group" aria-labelledby={SETTINGS_IDS.theme} data-choice={choice}>
        {/* What slides to the chosen part, behind its word. */}
        <span className="settings-theme-chosen" aria-hidden="true" />
        {THEME_PARTS.map((part) => (
          <button key={part.choice} type="button" className="settings-theme-part" aria-pressed={part.choice === choice} onClick={() => pick(part.choice)}>
            {part.label}
          </button>
        ))}
      </div>
    </div>
  )
}

const neverChanges = (): (() => void) => () => undefined

/** The keys and what they do (D-187). */
function KeyList({ shortcutsOn }: { readonly shortcutsOn: boolean }) {
  // Server rendering (the smoke tests) has no keyboard: Ctrl.
  const isApple = useSyncExternalStore(neverChanges, () => isAppleDevice(navigator.platform), () => false)
  return (
    <ul className="settings-keys">
      {keyRows(shortcutsOn, isApple).map(({ key, does, faded }) => (
        <li key={does} data-faded={faded}>
          <kbd>{key}</kbd> {does}
        </li>
      ))}
    </ul>
  )
}

export interface SettingsPageProps {
  /** Why the two switches can't be changed (troubleLine.ts), or null: they are outlines exactly while there is a line. */
  readonly trouble: TroubleLine | null
  /** Only the title for now: the settings haven't been read yet (settingsWait). */
  readonly waits: boolean
}

/**
 * Settings (spec 6.7; handoff 4.8; D-155, D-185, D-187): Alerts, Appearance,
 * Keyboard and Your data. Display only (D-69): the words and what each part
 * shows come from settingsPage.ts, the line from troubleLine.ts, and what a
 * press on a switch does from settingEdits.ts, which belongs to the app, so a
 * save goes on after you have left the page.
 *
 * It works in every tab (D-81), and a change made in another one shows here
 * without a reload.
 */
export function SettingsPage({ trouble, waits }: SettingsPageProps) {
  const log = useSessionLog()
  const { markNotificationsAsked } = useSessionLogActions()
  const edits = useSettingEdits()
  const { saving } = useSyncExternalStore(edits.subscribe, edits.getSnapshot, edits.getSnapshot)
  const { player, notifier } = useAlerts()
  // Follows a change made in the browser's own settings, without a reload (D-113).
  const permission = useNotificationPermission(notifier)

  const header = <PageHeader title={SETTINGS_PAGE_WORDS.title} icon={<SettingsIcon className="quiet-icon" size={26} />} />
  if (waits) {
    return <div className="settings-page">{header}</div>
  }

  const inEffect = settingsInEffect(log)
  const viewOf = (name: SettingName): SwitchView => switchView(name, inEffect, saving, trouble !== null)
  const chime = viewOf('chime')
  const shortcuts = viewOf('keyboardShortcuts')
  const onPress = (name: SettingName): void => void edits.toggle(name)

  function onPlay(): void {
    // Inside the press, so the browser lets the sound start (D-112).
    player.unlock()
    player.play(chimeTones('focus_done'))
  }

  function onTurnOn(): void {
    // Inside the press, so the browser shows its question (D-113).
    markNotificationsAsked()
    void notifier.request()
  }

  return (
    <div className="settings-page">
      {header}
      <TroubleRow line={trouble} wordsId={SETTINGS_IDS.line} />

      <Section id="alerts" heading={SETTINGS_PAGE_WORDS.alerts}>
        <div className="settings-row">
          <RowWords label={SETTING_ROWS.chime.label} hint={SETTING_ROWS.chime.hint} hintId={SETTINGS_IDS.hint('chime')} />
          <button type="button" className="settings-button" aria-label={PLAY_WORDS.name} onClick={onPlay}>
            <PlayChimeIcon />
            {PLAY_WORDS.label}
          </button>
          <SettingSwitch name="chime" view={chime} onPress={onPress} />
        </div>
        <NotificationsRow permission={permission} onTurnOn={onTurnOn} />
      </Section>

      <Section id="appearance" heading={SETTINGS_PAGE_WORDS.appearance}>
        <ThemeRow />
      </Section>

      <Section id="keyboard" heading={SETTINGS_PAGE_WORDS.keyboard}>
        <div className="settings-row">
          <RowWords label={SETTING_ROWS.keyboardShortcuts.label} hint={SETTING_ROWS.keyboardShortcuts.hint} hintId={SETTINGS_IDS.hint('keyboardShortcuts')} />
          <SettingSwitch name="keyboardShortcuts" view={shortcuts} onPress={onPress} />
        </div>
        <KeyList shortcutsOn={shortcuts.checked} />
      </Section>

      <Section id="data" heading={SETTINGS_PAGE_WORDS.yourData}>
        <div className="settings-row">
          <RowWords label={SETTINGS_PAGE_WORDS.savedHere} hint={SETTINGS_PAGE_WORDS.savedHereHint} />
        </div>
      </Section>
    </div>
  )
}
