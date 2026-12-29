/**
 * The pop-out (spec 6.5; D-117 to D-120, D-157): its words, the size it opens
 * at, when it may be open and when the button that opens it shows, and its
 * dots.
 *
 * Pure functions, so these rules are tested here and the pop-out stays thin
 * (D-69). What its card shows and what a press there does are the Today
 * page's own rules (TimerPage.tsx, timerScreen.ts, shortcuts.ts): the main
 * tab draws it into the Picture-in-Picture window, from the same timer store,
 * so it is only another view of the one timer (D-120). Its size once
 * something is open is in popOutSize.ts.
 */

import { APP_NAME } from '../appName.ts'
import type { TimerView } from './timer.ts'

/** The pop-out's words (D-117, D-119). */
export const POP_OUT_WORDS = {
  /** The button at the top right of every page while the pop-out is closed: its name and tooltip. */
  open: 'Pop out',
  /** The same button while the pop-out is open. */
  close: 'Close the pop-out',
  /** The pop-out window's title, which the browser may show in its frame. */
  windowTitle: APP_NAME,
  /** Its card's accessible name. */
  cardLabel: 'Timer',
  /** After an early stop, with Undo, where the dots were (D-149). */
  notSaved: 'Not saved',
  /** Skip break, where there is little room: here, and in a narrow window (TimerPage.tsx, D-191). Its spoken name stays "Skip break". */
  skip: 'Skip',
} as const

/** The size the pop-out opens at (D-157): its card's two rows, with nothing open. */
export const POP_OUT_SIZE = { width: 380, height: 110 } as const

/**
 * What the pop-out asks for when it opens (D-122, D-157): POP_OUT_SIZE, and
 * that size every time. Chrome and Edge otherwise reopen the window at the
 * size and place it had when it last closed, so one closed with its notes open
 * would come back that tall with nothing open.
 * `preferInitialWindowPlacement` (Chrome and Edge 130+) opens it at the
 * size asked for, in the browser's default place; other browsers ignore it.
 */
export const POP_OUT_WINDOW_OPTIONS = { ...POP_OUT_SIZE, preferInitialWindowPlacement: true } as const

// --- The button at the top right (D-119) -------------------------------------

/** What decides whether the pop-out can be open in this tab. */
export interface PopOutTab {
  /** This tab runs the timer (D-81): it is loaded here. */
  readonly runsTimer: boolean
  /** This tab is out of date (D-95): it stepped aside for a newer version, or its database is newer than it can open. */
  readonly outOfDate: boolean
}

/** What the browser offers. */
export interface PopOutSupport {
  /** The Document Picture-in-Picture API is there (window.documentPictureInPicture). */
  readonly apiPresent: boolean
  /** The page is a secure context (HTTPS, or localhost during development). */
  readonly secureContext: boolean
}

/**
 * May the pop-out be open in this tab (D-120)? Only while it runs the
 * timer and isn't out of date: when another tab takes the timer (Use here)
 * or this one goes out of date, an open pop-out closes.
 */
export function popOutAllowed(tab: PopOutTab): boolean {
  return tab.runsTimer && !tab.outOfDate
}

/**
 * Do the pages show the pop-out button (D-119)? Only where the
 * window can open (the API, in a secure context: not Safari or phones), in
 * the tab running the timer, and not in an out-of-date tab.
 */
export function popOutButtonShown(tab: PopOutTab, support: PopOutSupport): boolean {
  return support.apiPresent && support.secureContext && popOutAllowed(tab)
}

/** The button's name and tooltip: "Pop out", or "Close the pop-out" while it is open (D-119, handoff 4.12). */
export function popOutButtonLabel(open: boolean): string {
  return open ? POP_OUT_WORDS.close : POP_OUT_WORDS.open
}

// --- The card's dots (D-157) ---------------------------------------------------

/** With more sessions than this before the long break, the dots are smaller, and go first in a narrow window. */
const MANY_DOTS = 5

export interface PopOutDots {
  /** In px. */
  readonly size: 10 | 14
  /** They go under 340 px wide (PopOut.css). Fewer stay until 300. */
  readonly many: boolean
}

export function popOutDots({ longBreakAfter }: Pick<TimerView, 'longBreakAfter'>): PopOutDots {
  const many = longBreakAfter > MANY_DOTS
  return { size: many ? 10 : 14, many }
}
