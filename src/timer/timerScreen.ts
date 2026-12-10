/**
 * What the timer screen is doing besides showing the timer (spec 6.2; D-73,
 * D-74): whether the inline time edit is open and what it holds, and whether
 * Stop is asking before it discards a session.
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

/** The words of the discard prompt (D-74). */
export const DISCARD_PROMPT = {
  question: 'Discard this session?',
  keepGoing: 'Keep going',
  discard: 'Discard',
} as const

/** The inline time edit while it is open: the text typed, and the allowed range after Enter on a value that can't be used. */
export interface TimeEdit {
  readonly text: string
  readonly error: string | null
}

export interface ScreenState {
  /** The inline time edit, or null when it is closed. */
  readonly edit: TimeEdit | null
  /** Stop is asking "Discard this session?" (D-74). */
  readonly askingStop: boolean
}

/** Nothing open: the timer alone. */
export const SCREEN_AT_REST: ScreenState = Object.freeze({ edit: null, askingStop: false })

export type ScreenEvent =
  /** Click on the time, or E. */
  | { readonly type: 'open_edit' }
  | { readonly type: 'edit_text'; readonly text: string }
  | { readonly type: 'edit_enter' }
  | { readonly type: 'edit_escape' }
  /** Focus left the field: a click or tap elsewhere, or Tab. */
  | { readonly type: 'edit_blur' }
  /** A timer button or its shortcut: the main button or Space, Stop or Skip break or S. */
  | { readonly type: 'act'; readonly action: TimerAction }
  /** Keep going, or Esc, while Stop is asking. */
  | { readonly type: 'keep_going' }
  | { readonly type: 'discard' }

export type ScreenCommand =
  | { readonly type: 'act'; readonly action: TimerAction }
  /** The inline edit's new length for this run only (D-35). */
  | { readonly type: 'set_length'; readonly minutes: number }

/**
 * Where keyboard focus goes. `prompt_opener` is back where focus was when the
 * prompt opened: the Stop button, or wherever S was pressed.
 */
export type FocusTarget = 'edit_field' | 'time' | 'primary' | 'keep_going' | 'prompt_opener'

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

/** Is `action` one the timer buttons offer right now? A press meant for a state that has passed does nothing. */
function isOffered(action: TimerAction, view: ScreenTimer): boolean {
  const { primary, secondary } = timerControls(view)
  return action === primary.action || (secondary.enabled && action === secondary.action)
}

function step(screen: ScreenState, command: ScreenCommand | null = null, focus: FocusTarget | null = null): ScreenStep {
  return { screen, command, focus }
}

function onAct(screen: ScreenState, action: TimerAction, view: ScreenTimer): ScreenStep {
  // The timer is left exactly as it is while the prompt is open (D-74).
  if (screen.askingStop || !isOffered(action, view)) {
    return step(screen)
  }
  // An edit still open is dropped: the timer moves on without it.
  const closed = screen.edit === null ? screen : { ...screen, edit: null }
  if (action === 'stop' && stopWouldDiscard(view)) {
    return step({ ...closed, askingStop: true }, null, 'keep_going')
  }
  // Skip break never asks: breaks aren't stored.
  return step(closed, { type: 'act', action })
}

/** Runs a step's timer command, if any, on the store. */
export function runScreenCommand(store: Pick<TimerStore, 'act' | 'editLength'>, command: ScreenCommand | null): void {
  if (command?.type === 'act') {
    store.act(command.action)
  } else if (command?.type === 'set_length') {
    store.editLength(command.minutes)
  }
}

/** The next screen state after a user event, the timer command to run and where focus goes. */
export function screenStep(previous: ScreenState, event: ScreenEvent, view: ScreenTimer): ScreenStep {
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
      return edit === null ? step(screen) : step({ ...screen, edit: { text: event.text, error: null } })
    case 'edit_enter': {
      if (edit === null) {
        return step(screen)
      }
      const parsed = parseLengthInput(edit.text, view.mode)
      if (!parsed.ok) {
        // Never applied: the field stays open and shows the allowed range.
        return step({ ...screen, edit: { text: edit.text, error: parsed.error } })
      }
      return step({ ...screen, edit: null }, { type: 'set_length', minutes: parsed.value }, 'time')
    }
    case 'edit_escape':
      return edit === null ? step(screen) : step({ ...screen, edit: null }, null, 'time')
    case 'edit_blur': {
      if (edit === null) {
        return step(screen)
      }
      // Clicking away saves a valid value and cancels anything else. Focus stays where the user moved it.
      const parsed = parseLengthInput(edit.text, view.mode)
      return step({ ...screen, edit: null }, parsed.ok ? { type: 'set_length', minutes: parsed.value } : null)
    }
    case 'act':
      return onAct(screen, event.action, view)
    case 'keep_going':
      return screen.askingStop ? step({ ...screen, askingStop: false }, null, 'prompt_opener') : step(screen)
    case 'discard':
      return screen.askingStop
        ? step({ ...screen, askingStop: false }, { type: 'act', action: 'stop' }, 'primary')
        : step(screen)
  }
}
