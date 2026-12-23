import { describe, expect, it } from 'vitest'
import { DEEP_WORK, DEEP_WORK_LENGTHS, ONLY_POMODORO, POMODORO_AND_DEEP_WORK } from '../testing/presets.ts'
import { AZ_104, READING_DELETED, WRITING } from '../testing/tags.ts'
import { POMODORO, POMODORO_ID } from './defaults.ts'
import { PRESET_WORDS } from './presets.ts'
import { checkSavedTimer, toSavedTimer } from './savedTimer.ts'
import { createTimerState, TIMER_ERRORS, type TimerContext } from './timer.ts'
import { TAG_WORDS } from './tags.ts'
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

describe('putStoredPresets (D-176)', () => {
  it('puts the stored presets in the list and leaves the card, and Undo after Stop, as they are', () => {
    const { store, clock } = storeWithClock()
    store.act('start')
    clock.now += 5 * MINUTE
    store.stopWithUndo()
    store.editLength(40)
    store.putStoredPresets(POMODORO_AND_DEEP_WORK, POMODORO_ID)
    expect(store.getSnapshot().state.presets).toBe(POMODORO_AND_DEEP_WORK)
    expect(store.getSnapshot().view.plannedMinutes).toBe(40)
    expect(store.undoStop()).toBe(true)
    expect(store.getSnapshot().view).toMatchObject({ status: 'paused', plannedMinutes: 25, remainingSeconds: 20 * 60 })
  })

  it('does nothing while no timer is loaded here', () => {
    const { store } = unloadedStore()
    const before = store.getSnapshot()
    store.putStoredPresets(POMODORO_AND_DEEP_WORK, DEEP_WORK.id)
    expect(store.getSnapshot()).toBe(before)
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

describe('the chosen tag through the store (D-100, D-103)', () => {
  it('refuses a tag while no timer is loaded here', () => {
    const { store } = unloadedStore()
    store.setTagsInUse([AZ_104])
    const before = store.getSnapshot()
    expect(store.setTag(AZ_104.id)).toBe(TIMER_ERRORS.notLoaded)
    expect(store.getSnapshot()).toBe(before)
  })

  it('chooses a tag in use as of the last setTagsInUse, refuses one that is not, and shows the choice in the view', () => {
    const { store } = storeWithClock()
    store.setTagsInUse([AZ_104, WRITING])
    expect(store.setTag(WRITING.id)).toBeNull()
    expect(store.getSnapshot().view.tagId).toBe(WRITING.id)
    expect(store.setTag(READING_DELETED.id)).toBe(TAG_WORDS.unknownTag)
    expect(store.setTag('00000000-0000-4000-8000-000000000099')).toBe(TAG_WORDS.unknownTag)
    expect(store.getSnapshot().state.tagId).toBe(WRITING.id)
    expect(store.setTag(null)).toBeNull()
    expect(store.getSnapshot().view.tagId).toBeNull()
  })

  it('while the tags have not been read, or could not be, only No tag can be chosen', () => {
    const { store } = storeWithClock()
    expect(store.setTag(AZ_104.id)).toBe(TAG_WORDS.unknownTag)
    store.setTagsInUse([AZ_104])
    store.setTag(AZ_104.id)
    store.setTagsInUse(null)
    expect(store.setTag(WRITING.id)).toBe(TAG_WORDS.unknownTag)
    expect(store.setTag(null)).toBeNull()
  })

  it('refuses a tag during a break', () => {
    const { store, clock } = storeWithClock()
    store.setTagsInUse([AZ_104])
    store.act('start')
    clock.now += 25 * MINUTE
    store.tick()
    expect(store.getSnapshot().view.mode).toBe('short_break')
    expect(store.setTag(AZ_104.id)).toBe(TIMER_ERRORS.tagOnBreak)
  })

  it('setTagsInUse drops a chosen tag no longer in use, even mid-session, as a change listeners hear; the session runs on', () => {
    const { store, clock } = storeWithClock()
    store.setTagsInUse([AZ_104, WRITING])
    store.setTag(AZ_104.id)
    store.act('start')
    clock.now += 10 * MINUTE
    let heard = 0
    store.subscribe(() => {
      heard += 1
    })

    store.setTagsInUse([WRITING])
    expect(heard).toBe(1)
    expect(store.getSnapshot().state.tagId).toBeNull()
    expect(store.getSnapshot().view).toMatchObject({ status: 'running', tagId: null })

    // Tags that still include the chosen one, or can't be read, change nothing.
    store.setTag(WRITING.id)
    const before = store.getSnapshot()
    store.setTagsInUse([WRITING, AZ_104])
    store.setTagsInUse(null)
    expect(store.getSnapshot()).toBe(before)
  })

  it('setTagsInUse with no timer loaded changes nothing; the tags it gives are used when the timer loads', () => {
    const tagged = storeWithClock().store
    tagged.setTagsInUse([AZ_104])
    tagged.setTag(AZ_104.id)
    const saved = checkSavedTimer(toSavedTimer(tagged.getSnapshot().state, T0), T0)
    if (!saved.ok) {
      throw new Error('The saved timer failed a check.')
    }

    const { store } = unloadedStore()
    const before = store.getSnapshot()
    store.setTagsInUse([WRITING])
    expect(store.getSnapshot()).toBe(before)
    store.load(saved.value, ONLY_POMODORO)
    expect(store.getSnapshot().state.tagId).toBeNull()

    const kept = unloadedStore().store
    kept.setTagsInUse([AZ_104])
    kept.load(saved.value, ONLY_POMODORO)
    expect(kept.getSnapshot().state.tagId).toBe(AZ_104.id)

    // Tags not read yet: the restored tag is kept.
    const unread = unloadedStore().store
    unread.load(saved.value, ONLY_POMODORO)
    expect(unread.getSnapshot().state.tagId).toBe(AZ_104.id)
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

describe('run ends, for the alert (D-111)', () => {
  it('counts each end once, with when it really ended, when it was noticed and what comes next', () => {
    const { store, clock } = storeWithClock()
    expect(store.getSnapshot()).toMatchObject({ endCount: 0, lastEnd: null })
    store.act('start')
    clock.now = T0 + 25 * MINUTE + 1500
    store.tick()

    const { endCount, lastEnd } = store.getSnapshot()
    expect(endCount).toBe(1)
    expect(lastEnd).toMatchObject({
      ended: { type: 'focus_saved' },
      endedAt: T0 + 25 * MINUTE,
      noticedAt: T0 + 25 * MINUTE + 1500,
      replayed: false,
      next: { mode: 'short_break', focusSession: 2, plannedMinutes: 5 },
    })
    // Ticks with nothing ending leave the count and the end as they are, so it alerts once.
    clock.now += 1000
    store.tick()
    expect(store.getSnapshot().endCount).toBe(1)
    expect(store.getSnapshot().lastEnd).toBe(lastEnd)
  })

  it('counts a break’s end with its own end time, and a Skip, Stop or Discard too (the rule decides)', () => {
    const { store, clock } = storeWithClock()
    store.act('start')
    clock.now = T0 + 25 * MINUTE
    store.tick()
    store.act('start')
    clock.now += 5 * MINUTE + 300
    store.tick()
    expect(store.getSnapshot()).toMatchObject({
      endCount: 2,
      lastEnd: { ended: { type: 'break_ended', outcome: 'completed', endedAt: T0 + 30 * MINUTE }, endedAt: T0 + 30 * MINUTE, replayed: false },
    })
    store.act('start')
    clock.now += 3 * MINUTE
    store.act('stop')
    expect(store.getSnapshot()).toMatchObject({ endCount: 3, lastEnd: { ended: { type: 'focus_discarded' }, endedAt: null } })
  })

  it('reports an end found while replaying a saved timer at load as replayed', () => {
    const before = storeWithClock()
    before.store.act('start')
    const saved = checkSavedTimer(toSavedTimer(before.store.unload(), T0), T0)
    if (!saved.ok) {
      throw new Error('The saved timer should pass its checks.')
    }
    const { store, clock } = unloadedStore()
    clock.now = T0 + 25 * MINUTE + 5000
    store.load(saved.value, ONLY_POMODORO)
    expect(store.getSnapshot()).toMatchObject({ endCount: 1, lastEnd: { replayed: true, endedAt: T0 + 25 * MINUTE, noticedAt: T0 + 25 * MINUTE + 5000 } })
  })

  it('a refused action or an announcement ends nothing', () => {
    const { store } = storeWithClock()
    store.act('stop')
    store.announce('Deep work selected')
    expect(store.getSnapshot().endCount).toBe(0)
  })
})
