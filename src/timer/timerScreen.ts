/**
 * What a press on the timer's buttons does, and where keyboard focus goes
 * after each step (spec 6.2, 6.8; D-77), in the main window and in the pop-out
 * (D-189). The presets and "Just this once" have their own rules
 * (presetPanel.ts).
 *
 * Stop works at once, and a session under 15 minutes can come back with Undo
 * (D-149).
 *
 * Pure functions, so these rules are tested here and the screen stays thin
 * (D-69): each press gives the timer command to run, if any, and where
 * keyboard focus goes. The screen runs the command on the timer store and
 * moves focus.
 */

import { type TimerAction, timerControls } from './display.ts'
import { MIN_COUNTED_SECONDS } from './session.ts'
import type { TimerView } from './timer.ts'
import type { TimerStore } from './timerStore.ts'

/** A timer button or its shortcut: the main button or Space, Stop or Skip break or S. */
export interface ScreenEvent {
  readonly type: 'act'
  readonly action: TimerAction
}

export type ScreenCommand =
  | { readonly type: 'act'; readonly action: TimerAction }
  /** Stop while it throws the session away: the message offers Undo (D-149). */
  | { readonly type: 'stop_with_undo' }

/** Where keyboard focus goes (D-77): the Start/Pause button, when the timer moves to a new step. */
export type FocusTarget = 'primary'

export interface ScreenStep {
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

/** Is `action` one the timer buttons offer right now? A press meant for a state that has passed does nothing. */
function isOffered(action: TimerAction, view: ScreenTimer): boolean {
  const { primary, secondary } = timerControls(view)
  return action === primary.action || (secondary.enabled && action === secondary.action)
}

/** Runs a step's timer command, if any, on the store. */
export function runScreenCommand(store: Pick<TimerStore, 'act' | 'stopWithUndo'>, command: ScreenCommand | null): void {
  if (command?.type === 'act') {
    store.act(command.action)
  } else if (command?.type === 'stop_with_undo') {
    store.stopWithUndo()
  }
}

/** What a press does: the timer command to run and where focus goes. */
export function screenStep({ action }: ScreenEvent, view: ScreenTimer): ScreenStep {
  if (!isOffered(action, view)) {
    return { command: null, focus: null }
  }
  if (action === 'stop' && stopWouldDiscard(view)) {
    return { command: { type: 'stop_with_undo' }, focus: 'primary' }
  }
  // Stop and Skip break move the timer to a new step: focus to Start/Pause
  // (D-77). Start, Pause and Resume keep the same button, so focus stays where
  // it is.
  const newStep = action === 'stop' || action === 'skip'
  return { command: { type: 'act', action }, focus: newStep ? 'primary' : null }
}

/**
 * Where focus goes when the timer changes by itself, with no user event
 * (D-77): to Start/Pause when a run ends (a timer reaching zero, or a pause
 * running out at 60 minutes, D-65).
 */
export function focusOnTimerChange(before: Pick<TimerView, 'status'>, after: Pick<TimerView, 'status'>): FocusTarget | null {
  return before.status !== 'idle' && after.status === 'idle' ? 'primary' : null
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
 * Whether focus actually moves to `target` (D-77): only when it is on the
 * timer's own controls (isFocusOnTimer). Focus elsewhere on the page, such as
 * a sidebar link, is left alone.
 */
export function focusToMove(target: FocusTarget | null, focusOnTimer: boolean): FocusTarget | null {
  return focusOnTimer ? target : null
}
