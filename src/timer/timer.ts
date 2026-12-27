/**
 * The timer screen's logic (spec 3, 6.1, 6.2): the current focus session or
 * break, the long-break cycle, what comes next, the presets, which change
 * only before a focus session (D-90, D-150), and the task name and the chosen tag, which carry
 * over from one focus session to the next (D-100, D-147). Pure functions over
 * plain data; no React, browser timers, storage or alerts.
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

import { copyForSession, type NamedSession, type NotesOnCard, noteOfCard, putTaskOnCard, withCopyIn, writeNote } from './cardNote.ts'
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
  type PausedCountdown,
  pauseCountdown,
  resumeCountdown,
  settle,
  startCountdown,
  stopCountdown,
} from './countdown.ts'
import { POMODORO } from './defaults.ts'
import { isTimeZone, localDateIn } from './localTime.ts'
import {
  checkPresetDraft,
  comparePresets,
  firstError,
  freeName,
  lengthsOf,
  MAX_PRESETS,
  movedPreset,
  NEW_PRESET_NAME,
  nextCreatedAt,
  nextOrder,
  type Preset,
  type PresetDraft,
  presetInUse,
  presetsInUse,
  PRESET_WORDS,
  sameLengths,
} from './presets.ts'
import { endFocusSession, type FocusEnd, type SessionRecord } from './session.ts'
import { type Tag, TAG_WORDS, tagInUse } from './tags.ts'
import {
  type BreakMode,
  isUuid,
  keptTaskName,
  type PresetLengths,
  type TimerMode,
  toUtcSecond,
  validatePlannedMinutes,
  validatePresetLengths,
} from './validation.ts'

/** What every operation is given, instead of reading the device itself. */
export interface TimerContext {
  /** The current time in milliseconds since the Unix epoch (`Date.now()` in the app). */
  readonly now: Instant
  /** The device's IANA time zone now, e.g. "America/Toronto". */
  readonly timeZone: string
  /** Makes a UUID for a record an operation creates: a counted session (D-16) or a new preset (D-91). */
  readonly newId: () => string
  /** The cursor is in the note on the card. One without a name then stays when its break ends, until you leave it (D-178). */
  readonly inNote?: boolean
}

export interface FocusTimer {
  readonly mode: 'focus'
  readonly countdown: OpenCountdown
  /** The device's time zone when the session started; null until then (D-10). */
  readonly timeZone: string | null
}

export interface BreakTimer {
  readonly mode: BreakMode
  readonly countdown: OpenCountdown
}

export type Timer = FocusTimer | BreakTimer

/**
 * Everything the timer screen needs; plain data, so the app can keep it as it
 * likes. The note on the card, and every living note, are part of it: the
 * fields are explained in cardNote.ts, with the rules for them (D-178).
 */
export interface TimerState extends NotesOnCard {
  /** Every preset on this device, deleted ones included (D-91), in the list's order (D-151). */
  readonly presets: readonly Preset[]
  /** The selected preset's ID (D-93). */
  readonly presetId: string
  /**
   * The lengths upcoming runs use: the selected preset's. An inline edit never
   * changes them (D-35). Only while a run restored from a record whose preset
   * is gone carries on are they that record's lengths (D-93).
   */
  readonly preset: PresetLengths
  /**
   * The chosen tag's ID, or null for no tag (D-100). It belongs to the timer,
   * not to one run: every following focus session keeps it (after a break,
   * Stop, a discarded session, an auto-end or a new day) until another tag or
   * no tag is chosen, or the tag is deleted (dropMissingTag). A focus session
   * is saved with the tag chosen when it ends. Breaks have no tag.
   */
  readonly tagId: string | null
  /**
   * The task name on the card, or '' for none (D-147). Like the tag, it
   * belongs to the timer, not to one run, and every following focus session
   * keeps it. A focus session is saved with the name on the card when it ends.
   * It is set as you type it (setTaskName), and always as it is kept: no
   * spaces at its ends, 120 characters at most (keptTaskName).
   */
  readonly taskName: string
  /** The current run. Never ended: when a run ends, the next one is put in its place. */
  readonly timer: Timer
  readonly cycle: Cycle
  /**
   * The run has a length set for just this once (D-73, D-150). In memory only,
   * and marked rather than worked out from the preset's length: the preset can
   * be stepped to the same number and past it (D-177). It stays with a session
   * that has started, so a Stop under 15 minutes leaves the length on the card.
   */
  readonly justOnce?: true | undefined
  /** The new preset nobody has touched yet, if there is one. In memory only: keptState leaves it out (D-177). */
  readonly untouched?: UntouchedPreset | undefined
}

/** A new preset in the list that isn't yours yet: nothing in it was changed, and no session was started with it (D-177). */
export interface UntouchedPreset {
  readonly id: string
  /** The preset that was in use before it, which is in use again once it goes away. */
  readonly before: string
}

export type BreakOutcome = 'completed' | 'skipped' | 'auto_ended'

/**
 * A break that ended. Breaks are never stored, so it carries no record (D-07),
 * only when it really ended, in whole seconds: when its countdown reached
 * zero, when Skip break was pressed, or when its 60-minute pause ran out
 * (D-64). The end-of-session alert compares that with when the end was
 * noticed (D-111).
 */
export interface BreakEnd {
  readonly type: 'break_ended'
  readonly mode: BreakMode
  readonly outcome: BreakOutcome
  readonly endedAt: Instant
}

/** A run that ended during a step. */
export type TimerEnd = FocusEnd | BreakEnd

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
  /** Work on this again, which isn't offered then (D-172). */
  sessionUnderWay: 'Another task can only be picked up again once this session has ended.',
  unknownTimeZone: 'The device time zone is not a known IANA time zone.',
  /** The timer runs in another tab, or hasn't been read yet (D-81, D-88). */
  notLoaded: "This tab isn't running the timer.",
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
  /**
   * The chosen tag's ID, in every mode (D-100): during focus, the session's
   * tag; during a break, the tag the next focus session will get (the Up next
   * line names it). Null for no tag.
   */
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

/** A focus timer that hasn't started. The chosen tag isn't part of it: it stays with the state (D-100). */
function freshFocus(preset: PresetLengths): FocusTimer {
  return { mode: 'focus', countdown: idle(preset.focusMinutes), timeZone: null }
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

/**
 * Starts the timer screen on a fresh focus timer, with the preset `presetId`
 * selected, or the first preset in use if that one is missing or deleted (or
 * no ID is given), no tag chosen and no task name. Throws a RangeError if no
 * preset is in use, or the selected one's lengths are out of range.
 */
export function createTimerState(presets: readonly Preset[], presetId?: string): TimerState {
  const selected = (presetId === undefined ? undefined : presetInUse(presets, presetId)) ?? presetsInUse(presets).at(0)
  if (selected === undefined) {
    throw new RangeError('At least one preset must be in use.')
  }
  const checked = validatePresetLengths(selected)
  if (!checked.ok) {
    throw new RangeError(Object.values(checked.errors).join(' '))
  }
  return {
    presets,
    presetId: selected.id,
    preset: checked.value,
    tagId: null,
    taskName: '',
    noteName: '',
    waiting: null,
    follows: null,
    notes: [],
    timer: freshFocus(checked.value),
    cycle: NEW_CYCLE,
  }
}

/** Is a run under way: a focus session or break that has started and not ended? */
function runUnderWay(state: TimerState): boolean {
  return state.timer.countdown.status !== 'idle'
}

/**
 * Puts a preset in use (D-90): the run on offer takes its length, unless it
 * has one for just this once (D-177), the dots keep their count, and a break
 * on offer is worked out again, the long one if the count has reached the
 * new "long break after". Only when no run is under way.
 */
function withPreset(state: TimerState, preset: Preset): TimerState {
  const lengths = lengthsOf(preset)
  const { timer, cycle, justOnce } = state
  let next: Timer = timer
  if (justOnce === undefined) {
    next =
      timer.mode === 'focus'
        ? { ...timer, countdown: idle(lengths.focusMinutes) }
        : offeredBreak(lengths, nextBreakMode(cycle, lengths.longBreakAfter))
  }
  return { ...state, presetId: preset.id, preset: lengths, timer: next }
}

/** The same for one that was picked, which ends a length for just this once (D-177). */
function pickPreset(state: TimerState, preset: Preset): TimerState {
  return withPreset({ ...state, justOnce: undefined }, preset)
}

/**
 * Keeps the selection in step with the presets (D-93). A run under way keeps
 * its own length; the runs after it use the selected preset's lengths, or,
 * if that preset is gone (a restored record that names a missing or deleted
 * preset), the lengths the record held. Once no run is under way, a selected
 * preset that is gone is replaced by the first preset in use.
 */
export function settleSelection(state: TimerState): TimerState {
  const selected = presetInUse(state.presets, state.presetId)
  if (runUnderWay(state)) {
    return selected === undefined || sameLengths(selected, state.preset) ? state : { ...state, preset: lengthsOf(selected) }
  }
  const target = selected ?? presetsInUse(state.presets).at(0)
  if (target === undefined) {
    throw new Error('At least one preset is always in use.')
  }
  return target.id === state.presetId && sameLengths(target, state.preset) ? state : withPreset(state, target)
}

/**
 * The same timer on the presets as they are stored, read only now, because
 * they couldn't be read when it was loaded (D-172, D-176): `presetId` is the
 * one selected. The run on the card stays as it is, a length set for just
 * this once included; one nobody touched takes its preset's real length.
 */
export function withStoredPresets(state: TimerState, presets: readonly Preset[], presetId: string): TimerState {
  return settleSelection({ ...state, presets, presetId, untouched: undefined })
}

/**
 * The timer without the new preset nobody touched, and with the one from
 * before it in use again (D-177): what is left when the panel closes, and all
 * that is ever saved, handed over or counted as unsaved. The same state when
 * there is no such preset.
 */
export function keptState(state: TimerState): TimerState {
  const { untouched } = state
  if (untouched === undefined) {
    return state
  }
  const presets = state.presets.filter((preset) => preset.id !== untouched.id)
  const rest: TimerState = { ...state, presets, untouched: undefined }
  // Gone from the list, so it can't be the one selected: settleSelection takes the first in use if the one before is gone too.
  return state.presetId === untouched.id ? settleSelection({ ...rest, presetId: untouched.before }) : rest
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
 * You are typing in a note without a name: when its break ends, it stays on
 * the card, and still goes to the session that ended, until you leave it
 * (D-178).
 */
function staysInNote(state: TimerState, context: TimerContext): boolean {
  return context.inNote === true && noteOfCard(state) !== null && state.taskName === ''
}

/**
 * A run has ended: save or discard a focus session, and put the next run in
 * place. A counted session that was completed or stopped early is followed by
 * the break that is due (D-61). One that auto-ended is not: its 60-minute
 * pause counts as that break, so a fresh focus timer follows (D-65).
 *
 * A counted session gets its copy of the note on the card (D-178), and what
 * is written in its break goes to it too. One under 15 minutes copies nothing
 * and leaves the note alone.
 */
function finishRun(state: TimerState, countdown: EndedCountdown, context: TimerContext): Step {
  const { preset, timer, cycle } = state
  if (timer.mode !== 'focus') {
    return finishBreak(state, timer.mode, BREAK_OUTCOME[countdown.endReason], countdown.endedAt, context)
  }
  if (timer.timeZone === null) {
    throw new Error('A focus session that has started always has a time zone.')
  }
  // Saved with the task name, the tag and the note on the card now, as it ends (D-100, D-147).
  const note = copyForSession(state)
  const ended = endFocusSession(countdown, {
    taskName: state.taskName,
    tagId: state.tagId,
    note: note ?? '',
    timeZone: timer.timeZone,
    newSessionId: context.newId,
  })
  if (ended.type === 'focus_discarded') {
    // A session stopped too early didn't finish, so a length for just this once is still to be used; an hour on pause ends it (D-177).
    const justOnce = ended.outcome === 'stopped_early' ? state.justOnce : undefined
    const next: FocusTimer = justOnce ? { mode: 'focus', countdown: idle(countdown.plannedMinutes), timeZone: null } : freshFocus(preset)
    return { state: settleSelection({ ...state, timer: next, justOnce }), ended, error: null }
  }
  const { id, taskName: followsName } = ended.record
  const after: TimerState = { ...(note === null ? state : withCopyIn(state, id)), justOnce: undefined }
  const counted = addCountedSession(cycle, ended.record.localDate)
  const due = nextBreakMode(counted, preset.longBreakAfter)
  if (ended.record.outcome === 'auto_ended') {
    const next = staysInNote(state, context) ? { ...after, follows: id, followsName } : { ...after, follows: null, followsName: undefined }
    return { state: settleSelection({ ...next, cycle: afterBreak(counted, due), timer: freshFocus(preset) }), ended, error: null }
  }
  return { state: settleSelection({ ...after, follows: id, followsName, cycle: counted, timer: offeredBreak(preset, due) }), ended, error: null }
}

function finishBreak(state: TimerState, mode: BreakMode, outcome: BreakOutcome, endedAt: Instant, context: TimerContext): Step {
  const after = staysInNote(state, context) ? state : { ...state, follows: null, followsName: undefined }
  return {
    state: settleSelection({ ...after, cycle: afterBreak(state.cycle, mode), timer: freshFocus(state.preset), justOnce: undefined }),
    ended: { type: 'break_ended', mode, outcome, endedAt },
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

/**
 * Starts an idle focus session or break. A focus session keeps the device's
 * time zone at this moment, and makes a new preset nobody touched yours if it
 * is the one in use (D-177).
 */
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
    const yours = current.presetId === current.untouched?.id ? { ...current, untouched: undefined } : keptState(current)
    return applied({ ...yours, timer: { ...timer, countdown, timeZone: context.timeZone } })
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

/**
 * A focus session that Stop threw away, as Undo brings it back (D-149): its
 * length, start and running stretches, paused. Nothing else of the timer is
 * kept, so Undo leaves the name, the tag, the preset and the dots as they are
 * by then.
 */
export interface StoppedFocus {
  /** Paused since the stop, or since before it if it already was (D-174). */
  readonly countdown: PausedCountdown
  /** The device's time zone when the session started (D-10). */
  readonly timeZone: string
  /** Its length was set for just this once. */
  readonly justOnce: true | undefined
}

/**
 * What Undo would bring back after `step`, a Stop pressed at `now` on
 * `before`; null when there is nothing to bring back: the session was saved,
 * it had already ended by itself (an hour on pause), the stop was refused, or
 * not a second had been focused yet, as in the prototype.
 */
export function stoppedFocus(before: TimerState, step: Step, now: Instant): StoppedFocus | null {
  const { timer } = before
  const { ended } = step
  if (timer.mode !== 'focus' || timer.timeZone === null || ended?.type !== 'focus_discarded' || ended.outcome !== 'stopped_early' || ended.focusedSeconds === 0) {
    return null
  }
  const { countdown } = timer
  if (countdown.status === 'idle') {
    return null
  }
  return { countdown: countdown.status === 'running' ? pauseCountdown(countdown, now) : countdown, timeZone: timer.timeZone, justOnce: before.justOnce }
}

/**
 * Undo after an early stop (D-149, D-174): puts the stopped session back,
 * paused, in place of the focus timer that hasn't started. Null when it can't
 * be, and then nothing changes: another session or a break has taken that
 * place, or the session has been paused for 60 minutes, which ends any
 * session (D-13).
 */
export function undoStop(state: TimerState, stopped: StoppedFocus, context: TimerContext): TimerState | null {
  if (state.timer.mode !== 'focus' || runUnderWay(state) || settle(stopped.countdown, nowOf(context)).status === 'ended') {
    return null
  }
  return { ...state, timer: { mode: 'focus', countdown: stopped.countdown, timeZone: stopped.timeZone }, justOnce: stopped.justOnce }
}

/** Skip break: ends the break, whether it is idle, running or paused. */
export function skipBreak(state: TimerState, context: TimerContext): Step {
  return act(state, context, (current, now) => {
    const { timer } = current
    if (timer.mode === 'focus') {
      return TIMER_ERRORS.skipOnFocus
    }
    const { countdown } = timer
    // A break that started ends as a stopped countdown would; one on offer ends now, in whole seconds.
    const endedAt = countdown.status === 'idle' ? Math.floor(now / 1000) * 1000 : stopCountdown(countdown, now).endedAt
    return finishBreak(current, timer.mode, 'skipped', endedAt, context)
  })
}

/** The length the preset in use gives a run in `mode`. */
export function usualMinutes(preset: PresetLengths, mode: TimerMode): number {
  return { focus: preset.focusMinutes, short_break: preset.shortBreakMinutes, long_break: preset.longBreakMinutes }[mode]
}

/**
 * "Just this once" (D-35, D-150): the length of this one run, before it
 * starts, within its mode's range. The preset is not changed. Its own length
 * is no exception, so that ends it (D-177), unless `justOnce` says otherwise:
 * what Esc puts back is marked as it was.
 */
export function setPlannedMinutes(state: TimerState, minutes: unknown, context: TimerContext, justOnce?: boolean): Step {
  return act(state, context, (current) => {
    const { timer, preset } = current
    if (timer.countdown.status !== 'idle') {
      return TIMER_ERRORS.lengthLocked
    }
    const checked = validatePlannedMinutes(timer.mode, minutes)
    if (!checked.ok) {
      return checked.error
    }
    const once = (justOnce ?? checked.value !== usualMinutes(preset, timer.mode)) ? true : undefined
    if (once === current.justOnce && checked.value === timer.countdown.plannedMinutes) {
      return applied(current)
    }
    return applied({ ...current, timer: { ...timer, countdown: idle(checked.value) }, justOnce: once })
  })
}

/**
 * Chooses a tag, or no tag (null), during focus, before or during the
 * session (D-09); it stays chosen for the focus sessions after it (D-100).
 * Refused during a break, where the picker isn't shown, and for an ID that
 * isn't one of `tags` in use. Choosing the tag already chosen changes nothing.
 */
export function setTag(state: TimerState, tagId: string | null, tags: readonly Tag[], context: TimerContext): Step {
  return act(state, context, (current) => {
    if (current.timer.mode !== 'focus') {
      return TIMER_ERRORS.tagOnBreak
    }
    if (tagId !== null && tagInUse(tags, tagId) === undefined) {
      return TAG_WORDS.unknownTag
    }
    // Picked while a name waits, it isn't replaced once that name is looked up (D-178).
    const waiting = current.waiting === null || current.waiting.tagPicked ? current.waiting : { ...current.waiting, tagPicked: true }
    return tagId === current.tagId && waiting === current.waiting ? applied(current) : applied({ ...current, tagId, waiting })
  })
}

/**
 * Puts the name typed on the card (D-147), as it is kept (keptTaskName), in
 * any mode and status: the field stays open when a session ends while you
 * type (D-174). A run that ended meanwhile ends first, so its session keeps
 * the name as it was at that moment, and what is typed after it is the next
 * session's. Never refused: a letter typed is never lost.
 */
export function setTaskName(state: TimerState, typed: string, context: TimerContext): Step {
  const caughtUp = advanceTimer(state, context)
  const taskName = keptTaskName(typed)
  return taskName === caughtUp.state.taskName ? caughtUp : { ...caughtUp, state: { ...caughtUp.state, taskName } }
}

/**
 * Brings back the tag of the task just named (D-147, D-174), in any mode,
 * unlike setTag, which refuses a tag picked by hand on a break: the name can
 * be finished then too. Only one of `tags` in use; otherwise the tag on the
 * card stays. A run that ended meanwhile ends first, with its own tag.
 */
export function bringBackTag(state: TimerState, tagId: string, tags: readonly Tag[], context: TimerContext): Step {
  const caughtUp = advanceTimer(state, context)
  return tagId === caughtUp.state.tagId || tagInUse(tags, tagId) === undefined
    ? caughtUp
    : { ...caughtUp, state: { ...caughtUp.state, tagId } }
}

/** A finished session's task, to be worked on again. */
export type TaskAgain = Pick<SessionRecord, 'taskName' | 'tagId'>

/**
 * Work on this again (spec 3.5; D-172, D-179): the task and that session's own
 * tag come onto the card, with the note the task has. A tag that isn't one of
 * `tags` in use, or none, leaves the card without one; while they can't be read
 * (null) it is taken as it is, like the one on the card. Before a session and
 * on a break, but never during a session. `sessions` as in putTaskOnCard.
 */
export function workOnAgain(state: TimerState, { taskName, tagId }: TaskAgain, sessions: readonly NamedSession[], tags: readonly Tag[] | null, context: TimerContext): Step {
  const caughtUp = advanceTimer(state, context)
  if (caughtUp.state.timer.mode === 'focus' && runUnderWay(caughtUp.state)) {
    return { ...caughtUp, error: TIMER_ERRORS.sessionUnderWay }
  }
  const next = putTaskOnCard(caughtUp.state, keptTaskName(taskName), sessions, nowOf(context))
  return { ...caughtUp, state: { ...next, tagId: tags === null || tagInUse(tags, tagId) !== undefined ? tagId : null } }
}

/**
 * Start a session on a tag's page (spec 6.6; D-186): the tag is on the card,
 * and the task name is empty. The note that was there stays where it was, as
 * with Work on this again, and one written without a name is on the card
 * again. A break, on offer or under way, is skipped first, exactly as Skip
 * break does it. Refused during a session, and for a tag that isn't one of
 * `tags` in use.
 */
export function startWithTag(state: TimerState, tagId: string, tags: readonly Tag[], context: TimerContext): Step {
  const caughtUp = advanceTimer(state, context)
  if (caughtUp.ended !== null && caughtUp.ended.type !== 'break_ended') {
    return { ...caughtUp, error: TIMER_ERRORS.alreadyEnded } // A session ended only now: this step has to report that one.
  }
  const { timer } = caughtUp.state
  if (timer.mode === 'focus' && runUnderWay(caughtUp.state)) {
    return { ...caughtUp, error: TIMER_ERRORS.sessionUnderWay }
  }
  if (tagInUse(tags, tagId) === undefined) {
    return { ...caughtUp, error: TAG_WORDS.unknownTag }
  }
  const ready = timer.mode === 'focus' ? caughtUp : skipBreak(caughtUp.state, context)
  // Without a name there is no earlier task, so no session's note is looked for.
  return { ...ready, state: { ...putTaskOnCard(ready.state, '', [], nowOf(context)), tagId } }
}

/**
 * Writes in the note on the card (D-147, D-178), in any mode: `typed` is what
 * the field would say. A run that ended meanwhile ends first, so its session
 * gets the note as it was at that moment, and what is written after it is
 * written in its break.
 */
export function setNote(state: TimerState, typed: string, context: TimerContext): Step {
  const caughtUp = advanceTimer(state, context)
  const next = writeNote(caughtUp.state, typed, nowOf(context))
  return next === caughtUp.state ? caughtUp : { ...caughtUp, state: next }
}

/** You left the note: what is written from now on no longer goes to a session whose break is over (D-178). */
export function leaveNote(state: TimerState): TimerState {
  return state.follows !== null && state.timer.mode === 'focus' ? { ...state, follows: null, followsName: undefined } : state
}

/**
 * The drop rule (D-103): clears the chosen tag if it isn't one of `tags` in
 * use (it was deleted, here or in another tab), in any mode and status, a
 * running or paused session included, which is then saved with no tag.
 * `tags` null means they couldn't be read: the chosen tag is kept as it is,
 * never cleared on a guess. Returns the same state when nothing changes.
 *
 * Not an action the user takes on what they see, so it doesn't catch up with
 * the clock first: a run that ran out is still ended by the next tick, at the
 * moment it really ended (D-64).
 */
export function dropMissingTag(state: TimerState, tags: readonly Tag[] | null): TimerState {
  if (tags === null || state.tagId === null || tagInUse(tags, state.tagId) !== undefined) {
    return state
  }
  return { ...state, tagId: null }
}

/**
 * The other way round (D-186): `lost`, a tag that a delete took off the card,
 * is in use again, so it goes back on, in any mode and status. The caller
 * makes sure that nothing was picked since. Returns the same state while it
 * isn't in use.
 */
export function returnLostTag(state: TimerState, lost: string, tags: readonly Tag[] | null): TimerState {
  return state.tagId !== null || tagInUse(tags ?? [], lost) === undefined ? state : { ...state, tagId: lost }
}

/**
 * The tag of the session in progress (D-102, refined in the PR #12 review): a
 * focus session that is running or paused, and its chosen tag; null with a
 * ready focus timer, during a break (breaks have no tag) or with no tag
 * chosen. Deleting this tag is what the Tags page warns about: the current
 * session will then be saved without a tag.
 */
export function sessionTag(state: Pick<TimerState, 'tagId' | 'timer'>): string | null {
  const { timer } = state
  return timer.mode === 'focus' && timer.countdown.status !== 'idle' ? state.tagId : null
}

// --- Changing presets (D-90, D-91, D-150) ----------------------------------

/**
 * Why presets can't change now, in the words of the pop-out's greyed-out
 * switcher (D-90, D-121), or null when they can: only before a focus session
 * (D-150). While one is running or paused, during a break and while a break
 * is on offer, presets can't be picked, added, edited, moved or deleted.
 */
export function presetChangeRefusal(state: TimerState): string | null {
  if (state.timer.mode !== 'focus') {
    return PRESET_WORDS.breakUnderWay
  }
  return runUnderWay(state) ? PRESET_WORDS.focusUnderWay : null
}

/**
 * Runs a preset change on the timer the user was looking at, like act, but
 * only when presets can change (D-90): otherwise it is refused, and nothing
 * changes.
 */
function changePresets(
  state: TimerState,
  context: TimerContext,
  change: (current: TimerState, now: Instant) => TimerState | string,
): Step {
  return act(state, context, (current, now) => {
    const refusal = presetChangeRefusal(current)
    if (refusal !== null) {
      return refusal
    }
    const result = change(current, now)
    return typeof result === 'string' ? result : applied(result)
  })
}

/**
 * Picks a preset in use (D-90): the focus session on offer takes its length,
 * and the dots keep their count. Any pick ends a length for just this once,
 * the preset already in use included, and a new preset nobody touched goes
 * away, unless it is the one picked (D-177).
 */
export function switchPreset(state: TimerState, presetId: string, context: TimerContext): Step {
  return changePresets(state, context, (current) => {
    const preset = presetInUse(current.presets, presetId)
    if (preset === undefined) {
      return PRESET_WORDS.unknownPreset
    }
    if (preset.id === current.presetId) {
      return current.justOnce === true ? pickPreset(current, preset) : current
    }
    const { untouched } = current
    if (untouched !== undefined && untouched.id === presetId) {
      return pickPreset({ ...current, untouched: { ...untouched, before: current.presetId } }, preset)
    }
    return pickPreset(keptState(current), preset)
  })
}

/**
 * Adds a preset after the others and puts it in use (D-90, D-91). Refused with
 * 12 presets in use (D-151), or a draft that breaks a rule (the first message,
 * name first). Its ID comes from the context.
 */
export function addPreset(state: TimerState, draft: PresetDraft, context: TimerContext): Step {
  return changePresets(state, context, (current, now) => withNewPreset(keptState(current), draft, now, context.newId))
}

function withNewPreset(current: TimerState, draft: PresetDraft, now: Instant, newId: () => string): TimerState | string {
  if (presetsInUse(current.presets).length >= MAX_PRESETS) {
    return PRESET_WORDS.tooMany
  }
  const checked = checkPresetDraft(draft, current.presets, null)
  if (!checked.ok) {
    return firstError(checked.errors)
  }
  const id = newId()
  if (!isUuid(id) || current.presets.some((preset) => preset.id === id)) {
    throw new Error('A new preset needs an unused ID in UUID format.')
  }
  const createdAt = nextCreatedAt(current.presets, now)
  const added: Preset = {
    id,
    name: checked.value.name,
    ...lengthsOf(checked.value),
    deleted: false,
    order: nextOrder(current.presets, createdAt),
    createdAt,
    updatedAt: toUtcSecond(now),
  }
  return pickPreset({ ...current, presets: [...current.presets, added] }, added)
}

/**
 * Plus (handoff 4.3, D-177): "New preset", or "New preset 2", at 25, 5, 4 and
 * 15, in use at once. It isn't yours until something in it changes or a
 * session starts with it. While there is one like that, plus adds nothing,
 * and only makes sure that one is in use.
 */
export function newPreset(state: TimerState, context: TimerContext): Step {
  const { untouched } = state
  if (untouched !== undefined) {
    return state.presetId === untouched.id ? changePresets(state, context, (current) => current) : switchPreset(state, untouched.id, context)
  }
  return changePresets(state, context, (current, now) => {
    const draft: PresetDraft = { name: freeName(NEW_PRESET_NAME, current.presets), ...lengthsOf(POMODORO) }
    const added = withNewPreset(current, draft, now, context.newId)
    return typeof added === 'string' ? added : { ...added, untouched: { id: added.presetId, before: current.presetId } }
  })
}

/** The panel has closed, or the page with it: a new preset nobody touched goes away (keptState). In any mode: nothing else changes. */
export function dropUntouched(state: TimerState, context: TimerContext): Step {
  return act(state, context, (current) => applied(keptState(current)))
}

/**
 * Saves changes to a preset in use (D-90, D-91), which make a new one yours
 * (D-177). If it is the one in use, the focus session on offer follows, unless
 * it has a length for just this once. A save that changes nothing leaves
 * everything as it was, its time included.
 */
export function editPreset(state: TimerState, presetId: string, draft: PresetDraft, context: TimerContext): Step {
  return changePresets(state, context, (current, now) => {
    const preset = presetInUse(current.presets, presetId)
    if (preset === undefined) {
      return PRESET_WORDS.unknownPreset
    }
    const checked = checkPresetDraft(draft, current.presets, presetId)
    if (!checked.ok) {
      return firstError(checked.errors)
    }
    if (checked.value.name === preset.name && sameLengths(checked.value, preset)) {
      return current
    }
    const edited: Preset = { ...preset, name: checked.value.name, ...lengthsOf(checked.value), updatedAt: toUtcSecond(now) }
    const next: TimerState = {
      ...current,
      presets: current.presets.map((item) => (item.id === presetId ? edited : item)),
      untouched: current.untouched?.id === presetId ? undefined : current.untouched,
    }
    return presetId === current.presetId ? withPreset(next, edited) : next
  })
}

/**
 * Deletes a preset (D-90, D-91): it is kept with its deleted flag set, hidden
 * and not counted, so the deletion can sync. The only preset in use can't be
 * deleted. If it was in use, the first in the list is, and a length for just
 * this once stays (D-177). A new preset nobody touched was never saved, so it
 * just goes, with no deletion to save.
 */
export function deletePreset(state: TimerState, presetId: string, context: TimerContext): Step {
  return changePresets(state, context, (current, now) => {
    if (presetInUse(current.presets, presetId) === undefined) {
      return PRESET_WORDS.unknownPreset
    }
    if (presetsInUse(current.presets).length <= 1) {
      return PRESET_WORDS.onlyPreset
    }
    const neverSaved = current.untouched?.id === presetId
    const presets = neverSaved
      ? current.presets.filter((item) => item.id !== presetId)
      : current.presets.map((item) => (item.id === presetId ? { ...item, deleted: true, updatedAt: toUtcSecond(now) } : item))
    const left = presetsInUse(presets)
    // With no other left, a new one nobody touched can't go away any more, so it is yours.
    const untouched = neverSaved || left.length === 1 ? undefined : current.untouched
    const next: TimerState = { ...current, presets, untouched }
    return presetId === current.presetId ? withPreset(next, left[0]) : next
  })
}

/** A deleted preset, as Undo brings it back (D-152, D-177). */
export interface DeletedPreset {
  /** The preset as it was. */
  readonly preset: Preset
  /** Undo also puts it in use: it was, no other was picked since, and no session has started since. */
  readonly backInUse: boolean
  /** For a new one nobody had touched, as in UntouchedPreset; undefined for any other. */
  readonly before: string | undefined
}

/** What Undo would bring back after `presetId`, a preset in use on `before`, was deleted. */
export function deletedPreset(before: TimerState, presetId: string): DeletedPreset | null {
  const preset = presetInUse(before.presets, presetId)
  if (preset === undefined) {
    return null
  }
  const { untouched } = before
  return { preset, backInUse: before.presetId === presetId, before: untouched?.id === presetId ? untouched.before : undefined }
}

/**
 * Undo after Delete (D-152, D-177): the preset is back in its place in the
 * list, whatever changed around it, with a number if its name was taken
 * meanwhile. It is in use again only if `backInUse`, and only before a focus
 * session: at any other time nothing but the list changes, so a session, its
 * length and the preset in use stay as they are. Null, and then nothing
 * changes, when it is back already or there are 12 others.
 */
export function undoDelete(state: TimerState, { preset, backInUse, before }: DeletedPreset, context: TimerContext): TimerState | null {
  const stored = state.presets.find(({ id }) => id === preset.id)
  if (stored?.deleted === false || presetsInUse(state.presets).length >= MAX_PRESETS) {
    return null
  }
  // The stored one may have been given another number for its place (movedPreset).
  const back: Preset = { ...(stored ?? preset), name: freeName(preset.name, state.presets), deleted: false, updatedAt: toUtcSecond(nowOf(context)) }
  const presets =
    stored === undefined ? [...state.presets, back].sort(comparePresets) : state.presets.map((item) => (item === stored ? back : item))
  const next: TimerState = { ...state, presets, untouched: before === undefined ? state.untouched : { id: back.id, before } }
  return backInUse && presetChangeRefusal(state) === null ? withPreset(next, back) : next
}

/**
 * Moves a preset in use to place `toIndex` among the presets in use, counted
 * from 0 (D-151; movedPreset says how). The selection, the run on offer and a
 * one-off length stay as they are. Moving it to where it already is changes
 * nothing. A place that doesn't exist is a bug, not a refusal, and throws.
 */
export function movePreset(state: TimerState, presetId: string, toIndex: number, context: TimerContext): Step {
  return changePresets(state, context, (current, now) => {
    if (presetInUse(current.presets, presetId) === undefined) {
      return PRESET_WORDS.unknownPreset
    }
    const presets = movedPreset(current.presets, presetId, toIndex, now)
    return presets === current.presets ? current : { ...current, presets }
  })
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
    tagId: state.tagId,
    dots: Math.min(dotsShown(cycle, timer.mode, today), preset.longBreakAfter),
    longBreakAfter: preset.longBreakAfter,
    focusSession: focusSessionNumber(cycle, timer.mode, today, preset.longBreakAfter),
    today,
  }
}
