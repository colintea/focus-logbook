/**
 * What the timer screen is doing besides showing the timer (spec 6.2; D-77,
 * D-78): whether the time edit popover is open and what it holds, and where
 * keyboard focus goes after each step.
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
import { parseLengthInput } from './timeEdit.ts'
import type { TimerView } from './timer.ts'
import type { TimerStore } from './timerStore.ts'

/** The words of the pop-out's discard prompt (D-74). */
export const DISCARD_PROMPT = {
  question: 'Discard this session?',
  keepGoing: 'Keep going',
  discard: 'Discard',
} as const

/** The time edit popover while it is open (D-78): the text typed, and what's wrong with it after OK or Enter on a value that can't be used. */
export interface TimeEdit {
  readonly text: string
  /** The range line's text after OK or Enter on a value that can't be used; null while it shows the allowed range. */
  readonly error: string | null
}

export interface ScreenState {
  /** The time edit popover, or null when it is closed. */
  readonly edit: TimeEdit | null
  /** Stop is asking "Discard this session?" (D-74). Only in the pop-out: never on the Today page (D-149). */
  readonly askingStop: boolean
}

/** Nothing open: the timer alone. */
export const SCREEN_AT_REST: ScreenState = Object.freeze({ edit: null, askingStop: false })

export type ScreenEvent =
  /** Click on the time, or E. */
  | { readonly type: 'open_edit' }
  | { readonly type: 'edit_text'; readonly text: string }
  /** OK, or Enter in the popover's field. */
  | { readonly type: 'edit_ok' }
  /** Cancel, or Esc. */
  | { readonly type: 'edit_cancel' }
  /** A click or tap outside the popover. The popover swallows the click itself, so it does nothing else. */
  | { readonly type: 'edit_dismiss' }
  /** A timer button or its shortcut: the main button or Space, Stop or Skip break or S. */
  | { readonly type: 'act'; readonly action: TimerAction }
  /** Keep going, or Esc, while Stop is asking. */
  | { readonly type: 'keep_going' }
  | { readonly type: 'discard' }

export type ScreenCommand =
  | { readonly type: 'act'; readonly action: TimerAction }
  /** Stop on the Today page while it throws the session away: the message offers Undo (D-149). */
  | { readonly type: 'stop_with_undo' }
  /** The edit's new length for this run only (D-35). */
  | { readonly type: 'set_length'; readonly minutes: number }

/**
 * Where keyboard focus goes (D-77, D-78): the popover's field (its number
 * selected) when the popover opens, Keep going when the prompt opens, the time
 * after Cancel or Esc, Stop after Keep going, and the Start/Pause button when
 * the timer moves to a new step.
 */
export type FocusTarget = 'edit_field' | 'keep_going' | 'time' | 'stop' | 'primary'

export interface ScreenStep {
  readonly screen: ScreenState
  readonly command: ScreenCommand | null
  readonly focus: FocusTarget | null
}

/** What the screen needs from the timer. */
export type ScreenTimer = Pick<TimerView, 'mode' | 'status' | 'elapsedSeconds' | 'plannedMinutes'>

/**
 * Would Stop discard the session right now? Only for a focus session that has
 * started with under 15:00 focused (D-07): at 14:59 yes, at 15:00 no.
 */
export function stopWouldDiscard(view: Pick<TimerView, 'mode' | 'status' | 'elapsedSeconds'>): boolean {
  return view.mode === 'focus' && view.status !== 'idle' && view.elapsedSeconds < MIN_COUNTED_SECONDS
}

/**
 * The screen state as it stands with the timer now. The edit is open only
 * before the run starts; the prompt only while Stop would still discard, so it
 * closes by itself when focused time reaches 15:00 (D-74).
 */
export function currentScreen(screen: ScreenState, view: ScreenTimer): ScreenState {
  const edit = view.status === 'idle' ? screen.edit : null
  const askingStop = screen.askingStop && stopWouldDiscard(view)
  return edit === screen.edit && askingStop === screen.askingStop ? screen : { edit, askingStop }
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
  // While the popover or the prompt is open the timer is left exactly as it
  // is (D-74, D-78), and a press meant for a state that has passed does nothing.
  if (screen.edit !== null || screen.askingStop || !isOffered(action, view)) {
    return step(screen)
  }
  if (action === 'stop' && stopWouldDiscard(view)) {
    return asks ? step({ ...screen, askingStop: true }, null, 'keep_going') : step(screen, { type: 'stop_with_undo' }, 'primary')
  }
  // Stop and Skip break move the timer to a new step: focus to Start/Pause
  // (D-77). Skip break never asks: breaks aren't stored. Start, Pause and
  // Resume keep the same button, so focus stays where it is.
  const newStep = action === 'stop' || action === 'skip'
  return step(screen, { type: 'act', action }, newStep ? 'primary' : null)
}

/** Runs a step's timer command, if any, on the store. */
export function runScreenCommand(store: Pick<TimerStore, 'act' | 'editLength' | 'stopWithUndo'>, command: ScreenCommand | null): void {
  if (command?.type === 'act') {
    store.act(command.action)
  } else if (command?.type === 'stop_with_undo') {
    store.stopWithUndo()
  } else if (command?.type === 'set_length') {
    store.editLength(command.minutes)
  }
}

/** The next screen state after a user event, the timer command to run and where focus goes. */
export function screenStep(previous: ScreenState, event: ScreenEvent, view: ScreenTimer, { asks = false }: ScreenOptions = {}): ScreenStep {
  const screen = currentScreen(previous, view)
  const { edit } = screen
  switch (event.type) {
    case 'open_edit':
      // Allowed only before the run starts (D-35).
      if (view.status !== 'idle' || edit !== null) {
        return step(screen)
      }
      return step({ ...screen, edit: { text: String(view.plannedMinutes), error: null } }, null, 'edit_field')
    case 'edit_text':
      // Typing again puts the range line back to the allowed range.
      return edit === null ? step(screen) : step({ ...screen, edit: { text: event.text, error: null } })
    case 'edit_ok': {
      if (edit === null) {
        return step(screen)
      }
      const parsed = parseLengthInput(edit.text, view.mode)
      if (!parsed.ok) {
        // Never applied: the popover stays open and the range line says what's wrong.
        return step({ ...screen, edit: { text: edit.text, error: parsed.error } })
      }
      return step({ ...screen, edit: null }, { type: 'set_length', minutes: parsed.value }, 'primary')
    }
    case 'edit_cancel':
      return edit === null ? step(screen) : step({ ...screen, edit: null }, null, 'time')
    case 'edit_dismiss':
      // No change, and focus stays where the click put it.
      return edit === null ? step(screen) : step({ ...screen, edit: null })
    case 'act':
      return onAct(screen, event.action, view, asks)
    case 'keep_going':
      return screen.askingStop ? step({ ...screen, askingStop: false }, null, 'stop') : step(screen)
    case 'discard':
      return screen.askingStop
        ? step({ ...screen, askingStop: false }, { type: 'act', action: 'stop' }, 'primary')
        : step(screen)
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

/** The time edit popover's id. The focus rule finds the popover by it (D-77). */
export const EDIT_POPOVER_ID = 'timer-edit'

/** The part of the focused element that the focus rule reads. An Element fits. */
export interface FocusedControl {
  readonly closest: (selectors: string) => unknown
}

/**
 * Is keyboard focus on the timer's own controls (D-77, D-99, D-101)? The
 * time, the timer buttons, the preset row (a chip, the pencil or + Preset),
 * the tag pill and the tag picker carry data-timer-control, so whatever is
 * inside them counts; the time edit popover is found by its id. Anything
 * else, such as the task name's field, a sidebar link or the page itself,
 * doesn't: a step never takes focus from a field you're typing in (spec 6.8).
 */
export function isFocusOnTimer(focused: FocusedControl | null): boolean {
  return focused?.closest(`[data-timer-control], #${EDIT_POPOVER_ID}`) != null
}

/**
 * Whether focus actually moves to `target` (D-77). The popover and the
 * pop-out's prompt take focus when they open. Every other move happens only
 * when focus is on the timer's own controls (isFocusOnTimer); focus elsewhere
 * on the page, such as a sidebar link, is left alone.
 */
export function focusToMove(target: FocusTarget | null, focusOnTimer: boolean): FocusTarget | null {
  if (target === 'edit_field' || target === 'keep_going') {
    return target
  }
  return focusOnTimer ? target : null
}
