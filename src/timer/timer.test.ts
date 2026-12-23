import { describe, expect, it, vi } from 'vitest'
import {
  DEEP_WORK,
  DEEP_WORK_LENGTHS,
  ONLY_POMODORO,
  POMODORO_AND_DEEP_WORK,
  POMODORO_PRESET,
} from '../testing/presets.ts'
import { AZ_104, READING_DELETED, tagRecord, WRITING } from '../testing/tags.ts'
import { POMODORO, POMODORO_ID } from './defaults.ts'
import type { SessionRecord } from './session.ts'
import { TAG_WORDS } from './tags.ts'
import {
  advanceTimer,
  createTimerState,
  dropMissingTag,
  pauseTimer,
  resumeTimer,
  setPlannedMinutes,
  setTag,
  skipBreak,
  startTimer,
  type Step,
  stopFocus,
  switchPreset,
  TIMER_ERRORS,
  type TimerContext,
  type TimerState,
  viewTimer,
  withStoredPresets,
} from './timer.ts'

const SECOND = 1000
const MINUTE = 60 * SECOND
const HOUR = 60 * MINUTE

const TORONTO = 'America/Toronto'
const KOLKATA = 'Asia/Kolkata'

/** Tuesday 2026-12-08, 09:00 in Toronto (14:00 UTC). */
const T0 = Date.parse('2026-12-08T14:00:00Z')

/** T0 plus minutes and seconds. */
const at = (minutes: number, seconds = 0): number => T0 + minutes * MINUTE + seconds * SECOND

const iso = (instant: number): string => new Date(instant).toISOString()

let sessionIds = 0

/** A third tag, for changing tags mid-session. */
const CODING = tagRecord(4, 'Coding')

/** The tags in use in these tests. */
const TAGS = [AZ_104, WRITING, CODING]

/** The inputs for one operation: a fixed time and an explicit zone (Toronto unless named). */
function ctx(now: number, timeZone = TORONTO): TimerContext {
  return { now, timeZone, newId: () => `session-${++sessionIds}` }
}

/** The state after an action that must be applied. */
function ok(step: Step): TimerState {
  expect(step.error).toBeNull()
  return step.state
}

/** The record from a step that must have saved a session. Every record is also checked for valid stretches. */
function saved(step: Step): SessionRecord {
  if (step.ended?.type !== 'focus_saved') {
    throw new Error(`Expected a saved session, got ${JSON.stringify(step.ended)}`)
  }
  expectValidStretches(step.ended.record)
  return step.ended.record
}

/**
 * Spec 9 and 14 (D-63): stretches lie inside the session, in order, don't
 * overlap, add up exactly to the focused time, which is at most the planned
 * length.
 */
function expectValidStretches(record: SessionRecord): void {
  const startedAt = Date.parse(record.startedAt)
  const endedAt = Date.parse(record.endedAt)
  expect(record.stretches.length).toBeGreaterThan(0)
  let previousEnd = startedAt
  let totalMs = 0
  for (const stretch of record.stretches) {
    const start = Date.parse(stretch.start)
    const end = Date.parse(stretch.end)
    expect(start).toBeGreaterThanOrEqual(previousEnd)
    expect(end).toBeGreaterThan(start)
    totalMs += end - start
    previousEnd = end
  }
  expect(previousEnd).toBeLessThanOrEqual(endedAt)
  expect(totalMs).toBe(record.focusedSeconds * 1000)
  expect(record.focusedSeconds).toBeLessThanOrEqual(record.plannedMinutes * 60)
}

/** Starts the idle run at `from` and lets it run to zero, with no pause. */
function completeRun(state: TimerState, from: number, timeZone = TORONTO): Step {
  const running = ok(startTimer(state, ctx(from, timeZone)))
  const { plannedMinutes } = viewTimer(running, ctx(from, timeZone))
  return advanceTimer(running, ctx(from + plannedMinutes * MINUTE, timeZone))
}

/** Starts a focus session at `from` and stops it after `minutes` of running. */
function focusThenStop(state: TimerState, from: number, minutes: number): Step {
  const running = ok(startTimer(state, ctx(from)))
  return stopFocus(running, ctx(from + minutes * MINUTE))
}

/**
 * Completes `count` focus sessions back to back from `from`, skipping any
 * short break offered in between. Returns the state after the last one ends
 * (its break on offer) and that time.
 */
function completeSessions(state: TimerState, from: number, count: number, timeZone = TORONTO): { state: TimerState; now: number } {
  let current = state
  let now = from
  for (let i = 0; i < count; i += 1) {
    if (current.timer.mode !== 'focus') {
      current = ok(skipBreak(current, ctx(now, timeZone)))
    }
    const step = completeRun(current, now, timeZone)
    now = Date.parse(saved(step).endedAt)
    current = step.state
  }
  return { state: current, now }
}

describe('focus session lifecycle: idle → running ⇄ paused → ended (spec 3.2)', () => {
  it('starts idle on the preset length, then runs, pauses and resumes', () => {
    const idle = createTimerState(ONLY_POMODORO)
    expect(viewTimer(idle, ctx(at(0)))).toEqual({
      mode: 'focus',
      status: 'idle',
      plannedMinutes: 25,
      elapsedSeconds: 0,
      remainingSeconds: 1500,
      progress: 0,
      tagId: null,
      dots: 0,
      longBreakAfter: 4,
      focusSession: 1,
      today: '2026-12-08',
    })

    const running = ok(startTimer(idle, ctx(at(0))))
    expect(viewTimer(running, ctx(at(1))).status).toBe('running')
    const paused = ok(pauseTimer(running, ctx(at(1))))
    expect(viewTimer(paused, ctx(at(2))).status).toBe('paused')
    const resumed = ok(resumeTimer(paused, ctx(at(2))))
    expect(viewTimer(resumed, ctx(at(3)))).toMatchObject({ status: 'running', elapsedSeconds: 120 })
  })

  it('refuses actions that do not fit the current state, and leaves the state as it was', () => {
    const idle = createTimerState(ONLY_POMODORO)
    const running = ok(startTimer(idle, ctx(at(0))))
    const paused = ok(pauseTimer(running, ctx(at(5))))
    const now = ctx(at(6))

    const refused: [Step, TimerState, string][] = [
      [pauseTimer(idle, now), idle, TIMER_ERRORS.notRunning],
      [resumeTimer(idle, now), idle, TIMER_ERRORS.notPaused],
      [stopFocus(idle, now), idle, TIMER_ERRORS.stopBeforeStart],
      [startTimer(running, now), running, TIMER_ERRORS.alreadyStarted],
      [resumeTimer(running, now), running, TIMER_ERRORS.notPaused],
      [skipBreak(running, now), running, TIMER_ERRORS.skipOnFocus],
      [startTimer(paused, now), paused, TIMER_ERRORS.alreadyStarted],
      [pauseTimer(paused, now), paused, TIMER_ERRORS.notRunning],
    ]
    for (const [step, before, error] of refused) {
      expect(step).toEqual({ state: before, ended: null, error })
      expect(step.state).toBe(before)
    }
  })

  it('refuses a preset out of range, and a list with no preset in use', () => {
    expect(() => createTimerState([{ ...POMODORO_PRESET, focusMinutes: 10 }])).toThrow(
      new RangeError('Focus length must be from 15 to 180 minutes.'),
    )
    expect(() => createTimerState([])).toThrow(new RangeError('At least one preset must be in use.'))
    expect(() => createTimerState([{ ...POMODORO_PRESET, deleted: true }])).toThrow(RangeError)
  })

  it('starts on the preset named, or on the first in use if it is missing or deleted (D-93)', () => {
    expect(createTimerState(POMODORO_AND_DEEP_WORK, DEEP_WORK.id)).toMatchObject({ presetId: DEEP_WORK.id, preset: DEEP_WORK_LENGTHS })
    expect(createTimerState(POMODORO_AND_DEEP_WORK)).toMatchObject({ presetId: POMODORO_ID, preset: POMODORO })
    expect(createTimerState(POMODORO_AND_DEEP_WORK, crypto.randomUUID())).toMatchObject({ presetId: POMODORO_ID })
    const pomodoroDeleted = [{ ...POMODORO_PRESET, deleted: true }, DEEP_WORK]
    expect(createTimerState(pomodoroDeleted, POMODORO_ID)).toMatchObject({ presetId: DEEP_WORK.id, preset: DEEP_WORK_LENGTHS })
  })
})

describe('the 15-minute threshold (D-07)', () => {
  it('discards a session with 14:59 focused: nothing is saved and no ID is made', () => {
    const running = ok(startTimer(createTimerState(ONLY_POMODORO), ctx(at(0))))
    const newId = vi.fn(() => 'unused')

    const step = stopFocus(running, { now: at(14, 59), timeZone: TORONTO, newId })

    expect(step.error).toBeNull()
    expect(step.ended).toEqual({ type: 'focus_discarded', outcome: 'stopped_early', focusedSeconds: 899 })
    expect(newId).not.toHaveBeenCalled()
  })

  it('saves a session with exactly 15:00 focused, as a record in the spec 10.1 shape', () => {
    const running = ok(startTimer(createTimerState(ONLY_POMODORO), ctx(at(0))))
    const newId = vi.fn(() => '5f0c6a8e-2b1d-4c3e-9f7a-1d2e3f4a5b6c')

    const record = saved(stopFocus(running, { now: at(15), timeZone: TORONTO, newId }))

    expect(newId).toHaveBeenCalledTimes(1)
    // toEqual also fails on extra fields: no userId or receivedAt until phase 3.
    expect(record).toEqual({
      id: '5f0c6a8e-2b1d-4c3e-9f7a-1d2e3f4a5b6c',
      taskName: '',
      tagId: null,
      note: '',
      deleted: false,
      changedAt: null,
      startedAt: '2026-12-08T14:00:00.000Z',
      endedAt: '2026-12-08T14:15:00.000Z',
      localDate: '2026-12-08',
      timeZone: 'America/Toronto',
      utcOffsetMinutes: -300,
      plannedMinutes: 25,
      focusedSeconds: 900,
      stretches: [{ start: '2026-12-08T14:00:00.000Z', end: '2026-12-08T14:15:00.000Z' }],
      outcome: 'stopped_early',
    })
  })

  it('sums focused time across several pauses: 14:59 is discarded, 15:00 is saved', () => {
    // Runs 5:00, paused 10 min, runs 5:00, paused 3 min, then runs 4:59 or 5:00 and is stopped.
    function session(lastRunSeconds: number): Step {
      let state = ok(startTimer(createTimerState(ONLY_POMODORO), ctx(at(0))))
      state = ok(pauseTimer(state, ctx(at(5))))
      state = ok(resumeTimer(state, ctx(at(15))))
      state = ok(pauseTimer(state, ctx(at(20))))
      state = ok(resumeTimer(state, ctx(at(23))))
      return stopFocus(state, ctx(at(23, lastRunSeconds)))
    }

    expect(session(299).ended).toEqual({ type: 'focus_discarded', outcome: 'stopped_early', focusedSeconds: 899 })

    const record = saved(session(300))
    expect(record.focusedSeconds).toBe(900)
    expect(record.endedAt).toBe(iso(at(28)))
    expect(record.stretches).toEqual([
      { start: iso(at(0)), end: iso(at(5)) },
      { start: iso(at(15)), end: iso(at(20)) },
      { start: iso(at(23)), end: iso(at(28)) },
    ])
  })
})

describe('auto-end after 60 minutes paused (D-13, D-64)', () => {
  /** A focus session started at T0 and paused after `minutes` of focus. */
  function pausedAfter(minutes: number): TimerState {
    const running = ok(startTimer(createTimerState(ONLY_POMODORO), ctx(at(0))))
    return ok(pauseTimer(running, ctx(at(minutes))))
  }

  it('is still paused at 59:59, and can be resumed then', () => {
    const paused = pausedAfter(20)

    expect(advanceTimer(paused, ctx(at(79, 59)))).toEqual({ state: paused, ended: null, error: null })
    expect(viewTimer(paused, ctx(at(79, 59))).status).toBe('paused')
    const resumed = ok(resumeTimer(paused, ctx(at(79, 59))))
    expect(viewTimer(resumed, ctx(at(80))).status).toBe('running')
  })

  it('ends at exactly 60:00 paused, and saves the session when 15+ minutes were focused', () => {
    const step = advanceTimer(pausedAfter(20), ctx(at(80)))

    expect(saved(step)).toMatchObject({
      outcome: 'auto_ended',
      endedAt: iso(at(80)),
      focusedSeconds: 1200,
      stretches: [{ start: iso(at(0)), end: iso(at(20)) }],
    })
    // No break follows: the pause counted as the break (D-65).
    expect(viewTimer(step.state, ctx(at(80)))).toMatchObject({ mode: 'focus', status: 'idle' })
  })

  it('ends at exactly 60:00 paused, and discards the session when under 15 minutes were focused', () => {
    const step = advanceTimer(pausedAfter(10), ctx(at(70)))

    expect(step.ended).toEqual({ type: 'focus_discarded', outcome: 'auto_ended', focusedSeconds: 600 })
    expect(viewTimer(step.state, ctx(at(70)))).toMatchObject({ mode: 'focus', status: 'idle', plannedMinutes: 25 })
  })

  it('ends when the 60 minutes ran out, however late that is noticed', () => {
    const fiveHoursLater = at(20) + 5 * HOUR

    expect(saved(advanceTimer(pausedAfter(20), ctx(fiveHoursLater))).endedAt).toBe(iso(at(80)))
  })

  it('records the auto-end and refuses a Resume pressed after the 60 minutes', () => {
    const step = resumeTimer(pausedAfter(20), ctx(at(95)))

    expect(step.error).toBe(TIMER_ERRORS.alreadyEnded)
    expect(saved(step)).toMatchObject({ outcome: 'auto_ended', endedAt: iso(at(80)) })
  })
})

describe('completion: ends at the real zero moment (D-64)', () => {
  it('completes when the countdown reaches zero, not a second before', () => {
    const running = ok(startTimer(createTimerState(ONLY_POMODORO), ctx(at(0))))

    expect(advanceTimer(running, ctx(at(24, 59))).ended).toBeNull()
    expect(saved(advanceTimer(running, ctx(at(25))))).toMatchObject({
      outcome: 'completed',
      endedAt: iso(at(25)),
      focusedSeconds: 1500,
    })
  })

  it('records the real zero moment when the next call comes 2 hours later (laptop asleep)', () => {
    // Runs 10 min, paused 2 min, then resumed: the countdown reaches zero at 27:00.
    let state = ok(startTimer(createTimerState(ONLY_POMODORO), ctx(at(0))))
    state = ok(pauseTimer(state, ctx(at(10))))
    state = ok(resumeTimer(state, ctx(at(12))))

    const record = saved(advanceTimer(state, ctx(at(27) + 2 * HOUR)))

    expect(record).toMatchObject({
      outcome: 'completed',
      startedAt: iso(at(0)),
      endedAt: iso(at(27)),
      focusedSeconds: 1500,
      stretches: [
        { start: iso(at(0)), end: iso(at(10)) },
        { start: iso(at(12)), end: iso(at(27)) },
      ],
    })
  })

  it('records the completion and refuses a Pause pressed after zero', () => {
    const running = ok(startTimer(createTimerState(ONLY_POMODORO), ctx(at(0))))

    const step = pauseTimer(running, ctx(at(30)))

    expect(step.error).toBe(TIMER_ERRORS.alreadyEnded)
    expect(saved(step)).toMatchObject({ outcome: 'completed', endedAt: iso(at(25)) })
    expect(viewTimer(step.state, ctx(at(30)))).toMatchObject({ mode: 'short_break', status: 'idle' })
  })

  it('never runs past the planned length', () => {
    const running = ok(startTimer(createTimerState(ONLY_POMODORO), ctx(at(0))))

    expect(viewTimer(running, ctx(at(40)))).toMatchObject({ elapsedSeconds: 1500, remainingSeconds: 0, progress: 1 })
  })
})

describe('Stop (stopped_early)', () => {
  it('ends a paused session at the moment Stop is pressed, without counting the pause', () => {
    let state = ok(startTimer(createTimerState(ONLY_POMODORO), ctx(at(0))))
    state = ok(pauseTimer(state, ctx(at(20))))

    expect(saved(stopFocus(state, ctx(at(50))))).toMatchObject({
      outcome: 'stopped_early',
      endedAt: iso(at(50)),
      focusedSeconds: 1200,
      stretches: [{ start: iso(at(0)), end: iso(at(20)) }],
    })
  })
})

describe('what comes next (D-61)', () => {
  it('after Stop with 15+ minutes focused, offers the break', () => {
    const step = focusThenStop(createTimerState(ONLY_POMODORO), at(0), 15)

    expect(step.ended?.type).toBe('focus_saved')
    expect(viewTimer(step.state, ctx(at(15)))).toMatchObject({ mode: 'short_break', status: 'idle', plannedMinutes: 5 })
  })

  it('after Stop with under 15 minutes focused, goes straight back to a fresh focus timer, which keeps the chosen tag (D-100)', () => {
    const tagged = ok(setTag(createTimerState(ONLY_POMODORO), AZ_104.id, TAGS, ctx(at(0))))

    const step = focusThenStop(tagged, at(0), 14)

    expect(step.ended?.type).toBe('focus_discarded')
    expect(viewTimer(step.state, ctx(at(14)))).toMatchObject({
      mode: 'focus',
      status: 'idle',
      plannedMinutes: 25,
      elapsedSeconds: 0,
      tagId: AZ_104.id,
    })
  })

  it('after a completed session, offers the break; after the break, a fresh focus timer', () => {
    const offered = completeRun(createTimerState(ONLY_POMODORO), at(0)).state
    expect(viewTimer(offered, ctx(at(25)))).toMatchObject({ mode: 'short_break', status: 'idle' })

    const afterBreak = completeRun(offered, at(25))
    expect(viewTimer(afterBreak.state, ctx(at(30)))).toMatchObject({ mode: 'focus', status: 'idle', plannedMinutes: 25 })
  })
})

describe('breaks (spec 3.3; D-07, D-30, D-64)', () => {
  /** The short break offered after a focus session completed at 25:00. */
  const offeredShortBreak = (): TimerState => completeRun(createTimerState(ONLY_POMODORO), at(0)).state

  it('waits to be started, can pause and resume, and ends at zero with no record', () => {
    const offered = offeredShortBreak()
    // Breaks never start on their own: an hour later it is still waiting.
    expect(advanceTimer(offered, ctx(at(85)))).toEqual({ state: offered, ended: null, error: null })

    let state = ok(startTimer(offered, ctx(at(30))))
    state = ok(pauseTimer(state, ctx(at(32))))
    state = ok(resumeTimer(state, ctx(at(40))))
    // 2 minutes ran before the pause, so the 5-minute break reaches zero 3 minutes after resuming.
    expect(advanceTimer(state, ctx(at(42, 59))).ended).toBeNull()
    const step = advanceTimer(state, ctx(at(43)))

    expect(step.ended).toEqual({ type: 'break_ended', mode: 'short_break', outcome: 'completed', endedAt: at(43) })
    expect(viewTimer(step.state, ctx(at(43)))).toMatchObject({ mode: 'focus', status: 'idle', plannedMinutes: 25 })
  })

  it.each(['idle', 'running', 'paused'] as const)('Skip break ends it while %s', (status) => {
    let state = offeredShortBreak()
    if (status !== 'idle') {
      state = ok(startTimer(state, ctx(at(30))))
    }
    if (status === 'paused') {
      state = ok(pauseTimer(state, ctx(at(31))))
    }

    const step = skipBreak(state, ctx(at(32)))

    expect(step.error).toBeNull()
    expect(step.ended).toEqual({ type: 'break_ended', mode: 'short_break', outcome: 'skipped', endedAt: at(32) })
    expect(viewTimer(step.state, ctx(at(32)))).toMatchObject({ mode: 'focus', status: 'idle' })
  })

  it('ends a break paused for 60 minutes, however late that is noticed', () => {
    let state = ok(startTimer(offeredShortBreak(), ctx(at(30))))
    state = ok(pauseTimer(state, ctx(at(31))))
    // Ended when the 60-minute pause ran out, however late that is noticed (D-64).
    const autoEnded = { type: 'break_ended', mode: 'short_break', outcome: 'auto_ended', endedAt: at(91) }

    expect(advanceTimer(state, ctx(at(90, 59))).ended).toBeNull()
    expect(advanceTimer(state, ctx(at(91))).ended).toEqual(autoEnded)
    expect(advanceTimer(state, ctx(at(31) + 6 * HOUR)).ended).toEqual(autoEnded)
  })

  it('Stop is refused during a break', () => {
    const offered = offeredShortBreak()

    expect(stopFocus(offered, ctx(at(26)))).toEqual({ state: offered, ended: null, error: TIMER_ERRORS.stopOnBreak })
  })
})

describe('inline length change (D-35)', () => {
  it('changes only the next run, before it starts, and never the preset', () => {
    const presets = structuredClone(ONLY_POMODORO)
    const edited = ok(setPlannedMinutes(createTimerState(presets), 50, ctx(at(0))))
    expect(viewTimer(edited, ctx(at(0)))).toMatchObject({ plannedMinutes: 50, remainingSeconds: 3000 })

    const step = completeRun(edited, at(0))
    expect(saved(step)).toMatchObject({ plannedMinutes: 50, focusedSeconds: 3000, endedAt: iso(at(50)) })

    const nextFocus = ok(skipBreak(step.state, ctx(at(50))))
    expect(viewTimer(nextFocus, ctx(at(50))).plannedMinutes).toBe(25)
    expect(nextFocus.preset).toEqual(POMODORO)
    expect(nextFocus.presets).toEqual(ONLY_POMODORO)
    expect(presets).toEqual(ONLY_POMODORO)
  })

  it('cannot be changed once the run has started, running or paused', () => {
    const running = ok(startTimer(createTimerState(ONLY_POMODORO), ctx(at(0))))
    const paused = ok(pauseTimer(running, ctx(at(5))))

    expect(setPlannedMinutes(running, 50, ctx(at(1)))).toEqual({ state: running, ended: null, error: TIMER_ERRORS.lengthLocked })
    expect(setPlannedMinutes(paused, 50, ctx(at(6)))).toEqual({ state: paused, ended: null, error: TIMER_ERRORS.lengthLocked })
  })

  it('is checked against the range of the run’s own mode', () => {
    const focus = createTimerState(ONLY_POMODORO)
    expect(setPlannedMinutes(focus, 14, ctx(at(0))).error).toBe('Focus length must be from 15 to 180 minutes.')
    expect(setPlannedMinutes(focus, 181, ctx(at(0))).error).toBe('Focus length must be from 15 to 180 minutes.')
    expect(setPlannedMinutes(focus, 25.5, ctx(at(0))).error).toBe('Focus length must be a whole number of minutes.')
    expect(setPlannedMinutes(focus, '30', ctx(at(0))).error).toBe('Focus length must be a number.')
    expect(viewTimer(ok(setPlannedMinutes(focus, 180, ctx(at(0)))), ctx(at(0))).plannedMinutes).toBe(180)

    const shortBreak = completeRun(focus, at(0)).state
    expect(setPlannedMinutes(shortBreak, 31, ctx(at(25))).error).toBe('Short break must be from 1 to 30 minutes.')
    expect(viewTimer(ok(setPlannedMinutes(shortBreak, 30, ctx(at(25)))), ctx(at(25))).plannedMinutes).toBe(30)

    const { state: longBreak, now } = completeSessions(focus, at(0), 4)
    expect(longBreak.timer.mode).toBe('long_break')
    expect(setPlannedMinutes(longBreak, 61, ctx(now)).error).toBe('Long break must be from 5 to 60 minutes.')
    expect(setPlannedMinutes(longBreak, 4, ctx(now)).error).toBe('Long break must be from 5 to 60 minutes.')
    expect(viewTimer(ok(setPlannedMinutes(longBreak, 60, ctx(now))), ctx(now)).plannedMinutes).toBe(60)
  })

  it('changes one break only: the next break is back to the preset length', () => {
    const edited = ok(setPlannedMinutes(completeRun(createTimerState(ONLY_POMODORO), at(0)).state, 10, ctx(at(25))))

    const afterBreak = completeRun(edited, at(25))
    expect(afterBreak.ended).toMatchObject({ type: 'break_ended', mode: 'short_break', outcome: 'completed' })

    const nextBreak = completeRun(afterBreak.state, at(35)).state
    expect(viewTimer(nextBreak, ctx(at(60)))).toMatchObject({ mode: 'short_break', plannedMinutes: 5 })
  })
})

describe('choosing a tag (D-09, D-100)', () => {
  it('can be set before the session and changed or cleared during it, running or paused', () => {
    let state = ok(setTag(createTimerState(ONLY_POMODORO), AZ_104.id, TAGS, ctx(at(0))))
    state = ok(startTimer(state, ctx(at(0))))
    state = ok(setTag(state, WRITING.id, TAGS, ctx(at(5))))
    expect(viewTimer(state, ctx(at(5))).tagId).toBe(WRITING.id)
    state = ok(pauseTimer(state, ctx(at(10))))
    state = ok(setTag(state, null, TAGS, ctx(at(11))))
    expect(viewTimer(state, ctx(at(11))).tagId).toBeNull()
    state = ok(setTag(state, CODING.id, TAGS, ctx(at(12))))
    state = ok(resumeTimer(state, ctx(at(12))))

    // Saved with the tag chosen when it ends.
    expect(saved(advanceTimer(state, ctx(at(27)))).tagId).toBe(CODING.id)
  })

  it('saves a session untagged when "No tag" was chosen during it', () => {
    let state = ok(setTag(createTimerState(ONLY_POMODORO), AZ_104.id, TAGS, ctx(at(0))))
    state = ok(startTimer(state, ctx(at(0))))
    state = ok(setTag(state, null, TAGS, ctx(at(5))))

    expect(saved(advanceTimer(state, ctx(at(25)))).tagId).toBeNull()
  })

  it('is refused for breaks, offered or running, where the picker is not shown', () => {
    const offered = completeRun(createTimerState(ONLY_POMODORO), at(0)).state
    const running = ok(startTimer(offered, ctx(at(25))))

    expect(setTag(offered, AZ_104.id, TAGS, ctx(at(25)))).toEqual({ state: offered, ended: null, error: TIMER_ERRORS.tagOnBreak })
    expect(setTag(running, AZ_104.id, TAGS, ctx(at(26)))).toEqual({ state: running, ended: null, error: TIMER_ERRORS.tagOnBreak })
    expect(setTag(running, null, TAGS, ctx(at(26))).error).toBe(TIMER_ERRORS.tagOnBreak)
    expect(TIMER_ERRORS.tagOnBreak).toBe('Breaks have no tag.')
  })

  it("refuses an ID that isn't a tag in use: deleted, unknown, or with no tags at all", () => {
    const ready = createTimerState(ONLY_POMODORO)
    const refused = { state: ready, ended: null, error: TAG_WORDS.unknownTag }

    expect(setTag(ready, READING_DELETED.id, [...TAGS, READING_DELETED], ctx(at(0)))).toEqual(refused)
    expect(setTag(ready, tagRecord(99, 'Elsewhere').id, TAGS, ctx(at(0)))).toEqual(refused)
    expect(setTag(ready, AZ_104.id, [], ctx(at(0)))).toEqual(refused)
    expect(TAG_WORDS.unknownTag).toBe("That tag doesn't exist.")
    // "No tag" needs no tag list.
    expect(ok(setTag(ready, null, [], ctx(at(0))))).toBe(ready)
  })

  it('choosing the tag already chosen changes nothing, so it is not a step', () => {
    const tagged = ok(setTag(createTimerState(ONLY_POMODORO), AZ_104.id, TAGS, ctx(at(0))))
    expect(ok(setTag(tagged, AZ_104.id, TAGS, ctx(at(1))))).toBe(tagged)
  })

  it('is refused after the session ended, even when the end is only noticed then', () => {
    let state = ok(setTag(createTimerState(ONLY_POMODORO), AZ_104.id, TAGS, ctx(at(0))))
    state = ok(startTimer(state, ctx(at(0))))

    const step = setTag(state, WRITING.id, TAGS, ctx(at(26)))

    expect(step.error).toBe(TIMER_ERRORS.alreadyEnded)
    expect(saved(step).tagId).toBe(AZ_104.id)
  })
})

describe('the chosen tag carries over to the next focus session (D-100)', () => {
  const taggedReady = () => ok(setTag(createTimerState(ONLY_POMODORO), AZ_104.id, TAGS, ctx(at(0))))

  it('after a completed session: the break on offer, the break running, and the focus timer after it keep it; the view shows it in every mode', () => {
    const ended = completeRun(taggedReady(), at(0))
    expect(saved(ended).tagId).toBe(AZ_104.id)
    expect(viewTimer(ended.state, ctx(at(25)))).toMatchObject({ mode: 'short_break', status: 'idle', tagId: AZ_104.id })

    const breakRunning = ok(startTimer(ended.state, ctx(at(25))))
    expect(viewTimer(breakRunning, ctx(at(26)))).toMatchObject({ mode: 'short_break', status: 'running', tagId: AZ_104.id })

    const next = completeRun(ended.state, at(25)).state
    expect(viewTimer(next, ctx(at(30)))).toMatchObject({ mode: 'focus', status: 'idle', tagId: AZ_104.id })
    // And the session after it is saved with it, with nothing chosen again.
    expect(saved(completeRun(next, at(30))).tagId).toBe(AZ_104.id)
  })

  it('after Skip break, after Stop at 15+ minutes, and after a long break', () => {
    const skipped = ok(skipBreak(completeRun(taggedReady(), at(0)).state, ctx(at(25))))
    expect(viewTimer(skipped, ctx(at(25)))).toMatchObject({ mode: 'focus', tagId: AZ_104.id })

    const stopped = focusThenStop(taggedReady(), at(0), 20)
    expect(saved(stopped).tagId).toBe(AZ_104.id)
    expect(stopped.state.tagId).toBe(AZ_104.id)

    const four = completeSessions(taggedReady(), at(0), 4)
    expect(four.state.timer.mode).toBe('long_break')
    const afterLong = completeRun(four.state, four.now).state
    expect(viewTimer(afterLong, ctx(four.now + 15 * MINUTE))).toMatchObject({ mode: 'focus', dots: 0, tagId: AZ_104.id })
  })

  it('after an auto-ended session (D-65), and on a new day', () => {
    let state = ok(startTimer(taggedReady(), ctx(at(0))))
    state = ok(pauseTimer(state, ctx(at(20))))
    const autoEnded = advanceTimer(state, ctx(at(80)))
    expect(saved(autoEnded)).toMatchObject({ outcome: 'auto_ended', tagId: AZ_104.id })
    expect(autoEnded.state.tagId).toBe(AZ_104.id)

    const nextMorning = at(24 * 60)
    expect(viewTimer(autoEnded.state, ctx(nextMorning))).toMatchObject({ mode: 'focus', dots: 0, tagId: AZ_104.id, today: '2026-12-09' })
  })

  it('a fresh timer has no tag; a preset switch keeps the chosen one', () => {
    expect(createTimerState(POMODORO_AND_DEEP_WORK).tagId).toBeNull()
    const switched = ok(switchPreset(ok(setTag(createTimerState(POMODORO_AND_DEEP_WORK), AZ_104.id, TAGS, ctx(at(0)))), DEEP_WORK.id, ctx(at(1))))
    expect(switched).toMatchObject({ presetId: DEEP_WORK.id, tagId: AZ_104.id })
  })
})

describe('the task name on the card (S4, T3, D-147)', () => {
  const TASK = 'Reply to emails'
  /** A fresh timer with a task name. */
  const ready = (): TimerState => ({ ...createTimerState(POMODORO_AND_DEEP_WORK), taskName: TASK })

  it('a new timer has no task name, and a session finished on it is saved without one', () => {
    const state = createTimerState(ONLY_POMODORO)
    expect(state.taskName).toBe('')
    const running = ok(startTimer(state, ctx(at(0))))
    expect(saved(stopFocus(running, ctx(at(20))))).toMatchObject({ taskName: '', note: '', deleted: false, changedAt: null })
  })

  it('a finished session gets the name on the card when it ends, however it ends; its note stays empty', () => {
    const running = ok(startTimer(ready(), ctx(at(0))))
    const paused = ok(pauseTimer(running, ctx(at(16))))
    const ends: readonly Step[] = [
      stopFocus(running, ctx(at(20))),
      advanceTimer(running, ctx(at(25))),
      advanceTimer(paused, ctx(at(16 + 60))),
    ]
    expect(ends.map((step) => saved(step).outcome)).toEqual(['stopped_early', 'completed', 'auto_ended'])
    for (const step of ends) {
      expect(saved(step)).toMatchObject({ taskName: TASK, note: '', deleted: false, changedAt: null })
    }
    // Changed during the session: the name when it ends counts, as with the tag.
    const renamed = { ...running, taskName: 'Plan the week' }
    expect(saved(stopFocus(renamed, ctx(at(20)))).taskName).toBe('Plan the week')
  })

  it('stays, step by step: pause, resume, stop, the break on offer, the break, its end, and the next session', () => {
    let state = ready()
    const step = (next: Step): void => {
      state = next.state
      expect(state.taskName).toBe(TASK)
    }
    step(startTimer(state, ctx(at(0))))
    step(pauseTimer(state, ctx(at(5))))
    step(resumeTimer(state, ctx(at(6))))
    step(stopFocus(state, ctx(at(26))))
    expect(state.timer).toMatchObject({ mode: 'short_break', countdown: { status: 'idle' } })
    step(startTimer(state, ctx(at(27))))
    step(advanceTimer(state, ctx(at(40))))
    expect(state.timer).toMatchObject({ mode: 'focus', countdown: { status: 'idle' } })
    step(startTimer(state, ctx(at(41))))
    step(advanceTimer(state, ctx(at(70))))
    expect(state.timer.mode).toBe('short_break')
    step(skipBreak(state, ctx(at(71))))
  })

  it('stays after a discarded session, an auto-end, a length edit, a tag, a preset change and a deleted tag', () => {
    const running = ok(startTimer(ready(), ctx(at(0))))
    const discarded = stopFocus(running, ctx(at(3)))
    expect(discarded.ended).toMatchObject({ type: 'focus_discarded' })
    expect(discarded.state.taskName).toBe(TASK)
    const autoEnded = advanceTimer(ok(pauseTimer(running, ctx(at(16)))), ctx(at(100)))
    expect(autoEnded.state).toMatchObject({ taskName: TASK, timer: { mode: 'focus' } })
    expect(ok(setPlannedMinutes(ready(), 50, ctx(at(0)))).taskName).toBe(TASK)
    const tagged = ok(setTag(ready(), AZ_104.id, TAGS, ctx(at(0))))
    expect(tagged.taskName).toBe(TASK)
    expect(ok(switchPreset(tagged, DEEP_WORK.id, ctx(at(0)))).taskName).toBe(TASK)
    expect(dropMissingTag(tagged, [])).toMatchObject({ taskName: TASK, tagId: null })
  })

  it('stays on a new day', () => {
    const offered = stopFocus(ok(startTimer(ready(), ctx(at(0)))), ctx(at(20))).state
    const nextDay = at(24 * 60 + 20)
    expect(ok(skipBreak(offered, ctx(nextDay))).taskName).toBe(TASK)
  })
})

describe('the drop rule: a chosen tag no longer in use is cleared (D-103)', () => {
  const deleted = { ...AZ_104, deleted: true }
  const taggedReady = () => ok(setTag(createTimerState(ONLY_POMODORO), AZ_104.id, TAGS, ctx(at(0))))

  /** The chosen tag in every mode and status: ready, running, paused, a break on offer, running and paused. */
  function everyState(): readonly [string, TimerState][] {
    const ready = taggedReady()
    const running = ok(startTimer(ready, ctx(at(0))))
    const paused = ok(pauseTimer(running, ctx(at(5))))
    const offered = completeRun(ready, at(0)).state
    const breakRunning = ok(startTimer(offered, ctx(at(25))))
    const breakPaused = ok(pauseTimer(breakRunning, ctx(at(26))))
    return [
      ['focus ready', ready],
      ['focus running', running],
      ['focus paused', paused],
      ['a break on offer', offered],
      ['a break running', breakRunning],
      ['a break paused', breakPaused],
    ]
  }

  it.each(everyState())('clears it with %s, changing nothing else', (_name, state) => {
    expect(dropMissingTag(state, [deleted, WRITING])).toEqual({ ...state, tagId: null })
    expect(dropMissingTag(state, [WRITING])).toEqual({ ...state, tagId: null })
    expect(dropMissingTag(state, [])).toEqual({ ...state, tagId: null })
  })

  it.each(everyState())("keeps it with %s when the tags couldn't be read, or it is still in use: the same state", (_name, state) => {
    expect(dropMissingTag(state, null)).toBe(state)
    expect(dropMissingTag(state, TAGS)).toBe(state)
    expect(dropMissingTag({ ...state, tagId: null }, [])).toEqual({ ...state, tagId: null })
  })

  it('a running session whose tag was dropped is saved with no tag', () => {
    const running = dropMissingTag(ok(startTimer(taggedReady(), ctx(at(0)))), [deleted])
    const ended = advanceTimer(running, ctx(at(25)))
    expect(saved(ended).tagId).toBeNull()
    expect(viewTimer(ended.state, ctx(at(25)))).toMatchObject({ mode: 'short_break', tagId: null })
  })
})

describe('long-break cycle (spec 3.4; D-60, D-62)', () => {
  it('offers the long break after 4 counted sessions; skipping a short break keeps the count', () => {
    let state = createTimerState(ONLY_POMODORO)
    let now = at(0)
    const offered: string[] = []
    const dots: number[] = []
    for (let i = 1; i <= 4; i += 1) {
      const step = completeRun(state, now)
      now = Date.parse(saved(step).endedAt)
      offered.push(step.state.timer.mode)
      dots.push(viewTimer(step.state, ctx(now)).dots)
      state = step.state
      if (state.timer.mode === 'short_break') {
        state = ok(skipBreak(state, ctx(now)))
        expect(viewTimer(state, ctx(now)).dots).toBe(i)
      }
    }

    expect(offered).toEqual(['short_break', 'short_break', 'short_break', 'long_break'])
    expect(dots).toEqual([1, 2, 3, 4])
    expect(viewTimer(state, ctx(now)).plannedMinutes).toBe(15)
  })

  it('counts a session stopped early with 20 minutes focused', () => {
    const three = completeSessions(createTimerState(ONLY_POMODORO), at(0), 3)
    const focus = ok(skipBreak(three.state, ctx(three.now)))

    const step = focusThenStop(focus, three.now, 20)

    expect(saved(step).outcome).toBe('stopped_early')
    expect(step.state.timer.mode).toBe('long_break')
    expect(viewTimer(step.state, ctx(three.now + 20 * MINUTE)).dots).toBe(4)
  })

  it('does not count a discarded session', () => {
    const three = completeSessions(createTimerState(ONLY_POMODORO), at(0), 3)
    const focus = ok(skipBreak(three.state, ctx(three.now)))

    const discarded = focusThenStop(focus, three.now, 10)
    expect(discarded.ended?.type).toBe('focus_discarded')
    expect(viewTimer(discarded.state, ctx(three.now + 10 * MINUTE))).toMatchObject({ mode: 'focus', dots: 3 })

    const fourth = completeRun(discarded.state, three.now + 10 * MINUTE)
    expect(fourth.state.timer.mode).toBe('long_break')
  })

  it('resets the count when the long break is taken', () => {
    const four = completeSessions(createTimerState(ONLY_POMODORO), at(0), 4)

    const afterLongBreak = completeRun(four.state, four.now)
    expect(afterLongBreak.ended).toMatchObject({ type: 'break_ended', mode: 'long_break', outcome: 'completed' })
    expect(viewTimer(afterLongBreak.state, ctx(four.now + 15 * MINUTE)).dots).toBe(0)

    const next = completeRun(afterLongBreak.state, four.now + 15 * MINUTE)
    expect(next.state.timer.mode).toBe('short_break')
    expect(viewTimer(next.state, ctx(four.now + 40 * MINUTE)).dots).toBe(1)
  })

  it('resets the count when the long break is skipped', () => {
    const four = completeSessions(createTimerState(ONLY_POMODORO), at(0), 4)

    const skipped = skipBreak(four.state, ctx(four.now))
    expect(skipped.ended).toEqual({ type: 'break_ended', mode: 'long_break', outcome: 'skipped', endedAt: four.now })
    expect(viewTimer(skipped.state, ctx(four.now)).dots).toBe(0)

    const next = completeRun(skipped.state, four.now)
    expect(next.state.timer.mode).toBe('short_break')
    expect(viewTimer(next.state, ctx(four.now + 25 * MINUTE)).dots).toBe(1)
  })

  it('starts each local date with empty dots', () => {
    const two = completeSessions(createTimerState(ONLY_POMODORO), at(0), 2)
    expect(viewTimer(two.state, ctx(two.now)).dots).toBe(2)

    // Wednesday 2026-12-09, 08:00 in Toronto. The short break still on offer keeps its dots (D-67)...
    const nextMorning = Date.parse('2026-12-09T13:00:00Z')
    expect(viewTimer(two.state, ctx(nextMorning)).dots).toBe(2)

    // ...and the next focus timer shows the new date's empty dots.
    const focus = ok(skipBreak(two.state, ctx(nextMorning)))
    expect(viewTimer(focus, ctx(nextMorning)).dots).toBe(0)
    const step = completeRun(focus, nextMorning)
    expect(saved(step).localDate).toBe('2026-12-09')
    expect(step.state.timer.mode).toBe('short_break')
    expect(viewTimer(step.state, ctx(nextMorning + 25 * MINUTE)).dots).toBe(1)
  })

  it('counts a 23:55 → 00:20 session toward the day it started', () => {
    // Three sessions from 22:00 on Tuesday 2026-12-08 in Toronto (03:00 UTC on the 9th).
    const three = completeSessions(createTimerState(ONLY_POMODORO), Date.parse('2026-12-09T03:00:00Z'), 3)
    const focus = ok(skipBreak(three.state, ctx(three.now)))

    // The fourth starts at 23:55 on the 8th and reaches zero at 00:20 on the 9th.
    const step = completeRun(focus, Date.parse('2026-12-09T04:55:00Z'))

    expect(saved(step)).toMatchObject({
      localDate: '2026-12-08',
      startedAt: '2026-12-09T04:55:00.000Z',
      endedAt: '2026-12-09T05:20:00.000Z',
    })
    // It filled the 4th dot of the 8th, so the long break is offered, and
    // during the break the dots stay as the session left them (D-67)...
    expect(step.state.timer.mode).toBe('long_break')
    expect(viewTimer(step.state, ctx(Date.parse('2026-12-09T05:20:00Z'))).dots).toBe(4)
    // ...then the next focus timer shows the 9th, which starts with empty dots.
    const next = ok(skipBreak(step.state, ctx(Date.parse('2026-12-09T05:21:00Z'))))
    expect(viewTimer(next, ctx(Date.parse('2026-12-09T05:21:00Z'))).dots).toBe(0)
  })
})

describe('after an auto-ended session, the pause counts as the break (D-65)', () => {
  /** Starts a focus session at `from`, pauses it after `minutes` of focus, and lets the 60-minute pause run out. */
  function autoEndAfter(state: TimerState, from: number, minutes: number): Step {
    let current = ok(startTimer(state, ctx(from)))
    current = ok(pauseTimer(current, ctx(from + minutes * MINUTE)))
    return advanceTimer(current, ctx(from + (minutes + 60) * MINUTE))
  }

  it('saves a session auto-ended with 15+ minutes focused and offers no break: a fresh focus timer starts', () => {
    const step = autoEndAfter(createTimerState(ONLY_POMODORO), at(0), 20)

    expect(saved(step)).toMatchObject({ outcome: 'auto_ended', focusedSeconds: 1200, endedAt: iso(at(80)) })
    expect(viewTimer(step.state, ctx(at(80)))).toMatchObject({
      mode: 'focus',
      status: 'idle',
      plannedMinutes: 25,
      elapsedSeconds: 0,
      tagId: null,
      dots: 1,
    })
  })

  it('resets the count when the session fills the 4th dot (a long break was due)', () => {
    const three = completeSessions(createTimerState(ONLY_POMODORO), at(0), 3)
    const focus = ok(skipBreak(three.state, ctx(three.now)))
    const endedAt = three.now + 80 * MINUTE

    const step = autoEndAfter(focus, three.now, 20)

    expect(saved(step).outcome).toBe('auto_ended')
    expect(viewTimer(step.state, ctx(endedAt))).toMatchObject({ mode: 'focus', status: 'idle', dots: 0 })
    // The cycle starts again: the next counted session fills the 1st dot and a short break follows.
    const next = completeRun(step.state, endedAt)
    expect(next.state.timer.mode).toBe('short_break')
    expect(viewTimer(next.state, ctx(endedAt + 25 * MINUTE)).dots).toBe(1)
  })

  it('keeps the count when a short break was due', () => {
    const two = completeSessions(createTimerState(ONLY_POMODORO), at(0), 2)
    const focus = ok(skipBreak(two.state, ctx(two.now)))
    const endedAt = two.now + 80 * MINUTE

    const step = autoEndAfter(focus, two.now, 20)

    expect(saved(step).outcome).toBe('auto_ended')
    expect(viewTimer(step.state, ctx(endedAt))).toMatchObject({ mode: 'focus', status: 'idle', dots: 3 })
    // The next counted session fills the 4th dot, so the long break follows.
    const next = completeRun(step.state, endedAt)
    expect(next.state.timer.mode).toBe('long_break')
  })

  it('discards a session auto-ended with under 15 minutes focused, and leaves the count as it was', () => {
    const two = completeSessions(createTimerState(ONLY_POMODORO), at(0), 2)
    const focus = ok(skipBreak(two.state, ctx(two.now)))

    const step = autoEndAfter(focus, two.now, 10)

    expect(step.ended).toEqual({ type: 'focus_discarded', outcome: 'auto_ended', focusedSeconds: 600 })
    expect(viewTimer(step.state, ctx(two.now + 70 * MINUTE))).toMatchObject({ mode: 'focus', status: 'idle', dots: 2 })
  })

  it('still offers the break after a completed or stopped-early session', () => {
    const running = ok(startTimer(createTimerState(ONLY_POMODORO), ctx(at(0))))
    const paused = ok(pauseTimer(running, ctx(at(20))))

    const completed = advanceTimer(running, ctx(at(25)))
    const stopped = stopFocus(paused, ctx(at(30)))
    const autoEnded = advanceTimer(paused, ctx(at(80)))

    expect(saved(completed).outcome).toBe('completed')
    expect(viewTimer(completed.state, ctx(at(25)))).toMatchObject({ mode: 'short_break', status: 'idle', dots: 1 })
    expect(saved(stopped).outcome).toBe('stopped_early')
    expect(viewTimer(stopped.state, ctx(at(30)))).toMatchObject({ mode: 'short_break', status: 'idle', dots: 1 })
    expect(saved(autoEnded).outcome).toBe('auto_ended')
    expect(viewTimer(autoEnded.state, ctx(at(80)))).toMatchObject({ mode: 'focus', status: 'idle', dots: 1 })
  })
})

describe('remaining time and progress come from timestamps (spec 3.3)', () => {
  it('stays exact with no calls for minutes (a background tab) and across a pause', () => {
    let state = ok(startTimer(createTimerState(ONLY_POMODORO), ctx(at(0))))
    // No call at all for 10 minutes.
    expect(viewTimer(state, ctx(at(10)))).toMatchObject({ elapsedSeconds: 600, remainingSeconds: 900, progress: 0.4 })

    state = ok(pauseTimer(state, ctx(at(10))))
    expect(viewTimer(state, ctx(at(30)))).toMatchObject({ elapsedSeconds: 600, remainingSeconds: 900, progress: 0.4 })

    state = ok(resumeTimer(state, ctx(at(30))))
    expect(viewTimer(state, ctx(at(35)))).toMatchObject({ elapsedSeconds: 900, remainingSeconds: 600, progress: 0.6 })
  })

  it('works in whole seconds of the device clock', () => {
    const state = ok(startTimer(createTimerState(ONLY_POMODORO), ctx(at(0) + 999)))
    expect(viewTimer(state, ctx(at(0, 1) + 998)).elapsedSeconds).toBe(1)

    expect(saved(stopFocus(state, ctx(at(15) + 500)))).toMatchObject({
      startedAt: '2026-12-08T14:00:00.000Z',
      endedAt: '2026-12-08T14:15:00.000Z',
      focusedSeconds: 900,
    })
  })
})

describe('time zones (spec 4, D-10)', () => {
  it("the view's today is the device's local date, not the UTC date, and changes at local midnight (D-82)", () => {
    const state = createTimerState(ONLY_POMODORO)

    // 21:30 in Toronto on 2026-12-10 is already 02:30 on 2026-12-11 in UTC.
    expect(viewTimer(state, ctx(Date.parse('2026-12-11T02:30:00Z'))).today).toBe('2026-12-10')
    // 23:59:59 and 00:00:00 in Toronto.
    expect(viewTimer(state, ctx(Date.parse('2026-12-11T04:59:59Z'))).today).toBe('2026-12-10')
    expect(viewTimer(state, ctx(Date.parse('2026-12-11T05:00:00Z'))).today).toBe('2026-12-11')
    // The same instant is already 2026-12-11 in Kolkata.
    expect(viewTimer(state, ctx(Date.parse('2026-12-10T20:00:00Z'), KOLKATA)).today).toBe('2026-12-11')
  })

  it('Toronto 2026-03-08: a session across the spring-forward change keeps its start date and offset', () => {
    // Starts 01:50 EST; at 02:00 clocks jump to 03:00 EDT; it ends at 03:15 EDT after 25 real minutes.
    const record = saved(completeRun(createTimerState(ONLY_POMODORO), Date.parse('2026-03-08T06:50:00Z')))

    expect(record).toMatchObject({
      startedAt: '2026-03-08T06:50:00.000Z',
      endedAt: '2026-03-08T07:15:00.000Z',
      localDate: '2026-03-08',
      timeZone: TORONTO,
      utcOffsetMinutes: -300,
      focusedSeconds: 1500,
    })
  })

  it('Toronto 2026-03-08: a session started after the change has the daylight offset', () => {
    const record = saved(completeRun(createTimerState(ONLY_POMODORO), Date.parse('2026-03-08T07:10:00Z')))

    expect(record).toMatchObject({ localDate: '2026-03-08', utcOffsetMinutes: -240 })
  })

  it('Toronto 2026-11-01: a session across the fall-back change keeps its start date and offset', () => {
    // Starts 01:50 EDT; at 02:00 EDT clocks go back to 01:00 EST; it ends at 01:15 EST after 25 real minutes.
    const record = saved(completeRun(createTimerState(ONLY_POMODORO), Date.parse('2026-11-01T05:50:00Z')))

    expect(record).toMatchObject({
      startedAt: '2026-11-01T05:50:00.000Z',
      endedAt: '2026-11-01T06:15:00.000Z',
      localDate: '2026-11-01',
      utcOffsetMinutes: -240,
      focusedSeconds: 1500,
    })
  })

  it('Toronto 2026-11-01: a session started in the repeated hour has the standard offset', () => {
    // 06:30 UTC is the second 01:30 of the night, now EST.
    const record = saved(completeRun(createTimerState(ONLY_POMODORO), Date.parse('2026-11-01T06:30:00Z')))

    expect(record).toMatchObject({ localDate: '2026-11-01', utcOffsetMinutes: -300 })
  })

  it('Asia/Kolkata: +05:30, and a 23:55 → 00:20 session is dated the day it started', () => {
    const record = saved(completeRun(createTimerState(ONLY_POMODORO), Date.parse('2026-12-08T18:25:00Z'), KOLKATA))

    expect(record).toMatchObject({
      startedAt: '2026-12-08T18:25:00.000Z',
      endedAt: '2026-12-08T18:50:00.000Z',
      localDate: '2026-12-08',
      timeZone: KOLKATA,
      utcOffsetMinutes: 330,
    })
  })

  it('keeps the zone from the start when the device zone changes mid-session (travel)', () => {
    // Starts 17:00 Tuesday in Toronto, which is already 03:30 Wednesday in Kolkata.
    const start = Date.parse('2026-12-08T22:00:00Z')
    let state = ok(startTimer(createTimerState(ONLY_POMODORO), ctx(start, TORONTO)))
    state = ok(pauseTimer(state, ctx(start + 10 * MINUTE, KOLKATA)))
    state = ok(resumeTimer(state, ctx(start + 12 * MINUTE, KOLKATA)))

    const record = saved(advanceTimer(state, ctx(start + 27 * MINUTE, KOLKATA)))

    expect(record).toMatchObject({ localDate: '2026-12-08', timeZone: TORONTO, utcOffsetMinutes: -300 })
  })

  it('refuses to start a focus session in an unknown time zone', () => {
    const state = createTimerState(ONLY_POMODORO)

    expect(startTimer(state, ctx(at(0), 'Not/A_Zone'))).toEqual({ state, ended: null, error: TIMER_ERRORS.unknownTimeZone })
  })
})

describe('running stretches (D-63)', () => {
  it('records one stretch per running period, inside the session, in order, adding up to the focused time', () => {
    // Runs 4, paused 1, runs 6, paused 30, runs 10, paused 2, then runs the last 5 minutes to zero.
    let state = ok(startTimer(createTimerState(ONLY_POMODORO), ctx(at(0))))
    state = ok(pauseTimer(state, ctx(at(4))))
    state = ok(resumeTimer(state, ctx(at(5))))
    state = ok(pauseTimer(state, ctx(at(11))))
    state = ok(resumeTimer(state, ctx(at(41))))
    state = ok(pauseTimer(state, ctx(at(51))))
    state = ok(resumeTimer(state, ctx(at(53))))

    const record = saved(advanceTimer(state, ctx(at(60))))

    expect(record).toMatchObject({ startedAt: iso(at(0)), endedAt: iso(at(58)), focusedSeconds: 1500 })
    expect(record.stretches).toEqual([
      { start: iso(at(0)), end: iso(at(4)) },
      { start: iso(at(5)), end: iso(at(11)) },
      { start: iso(at(41)), end: iso(at(51)) },
      { start: iso(at(53)), end: iso(at(58)) },
    ])
  })

  it('leaves no stretch for a running period shorter than a second', () => {
    let state = ok(startTimer(createTimerState(ONLY_POMODORO), ctx(at(0))))
    state = ok(pauseTimer(state, ctx(at(10))))
    state = ok(resumeTimer(state, ctx(at(10) + 200)))
    state = ok(pauseTimer(state, ctx(at(10) + 900)))
    state = ok(resumeTimer(state, ctx(at(11))))

    const record = saved(advanceTimer(state, ctx(at(26))))

    expect(record.stretches).toEqual([
      { start: iso(at(0)), end: iso(at(10)) },
      { start: iso(at(11)), end: iso(at(26)) },
    ])
  })
})

describe('the device clock going backwards', () => {
  it('never shows a negative elapsed time or more than the planned time remaining', () => {
    const running = ok(startTimer(createTimerState(ONLY_POMODORO), ctx(at(10))))
    expect(viewTimer(running, ctx(at(5)))).toMatchObject({ elapsedSeconds: 0, remainingSeconds: 1500, progress: 0 })

    const paused = ok(pauseTimer(running, ctx(at(20))))
    expect(viewTimer(paused, ctx(at(0)))).toMatchObject({ elapsedSeconds: 600, remainingSeconds: 900 })
  })

  it('keeps the record valid when the clock is set back 30 minutes mid-session', () => {
    // Runs from 0:00; 10 minutes in, the clock is set back 30 minutes, so it reads -20:00.
    // The timer can't know how much time really passed, so it counts none until the
    // clock passes its last event (0:00) again; nothing goes negative.
    let state = ok(startTimer(createTimerState(ONLY_POMODORO), ctx(at(0))))
    state = ok(pauseTimer(state, ctx(at(-20))))
    state = ok(resumeTimer(state, ctx(at(-19))))

    const record = saved(advanceTimer(state, ctx(at(25))))

    expect(record).toMatchObject({ startedAt: iso(at(0)), endedAt: iso(at(25)), focusedSeconds: 1500 })
    expect(record.stretches).toEqual([{ start: iso(at(0)), end: iso(at(25)) }])
  })

  it('does not end a pause early when the clock goes back during it', () => {
    let state = ok(startTimer(createTimerState(ONLY_POMODORO), ctx(at(0))))
    state = ok(pauseTimer(state, ctx(at(20))))

    expect(advanceTimer(state, ctx(at(-100))).ended).toBeNull()
    expect(viewTimer(state, ctx(at(-100)))).toMatchObject({ status: 'paused', elapsedSeconds: 1200 })
    expect(saved(advanceTimer(state, ctx(at(80)))).endedAt).toBe(iso(at(80)))
  })

  it('a session stopped at a time before its start has zero focused time and is discarded', () => {
    const running = ok(startTimer(createTimerState(ONLY_POMODORO), ctx(at(10))))

    expect(stopFocus(running, ctx(at(5))).ended).toEqual({ type: 'focus_discarded', outcome: 'stopped_early', focusedSeconds: 0 })
  })
})

describe('the presets read only later (D-172, D-176)', () => {
  /** A timer loaded without its stored presets, on Pomodoro as it comes. */
  const madeUp = createTimerState(ONLY_POMODORO)
  const LONGER = { ...POMODORO_PRESET, focusMinutes: 45 }

  it('a run nobody touched takes the stored length', () => {
    const state = withStoredPresets(madeUp, [LONGER, DEEP_WORK], POMODORO_ID)
    expect(viewTimer(state, ctx(T0)).plannedMinutes).toBe(45)
    expect(state.presets).toEqual([LONGER, DEEP_WORK])
    expect(viewTimer(withStoredPresets(madeUp, POMODORO_AND_DEEP_WORK, DEEP_WORK.id), ctx(T0)).plannedMinutes).toBe(DEEP_WORK_LENGTHS.focusMinutes)
  })

  it('a length set for just this once stays, and so does a run under way (A3)', () => {
    const once = ok(setPlannedMinutes(madeUp, 40, ctx(T0)))
    const kept = withStoredPresets(once, [LONGER, DEEP_WORK], POMODORO_ID)
    expect(viewTimer(kept, ctx(T0)).plannedMinutes).toBe(40)
    expect(kept.preset.focusMinutes).toBe(45)

    const running = ok(startTimer(once, ctx(T0)))
    const paused = ok(pauseTimer(running, ctx(at(5))))
    for (const state of [running, paused]) {
      expect(withStoredPresets(state, [LONGER, DEEP_WORK], POMODORO_ID).timer).toBe(state.timer)
    }
  })

  it('changes nothing when they are the ones it already has', () => {
    const tagged = ok(setTag(madeUp, AZ_104.id, TAGS, ctx(T0)))
    expect(withStoredPresets(tagged, ONLY_POMODORO, POMODORO_ID)).toEqual(tagged)
  })
})
