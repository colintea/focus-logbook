/**
 * The pop-out mini timer (spec 6.5; D-117, D-119, D-120): what its bar shows,
 * when the button that opens it shows, what a key press in it does, and where
 * keyboard focus goes in it after each step.
 *
 * Pure functions over the timer's view and the pop-out's own screen state, so
 * these rules are tested here and the pop-out stays thin (D-69), like the
 * Timer page and timerScreen.ts. The pop-out is drawn by the main tab's page
 * into the Picture-in-Picture window, from the same timer store: it is only
 * another view of the one timer (D-120). Its discard question uses
 * timerScreen.ts's screen state, one per window: each window asks for
 * itself, and a timer step closes the question in both (currentScreen).
 */

import { formatClock, modeName, type TimerAction, timerControls } from './display.ts'
import { type KeyPress, type KeyTarget, shortcutFor, type ShortcutResult } from './shortcuts.ts'
import { currentScreen, type FocusTarget, focusOnTimerChange, type ScreenEvent, type ScreenState, type ScreenStep, screenStep, type ScreenTimer } from './timerScreen.ts'
import type { TimerView } from './timer.ts'

/** The pop-out's words (D-117, D-119). */
export const POP_OUT_WORDS = {
  /** The Timer page's button while the pop-out is closed: its name and tooltip. */
  open: 'Pop out timer',
  /** The same button while the pop-out is open. */
  close: 'Close pop-out',
  /** After the mode while paused: "Focus · paused". */
  paused: 'paused',
  /** The pop-out window's title, which the browser may show in its frame. */
  windowTitle: 'Logbook',
  /** The bar's accessible name. */
  barLabel: 'Timer',
} as const

/**
 * The size asked for when the pop-out opens (D-117): one line, about 320 px
 * wide, as tall as the bar (a 44 px ring with 8 px above and below). The
 * browser may give a bigger window; the bar stays at the top.
 */
export const POP_OUT_SIZE = { width: 320, height: 60 } as const

/** Which icon a pop-out button shows. Icons are hidden from screen readers: the button's name says what it does. */
export type PopOutIcon = 'play' | 'pause' | 'stop' | 'skip'

/** A pop-out button: what it does, its name and its icon. */
export interface PopOutButton {
  readonly action: TimerAction
  readonly label: string
  readonly icon: PopOutIcon
}

const ICONS: { readonly [A in TimerAction]: PopOutIcon } = {
  start: 'play',
  resume: 'play',
  pause: 'pause',
  stop: 'stop',
  skip: 'skip',
}

/** What the pop-out shows (D-117). */
export interface PopOutView {
  /** The discard question replaces the bar (D-74). */
  readonly asking: boolean
  /** The mode's colors: the accent for focus, the break green for breaks (D-33, D-70). */
  readonly tone: 'focus' | 'break'
  /** How far the ring has filled, 0 to 1: running time only, the same share as the main progress bar (D-32). */
  readonly ring: number
  /** The remaining time, as the main timer shows it ("24:13"). */
  readonly time: string
  /** The mode in words, with "· paused" while paused: "Focus", "Short break · paused" (D-117). */
  readonly mode: string
  /**
   * The same words in the runs the bar keeps whole, each with the "·" that
   * follows it ("Short break ·", "paused"), so in the narrow bar the label
   * wraps only after a "·", as the Up next line does (D-108).
   */
  readonly modeRuns: readonly string[]
  /** The round Start/Pause button in the ring: Start focus, Start break, Pause or Resume. */
  readonly primary: PopOutButton
  /**
   * The small icon button: Stop once a focus session has started, Skip break
   * during a break; null for a focus session not yet started, where a Stop
   * would do nothing (no button that does nothing is shown).
   */
  readonly secondary: PopOutButton | null
}

/** The share of the run done, kept between 0 and 1 for the ring. */
function ringShare(progress: number): number {
  if (!Number.isFinite(progress)) {
    return 0
  }
  return Math.min(1, Math.max(0, progress))
}

/**
 * What the pop-out shows with the timer as it is now and the pop-out's own
 * screen state (its discard question, D-74). The ring is the main progress
 * bar's share, which counts running time only, so it stands still while
 * paused (D-32).
 */
export function popOutView(
  view: Pick<TimerView, 'mode' | 'status' | 'elapsedSeconds' | 'plannedMinutes' | 'remainingSeconds' | 'progress'>,
  screen: ScreenState,
): PopOutView {
  const { primary, secondary } = timerControls(view)
  const name = modeName(view.mode)
  const paused = view.status === 'paused'
  return {
    asking: currentScreen(screen, view).askingStop,
    tone: view.mode === 'focus' ? 'focus' : 'break',
    ring: ringShare(view.progress),
    time: formatClock(view.remainingSeconds),
    mode: paused ? `${name} · ${POP_OUT_WORDS.paused}` : name,
    modeRuns: paused ? [`${name} ·`, POP_OUT_WORDS.paused] : [name],
    primary: { action: primary.action, label: primary.label, icon: ICONS[primary.action] },
    secondary: secondary.enabled ? { action: secondary.action, label: secondary.label, icon: ICONS[secondary.action] } : null,
  }
}

// --- The button on the Timer page (D-119) -----------------------------------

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
 * Does the Timer page show the pop-out button (D-119)? Only where the
 * window can open (the API, in a secure context: not Safari or phones), in
 * the tab running the timer, and not in an out-of-date tab.
 */
export function popOutButtonShown(tab: PopOutTab, support: PopOutSupport): boolean {
  return support.apiPresent && support.secureContext && popOutAllowed(tab)
}

/** The button's name and tooltip: "Pop out timer", or "Close pop-out" while it is open (D-119). */
export function popOutButtonLabel(open: boolean): string {
  return open ? POP_OUT_WORDS.close : POP_OUT_WORDS.open
}

// --- Keys in the pop-out (D-120) ---------------------------------------------

export interface PopOutKeyContext {
  /** What has focus in the pop-out (shortcuts.ts's keyTargetOf). */
  readonly target: KeyTarget
  /** The pop-out's discard question is open (D-74). */
  readonly promptOpen: boolean
  /** The Keyboard shortcuts setting (D-115): it applies to the pop-out too. */
  readonly shortcutsOn: boolean
  readonly view: Pick<TimerView, 'mode' | 'status'>
}

/**
 * What a key press in the pop-out does (D-120): Space starts or pauses and S
 * stops or skips the break, with the main tab's guards (shortcutFor, D-75:
 * not in a field, not with Ctrl, Cmd or Alt, not on auto-repeat, Space on a
 * focused button left to the button) and off with the Keyboard shortcuts
 * setting (D-115). E and T do nothing there: the time and the tag are changed
 * in the main tab. Esc in the discard question keeps going (D-74).
 */
export function popOutShortcutFor(press: KeyPress, context: PopOutKeyContext): ShortcutResult {
  const result = shortcutFor(press, {
    target: context.target,
    editOpen: false,
    presetEditorOpen: false,
    tagPickerOpen: false,
    promptOpen: context.promptOpen,
    shortcutsOn: context.shortcutsOn,
    view: context.view,
  })
  const event = result.event
  if (event !== null && event.type !== 'act' && event.type !== 'keep_going') {
    // E (open_edit) and T (open_tag_picker): nothing here, and the key is left to the browser.
    return { event: null, preventDefault: false }
  }
  return result
}

// --- Focus in the pop-out (D-120, as D-77) -----------------------------------

/**
 * The next pop-out screen state after a press in the pop-out (its buttons,
 * its keys, its discard question), the timer command to run and where focus
 * goes. The same rules as the main tab (timerScreen.ts), except that every
 * step moves focus to the pop-out's Start/Pause (D-120): Start, Pause and
 * Resume too, since in the pop-out they are often pressed with Space from
 * elsewhere in the window. Stop under 15 minutes asks first, with Keep going
 * focused; Keep going returns focus to Stop.
 */
export function popOutStep(previous: ScreenState, event: Extract<ScreenEvent, { type: 'act' | 'keep_going' | 'discard' }>, view: ScreenTimer): ScreenStep {
  const result = screenStep(previous, event, view)
  if (result.command !== null && result.focus === null) {
    return { ...result, focus: 'primary' }
  }
  return result
}

/**
 * Where focus goes in the pop-out when the timer changes without a press in
 * it (a run reaching zero, or a step taken in the main tab): to Start/Pause
 * when a run ends or the mode changes, since the button that had focus may
 * be gone (Skip break after the break is skipped); to Stop when the discard
 * question closes because focused time reached 15:00 (D-74).
 */
export function popOutFocusOnTimerChange(screen: ScreenState, before: ScreenTimer, after: ScreenTimer): FocusTarget | null {
  const target = focusOnTimerChange(screen, before, after)
  if (target === null && before.mode !== after.mode) {
    return 'primary'
  }
  return target
}

/**
 * Whether focus actually moves to `target` in the pop-out (D-120): only if
 * focus was in the pop-out, so a step taken in the main tab never pulls
 * focus into the pop-out. Keep going takes focus when the question opens,
 * which only a press in the pop-out does.
 */
export function popOutFocusToMove(target: FocusTarget | null, focusInPopOut: boolean): FocusTarget | null {
  if (target === 'keep_going') {
    return target
  }
  return focusInPopOut ? target : null
}
