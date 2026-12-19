import { useRef, useState } from 'react'
import { useStatusRegion } from '../components/useStatusRegion.ts'
import { useSessionLog, useSessionLogActions, useSessionLogSource } from '../storage/useSessionLog.ts'
import { SETTINGS_WORDS } from '../timer/settings.ts'
import {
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
import { usePageTitle } from './usePageTitle.ts'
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
  usePageTitle(SETTINGS_PAGE_WORDS.title)
  const log = useSessionLog()
  const { getSnapshot: logSnapshot } = useSessionLogSource()
  const { changeSetting } = useSessionLogActions()

  const [storedPage, setStoredPage] = useState<SettingsPageState>(SETTINGS_PAGE_AT_REST)
  // The latest page, for a result that comes before React re-renders.
  const latestPage = useRef<SettingsPageState>(SETTINGS_PAGE_AT_REST)
  const view = settingsPageView(storedPage, settingsPageContext(log))
  // A save that fails again is read out again (D-109).
  const spoken = useStatusRegion(view.spoken.text, view.spoken.count)

  function dispatch(event: SettingsPageEvent): void {
    const result = settingsPageStep(latestPage.current, event, settingsPageContext(logSnapshot()))
    if (result.page !== latestPage.current) {
      latestPage.current = result.page
      setStoredPage(result.page)
    }
    if (result.command !== null) {
      runSettingsPageCommand({ changeSetting }, result.command, dispatch)
    }
  }

  return (
    <div className="settings-page">
      <h1 className="page-title">{SETTINGS_PAGE_WORDS.title}</h1>

      {!view.loading && (
        <div className="settings-body">
          {/* Read out from the status region below when it appears, and part of each greyed switch's description (D-116). */}
          {view.readOnly && (
            <p id={SETTINGS_IDS.unreadable} className="settings-unreadable" aria-hidden="true">
              {SETTINGS_WORDS.unreadable}
            </p>
          )}
          {view.sections.map((section) => (
            <section key={section.id} className="settings-section" aria-labelledby={`settings-${section.id}-heading`}>
              <h2 id={`settings-${section.id}-heading`} className="settings-heading">
                {section.heading}
              </h2>
              <ul className="settings-list">
                {section.rows.map((row) => (
                  // Keyed by setting, so the switch keeps its element, and keyboard focus, when it changes.
                  <SettingRow key={row.name} row={row} dispatch={dispatch} />
                ))}
              </ul>
            </section>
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
