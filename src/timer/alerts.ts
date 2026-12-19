/**
 * The end-of-session alert (spec 6.2; D-41, D-111, D-113): which run endings
 * alert, when the timer that catches the end should fire, what the
 * notification says, and when to ask for the notification permission.
 *
 * Pure functions over plain data, like the rest of src/timer: no clock, no
 * audio, no Notification API. alerter.ts runs them against the timer store
 * and the browser (alertDevice.ts); the chime's notes are in chime.ts.
 */

import { zeroAt, type Instant } from './countdown.ts'
import { nextLine } from './display.ts'
import type { TimerEnd, TimerState, TimerView } from './timer.ts'

/** An end noticed this long after it really happened, or less, still alerts (D-111): exactly 2:00 does, 2:00.001 doesn't. */
export const ALERT_WINDOW_MS = 2 * 60 * 1000

/**
 * How a run ended, as the alert sees it. Only the two countdowns that
 * reached zero can alert; the others are things you did yourself (Stop, Skip
 * break, Discard) or an hour away from the timer (an auto-end).
 */
export type EndingKind = 'focus_completed' | 'break_completed' | 'stopped' | 'skipped' | 'discarded' | 'auto_ended'

/** The kind of ending a timer step reports. */
export function endingKind(ended: TimerEnd): EndingKind {
  if (ended.type === 'break_ended') {
    if (ended.outcome === 'completed') {
      return 'break_completed'
    }
    return ended.outcome === 'skipped' ? 'skipped' : 'auto_ended'
  }
  const outcome = ended.type === 'focus_saved' ? ended.record.outcome : ended.outcome
  if (outcome === 'auto_ended') {
    return 'auto_ended'
  }
  if (ended.type === 'focus_discarded') {
    // Stop under 15 minutes. A focus countdown can't reach zero under 15 minutes (lengths start at 15, D-14).
    return 'discarded'
  }
  return outcome === 'completed' ? 'focus_completed' : 'stopped'
}

/**
 * When a run really ended (D-64), in milliseconds: a saved session's end,
 * or a break's. Null for a discarded session, whose end nothing needs: it
 * never alerts.
 */
export function whenEnded(ended: TimerEnd): Instant | null {
  if (ended.type === 'break_ended') {
    return ended.endedAt
  }
  return ended.type === 'focus_saved' ? Date.parse(ended.record.endedAt) : null
}

/**
 * A run end, as the timer store reports it (timerStore.ts): what ended, when
 * it really ended, when the store noticed, whether the end was found by
 * replaying a saved or handed-over timer at load (D-66, D-81), and what the
 * screen shows next.
 */
export interface RunEnd {
  readonly ended: TimerEnd
  readonly endedAt: Instant | null
  readonly noticedAt: Instant
  readonly replayed: boolean
  /** The view right after the end: the break on offer, or the fresh focus timer. */
  readonly next: Pick<TimerView, 'mode' | 'focusSession' | 'plannedMinutes'>
}

/** The browser's notification permission, or 'unsupported' where there is no Notification API or the page isn't a secure context. */
export type NotificationState = 'default' | 'granted' | 'denied' | 'unsupported'

/** Everything the alert rule needs (D-111). */
export interface AlertInput {
  readonly kind: EndingKind
  readonly endedAt: Instant | null
  readonly noticedAt: Instant
  readonly replayed: boolean
  /** The Chime setting (D-114): off is mute. */
  readonly chimeOn: boolean
  readonly permission: NotificationState
  /** The Logbook tab has focus (document.hasFocus()): you are looking at it. */
  readonly tabFocused: boolean
  /** The pop-out mini timer is open (D-120): the timer is always in view. */
  readonly popOutOpen: boolean
}

/** What the end of a run sets off: the chime, the notification, both or neither. */
export interface Alert {
  readonly chime: boolean
  readonly notify: boolean
}

export const NO_ALERT: Alert = Object.freeze({ chime: false, notify: false })

/**
 * The alert rule (D-111, D-112, D-113). A focus session's or a break's
 * countdown that reached zero alerts, when the end was noticed live (not by
 * replaying a timer at load) at most 2 minutes after it really happened.
 * Then the chime plays unless the Chime setting is off, and the
 * notification shows if it is allowed, the tab doesn't have focus and the
 * pop-out isn't open (D-120: the timer is always in view then). Stop,
 * Skip break, Discard and an auto-end never alert, nor does anything found
 * at load, nor an end noticed later than 2 minutes (a laptop waking up).
 */
export function alertFor(input: AlertInput): Alert {
  const due =
    (input.kind === 'focus_completed' || input.kind === 'break_completed') &&
    !input.replayed &&
    input.endedAt !== null &&
    input.noticedAt - input.endedAt <= ALERT_WINDOW_MS
  if (!due) {
    return NO_ALERT
  }
  return { chime: input.chimeOn, notify: input.permission === 'granted' && !input.tabFocused && !input.popOutOpen }
}

// --- The timer that catches the end (D-111) ---------------------------------

/**
 * How much after the end moment the end timer fires: the logic counts whole
 * seconds of the device clock, so firing just after makes sure the end has
 * come by then (the per-second update uses the same margin).
 */
export const END_TIMER_MARGIN_MS = 20

/**
 * When the running countdown will reach zero, or null if no countdown is
 * running (none started, paused, or a break or session on offer). Pauses
 * count: only running time uses up the planned length.
 */
export function runEndsAt(state: Pick<TimerState, 'timer'>): Instant | null {
  const { countdown } = state.timer
  return countdown.status === 'running' ? zeroAt(countdown) : null
}

/**
 * The end timer's delay from `now`, in milliseconds (D-111): the time left
 * on the running countdown, pauses counted, plus the margin; never
 * negative. Null when no countdown is running, so no end timer is set.
 */
export function endTimerDelay(state: Pick<TimerState, 'timer'>, now: Instant): number | null {
  const endsAt = runEndsAt(state)
  return endsAt === null ? null : Math.max(0, endsAt - now) + END_TIMER_MARGIN_MS
}

// --- The notification's text (D-113) ----------------------------------------

export const ALERT_WORDS = {
  focusTitle: 'Focus session complete',
  breakTitle: "Break's over",
  /** "25 min. Time for a short break." */
  focusBody: (minutes: number, longBreak: boolean) => `${minutes} min. Time for a ${longBreak ? 'long' : 'short'} break.`,
} as const

export interface NotificationText {
  readonly title: string
  readonly body: string
}

/**
 * What the notification says (D-113): the ending and the length, never the
 * tag (anyone at the screen can read the notification center). A focus
 * session: "Focus session complete" / "25 min. Time for a short break." (its
 * planned length, and the break now on offer). A break: "Break's over" and
 * the Up next line without its tag, "Up next: Focus · Session 3 · 25:00".
 * Null for an ending that never alerts.
 */
export function notificationText(end: Pick<RunEnd, 'ended' | 'next'>): NotificationText | null {
  const { ended, next } = end
  const kind = endingKind(ended)
  if (kind === 'focus_completed' && ended.type === 'focus_saved') {
    return { title: ALERT_WORDS.focusTitle, body: ALERT_WORDS.focusBody(ended.record.plannedMinutes, next.mode === 'long_break') }
  }
  if (kind === 'break_completed' && ended.type === 'break_ended') {
    // The line the break showed: the next session's number and length, with no tag name.
    const line = nextLine({ mode: ended.mode, focusSession: next.focusSession }, { focusMinutes: next.plannedMinutes }, null)
    return line === null ? null : { title: ALERT_WORDS.breakTitle, body: line }
  }
  return null
}

// --- Asking for the permission (D-113) --------------------------------------

/**
 * Whether Start should ask for the notification permission (D-113): only
 * while the browser hasn't been asked ("default") and Logbook hasn't asked
 * on this device before. `asked` is null when that isn't known (the meta
 * store couldn't be read, or there is no database): then it doesn't ask,
 * rather than risk asking twice. After that, only Settings asks (Turn on).
 */
export function shouldAskAtStart(permission: NotificationState, asked: boolean | null): boolean {
  return permission === 'default' && asked === false
}

/** What the timer store holds, as the alerter compares one snapshot with the next. */
export interface RunSnapshot {
  readonly loaded: boolean
  readonly state: Pick<TimerState, 'timer'>
}

/**
 * Whether a change of the timer store is a Start or a Resume: a run that
 * goes from ready (or paused) to running while this tab runs the timer. The
 * timer logic moves a run to running only for those two presses, from a
 * button or a shortcut, so this is inside that click or key press. A timer
 * restored at load or by Use here (not loaded before) is neither, and
 * neither is a tick.
 */
export function runStartedBy(before: RunSnapshot, after: RunSnapshot): 'start' | 'resume' | null {
  if (!before.loaded || !after.loaded || after.state.timer.countdown.status !== 'running') {
    return null
  }
  const was = before.state.timer.countdown.status
  if (was === 'idle') {
    return 'start'
  }
  return was === 'paused' ? 'resume' : null
}
