import { type RefObject, useLayoutEffect, useRef } from 'react'
import { Link } from 'react-router'
import { FocusCornersIcon, PopOutIcon, SidebarIcon } from '../components/icons.tsx'
import type { PopOutControls } from '../popout/usePopOut.ts'
import { popOutButtonLabel } from '../timer/popOut.ts'
import { iconWords, type SwitchedBy } from './distractionFree.ts'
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

/** The icon that goes into distraction-free and out of it (D-188). */
export interface DistractionFreeIcon {
  readonly on: boolean
  /** The key is in its tooltip only while it works. */
  readonly shortcutsOn: boolean
  readonly button: RefObject<HTMLButtonElement | null>
  readonly onPressStart: () => void
  readonly onSwitch: (by: SwitchedBy) => void
}

/**
 * At the right of every page, in distraction-free too, where it is the same
 * button with another picture and name: so it keeps focus when a key pressed
 * it. Its name says what it does next, so it isn't a button that is "pressed".
 */
function DistractionFreeButton({ icon: { on, shortcutsOn, button, onPressStart, onSwitch } }: { readonly icon: DistractionFreeIcon }) {
  const { name, tooltip } = iconWords(on, shortcutsOn)
  return (
    <button
      ref={button}
      type="button"
      className="top-button has-tooltip"
      aria-label={name}
      data-fades=""
      onPointerDown={onPressStart}
      // A key's click counts no presses.
      onClick={({ detail }) => onSwitch(detail === 0 ? 'icon_key' : 'pointer')}
    >
      {on ? <SidebarIcon /> : <FocusCornersIcon />}
      <span className="tooltip tooltip-end tooltip-below" aria-hidden="true">
        {tooltip}
      </span>
    </button>
  )
}

/**
 * The running clock beside the sidebar's button. It goes when the session or
 * break is over, by S or by itself, and focus may be on it then.
 */
function TopClock({ clock, onGone }: { readonly clock: RunningClock; readonly onGone: (hadFocus: boolean) => void }) {
  const link = useRef<HTMLAnchorElement>(null)
  useLayoutEffect(() => {
    const element = link.current
    // Asked as it goes: a moment later nothing has focus, whatever had it.
    return () => onGone(document.activeElement === element)
  }, [onGone])
  return (
    <Link ref={link} to={PATHS.today} className="top-clock tabular-nums" data-tone={clock.tone} aria-label={`${clock.time}, ${PAGE_WORDS.goToToday}`}>
      {clock.time}
    </Link>
  )
}

export interface TopBarProps {
  /** The sidebar is open as a panel. */
  readonly panelOpen: boolean
  readonly onOpenSidebar: () => void
  /** The clock to show beside the button, or null: nothing under way here, or you're on Today. */
  readonly clock: RunningClock | null
  /** The clock has gone, with focus on it or not. The same function each time. */
  readonly onClockGone: (hadFocus: boolean) => void
  readonly popOut: PopOutControls | null
  /** Null in a tab without the timer. */
  readonly distractionFree: DistractionFreeIcon | null
  /** The buttons at the left, and the one that opens the sidebar. */
  readonly menu: RefObject<HTMLDivElement | null>
  readonly sidebarButton: RefObject<HTMLButtonElement | null>
}

/**
 * The buttons at the top of every page (handoff 4.1, 4.14). At the left, only
 * in a narrow window (Shell.css): the one that opens the sidebar, and beside
 * it the running clock, which goes to Today. At the right: Pop out, and
 * Distraction-free, which is alone there once it is on (P2).
 */
export function TopBar({ panelOpen, onOpenSidebar, clock, onClockGone, popOut, distractionFree, menu, sidebarButton }: TopBarProps) {
  const alone = distractionFree?.on === true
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
        {clock !== null && <TopClock clock={clock} onGone={onClockGone} />}
      </div>
      {popOut?.buttonShown === true && !alone && <PopOutButton popOut={popOut} />}
      {distractionFree !== null && <DistractionFreeButton icon={distractionFree} />}
    </div>
  )
}
