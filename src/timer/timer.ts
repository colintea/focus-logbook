/**
 * The timer screen's logic (spec 3, 6.2): the current focus session or break,
 * the long-break cycle, and what comes next. Pure functions over plain data;
 * no React, browser timers, storage or alerts.
 *
 * Every operation takes a TimerContext: the current time, the device's time
 * zone and a session ID generator. Nothing here reads the clock, so tests
 * control time and the app passes in Date.now().
 *
 * Every operation first catches up with the time since the last call
 * (advanceTimer): a countdown that reached zero, or a pause that lasted 60
 * minutes, ends at that exact moment however late the call comes (D-64). If
 * that ended the timer, the requested action is not applied, because the
 * user acted on a timer that had already ended; the step still reports the
 * end, so it is never lost.
 */

import {
  afterBreak,
  addCountedSession,
  type Cycle,
  dotsShown,
  focusSessionNumber,
  NEW_CYCLE,
  nextBreakMode,
} from './cycle.ts'
import {
  type EndedCountdown,
  elapsedMs,
  type IdleCountdown,
  type Instant,
  type OpenCountdown,
  pauseCountdown,
  resumeCountdown,
  settle,
  startCountdown,
  stopCountdown,
} from './countdown.ts'
import { isTimeZone, localDateIn } from './localTime.ts'
import { endFocusSession, type FocusEnd } from './session.ts'
import {
  type BreakMode,
  type PresetLengths,
  type TimerMode,
  validatePlannedMinutes,
  validatePresetLengths,
} from './validation.ts'

/** What every operation is given, instead of reading the device itself. */
export interface TimerContext {
  /** The current time in milliseconds since the Unix epoch (`Date.now()` in the app). */
  readonly now: Instant
  /** The device's IANA time zone now, e.g. "America/Toronto". */
  readonly timeZone: string
  /** Makes the ID of a session record; called only when a session is saved. */
  readonly newSessionId: () => string
}

export interface FocusTimer {
  readonly mode: 'focus'
  readonly countdown: OpenCountdown
  readonly tagId: string | null
  /** The device's time zone when the session started; null until then (D-10). */
  readonly timeZone: string | null
}

export interface BreakTimer {
  readonly mode: BreakMode
  readonly countdown: OpenCountdown
}

export type Timer = FocusTimer | BreakTimer

/** Everything the timer screen needs; plain data, so the app can keep it as it likes. */
export interface TimerState {
  /** The selected preset's lengths. Only switchPreset changes them; an inline edit never does (D-35). */
  readonly preset: PresetLengths
  /** The current run. Never ended: when a run ends, the next one is put in its place. */
  readonly timer: Timer
  readonly cycle: Cycle
}

export type BreakOutcome = 'completed' | 'skipped' | 'auto_ended'

/** A run that ended during a step. Breaks are never stored, so a break end carries no record (D-07). */
export type TimerEnd = FocusEnd | { readonly type: 'break_ended'; readonly mode: BreakMode; readonly outcome: BreakOutcome }

/** The result of every operation. */
export interface Step {
  readonly state: TimerState
  /** The run that ended during this step, if one did. */
  readonly ended: TimerEnd | null
  /** Why the requested action was not applied, or null if it was. */
  readonly error: string | null
}

export const TIMER_ERRORS = {
  alreadyEnded: 'The timer had already ended, so the action was not applied.',
  alreadyStarted: 'The timer has already started.',
  notRunning: 'Only a running timer can be paused.',
  notPaused: 'Only a paused timer can be resumed.',
  stopOnBreak: 'Stop ends a focus session. To end a break, use Skip break.',
  stopBeforeStart: "The focus session hasn't started.",
  skipOnFocus: 'Skip break works only during a break.',
  lengthLocked: 'The length can only be changed before the timer starts.',
  tagOnBreak: 'Breaks have no tag.',
  unknownTimeZone: 'The device time zone is not a known IANA time zone.',
} as const

/** What the timer screen shows. */
export interface TimerView {
  readonly mode: TimerMode
  readonly status: OpenCountdown['status']
  readonly plannedMinutes: number
  /** Running time so far, in whole seconds (for focus, the focused time). */
  readonly elapsedSeconds: number
  readonly remainingSeconds: number
  /** Share of the planned length done, from 0 to 1, for the progress bar (D-32). */
  readonly progress: number
  /** The focus session's tag; always null during a break. */
  readonly tagId: string | null
  /**
   * Session dots filled, at most longBreakAfter (spec 3.4): today's count
   * during focus, frozen as the focus session left it during a break (D-67).
   */
  readonly dots: number
  readonly longBreakAfter: number
  /**
   * The focus session's number, 1 to longBreakAfter: during focus, the
   * session at hand; during a break, the one that comes next (spec 3.4, D-62).
   */
  readonly focusSession: number
  /**
   * The device's local date (YYYY-MM-DD) as of this view (D-10): the day the
   * dots count and the day Today's total covers (D-82). It changes at the
   * first tick after midnight, in every timer state.
   */
  readonly today: string
}

const BREAK_OUTCOME: { readonly [R in EndedCountdown['endReason']]: BreakOutcome } = {
  completed: 'completed',
  stopped: 'skipped',
  auto_ended: 'auto_ended',
}

function idle(plannedMinutes: number): IdleCountdown {
  return { status: 'idle', plannedMinutes }
}

function freshFocus(preset: PresetLengths): FocusTimer {
  return { mode: 'focus', countdown: idle(preset.focusMinutes), tagId: null, timeZone: null }
}

function offeredBreak(preset: PresetLengths, mode: BreakMode): BreakTimer {
  return { mode, countdown: idle(mode === 'long_break' ? preset.longBreakMinutes : preset.shortBreakMinutes) }
}

function nowOf(context: TimerContext): Instant {
  if (!Number.isFinite(context.now)) {
    throw new RangeError('The current time must be a finite number of milliseconds.')
  }
  return context.now
}

const applied = (state: TimerState): Step => ({ state, ended: null, error: null })

/** Starts the timer screen on a fresh focus timer. Throws a RangeError if the preset is out of range. */
export function createTimerState(preset: PresetLengths): TimerState {
  const checked = validatePresetLengths(preset)
  if (!checked.ok) {
    throw new RangeError(Object.values(checked.errors).join(' '))
  }
  return { preset: checked.value, timer: freshFocus(checked.value), cycle: NEW_CYCLE }
}

/**
 * Catches up with the current time. Call it on every tick: it reports a run
 * that reached zero, or whose pause ran out, with the time it really ended.
 */
export function advanceTimer(state: TimerState, context: TimerContext): Step {
  const countdown = settle(state.timer.countdown, nowOf(context))
  return countdown.status === 'ended' ? finishRun(state, countdown, context) : applied(state)
}

/**
 * A run has ended: save or discard a focus session, and put the next run in
 * place. A counted session that was completed or stopped early is followed by
 * the break that is due (D-61). One that auto-ended is not: its 60-minute
 * pause counts as that break, so a fresh focus timer follows (D-65).
 */
function finishRun(state: TimerState, countdown: EndedCountdown, context: TimerContext): Step {
  const { preset, timer, cycle } = state
  if (timer.mode !== 'focus') {
    return finishBreak(state, timer.mode, BREAK_OUTCOME[countdown.endReason])
  }
  if (timer.timeZone === null) {
    throw new Error('A focus session that has started always has a time zone.')
  }
  const ended = endFocusSession(countdown, { tagId: timer.tagId, timeZone: timer.timeZone, newSessionId: context.newSessionId })
  if (ended.type === 'focus_discarded') {
    return { state: { preset, cycle, timer: freshFocus(preset) }, ended, error: null }
  }
  const counted = addCountedSession(cycle, ended.record.localDate)
  const due = nextBreakMode(counted, preset.longBreakAfter)
  if (ended.record.outcome === 'auto_ended') {
    return { state: { preset, cycle: afterBreak(counted, due), timer: freshFocus(preset) }, ended, error: null }
  }
  return { state: { preset, cycle: counted, timer: offeredBreak(preset, due) }, ended, error: null }
}

function finishBreak(state: TimerState, mode: BreakMode, outcome: BreakOutcome): Step {
  const { preset, cycle } = state
  return {
    state: { preset, cycle: afterBreak(cycle, mode), timer: freshFocus(preset) },
    ended: { type: 'break_ended', mode, outcome },
    error: null,
  }
}

/**
 * Runs an action on the timer the user was looking at: first catch up, and
 * if the timer ended meanwhile, don't apply the action. `action` returns the
 * step, or an error message to refuse.
 */
function act(
  state: TimerState,
  context: TimerContext,
  action: (current: TimerState, now: Instant) => Step | string,
): Step {
  const caughtUp = advanceTimer(state, context)
  if (caughtUp.ended !== null) {
    return { ...caughtUp, error: TIMER_ERRORS.alreadyEnded }
  }
  const result = action(caughtUp.state, nowOf(context))
  return typeof result === 'string' ? { state: caughtUp.state, ended: null, error: result } : result
}

/** Starts an idle focus session or break. A focus session keeps the device's time zone at this moment. */
export function startTimer(state: TimerState, context: TimerContext): Step {
  return act(state, context, (current, now) => {
    const { timer } = current
    if (timer.countdown.status !== 'idle') {
      return TIMER_ERRORS.alreadyStarted
    }
    const countdown = startCountdown(timer.countdown, now)
    if (timer.mode !== 'focus') {
      return applied({ ...current, timer: { mode: timer.mode, countdown } })
    }
    if (!isTimeZone(context.timeZone)) {
      return TIMER_ERRORS.unknownTimeZone
    }
    return applied({ ...current, timer: { ...timer, countdown, timeZone: context.timeZone } })
  })
}

export function pauseTimer(state: TimerState, context: TimerContext): Step {
  return act(state, context, (current, now) => {
    const { timer } = current
    if (timer.countdown.status !== 'running') {
      return TIMER_ERRORS.notRunning
    }
    return applied({ ...current, timer: { ...timer, countdown: pauseCountdown(timer.countdown, now) } })
  })
}

export function resumeTimer(state: TimerState, context: TimerContext): Step {
  return act(state, context, (current, now) => {
    const { timer } = current
    if (timer.countdown.status !== 'paused') {
      return TIMER_ERRORS.notPaused
    }
    return applied({ ...current, timer: { ...timer, countdown: resumeCountdown(timer.countdown, now) } })
  })
}

/** Stop: ends a running or paused focus session now, as stopped_early. */
export function stopFocus(state: TimerState, context: TimerContext): Step {
  return act(state, context, (current, now) => {
    const { timer } = current
    if (timer.mode !== 'focus') {
      return TIMER_ERRORS.stopOnBreak
    }
    if (timer.countdown.status === 'idle') {
      return TIMER_ERRORS.stopBeforeStart
    }
    return finishRun(current, stopCountdown(timer.countdown, now), context)
  })
}

/** Skip break: ends the break, whether it is idle, running or paused. */
export function skipBreak(state: TimerState, context: TimerContext): Step {
  return act(state, context, (current) => {
    const { timer } = current
    if (timer.mode === 'focus') {
      return TIMER_ERRORS.skipOnFocus
    }
    return finishBreak(current, timer.mode, 'skipped')
  })
}

/**
 * The inline time edit (D-35): changes the planned length of this one run,
 * before it starts, within its mode's range. The preset is not changed.
 */
export function setPlannedMinutes(state: TimerState, minutes: unknown, context: TimerContext): Step {
  return act(state, context, (current) => {
    const { timer } = current
    if (timer.countdown.status !== 'idle') {
      return TIMER_ERRORS.lengthLocked
    }
    const checked = validatePlannedMinutes(timer.mode, minutes)
    if (!checked.ok) {
      return checked.error
    }
    return applied({ ...current, timer: { ...timer, countdown: idle(checked.value) } })
  })
}

/** Sets or clears (null) the focus session's tag, before or during the session (D-09). */
export function setTag(state: TimerState, tagId: string | null, context: TimerContext): Step {
  return act(state, context, (current) => {
    const { timer } = current
    if (timer.mode !== 'focus') {
      return TIMER_ERRORS.tagOnBreak
    }
    return applied({ ...current, timer: { ...timer, tagId } })
  })
}

/**
 * Selects another preset. A run that has started keeps its length; an idle
 * run takes the new preset's length, and an idle break is offered again as
 * short or long by the new "long break after".
 */
export function switchPreset(state: TimerState, preset: PresetLengths, context: TimerContext): Step {
  const caughtUp = advanceTimer(state, context)
  const checked = validatePresetLengths(preset)
  if (!checked.ok) {
    return { ...caughtUp, error: Object.values(checked.errors).join(' ') }
  }
  const lengths = checked.value
  const { timer, cycle } = caughtUp.state
  let next: Timer = timer
  if (timer.countdown.status === 'idle') {
    next =
      timer.mode === 'focus'
        ? { ...timer, countdown: idle(lengths.focusMinutes) }
        : offeredBreak(lengths, nextBreakMode(cycle, lengths.longBreakAfter))
  }
  return { state: { preset: lengths, timer: next, cycle }, ended: caughtUp.ended, error: null }
}

/**
 * What to show now, calculated from timestamps. Call advanceTimer first: this
 * doesn't end a run, it only never shows more than the planned length.
 * Throws a RangeError if the context's time zone is unknown.
 */
export function viewTimer(state: TimerState, context: TimerContext): TimerView {
  const now = nowOf(context)
  const { preset, timer, cycle } = state
  const { countdown } = timer
  const plannedSeconds = countdown.plannedMinutes * 60
  const elapsedSeconds = elapsedMs(countdown, now) / 1000
  const today = localDateIn(now, context.timeZone)
  return {
    mode: timer.mode,
    status: countdown.status,
    plannedMinutes: countdown.plannedMinutes,
    elapsedSeconds,
    remainingSeconds: plannedSeconds - elapsedSeconds,
    progress: elapsedSeconds / plannedSeconds,
    tagId: timer.mode === 'focus' ? timer.tagId : null,
    dots: Math.min(dotsShown(cycle, timer.mode, today), preset.longBreakAfter),
    longBreakAfter: preset.longBreakAfter,
    focusSession: focusSessionNumber(cycle, timer.mode, today, preset.longBreakAfter),
    today,
  }
}
