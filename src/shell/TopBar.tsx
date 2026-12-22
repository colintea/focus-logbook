import type { RefObject } from 'react'
import { Link } from 'react-router'
import { PopOutIcon, SidebarIcon } from '../components/icons.tsx'
import type { PopOutControls } from '../popout/usePopOut.ts'
import { popOutButtonLabel } from '../timer/popOut.ts'
import { PAGE_WORDS, PATHS } from './pages.ts'
import { SIDEBAR_ID } from './Sidebar.tsx'
import { type RunningClock, SHELL_WORDS } from './sidebarView.ts'

/**
 * The pop-out button at the top right of every page (D-119, handoff 4.12):
 * "Pop out", or "Close the pop-out" while it is open, as its name and tooltip.
 * It isn't one of the timer's controls (D-77), so pressing it leaves focus
 * where it was.
 */
function PopOutButton({ popOut }: { readonly popOut: PopOutControls }) {
  const label = popOutButtonLabel(popOut.open)
  return (
    <button type="button" className="top-button has-tooltip" aria-label={label} data-open={popOut.open} onClick={popOut.toggle}>
      <PopOutIcon />
      <span className="tooltip tooltip-end tooltip-below" aria-hidden="true">
        {label}
      </span>
    </button>
  )
}

export interface TopBarProps {
  /** The sidebar is open as a panel. */
  readonly panelOpen: boolean
  readonly onOpenSidebar: () => void
  /** The clock to show beside the button, or null: nothing under way here, or you're on Today. */
  readonly clock: RunningClock | null
  readonly popOut: PopOutControls | null
  /** The buttons at the left, and the one that opens the sidebar. */
  readonly menu: RefObject<HTMLDivElement | null>
  readonly sidebarButton: RefObject<HTMLButtonElement | null>
}

/**
 * The buttons at the top of every page (handoff 4.1, 4.14). At the left, only
 * in a narrow window (Shell.css): the one that opens the sidebar, and beside
 * it the running clock, which goes to Today. At the right: Pop out.
 */
export function TopBar({ panelOpen, onOpenSidebar, clock, popOut, menu, sidebarButton }: TopBarProps) {
  return (
    <div className="top-bar">
      <div ref={menu} className="top-menu">
        <button
          ref={sidebarButton}
          type="button"
          className="top-button has-tooltip"
          aria-label={SHELL_WORDS.openSidebar}
          aria-expanded={panelOpen}
          aria-controls={SIDEBAR_ID}
          onClick={onOpenSidebar}
        >
          <SidebarIcon />
          <span className="tooltip tooltip-below" aria-hidden="true">
            {SHELL_WORDS.sidebar}
          </span>
        </button>
        {clock !== null && (
          <Link
            to={PATHS.today}
            className="top-clock tabular-nums has-tooltip"
            data-tone={clock.tone}
            aria-label={`${clock.time}, ${PAGE_WORDS.goToToday}`}
          >
            {clock.time}
            <span className="tooltip tooltip-below" aria-hidden="true">
              {PAGE_WORDS.goToToday}
            </span>
          </Link>
        )}
      </div>
      {popOut?.buttonShown === true && <PopOutButton popOut={popOut} />}
    </div>
  )
}
