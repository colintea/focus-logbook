import { describe, expect, it } from 'vitest'
import { DEEP_WORK, POMODORO_AND_DEEP_WORK } from '../testing/presets.ts'
import { AZ_104, WRITING } from '../testing/tags.ts'
import { checkSavedTimer, toSavedTimer } from './savedTimer.ts'
import { createTimerStore } from './timerStore.ts'

// Undo after an early stop (D-149, D-174): rules U1 to U5. What is saved is
// in src/storage/undoStop.test.ts.

const SECOND = 1000
const MINUTE = 60 * SECOND

/** Tuesday 2026-12-08, 09:00 in Toronto (14:00 UTC). */
const T0 = Date.parse('2026-12-08T14:00:00Z')

function timer(at = T0) {
  const clock = { now: at }
  let ids = 0
  const store = createTimerStore(() => ({ now: clock.now, timeZone: 'America/Toronto', newId: () => `session-${++ids}` }))
  store.setTagsInUse([AZ_104, WRITING])
  store.load(null, POMODORO_AND_DEEP_WORK)
  const wait = (ms: number): void => {
    clock.now += ms
    store.tick()
  }
  return {
    store,
    clock,
    wait,
    snapshot: store.getSnapshot,
    /** Starts, focuses for `ms`, and stops with Undo on offer. */
    stopAfter(ms: number): void {
      store.act('start')
      wait(ms)
      store.stopWithUndo()
    },
  }
}

const ALMOST = 14 * MINUTE + 59 * SECOND

describe('Stop at 14:59 and at 15:00 (U1)', () => {
  it.each(['running', 'paused'] as const)('14:59 focused, %s: the timer is reset at once, nothing is saved, and Undo is on offer', (status) => {
    const t = timer()
    t.store.act('start')
    t.wait(ALMOST)
    if (status === 'paused') {
      t.store.act('pause')
    }
    t.store.stopWithUndo()
    expect(t.snapshot()).toMatchObject({ records: [], undoableStops: 1, view: { mode: 'focus', status: 'idle', remainingSeconds: 25 * 60, dots: 0 } })
    expect(t.snapshot().announcement).toBe('Focus session stopped. Ready to focus.')
  })

  it.each(['running', 'paused'] as const)('15:00 focused, %s: the session is saved, fills a dot and offers the break, with no Undo', (status) => {
    const t = timer()
    t.store.act('start')
    t.wait(15 * MINUTE)
    if (status === 'paused') {
      t.store.act('pause')
    }
    t.store.stopWithUndo()
    const stopped = t.snapshot()
    expect(stopped).toMatchObject({ records: [{ outcome: 'stopped_early', focusedSeconds: 900 }], undoableStops: 0, view: { mode: 'short_break', status: 'idle', dots: 1 } })
    expect(t.store.undoStop()).toBe(false)
    expect(t.snapshot()).toBe(stopped)
  })

  it('stopped before a second has passed, there is nothing to bring back', () => {
    const t = timer()
    t.store.act('start')
    t.store.stopWithUndo()
    expect(t.snapshot()).toMatchObject({ undoableStops: 0, view: { status: 'idle' } })
    expect(t.store.undoStop()).toBe(false)
  })
})

describe('Undo brings the session back paused (U2)', () => {
  it('stopped while running: the same time left, start and stretches, paused since the stop, and it can carry on to the end', () => {
    const t = timer()
    t.stopAfter(10 * MINUTE)
    t.wait(3 * MINUTE)
    expect(t.store.undoStop()).toBe(true)
    expect(t.snapshot().view).toMatchObject({ mode: 'focus', status: 'paused', remainingSeconds: 15 * 60, elapsedSeconds: 10 * 60 })
    expect(t.snapshot().state.timer).toEqual({
      mode: 'focus',
      timeZone: 'America/Toronto',
      countdown: { status: 'paused', plannedMinutes: 25, startedAt: T0, stretches: [{ start: T0, end: T0 + 10 * MINUTE }], pausedAt: T0 + 10 * MINUTE },
    })
    t.store.act('resume')
    t.wait(15 * MINUTE)
    expect(t.snapshot().records).toMatchObject([{ outcome: 'completed', focusedSeconds: 1500, startedAt: '2026-12-08T14:00:00.000Z' }])
  })

  it('stopped while paused, with a pause in the middle: exactly the timer it was', () => {
    const t = timer()
    t.store.act('start')
    t.wait(4 * MINUTE)
    t.store.act('pause')
    t.wait(2 * MINUTE)
    t.store.act('resume')
    t.wait(5 * MINUTE)
    t.store.act('pause')
    const before = t.snapshot().state
    t.wait(MINUTE)
    t.store.stopWithUndo()
    expect(t.store.undoStop()).toBe(true)
    expect(t.snapshot().state).toEqual(before)
  })

  it('stopped while running after a pause: every stretch is there', () => {
    const t = timer()
    t.store.act('start')
    t.wait(4 * MINUTE)
    t.store.act('pause')
    t.wait(2 * MINUTE)
    t.store.act('resume')
    t.wait(5 * MINUTE)
    t.store.stopWithUndo()
    t.store.undoStop()
    expect(t.snapshot().state.timer.countdown).toMatchObject({
      stretches: [
        { start: T0, end: T0 + 4 * MINUTE },
        { start: T0 + 6 * MINUTE, end: T0 + 11 * MINUTE },
      ],
    })
    expect(t.snapshot().view.remainingSeconds).toBe(16 * 60)
  })

  it('a one-off length comes back with it, and is on the card after the stop too (O2)', () => {
    const t = timer()
    t.store.editLength(40)
    t.stopAfter(10 * MINUTE)
    expect(t.snapshot().view).toMatchObject({ plannedMinutes: 40, remainingSeconds: 40 * 60 })
    t.store.undoStop()
    expect(t.snapshot().view).toMatchObject({ plannedMinutes: 40, remainingSeconds: 30 * 60 })

    // Also when the card has the preset's length again by then: the session has its own.
    t.store.stopWithUndo()
    expect(t.store.switchPreset(t.snapshot().state.presetId)).toBeNull()
    expect(t.snapshot().view.plannedMinutes).toBe(25)
    expect(t.store.undoStop()).toBe(true)
    expect(t.snapshot().view).toMatchObject({ plannedMinutes: 40, remainingSeconds: 30 * 60 })
    expect(t.snapshot().state.justOnce).toBe(true)
  })

  it('the name, the tag, the preset and the dots stay as they are by now', () => {
    const t = timer()
    t.store.act('start')
    t.wait(25 * MINUTE)
    t.store.act('skip')
    t.store.setTaskName('Write the copy')
    t.store.setTag(AZ_104.id)
    t.stopAfter(5 * MINUTE)
    t.store.setTaskName('Piano')
    t.store.setTag(WRITING.id)
    expect(t.store.switchPreset(DEEP_WORK.id)).toBeNull()
    expect(t.store.undoStop()).toBe(true)
    expect(t.snapshot()).toMatchObject({
      state: { taskName: 'Piano', tagId: WRITING.id, presetId: DEEP_WORK.id },
      view: { status: 'paused', plannedMinutes: 25, remainingSeconds: 20 * 60, dots: 1, longBreakAfter: 2 },
    })
    // And it can be saved as it stands.
    expect(checkSavedTimer(toSavedTimer(t.snapshot().state, t.clock.now), t.clock.now)).toMatchObject({ ok: true })
    // It is saved with them when it ends.
    t.store.act('resume')
    t.wait(20 * MINUTE)
    expect(t.snapshot().records.at(-1)).toMatchObject({ taskName: 'Piano', tagId: WRITING.id, plannedMinutes: 25 })
  })

  it('across midnight the session keeps the day it started, and the dots are the new day’s', () => {
    const t = timer(Date.parse('2026-12-09T04:50:00Z')) // 23:50 on Tuesday the 8th.
    t.stopAfter(8 * MINUTE)
    t.wait(10 * MINUTE)
    expect(t.store.undoStop()).toBe(true)
    expect(t.snapshot().view).toMatchObject({ today: '2026-12-09', status: 'paused', dots: 0 })
    t.store.act('resume')
    t.wait(17 * MINUTE)
    expect(t.snapshot().records).toMatchObject([{ localDate: '2026-12-08', startedAt: '2026-12-09T04:50:00.000Z', focusedSeconds: 1500 }])
  })
})

describe('an hour on pause ends the chance (U3)', () => {
  it.each([
    { after: '59:59', ms: 60 * MINUTE - SECOND, works: true },
    { after: '60:00', ms: 60 * MINUTE, works: false },
  ])('$after after the stop: $works', ({ ms, works }) => {
    const t = timer()
    t.stopAfter(10 * MINUTE)
    t.wait(ms)
    const before = t.snapshot()
    expect(t.store.undoStop()).toBe(works)
    if (!works) {
      expect(t.snapshot()).toBe(before)
    }
  })

  it.each([
    { left: '9:59', ms: 10 * MINUTE - SECOND, works: true },
    { left: '10:00', ms: 10 * MINUTE, works: false },
  ])('paused 50 minutes before the stop: $left after it, $works', ({ ms, works }) => {
    const t = timer()
    t.store.act('start')
    t.wait(10 * MINUTE)
    t.store.act('pause')
    t.wait(50 * MINUTE)
    t.store.stopWithUndo()
    t.wait(ms)
    expect(t.store.undoStop()).toBe(works)
  })

  it('Undo starts no new hour: a session brought back 59 minutes after the stop ends a minute later', () => {
    const t = timer()
    t.stopAfter(10 * MINUTE)
    t.wait(59 * MINUTE)
    t.store.undoStop()
    t.wait(MINUTE - SECOND)
    expect(t.snapshot().view.status).toBe('paused')
    t.wait(SECOND)
    expect(t.snapshot().view.status).toBe('idle')
  })
})

describe('when Undo does nothing (U4, U5)', () => {
  /** Undo changes nothing and reads nothing out: the very same snapshot. */
  function expectNothing(t: ReturnType<typeof timer>): void {
    const before = t.snapshot()
    expect(t.store.undoStop()).toBe(false)
    expect(t.snapshot()).toBe(before)
  }

  it('once a new session has started, and still after that one has been stopped without Undo or finished', () => {
    const t = timer()
    t.stopAfter(5 * MINUTE)
    t.store.act('start')
    expectNothing(t)

    const stopped = timer()
    stopped.stopAfter(5 * MINUTE)
    stopped.store.act('start')
    stopped.wait(MINUTE)
    stopped.store.act('stop')
    expectNothing(stopped)

    const finished = timer()
    finished.stopAfter(5 * MINUTE)
    finished.store.act('start')
    finished.wait(25 * MINUTE)
    expectNothing(finished)
    finished.store.act('skip')
    expectNothing(finished)
  })

  it('a second time: a session comes back once, and a second stop offers it again', () => {
    const t = timer()
    expectNothing(t)
    t.stopAfter(5 * MINUTE)
    expect(t.store.undoStop()).toBe(true)
    expectNothing(t)
    t.store.stopWithUndo()
    expect(t.snapshot().undoableStops).toBe(2)
    expect(t.store.undoStop()).toBe(true)
    expect(t.snapshot().view).toMatchObject({ status: 'paused', elapsedSeconds: 5 * 60 })
  })

  it('a second stop takes the place of the first', () => {
    const t = timer()
    t.stopAfter(5 * MINUTE)
    t.stopAfter(2 * MINUTE)
    expect(t.snapshot().undoableStops).toBe(2)
    t.store.undoStop()
    expect(t.snapshot().view.elapsedSeconds).toBe(2 * 60)
    expectNothing(t)
  })

  it('after the timer has gone to another tab, there and when it comes back', () => {
    const t = timer()
    t.stopAfter(5 * MINUTE)
    t.store.unload()
    expectNothing(t)
    t.store.load(null, POMODORO_AND_DEEP_WORK)
    expectNothing(t)
  })

  it.each(['idle', 'running', 'paused'] as const)('after Skip break, with the break %s', (status) => {
    const t = timer()
    t.store.act('start')
    t.wait(25 * MINUTE)
    if (status !== 'idle') {
      t.store.act('start')
      t.wait(MINUTE)
    }
    if (status === 'paused') {
      t.store.act('pause')
    }
    t.store.act('skip')
    expect(t.snapshot().undoableStops).toBe(0)
    expectNothing(t)
  })

  it('after a session under 15 minutes that ended by itself, even if Stop is what noticed it', () => {
    for (const noticedBy of ['tick', 'stop'] as const) {
      const t = timer()
      t.store.act('start')
      t.wait(5 * MINUTE)
      t.store.act('pause')
      t.clock.now += 60 * MINUTE
      if (noticedBy === 'tick') {
        t.store.tick()
      } else {
        t.store.stopWithUndo()
      }
      expect(t.snapshot()).toMatchObject({ undoableStops: 0, records: [], view: { mode: 'focus', status: 'idle' } })
      expectNothing(t)
    }
  })

  it('after act("stop"), which the pop-out’s Discard runs (U7)', () => {
    const t = timer()
    t.store.act('start')
    t.wait(5 * MINUTE)
    t.store.act('stop')
    expect(t.snapshot().undoableStops).toBe(0)
    expectNothing(t)
  })
})
