import { describe, expect, it } from 'vitest'
import { ONLY_POMODORO } from '../testing/presets.ts'
import {
  ALERT_WINDOW_MS,
  ALERT_WORDS,
  alertFor,
  END_TIMER_MARGIN_MS,
  type EndingKind,
  endingKind,
  endTimerDelay,
  NO_ALERT,
  type NotificationState,
  notificationText,
  runEndsAt,
  runStartedBy,
  shouldAskAtStart,
  whenEnded,
} from './alerts.ts'
import type { SessionRecord } from './session.ts'
import {
  advanceTimer,
  createTimerState,
  pauseTimer,
  resumeTimer,
  skipBreak,
  startTimer,
  type Step,
  stopFocus,
  type TimerContext,
  type TimerEnd,
  type TimerState,
} from './timer.ts'

// Spec 6.2 and 14, "Alerts" (D-111 to D-113): which run endings alert, and
// how; when the end timer fires; what the notification says; when Start
// asks for the notification permission.

const SECOND = 1000
const MINUTE = 60 * SECOND

/** Friday 2026-12-18, 09:00 in Toronto (14:00 UTC). */
const T0 = Date.parse('2026-12-18T14:00:00Z')
const at = (minutes: number, seconds = 0): number => T0 + minutes * MINUTE + seconds * SECOND

function ctx(now: number): TimerContext {
  return { now, timeZone: 'America/Toronto', newId: () => crypto.randomUUID() }
}

function ok(step: Step): TimerState {
  expect(step.error).toBeNull()
  return step.state
}

/** The end a step must report. */
function endOf(step: Step): TimerEnd {
  if (step.ended === null) {
    throw new Error('Expected the step to end a run.')
  }
  return step.ended
}

const fresh = (): TimerState => createTimerState(ONLY_POMODORO)

/** A 25-minute focus session started at T0 and run to zero: the step that ends it. */
const focusCompleted = (): Step => advanceTimer(ok(startTimer(fresh(), ctx(at(0)))), ctx(at(25)))

/** The short break after it, started at 25:00 and run to zero at 30:00. */
function breakCompleted(): Step {
  const offered = focusCompleted().state
  return advanceTimer(ok(startTimer(offered, ctx(at(25)))), ctx(at(30)))
}

describe('endingKind: how a run ended, as the alert sees it', () => {
  it('names each ending the timer logic reports', () => {
    const running = ok(startTimer(fresh(), ctx(at(0))))
    const breakRunning = ok(startTimer(focusCompleted().state, ctx(at(25))))
    const pausedBreak = ok(pauseTimer(breakRunning, ctx(at(26))))
    const cases: [TimerEnd, EndingKind][] = [
      [endOf(focusCompleted()), 'focus_completed'],
      [endOf(breakCompleted()), 'break_completed'],
      // Stop at 15+ minutes saves the session; under 15 it is the Discard prompt's Discard (D-74).
      [endOf(stopFocus(running, ctx(at(15)))), 'stopped'],
      [endOf(stopFocus(running, ctx(at(14, 59)))), 'discarded'],
      [endOf(skipBreak(breakRunning, ctx(at(27)))), 'skipped'],
      // 60 minutes paused, a counted session and a discarded one, and a break (D-13, D-64).
      [endOf(advanceTimer(ok(pauseTimer(running, ctx(at(20)))), ctx(at(80)))), 'auto_ended'],
      [endOf(advanceTimer(ok(pauseTimer(running, ctx(at(5)))), ctx(at(65)))), 'auto_ended'],
      [endOf(advanceTimer(pausedBreak, ctx(at(86)))), 'auto_ended'],
    ]
    for (const [ended, kind] of cases) {
      expect(endingKind(ended)).toBe(kind)
    }
  })
})

describe('whenEnded: when the run really ended (D-64)', () => {
  it('is when the countdown reached zero, however late the step came', () => {
    const running = ok(startTimer(fresh(), ctx(at(0))))
    expect(whenEnded(endOf(advanceTimer(running, ctx(at(40)))))).toBe(at(25))
    const breakRunning = ok(startTimer(focusCompleted().state, ctx(at(25))))
    expect(whenEnded(endOf(advanceTimer(breakRunning, ctx(at(31, 30)))))).toBe(at(30))
  })

  it('is when Skip break was pressed, in whole seconds, and null for a discarded session', () => {
    const breakRunning = ok(startTimer(focusCompleted().state, ctx(at(25))))
    expect(whenEnded(endOf(skipBreak(breakRunning, ctx(at(27) + 400))))).toBe(at(27))
    expect(whenEnded(endOf(skipBreak(focusCompleted().state, ctx(at(26) + 999))))).toBe(at(26))
    expect(whenEnded(endOf(stopFocus(ok(startTimer(fresh(), ctx(at(0)))), ctx(at(3)))))).toBeNull()
  })
})

describe('alertFor: the alert rule (D-111)', () => {
  const KINDS: readonly EndingKind[] = ['focus_completed', 'break_completed', 'stopped', 'skipped', 'discarded', 'auto_ended']
  const LATENESS = [119_999, 120_000, 120_001] as const
  const PERMISSIONS: readonly NotificationState[] = ['default', 'granted', 'denied', 'unsupported']
  const ENDED_AT = at(25)

  /** Every combination, each with what spec 6.2 says should happen. */
  const cases = KINDS.flatMap((kind) =>
    [false, true].flatMap((replayed) =>
      LATENESS.flatMap((late) =>
        [true, false].flatMap((chimeOn) =>
          PERMISSIONS.flatMap((permission) =>
            [true, false].flatMap((tabFocused) =>
              [false, true].map((popOutOpen) => {
                const countdownReachedZero = kind === 'focus_completed' || kind === 'break_completed'
                const due = countdownReachedZero && !replayed && late <= 120_000
                return {
                  input: { kind, endedAt: ENDED_AT, noticedAt: ENDED_AT + late, replayed, chimeOn, permission, tabFocused, popOutOpen },
                  expected: { chime: due && chimeOn, notify: due && permission === 'granted' && !tabFocused && !popOutOpen },
                }
              }),
            ),
          ),
        ),
      ),
    ),
  )

  it('covers every ending × live/replayed × 119 999 / 120 000 / 120 001 ms × Chime on/off × permission × focus × pop-out', () => {
    expect(cases).toHaveLength(6 * 2 * 3 * 2 * 4 * 2 * 2)
    for (const { input, expected } of cases) {
      expect({ input, alert: alertFor(input) }).toEqual({ input, alert: expected })
    }
  })

  it('alerts for a countdown that reached zero, noticed live up to exactly 2:00 late, and not 1 ms later', () => {
    expect(ALERT_WINDOW_MS).toBe(120_000)
    const live = { endedAt: ENDED_AT, replayed: false, chimeOn: true, permission: 'granted', tabFocused: false, popOutOpen: false } as const
    for (const kind of ['focus_completed', 'break_completed'] as const) {
      expect(alertFor({ ...live, kind, noticedAt: ENDED_AT })).toEqual({ chime: true, notify: true })
      expect(alertFor({ ...live, kind, noticedAt: ENDED_AT + 120_000 })).toEqual({ chime: true, notify: true })
      expect(alertFor({ ...live, kind, noticedAt: ENDED_AT + 120_001 })).toEqual(NO_ALERT)
      // Hours later: a laptop waking from sleep.
      expect(alertFor({ ...live, kind, noticedAt: ENDED_AT + 3 * 60 * MINUTE })).toEqual(NO_ALERT)
    }
  })

  it('never alerts for Stop, Skip break, Discard or an auto-end, even noticed at once with everything allowed', () => {
    for (const kind of ['stopped', 'skipped', 'discarded', 'auto_ended'] as const) {
      expect(alertFor({ kind, endedAt: ENDED_AT, noticedAt: ENDED_AT, replayed: false, chimeOn: true, permission: 'granted', tabFocused: false, popOutOpen: false })).toEqual(
        NO_ALERT,
      )
    }
  })

  it('never alerts for an end found while replaying a saved or handed-over timer (D-66), however recent', () => {
    expect(
      alertFor({ kind: 'focus_completed', endedAt: ENDED_AT, noticedAt: ENDED_AT, replayed: true, chimeOn: true, permission: 'granted', tabFocused: false, popOutOpen: false }),
    ).toEqual(NO_ALERT)
  })

  it('Chime off silences the chime only; the notification needs the permission and another window in front', () => {
    const base = { kind: 'focus_completed', endedAt: ENDED_AT, noticedAt: ENDED_AT + SECOND, replayed: false } as const
    expect(alertFor({ ...base, chimeOn: false, permission: 'granted', tabFocused: false, popOutOpen: false })).toEqual({ chime: false, notify: true })
    expect(alertFor({ ...base, chimeOn: true, permission: 'granted', tabFocused: true, popOutOpen: false })).toEqual({ chime: true, notify: false })
    // Blocked or unsupported: the chime still plays (D-113).
    expect(alertFor({ ...base, chimeOn: true, permission: 'denied', tabFocused: false, popOutOpen: false })).toEqual({ chime: true, notify: false })
    expect(alertFor({ ...base, chimeOn: true, permission: 'unsupported', tabFocused: false, popOutOpen: false })).toEqual({ chime: true, notify: false })
    expect(alertFor({ ...base, chimeOn: true, permission: 'default', tabFocused: false, popOutOpen: false })).toEqual({ chime: true, notify: false })
  })

  it('shows no notification while the pop-out is open, and the chime still plays (D-120)', () => {
    const base = { endedAt: ENDED_AT, noticedAt: ENDED_AT + SECOND, replayed: false, permission: 'granted', tabFocused: false } as const
    for (const kind of ['focus_completed', 'break_completed'] as const) {
      expect(alertFor({ ...base, kind, chimeOn: true, popOutOpen: true })).toEqual({ chime: true, notify: false })
      expect(alertFor({ ...base, kind, chimeOn: false, popOutOpen: true })).toEqual(NO_ALERT)
      expect(alertFor({ ...base, kind, chimeOn: true, popOutOpen: false })).toEqual({ chime: true, notify: true })
    }
    // Closed again: the next end notifies as before.
    expect(alertFor({ ...base, kind: 'focus_completed', chimeOn: true, popOutOpen: false, tabFocused: true })).toEqual({ chime: true, notify: false })
  })

  it('never alerts without the end time (a discarded session has none)', () => {
    expect(alertFor({ kind: 'focus_completed', endedAt: null, noticedAt: ENDED_AT, replayed: false, chimeOn: true, permission: 'granted', tabFocused: false, popOutOpen: false })).toEqual(
      NO_ALERT,
    )
  })
})

describe('the end timer: when it fires (D-111)', () => {
  it('is set only while a countdown runs: not before Start, not while paused, not for a run on offer', () => {
    expect(runEndsAt(fresh())).toBeNull()
    expect(endTimerDelay(fresh(), at(0))).toBeNull()
    const paused = ok(pauseTimer(ok(startTimer(fresh(), ctx(at(0)))), ctx(at(5))))
    expect(endTimerDelay(paused, at(6))).toBeNull()
    expect(endTimerDelay(focusCompleted().state, at(25))).toBeNull()
  })

  it('fires at the end moment plus a small margin, from whenever it is set', () => {
    const running = ok(startTimer(fresh(), ctx(at(0))))
    expect(runEndsAt(running)).toBe(at(25))
    expect(endTimerDelay(running, at(0))).toBe(25 * MINUTE + END_TIMER_MARGIN_MS)
    // Set later, as for a running timer restored by a reload or Use here.
    expect(endTimerDelay(running, at(10, 30) + 250)).toBe(14 * MINUTE + 30 * SECOND - 250 + END_TIMER_MARGIN_MS)
  })

  it('counts pauses: only running time uses up the length', () => {
    let state = ok(startTimer(fresh(), ctx(at(0))))
    state = ok(pauseTimer(state, ctx(at(10))))
    state = ok(resumeTimer(state, ctx(at(17))))
    // 10 minutes ran before a 7-minute pause, so it reaches zero at 32:00, 15 minutes after resuming.
    expect(runEndsAt(state)).toBe(at(32))
    expect(endTimerDelay(state, at(17))).toBe(15 * MINUTE + END_TIMER_MARGIN_MS)
    // Two pauses.
    state = ok(pauseTimer(state, ctx(at(20))))
    state = ok(resumeTimer(state, ctx(at(50))))
    expect(runEndsAt(state)).toBe(at(62))
    expect(endTimerDelay(state, at(50))).toBe(12 * MINUTE + END_TIMER_MARGIN_MS)
  })

  it('is never negative: an end already passed fires at once', () => {
    const running = ok(startTimer(fresh(), ctx(at(0))))
    expect(endTimerDelay(running, at(40))).toBe(END_TIMER_MARGIN_MS)
  })

  it('works for a break the same way', () => {
    const breakRunning = ok(startTimer(focusCompleted().state, ctx(at(25))))
    expect(endTimerDelay(breakRunning, at(25))).toBe(5 * MINUTE + END_TIMER_MARGIN_MS)
  })
})

describe('notificationText: what the notification says (D-113)', () => {
  it('a focus session: "Focus session complete" with its planned minutes and the break on offer, short or long', () => {
    const step = focusCompleted()
    const next = { mode: 'short_break', focusSession: 2, plannedMinutes: 5 } as const
    expect(notificationText({ ended: endOf(step), next })).toEqual({ title: 'Focus session complete', body: '25 min. Time for a short break.' })
    expect(notificationText({ ended: endOf(step), next: { ...next, mode: 'long_break', plannedMinutes: 15 } })).toEqual({
      title: 'Focus session complete',
      body: '25 min. Time for a long break.',
    })
    expect(ALERT_WORDS.focusBody(50, false)).toBe('50 min. Time for a short break.')
  })

  it('uses the session’s planned length, even a one-off edit (D-35)', () => {
    const record = (endOf(focusCompleted()) as { record: SessionRecord }).record
    const ended: TimerEnd = { type: 'focus_saved', record: { ...record, plannedMinutes: 40 } }
    expect(notificationText({ ended, next: { mode: 'short_break', focusSession: 2, plannedMinutes: 5 } })?.body).toBe('40 min. Time for a short break.')
  })

  it('a break: "Break\'s over" and the Up next line with the next session and length, never the tag', () => {
    const ended = endOf(breakCompleted())
    expect(notificationText({ ended, next: { mode: 'focus', focusSession: 3, plannedMinutes: 25 } })).toEqual({
      title: "Break's over",
      body: 'Up next: Focus · Session 3 · 25:00',
    })
  })

  it('names no tag, even with one chosen', () => {
    const record = (endOf(focusCompleted()) as { record: SessionRecord }).record
    const tagged: TimerEnd = { type: 'focus_saved', record: { ...record, tagId: '7c9e6679-7425-40de-944b-e07fc1f90ae7' } }
    const text = notificationText({ ended: tagged, next: { mode: 'short_break', focusSession: 2, plannedMinutes: 5 } })
    expect(text).toEqual({ title: 'Focus session complete', body: '25 min. Time for a short break.' })
  })

  it('never holds the task name or the note (X1)', () => {
    const record = (endOf(focusCompleted()) as { record: SessionRecord }).record
    const named: TimerEnd = { type: 'focus_saved', record: { ...record, taskName: 'marker-c41e', note: 'marker-c41e' } }
    const next = { mode: 'short_break', focusSession: 2, plannedMinutes: 5 } as const
    expect(notificationText({ ended: named, next })).toEqual(notificationText({ ended: { type: 'focus_saved', record }, next }))
  })

  it('is null for endings that never alert', () => {
    const running = ok(startTimer(fresh(), ctx(at(0))))
    const next = { mode: 'focus', focusSession: 1, plannedMinutes: 25 } as const
    expect(notificationText({ ended: endOf(stopFocus(running, ctx(at(20)))), next })).toBeNull()
    expect(notificationText({ ended: endOf(skipBreak(focusCompleted().state, ctx(at(26)))), next })).toBeNull()
  })
})

describe('shouldAskAtStart: the permission is asked once, at the first Start (D-113)', () => {
  it('asks only while the browser hasn’t been asked and Logbook hasn’t asked on this device', () => {
    expect(shouldAskAtStart('default', false)).toBe(true)
    expect(shouldAskAtStart('default', true)).toBe(false)
    expect(shouldAskAtStart('granted', false)).toBe(false)
    expect(shouldAskAtStart('denied', false)).toBe(false)
    expect(shouldAskAtStart('unsupported', false)).toBe(false)
  })

  it('after a dismissal the browser says "default" again, but Logbook has asked, so a second Start doesn’t', () => {
    expect(shouldAskAtStart('default', true)).toBe(false)
  })

  it('doesn’t ask when whether it asked isn’t known (the meta store can’t be read)', () => {
    expect(shouldAskAtStart('default', null)).toBe(false)
  })
})

describe('runStartedBy: a Start or a Resume, not a load or a tick', () => {
  const idle = fresh()
  const running = ok(startTimer(idle, ctx(at(0))))
  const paused = ok(pauseTimer(running, ctx(at(5))))

  it('a ready run that starts is a Start; a paused one that runs again is a Resume', () => {
    expect(runStartedBy({ loaded: true, state: idle }, { loaded: true, state: running })).toBe('start')
    expect(runStartedBy({ loaded: true, state: paused }, { loaded: true, state: ok(resumeTimer(paused, ctx(at(6)))) })).toBe('resume')
    // A break's Start too.
    const offered = focusCompleted().state
    expect(runStartedBy({ loaded: true, state: offered }, { loaded: true, state: ok(startTimer(offered, ctx(at(25)))) })).toBe('start')
  })

  it('a running timer put in place at load or by Use here is neither, and neither is a tick or a pause', () => {
    expect(runStartedBy({ loaded: false, state: idle }, { loaded: true, state: running })).toBeNull()
    expect(runStartedBy({ loaded: true, state: running }, { loaded: true, state: running })).toBeNull()
    expect(runStartedBy({ loaded: true, state: running }, { loaded: true, state: paused })).toBeNull()
    expect(runStartedBy({ loaded: true, state: running }, { loaded: false, state: idle })).toBeNull()
  })
})
