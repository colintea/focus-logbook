import { Fragment, useRef, useState } from 'react'
import { useAlerts, useNotificationPermission } from '../alerts/useAlerts.ts'
import { CheckIcon, PlayIcon, SettingsIcon } from '../components/icons.tsx'
import { PageHeader } from '../components/PageHeader.tsx'
import { ThemeToggle } from '../components/ThemeToggle.tsx'
import { useStatusRegion } from '../components/useStatusRegion.ts'
import { useSessionLog, useSessionLogActions, useSessionLogSource } from '../storage/useSessionLog.ts'
import { chimeTones } from '../timer/chime.ts'
import { SETTINGS_WORDS } from '../timer/settings.ts'
import {
  type NotificationsRowView,
  runSettingsPageCommand,
  SETTINGS_IDS,
  SETTINGS_PAGE_AT_REST,
  SETTINGS_PAGE_WORDS,
  type SettingRowView,
  type SettingsPage as SettingsPageState,
  type SettingsPageEvent,
  settingsPageContext,
  settingsPageStep,
  settingsPageView,
} from '../timer/settingsPage.ts'
import './SettingsPage.css'

/**
 * One setting's row (D-116): its name and description on the left, its
 * switch on the right. The switch is a real button with role="switch",
 * named by the row's label and described by its description, plus the
 * read-only notice while greyed or the row's failed-save message while it
 * shows (row.describedBy); screen readers read out its state, so a change
 * needs no announcement of its own. While settings can't be read, it is
 * greyed out but stays focusable, with the reason as its tooltip, and a
 * press does nothing (D-114).
 */
export function SettingRow({ row, dispatch }: { readonly row: SettingRowView; readonly dispatch: (event: SettingsPageEvent) => void }) {
  return (
    <li className="settings-row">
      <div className="settings-text">
        <span id={row.labelId} className="settings-label">
          {row.label}
        </span>
        <p id={row.descriptionId} className="settings-description">
          {row.description}
        </p>
        {/* Under the description, its own control (D-116): the ▶ is an icon, so the name is the words. */}
        {row.play !== null && (
          <button type="button" className="settings-play" onClick={() => dispatch({ type: 'play_chime' })}>
            <PlayIcon />
            {row.play}
          </button>
        )}
        {/* Read out from the page's status region when it appears, again if it repeats (D-109), and part of the switch's description while it shows (D-116). */}
        {row.problem !== null && (
          <p id={row.problemId ?? undefined} className="settings-message" aria-hidden="true">
            {row.problem}
          </p>
        )}
      </div>
      <button
        type="button"
        role="switch"
        className="settings-switch has-tooltip"
        aria-checked={row.checked}
        aria-labelledby={row.labelId}
        aria-describedby={row.describedBy}
        aria-disabled={row.greyed ? true : undefined}
        data-greyed={row.greyed}
        onClick={() => dispatch({ type: 'toggle', name: row.name })}
      >
        <span className="settings-track" aria-hidden="true">
          <span className="settings-knob" />
        </span>
        {row.tooltip !== null && (
          <span className="tooltip tooltip-end" aria-hidden="true">
            {row.tooltip}
          </span>
        )}
      </button>
    </li>
  )
}

/**
 * The Desktop notifications row (D-113): no switch, since the browser holds
 * the permission. On the right, Turn on while the browser hasn't been asked
 * (or the prompt was dismissed), else the state in words ("On" with a check,
 * "Blocked"), or nothing where notifications aren't available. The
 * description says what each state means.
 */
export function NotificationsRow({
  row,
  dispatch,
}: {
  readonly row: NotificationsRowView
  readonly dispatch: (event: SettingsPageEvent) => void
}) {
  return (
    <li className="settings-row">
      <div className="settings-text">
        <span id={row.labelId} className="settings-label">
          {row.label}
        </span>
        <p id={row.descriptionId} className="settings-description">
          {row.description}
        </p>
      </div>
      {row.turnOn !== null && (
        <button
          type="button"
          className="settings-turn-on"
          aria-label={row.turnOn.name}
          aria-describedby={row.descriptionId}
          onClick={() => dispatch({ type: 'turn_on_notifications' })}
        >
          {row.turnOn.label}
        </button>
      )}
      {row.status !== null && (
        <span className="settings-status" data-on={row.status.on}>
          {row.status.on && <CheckIcon />}
          {row.status.text}
        </span>
      )}
    </li>
  )
}

/**
 * Appearance, between Alerts and Keyboard: the theme, with the button that was
 * at the bottom of the sidebar, until the Light, Dark, Auto control takes its
 * place (slice R9). The choice is saved in this browser's own storage, not
 * with the settings, so it works while those can't be read.
 */
function AppearanceSection() {
  return (
    <section className="settings-section" aria-labelledby="settings-appearance-heading">
      <h2 id="settings-appearance-heading" className="settings-heading">
        {SETTINGS_PAGE_WORDS.appearance}
      </h2>
      <ul className="settings-list">
        <li className="settings-row">
          <div className="settings-text">
            <span className="settings-label">{SETTINGS_PAGE_WORDS.theme}</span>
          </div>
          <ThemeToggle />
        </li>
      </ul>
    </section>
  )
}

/**
 * The Settings page (spec 6.7; D-114, D-116). Display only (D-69): what it
 * shows, what each press does and what is read out come from settingsPage.ts;
 * this component renders the view and runs each save through the session
 * log. Focus stays on the switch that was pressed.
 *
 * It works in every tab (D-81). The settings come from the session log,
 * which reads them again when any tab says they changed, so a change made in
 * another tab shows here without a reload.
 */
export function SettingsPage() {
  const log = useSessionLog()
  const { getSnapshot: logSnapshot } = useSessionLogSource()
  const { changeSetting, markNotificationsAsked } = useSessionLogActions()
  const { player, notifier } = useAlerts()
  // Follows a change made in the browser's site settings, without a reload (D-113).
  const notifications = useNotificationPermission(notifier)

  const [storedPage, setStoredPage] = useState<SettingsPageState>(SETTINGS_PAGE_AT_REST)
  // The latest page, for a result that comes before React re-renders.
  const latestPage = useRef<SettingsPageState>(SETTINGS_PAGE_AT_REST)
  const view = settingsPageView(storedPage, settingsPageContext(log, notifications))
  // A save that fails again is read out again (D-109).
  const spoken = useStatusRegion(view.spoken.text, view.spoken.count)

  function dispatch(event: SettingsPageEvent): void {
    const result = settingsPageStep(latestPage.current, event, settingsPageContext(logSnapshot(), notifier.permission()))
    if (result.page !== latestPage.current) {
      latestPage.current = result.page
      setStoredPage(result.page)
    }
    if (result.command !== null) {
      // Inside the press, so the browser lets the sound start and the permission prompt show (D-112, D-113).
      runSettingsPageCommand(
        {
          changeSetting,
          playChime: () => {
            player.unlock()
            player.play(chimeTones('focus_done'))
          },
          askNotifications: () => {
            markNotificationsAsked()
            void notifier.request()
          },
        },
        result.command,
        dispatch,
      )
    }
  }

  return (
    <div className="settings-page">
      <PageHeader title={SETTINGS_PAGE_WORDS.title} icon={<SettingsIcon className="quiet-icon" size={26} />} />

      {!view.loading && (
        <div className="settings-body">
          {/* Read out from the status region below when it appears, and part of each greyed switch's description (D-116). */}
          {view.readOnly && (
            <p id={SETTINGS_IDS.unreadable} className="settings-unreadable" aria-hidden="true">
              {SETTINGS_WORDS.unreadable}
            </p>
          )}
          {view.sections.map((section) => (
            <Fragment key={section.id}>
              {section.id === 'keyboard' && <AppearanceSection />}
              <section className="settings-section" aria-labelledby={`settings-${section.id}-heading`}>
                <h2 id={`settings-${section.id}-heading`} className="settings-heading">
                  {section.heading}
                </h2>
                <ul className="settings-list">
                  {section.rows.map((row) =>
                    // Keyed by row, so each control keeps its element, and keyboard focus, when it changes.
                    row.kind === 'switch' ? (
                      <SettingRow key={row.name} row={row} dispatch={dispatch} />
                    ) : (
                      <NotificationsRow key={row.name} row={row} dispatch={dispatch} />
                    ),
                  )}
                </ul>
              </section>
            </Fragment>
          ))}
        </div>
      )}

      {/* Always in the page, so each message is read out when it appears. */}
      <p className="visually-hidden" role="status">
        {spoken}
      </p>
      <p className="visually-hidden" role="status">
        {view.readOnly ? SETTINGS_WORDS.unreadable : ''}
      </p>
    </div>
  )
}
