import { describe, expect, it } from 'vitest'
import { POMODORO } from './defaults.ts'
import type { TimerContext } from './timer.ts'
import { createTimerStore } from './timerStore.ts'

const MINUTE = 60_000

/** Tuesday 2026-12-08, 09:00 in Toronto (14:00 UTC). */
const T0 = Date.parse('2026-12-08T14:00:00Z')

/** A store on a clock the test moves by hand. */
function storeWithClock() {
  const clock = { now: T0 }
  let ids = 0
  const contextAt = (): TimerContext => ({
    now: clock.now,
    timeZone: 'America/Toronto',
    newSessionId: () => `session-${++ids}`,
  })
  return { store: createTimerStore(POMODORO, contextAt), clock }
}

describe('createTimerStore', () => {
  it('starts on a fresh focus timer with nothing announced or kept', () => {
    const { store } = storeWithClock()
    expect(store.getSnapshot()).toMatchObject({
      view: { mode: 'focus', status: 'idle', remainingSeconds: 25 * 60, dots: 0 },
      announcement: '',
      records: [],
    })
  })

  it('keeps counted sessions in memory, ended at the real moment even when noticed late', () => {
    const { store, clock } = storeWithClock()
    store.act('start')

    // The tab was in the background for two hours; the first tick catches up.
    clock.now = T0 + 120 * MINUTE
    store.tick()

    const snapshot = store.getSnapshot()
    expect(snapshot.records).toHaveLength(1)
    expect(snapshot.records[0]).toMatchObject({
      id: 'session-1',
      outcome: 'completed',
      endedAt: new Date(T0 + 25 * MINUTE).toISOString(),
    })
    expect(snapshot.view).toMatchObject({ mode: 'short_break', status: 'idle', dots: 1 })
    expect(snapshot.announcement).toBe('Focus session complete. Short break ready to start.')
  })

  it('keeps no record of a session stopped under 15 minutes', () => {
    const { store, clock } = storeWithClock()
    store.act('start')
    clock.now = T0 + 10 * MINUTE
    store.act('stop')

    expect(store.getSnapshot().records).toEqual([])
    expect(store.getSnapshot().view).toMatchObject({ mode: 'focus', status: 'idle', dots: 0 })
  })

  it('edits the length of the run on offer only: the preset, and the run after it, keep the preset length (D-35)', () => {
    const { store, clock } = storeWithClock()
    store.editLength(50)
    expect(store.getSnapshot().view).toMatchObject({ mode: 'focus', status: 'idle', plannedMinutes: 50 })

    store.act('start')
    clock.now = T0 + 50 * MINUTE
    store.tick()
    expect(store.getSnapshot().records[0]).toMatchObject({ plannedMinutes: 50, focusedSeconds: 50 * 60 })
    expect(store.getSnapshot().state.preset).toEqual(POMODORO)

    store.act('skip')
    expect(store.getSnapshot().view).toMatchObject({ mode: 'focus', status: 'idle', plannedMinutes: 25 })
  })

  it('announces why an edit was refused once the run has started', () => {
    const { store } = storeWithClock()
    store.act('start')
    store.editLength(50)
    expect(store.getSnapshot().view.plannedMinutes).toBe(25)
    expect(store.getSnapshot().announcement).toBe('The length can only be changed before the timer starts.')
  })

  it('notifies listeners only when what the screen shows changes', () => {
    const { store, clock } = storeWithClock()
    let calls = 0
    const unsubscribe = store.subscribe(() => {
      calls += 1
    })

    const idle = store.getSnapshot()
    store.tick()
    expect(calls).toBe(0)
    expect(store.getSnapshot()).toBe(idle)

    store.act('start')
    expect(calls).toBe(1)

    // Within the same second nothing visible changes; a second later the time does.
    clock.now = T0 + 500
    store.tick()
    expect(calls).toBe(1)
    clock.now = T0 + 1000
    store.tick()
    expect(calls).toBe(2)
    expect(store.getSnapshot().view.remainingSeconds).toBe(25 * 60 - 1)

    unsubscribe()
    clock.now = T0 + 2000
    store.tick()
    expect(calls).toBe(2)
  })
})
