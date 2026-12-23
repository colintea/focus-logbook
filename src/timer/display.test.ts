import { describe, expect, it } from 'vitest'
import { DEEP_WORK, POMODORO_PRESET, presetRecord } from '../testing/presets.ts'
import { AZ_104, WRITING } from '../testing/tags.ts'
import { dotsShown } from './cycle.ts'
import { POMODORO } from './defaults.ts'
import {
  announcement,
  dotStates,
  formatClock,
  IDLE_TITLE,
  modeName,
  nextLine,
  progressLabel,
  sessionLabel,
  tabTitle,
  timerControls,
  upNext,
} from './display.ts'
import {
  advanceTimer,
  createTimerState,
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
  type TimerView,
  viewTimer,
} from './timer.ts'
import { chosenTagName } from './tagPicker.ts'

const SECOND = 1000
const MINUTE = 60 * SECOND

const TORONTO = 'America/Toronto'

/** Tuesday 2026-12-08, 09:00 in Toronto (14:00 UTC). */
const T0 = Date.parse('2026-12-08T14:00:00Z')

/** T0 plus minutes and seconds. */
const at = (minutes: number, seconds = 0): number => T0 + minutes * MINUTE + seconds * SECOND

function ctx(now: number): TimerContext {
  return { now, timeZone: TORONTO, newId: () => 'session-id' }
}

/** The state after an action that must be applied. */
function ok(step: Step): TimerState {
  expect(step.error).toBeNull()
  return step.state
}

const view = (state: TimerState, now: number): TimerView => viewTimer(state, ctx(now))

/** Starts the idle run at `from` and lets it run to zero. */
function completeRun(state: TimerState, from: number): Step {
  const running = ok(startTimer(state, ctx(from)))
  return advanceTimer(running, ctx(from + view(running, from).plannedMinutes * MINUTE))
}

/** Completes `count` focus sessions back to back from `from`, skipping short breaks between them. */
function completeSessions(state: TimerState, from: number, count: number): { state: TimerState; now: number } {
  let current = state
  let now = from
  for (let i = 0; i < count; i += 1) {
    if (current.timer.mode !== 'focus') {
      current = ok(skipBreak(current, ctx(now)))
    }
    current = completeRun(current, now).state
    now += POMODORO.focusMinutes * MINUTE
  }
  return { state: current, now }
}

/** A preset like Pomodoro with 120-minute focus sessions, the longest allowed. */
const LONG_FOCUS = presetRecord('5e0c8a7d-3b2f-4d61-8a94-c71f0e2b6d35', 'Long focus', { ...POMODORO, focusMinutes: 120 }, 2)

/** Pomodoro (selected), Deep work and Long focus. */
const fresh = (): TimerState => createTimerState([POMODORO_PRESET, DEEP_WORK, LONG_FOCUS])

/** A short break on offer at at(25), after one completed session. */
const shortBreakOffered = (): TimerState => completeRun(fresh(), at(0)).state

/** A long break on offer at at(100), after four completed sessions. */
const longBreakOffered = (): TimerState => completeSessions(fresh(), at(0), 4).state

describe('formatClock', () => {
  it('shows minutes:seconds with two minute digits on the timer', () => {
    expect(formatClock(25 * 60)).toBe('25:00')
    expect(formatClock(24 * 60 + 13)).toBe('24:13')
    expect(formatClock(5 * 60)).toBe('05:00')
    expect(formatClock(59)).toBe('00:59')
    expect(formatClock(0)).toBe('00:00')
  })

  it('lets the minutes go past 59', () => {
    expect(formatClock(60 * 60)).toBe('60:00')
    expect(formatClock(120 * 60)).toBe('120:00')
    expect(formatClock(180 * 60)).toBe('180:00')
  })

  it('rounds up to the whole second, and never shows a negative time', () => {
    expect(formatClock(1499.001)).toBe('25:00')
    expect(formatClock(1499.999)).toBe('25:00')
    expect(formatClock(0.001)).toBe('00:01')
    expect(formatClock(-0.5)).toBe('00:00')
    expect(formatClock(-3)).toBe('00:00')
  })

  it('uses as few minute digits as needed for the tab title', () => {
    expect(formatClock(5 * 60, { padMinutes: false })).toBe('5:00')
    expect(formatClock(24 * 60 + 13, { padMinutes: false })).toBe('24:13')
    expect(formatClock(120 * 60, { padMinutes: false })).toBe('120:00')
    expect(formatClock(0.2, { padMinutes: false })).toBe('0:01')
    expect(formatClock(0, { padMinutes: false })).toBe('0:00')
  })

  it('refuses a time that is not a finite number', () => {
    expect(() => formatClock(Number.NaN)).toThrow(RangeError)
    expect(() => formatClock(Number.POSITIVE_INFINITY)).toThrow(RangeError)
  })

  it('shows a 25-minute timer as 25:00 at the start and 00:00 only at the end', () => {
    expect(formatClock(view(fresh(), at(0)).remainingSeconds)).toBe('25:00')

    const running = ok(startTimer(fresh(), ctx(at(0))))
    const shown = (now: number): string => formatClock(view(running, now).remainingSeconds)
    expect(shown(at(0))).toBe('25:00')
    expect(shown(at(0, 0.999))).toBe('25:00')
    expect(shown(at(0, 1))).toBe('24:59')
    expect(shown(at(24, 59))).toBe('00:01')
    expect(shown(at(24, 59.999))).toBe('00:01')
    expect(shown(at(25))).toBe('00:00')
    // That is the moment the run ends: the next tick shows the break on offer.
    expect(advanceTimer(running, ctx(at(25))).state.timer.mode).toBe('short_break')
  })

  it('shows a 120-minute focus timer as 120:00', () => {
    const long = ok(setPlannedMinutes(fresh(), 120, ctx(at(0))))
    expect(formatClock(view(long, at(0)).remainingSeconds)).toBe('120:00')
  })
})

describe('the words beside the dots (handoff 4.2)', () => {
  it('during focus, names the session at hand, the same while running and paused', () => {
    const running = ok(startTimer(fresh(), ctx(at(0))))
    expect(sessionLabel(view(fresh(), at(0)))).toBe('Session 1 of 4')
    expect(sessionLabel(view(running, at(1)))).toBe('Session 1 of 4')
    expect(sessionLabel(view(ok(pauseTimer(running, ctx(at(1)))), at(2)))).toBe('Session 1 of 4')

    const second = ok(skipBreak(shortBreakOffered(), ctx(at(25))))
    expect(sessionLabel(view(second, at(25)))).toBe('Session 2 of 4')

    const fourth = completeSessions(fresh(), at(0), 3)
    expect(sessionLabel(view(ok(skipBreak(fourth.state, ctx(fourth.now))), fourth.now))).toBe('Session 4 of 4')
  })

  it('during a break, says the sessions done, the same while running and paused; the break has its name', () => {
    const shortBreak = shortBreakOffered()
    const onBreak = ok(startTimer(shortBreak, ctx(at(25))))
    expect(sessionLabel(view(shortBreak, at(25)))).toBe('1 of 4 done')
    expect(sessionLabel(view(onBreak, at(26)))).toBe('1 of 4 done')
    expect(sessionLabel(view(ok(pauseTimer(onBreak, ctx(at(26)))), at(27)))).toBe('1 of 4 done')
    expect(modeName(shortBreak.timer.mode)).toBe('Short break')

    const longBreak = ok(startTimer(longBreakOffered(), ctx(at(100))))
    expect(sessionLabel(view(ok(pauseTimer(longBreak, ctx(at(101)))), at(102)))).toBe('4 of 4 done')
    expect(modeName(longBreak.timer.mode)).toBe('Long break')
  })

  it('starts again from session 1 after the long break and on a new day', () => {
    const afterLongBreak = ok(skipBreak(longBreakOffered(), ctx(at(100))))
    expect(sessionLabel(view(afterLongBreak, at(100)))).toBe('Session 1 of 4')

    // Two sessions done on the 8th; the next morning the focus timer reads session 1.
    const twoDone = ok(skipBreak(completeSessions(fresh(), at(0), 2).state, ctx(at(50))))
    expect(sessionLabel(view(twoDone, at(50)))).toBe('Session 3 of 4')
    expect(sessionLabel(view(twoDone, Date.parse('2026-12-09T14:00:00Z')))).toBe('Session 1 of 4')
  })

  it('keeps the frozen count in a long break offered just after midnight (D-67)', () => {
    const three = completeSessions(fresh(), Date.parse('2026-12-09T03:00:00Z'), 3)
    const focus = ok(skipBreak(three.state, ctx(three.now)))
    const fourth = completeRun(focus, Date.parse('2026-12-09T04:55:00Z'))
    expect(sessionLabel(view(fourth.state, Date.parse('2026-12-09T05:20:00Z')))).toBe('4 of 4 done')
  })

  it('never names a session past the long break, after a switch to a shorter cycle', () => {
    // Three sessions done, then a switch to a preset with a long break after 2.
    const three = completeSessions(fresh(), at(0), 3)
    const focus = ok(skipBreak(three.state, ctx(three.now)))
    const switched = ok(switchPreset(focus, DEEP_WORK.id, ctx(three.now)))
    expect(sessionLabel(view(switched, three.now))).toBe('Session 2 of 2')
  })

  it('pausing shows in the main button and the tab title, in focus and in breaks, and is gone again once resumed', () => {
    const says = (state: TimerState, now: number) => {
      const shown = view(state, now)
      return [timerControls(shown).primary.label, tabTitle(shown).startsWith('Paused')]
    }
    const running = ok(startTimer(fresh(), ctx(at(0))))
    expect(says(fresh(), at(0))).toEqual(['Start focus', false])
    expect(says(running, at(1))).toEqual(['Pause', false])
    const paused = ok(pauseTimer(running, ctx(at(1))))
    expect(says(paused, at(2))).toEqual(['Resume', true])
    expect(says(ok(resumeTimer(paused, ctx(at(2)))), at(3))).toEqual(['Pause', false])

    const shortBreak = shortBreakOffered()
    const onBreak = ok(startTimer(shortBreak, ctx(at(25))))
    expect(says(shortBreak, at(25))).toEqual(['Start break', false])
    expect(says(onBreak, at(26))).toEqual(['Pause', false])
    expect(says(ok(pauseTimer(onBreak, ctx(at(26)))), at(27))).toEqual(['Resume', true])
  })
})

describe('tabTitle (D-68)', () => {
  it('is "Today · Wellspent" before a focus session or a break starts', () => {
    expect(IDLE_TITLE).toBe('Today · Wellspent')
    expect(tabTitle(view(fresh(), at(0)))).toBe('Today · Wellspent')
    expect(tabTitle(view(shortBreakOffered(), at(25)))).toBe('Today · Wellspent')
    expect(tabTitle(view(longBreakOffered(), at(100)))).toBe('Today · Wellspent')
  })

  it('shows the remaining time and the mode while running', () => {
    const running = ok(startTimer(fresh(), ctx(at(0))))
    expect(tabTitle(view(running, at(0)))).toBe('25:00 · Focus')
    expect(tabTitle(view(running, at(0, 47)))).toBe('24:13 · Focus')
    expect(tabTitle(view(running, at(24, 59.5)))).toBe('0:01 · Focus')
  })

  it('adds "Paused" while paused, and holds the time', () => {
    const paused = ok(pauseTimer(ok(startTimer(fresh(), ctx(at(0)))), ctx(at(0, 47))))
    expect(tabTitle(view(paused, at(0, 47)))).toBe('Paused · 24:13 · Focus')
    expect(tabTitle(view(paused, at(30)))).toBe('Paused · 24:13 · Focus')
  })

  it('names short and long breaks, with as few minute digits as needed', () => {
    const shortBreak = ok(startTimer(shortBreakOffered(), ctx(at(25))))
    expect(tabTitle(view(shortBreak, at(25)))).toBe('5:00 · Short break')
    expect(tabTitle(view(ok(pauseTimer(shortBreak, ctx(at(27)))), at(28)))).toBe('Paused · 3:00 · Short break')

    const longBreak = ok(startTimer(longBreakOffered(), ctx(at(100))))
    expect(tabTitle(view(longBreak, at(100)))).toBe('15:00 · Long break')
  })

  it('shows 120:00 for a 120-minute focus session', () => {
    const long = ok(startTimer(ok(setPlannedMinutes(fresh(), 120, ctx(at(0)))), ctx(at(0))))
    expect(tabTitle(view(long, at(0)))).toBe('120:00 · Focus')
  })
})

describe('session dots (spec 3.4; D-67)', () => {
  it('during focus, shows the count on today’s date; during a break, the count the session left', () => {
    const counted = { localDate: '2026-12-08', count: 3 }
    expect(dotsShown(counted, 'focus', '2026-12-08')).toBe(3)
    expect(dotsShown(counted, 'focus', '2026-12-09')).toBe(0)
    expect(dotsShown(counted, 'short_break', '2026-12-09')).toBe(3)
    expect(dotsShown(counted, 'long_break', '2026-12-09')).toBe(3)
  })

  it('freezes during a short break through midnight, and updates when the next focus timer appears', () => {
    // Two sessions from 22:00 on Tuesday 2026-12-08 in Toronto (03:00 UTC on the 9th), ending at 22:50.
    const two = completeSessions(fresh(), Date.parse('2026-12-09T03:00:00Z'), 2)
    expect(two.state.timer.mode).toBe('short_break')
    expect(view(two.state, two.now).dots).toBe(2)

    // 00:10 on the 9th: the break still on offer keeps its dots, and so does the break once started.
    const afterMidnight = Date.parse('2026-12-09T05:10:00Z')
    expect(view(two.state, afterMidnight).dots).toBe(2)
    const onBreak = ok(startTimer(two.state, ctx(afterMidnight)))
    expect(view(onBreak, afterMidnight + 2 * MINUTE).dots).toBe(2)

    // The break ends at 00:15: the next focus timer shows the 9th, with empty dots.
    const next = advanceTimer(onBreak, ctx(afterMidnight + 5 * MINUTE)).state
    expect(next.timer.mode).toBe('focus')
    expect(view(next, afterMidnight + 5 * MINUTE).dots).toBe(0)
  })

  it('shows the 4 dots that earned a long break offered just after midnight', () => {
    // Three sessions from 22:00 on the 8th, then a fourth from 23:55 that reaches zero at 00:20 on the 9th.
    const three = completeSessions(fresh(), Date.parse('2026-12-09T03:00:00Z'), 3)
    const focus = ok(skipBreak(three.state, ctx(three.now)))
    const fourth = completeRun(focus, Date.parse('2026-12-09T04:55:00Z'))
    const zeroAt = Date.parse('2026-12-09T05:20:00Z')
    expect(fourth.state.timer.mode).toBe('long_break')

    const offered = view(fourth.state, zeroAt)
    expect(offered.dots).toBe(4)
    expect(dotStates(offered)).toEqual(['done', 'done', 'done', 'done'])
    expect(sessionLabel(offered)).toBe('4 of 4 done')

    // Still 4 while the long break runs...
    const onBreak = ok(startTimer(fourth.state, ctx(zeroAt + MINUTE)))
    expect(view(onBreak, zeroAt + 10 * MINUTE).dots).toBe(4)

    // ...and empty once the next focus timer appears.
    const next = advanceTimer(onBreak, ctx(zeroAt + 16 * MINUTE)).state
    const nextView = view(next, zeroAt + 16 * MINUTE)
    expect(nextView).toMatchObject({ mode: 'focus', dots: 0 })
    expect(dotStates(nextView)).toEqual(['current', 'todo', 'todo', 'todo'])
  })

  it('marks done dots, and during focus the session at hand', () => {
    const shortBreak = shortBreakOffered()
    expect(dotStates(view(shortBreak, at(25)))).toEqual(['done', 'todo', 'todo', 'todo'])
    expect(sessionLabel(view(shortBreak, at(25)))).toBe('1 of 4 done')

    const focus = ok(skipBreak(shortBreak, ctx(at(25))))
    expect(dotStates(view(focus, at(25)))).toEqual(['done', 'current', 'todo', 'todo'])
    expect(sessionLabel(view(focus, at(25)))).toBe('Session 2 of 4')
  })

  it('has one dot per session before the long break', () => {
    const switched = ok(switchPreset(fresh(), DEEP_WORK.id, ctx(at(0))))
    expect(dotStates(view(switched, at(0)))).toEqual(['current', 'todo'])
    expect(sessionLabel(view(switched, at(0)))).toBe('Session 1 of 2')
  })
})

describe('nextLine', () => {
  /** The "Up next" line for a state at a moment, with no tag chosen. */
  const next = (state: TimerState, now: number) => nextLine(view(state, now), state.preset, null)

  it('shows the next focus session and its length during a break, offered, running or paused', () => {
    const shortBreak = shortBreakOffered()
    const onBreak = ok(startTimer(shortBreak, ctx(at(25))))
    expect(next(shortBreak, at(25))).toBe('Up next: Focus · Session 2 · 25:00')
    expect(next(onBreak, at(26))).toBe('Up next: Focus · Session 2 · 25:00')
    expect(next(ok(pauseTimer(onBreak, ctx(at(26)))), at(27))).toBe('Up next: Focus · Session 2 · 25:00')

    const three = completeSessions(fresh(), at(0), 3)
    expect(next(three.state, three.now)).toBe('Up next: Focus · Session 4 · 25:00')
  })

  it('starts again from session 1 after the long break', () => {
    expect(next(longBreakOffered(), at(100))).toBe('Up next: Focus · Session 1 · 25:00')
    expect(next(ok(startTimer(longBreakOffered(), ctx(at(100)))), at(105))).toBe('Up next: Focus · Session 1 · 25:00')
  })

  it('uses the selected preset’s focus length and cycle', () => {
    // Picked before the session: presets can't change on a break (D-150).
    const on = (presetId: string) => completeSessions(ok(switchPreset(fresh(), presetId, ctx(at(0)))), at(0), 1)
    const deepWork = on(DEEP_WORK.id)
    expect(next(deepWork.state, deepWork.now)).toBe('Up next: Focus · Session 2 · 50:00')

    const longFocus = on(LONG_FOCUS.id)
    expect(next(longFocus.state, longFocus.now)).toBe('Up next: Focus · Session 2 · 120:00')
  })

  it('names session 1 once a break runs past midnight, as the next focus timer will', () => {
    // Two sessions from 22:00 on the 8th in Toronto; the short break is offered at 22:50.
    const two = completeSessions(fresh(), Date.parse('2026-12-09T03:00:00Z'), 2)
    expect(next(two.state, two.now)).toBe('Up next: Focus · Session 3 · 25:00')

    // Started at 23:58, still running at 00:01: the next focus timer starts the new day.
    const onBreak = ok(startTimer(two.state, ctx(Date.parse('2026-12-09T04:58:00Z'))))
    const afterMidnight = Date.parse('2026-12-09T05:01:00Z')
    expect(next(onBreak, afterMidnight)).toBe('Up next: Focus · Session 1 · 25:00')
  })

  it('names the session the next focus timer’s label shows', () => {
    const breaks: ReadonlyArray<readonly [TimerState, number, string]> = [
      [shortBreakOffered(), at(25), '2'],
      [longBreakOffered(), at(100), '1'],
    ]
    for (const [offered, now, session] of breaks) {
      expect(next(offered, now)).toContain(`Session ${session} ·`)
      expect(sessionLabel(view(ok(skipBreak(offered, ctx(now))), now))).toBe(`Session ${session} of 4`)
    }
  })

  it('is empty during focus', () => {
    expect(next(fresh(), at(0))).toBeNull()
    expect(next(ok(startTimer(fresh(), ctx(at(0)))), at(1))).toBeNull()
    expect(nextLine(view(fresh(), at(0)), POMODORO, 'AZ-104 study')).toBeNull()
  })

  // The notification passes no tag (D-113); given one, the line ends with it (D-100, D-106).
  describe('the tag the next session will get (D-100, D-106)', () => {
    const TAGS = [AZ_104, WRITING]
    /** A short break offered after a session with `tagId` chosen, and its Up next line with its tag. */
    function lineAfterSessionWith(tagId: string | null, tags: typeof TAGS | null, lastRead: typeof TAGS | null): string | null {
      const tagged = ok(setTag(fresh(), tagId, TAGS, ctx(at(0))))
      const onBreak = completeRun(tagged, at(0)).state
      const breakView = view(onBreak, at(25))
      expect(breakView.mode).toBe('short_break')
      // The view carries the chosen tag during the break (D-100).
      return nextLine(breakView, onBreak.preset, chosenTagName(breakView.tagId, tags, lastRead))
    }

    it('ends with the tag’s name: "Up next: Focus · Session 2 · 25:00 · AZ-104 study"', () => {
      expect(lineAfterSessionWith(AZ_104.id, TAGS, TAGS)).toBe('Up next: Focus · Session 2 · 25:00 · AZ-104 study')
      expect(lineAfterSessionWith(WRITING.id, TAGS, TAGS)).toBe('Up next: Focus · Session 2 · 25:00 · Writing')
    })

    it('with no tag, ends at the length, as before', () => {
      expect(lineAfterSessionWith(null, TAGS, TAGS)).toBe('Up next: Focus · Session 2 · 25:00')
    })

    it('while the tags can’t be read, keeps the name from the last list read (D-106)', () => {
      expect(lineAfterSessionWith(AZ_104.id, null, TAGS)).toBe('Up next: Focus · Session 2 · 25:00 · AZ-104 study')
    })

    it('ends "· Tag" for a chosen tag whose name was never read (D-106)', () => {
      expect(lineAfterSessionWith(AZ_104.id, null, null)).toBe('Up next: Focus · Session 2 · 25:00 · Tag')
      expect(lineAfterSessionWith(AZ_104.id, null, [WRITING])).toBe('Up next: Focus · Session 2 · 25:00 · Tag')
    })
  })
})

// Handoff 4.2 (C5): the line under a break's name on the card.
describe('upNext: what the card says comes after a break', () => {
  /** The line for a state at a moment, with `name` on the card. */
  const next = (state: TimerState, now: number, name = '') => upNext(view(state, now), name)

  it('names the task on the card, whole, whatever is in it: "Up next: Write landing page copy"', () => {
    for (const name of ['Write landing page copy', 'A · B', 'session 9', 'W'.repeat(120)]) {
      expect(next(shortBreakOffered(), at(25), name)).toBe(`Up next: ${name}`)
    }
  })

  it('without a name, the next session’s number, the same while the break is offered, running and paused', () => {
    const shortBreak = shortBreakOffered()
    const onBreak = ok(startTimer(shortBreak, ctx(at(25))))
    expect(next(shortBreak, at(25))).toBe('Up next: session 2')
    expect(next(onBreak, at(26))).toBe('Up next: session 2')
    expect(next(ok(pauseTimer(onBreak, ctx(at(26)))), at(27))).toBe('Up next: session 2')
    const three = completeSessions(fresh(), at(0), 3)
    expect(next(three.state, three.now)).toBe('Up next: session 4')
  })

  it('starts again from session 1 after the long break, and once a break runs past midnight', () => {
    expect(next(longBreakOffered(), at(100))).toBe('Up next: session 1')
    // Two sessions from 22:00 on the 8th in Toronto; the break starts at 23:58 and still runs at 00:01.
    const two = completeSessions(fresh(), Date.parse('2026-12-09T03:00:00Z'), 2)
    expect(next(two.state, two.now)).toBe('Up next: session 3')
    const onBreak = ok(startTimer(two.state, ctx(Date.parse('2026-12-09T04:58:00Z'))))
    expect(next(onBreak, Date.parse('2026-12-09T05:01:00Z'))).toBe('Up next: session 1')
  })

  it('follows a switch to a shorter cycle', () => {
    // Two sessions done, then before the next a switch to a preset with a long break after 2.
    const two = completeSessions(fresh(), at(0), 2)
    const switched = ok(switchPreset(ok(skipBreak(two.state, ctx(two.now))), DEEP_WORK.id, ctx(two.now)))
    const third = completeSessions(switched, two.now, 1)
    const shown = view(third.state, third.now)
    expect(upNext(shown, '')).toBe(`Up next: session ${shown.focusSession}`)
    expect(shown.focusSession).toBeLessThanOrEqual(2)
  })

  it('is null during focus, where the tag pill goes', () => {
    expect(next(fresh(), at(0), 'Reading')).toBeNull()
    expect(next(ok(startTimer(fresh(), ctx(at(0)))), at(1))).toBeNull()
  })
})

describe('timerControls', () => {
  const labels = (state: TimerState, now: number) => {
    const { primary, secondary } = timerControls(view(state, now))
    return [primary.action, primary.label, secondary.action, secondary.label, secondary.enabled]
  }

  it('focus: Start focus / Pause / Resume, and Stop once the session has started', () => {
    const running = ok(startTimer(fresh(), ctx(at(0))))
    expect(labels(fresh(), at(0))).toEqual(['start', 'Start focus', 'stop', 'Stop', false])
    expect(labels(running, at(1))).toEqual(['pause', 'Pause', 'stop', 'Stop', true])
    expect(labels(ok(pauseTimer(running, ctx(at(1)))), at(2))).toEqual(['resume', 'Resume', 'stop', 'Stop', true])
  })

  it('break: Start break / Pause / Resume, and Skip break at any time', () => {
    const offered = shortBreakOffered()
    const running = ok(startTimer(offered, ctx(at(25))))
    expect(labels(offered, at(25))).toEqual(['start', 'Start break', 'skip', 'Skip break', true])
    expect(labels(running, at(26))).toEqual(['pause', 'Pause', 'skip', 'Skip break', true])
    expect(labels(ok(pauseTimer(running, ctx(at(26)))), at(27))).toEqual(['resume', 'Resume', 'skip', 'Skip break', true])
  })

  it('shows no words but these, in every mode and status', () => {
    const shown = { primary: new Set<string>(), secondary: new Set<string>() }
    for (const mode of ['focus', 'short_break', 'long_break'] as const) {
      for (const status of ['idle', 'running', 'paused'] as const) {
        const { primary, secondary } = timerControls({ mode, status })
        expect(primary.enabled).toBe(true)
        shown.primary.add(primary.label)
        if (secondary.enabled) {
          shown.secondary.add(secondary.label)
        }
      }
    }
    expect([...shown.primary].sort()).toEqual(['Pause', 'Resume', 'Start break', 'Start focus'])
    expect([...shown.secondary].sort()).toEqual(['Skip break', 'Stop'])
  })
})

describe('progressLabel', () => {
  it('names the mode', () => {
    expect(progressLabel('focus')).toBe('Focus progress')
    expect(progressLabel('short_break')).toBe('Short break progress')
    expect(progressLabel('long_break')).toBe('Long break progress')
  })
})

describe('announcement (screen readers: changes of state only)', () => {
  /** Applies `action` to `state` and returns what would be announced. */
  const announced = (state: TimerState, action: (s: TimerState) => Step): string | null => announcement(state, action(state))

  it('announces start, pause and resume', () => {
    const idle = fresh()
    const running = ok(startTimer(idle, ctx(at(0))))
    const paused = ok(pauseTimer(running, ctx(at(1))))
    expect(announced(idle, (s) => startTimer(s, ctx(at(0))))).toBe('Focus started.')
    expect(announced(running, (s) => pauseTimer(s, ctx(at(1))))).toBe('Focus paused.')
    expect(announced(paused, (s) => resumeTimer(s, ctx(at(2))))).toBe('Focus resumed.')
    expect(announced(shortBreakOffered(), (s) => startTimer(s, ctx(at(25))))).toBe('Short break started.')
  })

  it('announces a session that ended, with what comes next', () => {
    const running = ok(startTimer(fresh(), ctx(at(0))))
    expect(announced(running, (s) => advanceTimer(s, ctx(at(25))))).toBe(
      'Focus session complete. Short break ready to start.',
    )
    expect(announced(running, (s) => stopFocus(s, ctx(at(20))))).toBe(
      'Focus session stopped. Short break ready to start.',
    )
    expect(announced(running, (s) => stopFocus(s, ctx(at(10))))).toBe('Focus session stopped. Ready to focus.')

    const paused = ok(pauseTimer(running, ctx(at(20))))
    expect(announced(paused, (s) => advanceTimer(s, ctx(at(80))))).toBe(
      'Focus session ended after 60 minutes paused. Ready to focus.',
    )

    const fourth = ok(skipBreak(completeSessions(fresh(), at(0), 3).state, ctx(at(75))))
    expect(announced(ok(startTimer(fourth, ctx(at(75)))), (s) => advanceTimer(s, ctx(at(100))))).toBe(
      'Focus session complete. Long break ready to start.',
    )
  })

  it('announces a break that ended', () => {
    const offered = shortBreakOffered()
    const running = ok(startTimer(offered, ctx(at(25))))
    expect(announced(running, (s) => advanceTimer(s, ctx(at(30))))).toBe('Short break complete. Ready to focus.')
    expect(announced(offered, (s) => skipBreak(s, ctx(at(25))))).toBe('Short break skipped. Ready to focus.')

    const paused = ok(pauseTimer(ok(startTimer(longBreakOffered(), ctx(at(100)))), ctx(at(101))))
    expect(announced(paused, (s) => advanceTimer(s, ctx(at(161))))).toBe(
      'Long break ended after 60 minutes paused. Ready to focus.',
    )
  })

  it('announces an end noticed late, and not the refused action', () => {
    const running = ok(startTimer(fresh(), ctx(at(0))))
    // Back to the tab two hours later: the first tick reports the end.
    expect(announced(running, (s) => advanceTimer(s, ctx(at(120))))).toBe(
      'Focus session complete. Short break ready to start.',
    )
    // Pause pressed after zero: the end is announced, not the error.
    expect(announced(running, (s) => pauseTimer(s, ctx(at(26))))).toBe(
      'Focus session complete. Short break ready to start.',
    )
  })

  it('announces why an action was refused', () => {
    expect(announced(fresh(), (s) => stopFocus(s, ctx(at(0))))).toBe(TIMER_ERRORS.stopBeforeStart)
  })

  it('announces nothing when nothing changed, such as a tick while running', () => {
    const running = ok(startTimer(fresh(), ctx(at(0))))
    expect(announced(running, (s) => advanceTimer(s, ctx(at(5))))).toBeNull()
    expect(announced(fresh(), (s) => advanceTimer(s, ctx(at(5))))).toBeNull()
  })
})
