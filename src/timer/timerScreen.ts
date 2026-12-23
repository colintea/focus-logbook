/**
 * What a press on the timer's buttons does, and where keyboard focus goes
 * after each step (spec 6.2, 6.8; D-77). The presets and "Just this once"
 * have their own rules (presetPanel.ts).
 *
 * On the Today page Stop works at once, and a session under 15 minutes can
 * come back with Undo (D-149). The old pop-out still asks "Discard this
 * session?" first (D-74) until its own redesign (slice R11), so these rules
 * serve both: `asks` says which.
 *
 * A pure reducer, so these rules are tested here and the screen stays thin
 * (D-69): each user event gives the next screen state, the timer command to
 * run, if any, and where keyboard focus goes. The screen renders the state,
 * runs the command on the timer store and moves focus.
 */

import { type TimerAction, timerControls } from './display.ts'
import { MIN_COUNTED_SECONDS } from './session.ts'
import type { TimerView } from './timer.ts'
import type { TimerStore } from './timerStore.ts'

/** The words of the pop-out's discard prompt (D-74). */
export const DISCARD_PROMPT = {
  question: 'Discard this session?',
  keepGoing: 'Keep going',
  discard: 'Discard',
} as const

export interface ScreenState {
  /** Stop is asking "Discard this session?" (D-74). Only in the pop-out: never on the Today page (D-149). */
  readonly askingStop: boolean
}

/** Nothing open: the timer alone. */
export const SCREEN_AT_REST: ScreenState = Object.freeze({ askingStop: false })

export type ScreenEvent =
  /** A timer button or its shortcut: the main button or Space, Stop or Skip break or S. */
  | { readonly type: 'act'; readonly action: TimerAction }
  /** Keep going, or Esc, while Stop is asking. */
  | { readonly type: 'keep_going' }
  | { readonly type: 'discard' }

export type ScreenCommand =
  | { readonly type: 'act'; readonly action: TimerAction }
  /** Stop on the Today page while it throws the session away: the message offers Undo (D-149). */
  | { readonly type: 'stop_with_undo' }

/**
 * Where keyboard focus goes (D-77): Keep going when the prompt opens, Stop
 * after Keep going, and the Start/Pause button when the timer moves to a new
 * step.
 */
export type FocusTarget = 'keep_going' | 'stop' | 'primary'

export interface ScreenStep {
  readonly screen: ScreenState
  readonly command: ScreenCommand | null
  readonly focus: FocusTarget | null
}

/** What the screen needs from the timer. */
export type ScreenTimer = Pick<TimerView, 'mode' | 'status' | 'elapsedSeconds'>

/**
 * Would Stop discard the session right now? Only for a focus session that has
 * started with under 15:00 focused (D-07): at 14:59 yes, at 15:00 no.
 */
export function stopWouldDiscard(view: Pick<TimerView, 'mode' | 'status' | 'elapsedSeconds'>): boolean {
  return view.mode === 'focus' && view.status !== 'idle' && view.elapsedSeconds < MIN_COUNTED_SECONDS
}

/**
 * The screen state as it stands with the timer now: the prompt shows only
 * while Stop would still discard, so it closes by itself when focused time
 * reaches 15:00 (D-74).
 */
export function currentScreen(screen: ScreenState, view: ScreenTimer): ScreenState {
  return screen.askingStop && !stopWouldDiscard(view) ? SCREEN_AT_REST : screen
}

/** How a screen that isn't the Today page differs. */
export interface ScreenOptions {
  /** Stop under 15 minutes asks before it discards the session (D-74): the old pop-out, until slice R11. */
  readonly asks?: boolean
}

/** Is `action` one the timer buttons offer right now? A press meant for a state that has passed does nothing. */
function isOffered(action: TimerAction, view: ScreenTimer): boolean {
  const { primary, secondary } = timerControls(view)
  return action === primary.action || (secondary.enabled && action === secondary.action)
}

function step(screen: ScreenState, command: ScreenCommand | null = null, focus: FocusTarget | null = null): ScreenStep {
  return { screen, command, focus }
}

function onAct(screen: ScreenState, action: TimerAction, view: ScreenTimer, asks: boolean): ScreenStep {
  // While the prompt is open the timer is left exactly as it is (D-74), and a
  // press meant for a state that has passed does nothing.
  if (screen.askingStop || !isOffered(action, view)) {
    return step(screen)
  }
  if (action === 'stop' && stopWouldDiscard(view)) {
    return asks ? step({ askingStop: true }, null, 'keep_going') : step(screen, { type: 'stop_with_undo' }, 'primary')
  }
  // Stop and Skip break move the timer to a new step: focus to Start/Pause
  // (D-77). Skip break never asks: breaks aren't stored. Start, Pause and
  // Resume keep the same button, so focus stays where it is.
  const newStep = action === 'stop' || action === 'skip'
  return step(screen, { type: 'act', action }, newStep ? 'primary' : null)
}

/** Runs a step's timer command, if any, on the store. */
export function runScreenCommand(store: Pick<TimerStore, 'act' | 'stopWithUndo'>, command: ScreenCommand | null): void {
  if (command?.type === 'act') {
    store.act(command.action)
  } else if (command?.type === 'stop_with_undo') {
    store.stopWithUndo()
  }
}

/** The next screen state after a user event, the timer command to run and where focus goes. */
export function screenStep(previous: ScreenState, event: ScreenEvent, view: ScreenTimer, { asks = false }: ScreenOptions = {}): ScreenStep {
  const screen = currentScreen(previous, view)
  switch (event.type) {
    case 'act':
      return onAct(screen, event.action, view, asks)
    case 'keep_going':
      return screen.askingStop ? step(SCREEN_AT_REST, null, 'stop') : step(screen)
    case 'discard':
      return screen.askingStop ? step(SCREEN_AT_REST, { type: 'act', action: 'stop' }, 'primary') : step(screen)
  }
}

/**
 * Where focus goes when the timer changes by itself, with no user event
 * (D-74, D-77): to Start/Pause when a run ends (a timer reaching zero, or a
 * pause running out at 60 minutes, D-65), and to Stop when the discard prompt
 * closes because focused time reached 15:00.
 */
export function focusOnTimerChange(screen: ScreenState, before: ScreenTimer, after: ScreenTimer): FocusTarget | null {
  if (before.status !== 'idle' && after.status === 'idle') {
    return 'primary'
  }
  if (screen.askingStop && !currentScreen(screen, after).askingStop) {
    return 'stop'
  }
  return null
}

/** The part of the focused element that the focus rule reads. An Element fits. */
export interface FocusedControl {
  readonly closest: (selectors: string) => unknown
}

/**
 * Is keyboard focus on the timer's own controls (D-77, D-101, D-177)? The
 * clock and "Just this once" under it, the timer buttons, the preset's name
 * and the panel it opens, the tag pill and the tag picker carry
 * data-timer-control, so whatever is inside them counts. Anything else, such
 * as the task name's field, a sidebar link or the page itself, doesn't: a step
 * never takes focus from a field you're typing in (spec 6.8).
 */
export function isFocusOnTimer(focused: FocusedControl | null): boolean {
  return focused?.closest('[data-timer-control]') != null
}

/**
 * Whether focus actually moves to `target` (D-77). The pop-out's prompt takes
 * focus when it opens. Every other move happens only
 * when focus is on the timer's own controls (isFocusOnTimer); focus elsewhere
 * on the page, such as a sidebar link, is left alone.
 */
export function focusToMove(target: FocusTarget | null, focusOnTimer: boolean): FocusTarget | null {
  if (target === 'keep_going') {
    return target
  }
  return focusOnTimer ? target : null
}
