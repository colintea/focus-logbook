import { describe, expect, it } from 'vitest'
import { DEEP_WORK, DEEP_WORK_LENGTHS, ONLY_POMODORO, POMODORO_AND_DEEP_WORK } from '../testing/presets.ts'
import { POMODORO, POMODORO_ID } from './defaults.ts'
import { PRESET_WORDS } from './presets.ts'
import { checkSavedTimer, toSavedTimer } from './savedTimer.ts'
import { createTimerState, TIMER_ERRORS, type TimerContext } from './timer.ts'
import { createTimerStore } from './timerStore.ts'

const MINUTE = 60_000

/** Tuesday 2026-12-08, 09:00 in Toronto (14:00 UTC). */
const T0 = Date.parse('2026-12-08T14:00:00Z')

/** A store on a clock the test moves by hand, with no timer loaded yet. */
function unloadedStore() {
  const clock = { now: T0 }
  let ids = 0
  const contextAt = (): TimerContext => ({
    now: clock.now,
    timeZone: 'America/Toronto',
    newId: () => `session-${++ids}`,
  })
  return { store: createTimerStore(contextAt), clock }
}

/** A store on a clock the test moves by hand, running a fresh timer (no saved one). */
function storeWithClock() {
  const { store, clock } = unloadedStore()
  store.load(null, ONLY_POMODORO)
  return { store, clock }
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

describe('loading the timer (D-81, D-86, D-88)', () => {
  it('starts with no timer loaded: presses and edits do nothing, and ticks only move the date', () => {
    const { store, clock } = unloadedStore()
    const before = store.getSnapshot()
    expect(before.loaded).toBe(false)

    store.act('start')
    store.editLength(50)
    store.act('stop')
    expect(store.getSnapshot()).toBe(before)

    clock.now = Date.parse('2026-12-09T05:00:30Z') // 00:00:30 the next day in Toronto
    store.tick()
    expect(store.getSnapshot().view.today).toBe('2026-12-09')
    expect(store.getSnapshot().state).toBe(before.state)
    expect(store.getSnapshot().loaded).toBe(false)
  })

  it('loads a fresh focus timer when there is no saved one, and runs it from then on', () => {
    const { store } = unloadedStore()

    expect(store.load(null, ONLY_POMODORO)).toBe(false)
    expect(store.getSnapshot()).toMatchObject({ loaded: true, announcement: '', records: [] })
    expect(store.getSnapshot().state).toEqual(createTimerState(ONLY_POMODORO))

    store.act('start')
    expect(store.getSnapshot().view.status).toBe('running')
  })

  it('loads a saved timer replayed at the current time, keeps a session that ended meanwhile, and announces it', () => {
    const { store: first } = storeWithClock()
    first.act('start')
    const saved = checkSavedTimer(structuredClone(toSavedTimer(first.getSnapshot().state, T0)), T0 + 40 * MINUTE)
    if (!saved.ok) {
      throw new Error(saved.check)
    }

    // The app opened again 40 minutes later.
    const { store, clock } = unloadedStore()
    clock.now = T0 + 40 * MINUTE
    const changed = store.load(saved.value, ONLY_POMODORO)

    expect(changed).toBe(true)
    expect(store.getSnapshot().records).toMatchObject([{ endedAt: new Date(T0 + 25 * MINUTE).toISOString(), outcome: 'completed' }])
    expect(store.getSnapshot().announcement).toBe('Focus session complete. Short break ready to start.')
  })

  it('unloads: returns the timer it had, then ignores input, and ticks cannot end what it held', () => {
    const { store, clock } = storeWithClock()
    store.act('start')
    const running = store.getSnapshot().state

    expect(store.unload()).toBe(running)
    expect(store.getSnapshot()).toMatchObject({ loaded: false, announcement: '' })
    expect(store.getSnapshot().state).toEqual(createTimerState(ONLY_POMODORO))

    store.editLength(50)
    store.act('start')
    clock.now = T0 + 60 * MINUTE
    store.tick()
    expect(store.getSnapshot().records).toEqual([])
    expect(store.getSnapshot().state).toEqual(createTimerState(ONLY_POMODORO))
  })
})

describe('preset changes through the store (D-90, D-91)', () => {
  /** A store on a clock the test moves, whose new IDs are UUIDs, as in the app. */
  function presetStore() {
    const clock = { now: T0 }
    const store = createTimerStore(() => ({ now: clock.now, timeZone: 'America/Toronto', newId: () => crypto.randomUUID() }))
    return { store, clock }
  }

  it("refuses every change while no timer is loaded here, and changes nothing", () => {
    const { store } = presetStore()
    const before = store.getSnapshot()
    expect(store.switchPreset(POMODORO_ID)).toBe(TIMER_ERRORS.notLoaded)
    expect(store.addPreset({ name: 'Deep work', ...DEEP_WORK_LENGTHS })).toBe(TIMER_ERRORS.notLoaded)
    expect(store.editPreset(POMODORO_ID, { name: 'Classic', ...POMODORO })).toBe(TIMER_ERRORS.notLoaded)
    expect(store.deletePreset(POMODORO_ID)).toBe(TIMER_ERRORS.notLoaded)
    expect(store.getSnapshot()).toBe(before)
  })

  it('applies a change and returns null, or returns the refusal in the words the screen shows', () => {
    const { store, clock } = presetStore()
    store.load(null, POMODORO_AND_DEEP_WORK)

    expect(store.switchPreset(DEEP_WORK.id)).toBeNull()
    expect(store.getSnapshot().view).toMatchObject({ plannedMinutes: 50 })
    expect(store.addPreset({ name: 'deep WORK', ...DEEP_WORK_LENGTHS })).toBe(PRESET_WORDS.nameTaken)
    expect(store.addPreset({ name: 'Reading', ...POMODORO, focusMinutes: 40 })).toBeNull()
    expect(store.getSnapshot().state.presets.map((preset) => preset.name)).toEqual(['Pomodoro', 'Deep work', 'Reading'])
    expect(store.getSnapshot().view).toMatchObject({ plannedMinutes: 40 })

    store.act('start')
    clock.now += MINUTE
    const running = store.getSnapshot()
    expect(store.deletePreset(DEEP_WORK.id)).toBe(PRESET_WORDS.focusUnderWay)
    expect(store.getSnapshot().state).toBe(running.state)
  })
})

describe('announce (D-99)', () => {
  it('makes the text the latest announcement, telling listeners, without a timer step', () => {
    const { store } = storeWithClock()
    let heard = 0
    store.subscribe(() => {
      heard += 1
    })
    const before = store.getSnapshot()
    store.announce('Deep work selected')
    expect(heard).toBe(1)
    expect(store.getSnapshot()).toMatchObject({ announcement: 'Deep work selected', loaded: true })
    // The timer itself is untouched, so the session log sees no step to save.
    expect(store.getSnapshot().state).toBe(before.state)
    expect(store.getSnapshot().records).toBe(before.records)
  })

  it('does nothing while no timer is loaded here', () => {
    const { store } = unloadedStore()
    const before = store.getSnapshot()
    store.announce('Deep work selected')
    expect(store.getSnapshot()).toBe(before)
  })
})
