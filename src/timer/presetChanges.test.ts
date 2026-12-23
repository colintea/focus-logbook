import { describe, expect, it } from 'vitest'
import { DEEP_WORK, DEEP_WORK_LENGTHS, ONLY_POMODORO, POMODORO_AND_DEEP_WORK, POMODORO_PRESET, presetRecord } from '../testing/presets.ts'
import { POMODORO, POMODORO_ID } from './defaults.ts'
import { MAX_PRESETS, type Preset, type PresetDraft, PRESET_WORDS, presetsInUse } from './presets.ts'
import {
  addPreset,
  advanceTimer,
  createTimerState,
  deletePreset,
  editPreset,
  movePreset,
  pauseTimer,
  presetChangeRefusal,
  setPlannedMinutes,
  skipBreak,
  startTimer,
  type Step,
  stopFocus,
  switchPreset,
  TIMER_ERRORS,
  type TimerContext,
  type TimerState,
  viewTimer,
} from './timer.ts'

const SECOND = 1000
const MINUTE = 60 * SECOND

/** Thursday 2026-12-10, 09:00 in Toronto (14:00 UTC). */
const T0 = Date.parse('2026-12-10T14:00:00Z')
const at = (minutes: number): number => T0 + minutes * MINUTE

/** The UUID the next added preset gets. */
const NEW_ID = '7c1e4b2a-9d3f-4e8a-b6c5-0f2d1a3e5b79'

function ctx(now: number, newId = () => NEW_ID): TimerContext {
  return { now, timeZone: 'America/Toronto', newId }
}

/** The state after an action that must be applied. */
function ok(step: Step): TimerState {
  expect(step.error).toBeNull()
  return step.state
}

/** The action must be refused with `error`, leaving the state exactly as it was. */
function refused(before: TimerState, step: Step, error: string): void {
  expect(step).toEqual({ state: before, ended: null, error })
  expect(step.state).toBe(before)
}

const view = (state: TimerState, now: number) => viewTimer(state, ctx(now))

const READING: PresetDraft = { name: 'Reading', focusMinutes: 40, shortBreakMinutes: 8, longBreakMinutes: 20, longBreakAfter: 3 }

/** Completes `count` focus sessions from `from`, skipping the short breaks between them; the last break is left on offer. */
function sessionsDone(state: TimerState, count: number, from = at(0)): { state: TimerState; now: number } {
  let current = state
  let now = from
  for (let i = 0; i < count; i += 1) {
    if (current.timer.mode !== 'focus') {
      current = ok(skipBreak(current, ctx(now)))
    }
    current = ok(startTimer(current, ctx(now)))
    now += view(current, now).plannedMinutes * MINUTE
    current = advanceTimer(current, ctx(now)).state
  }
  return { state: current, now }
}

/** The same with the last break skipped too: before a focus session, when presets can change (D-150). */
function readyAfter(state: TimerState, count: number): { state: TimerState; now: number } {
  const done = sessionsDone(state, count)
  return { state: ok(skipBreak(done.state, ctx(done.now))), now: done.now }
}

/** Each state where presets can't change (W1), with the time it was reached and the words that refuse a preset change there. */
function underWay(): readonly [string, TimerState, number, string][] {
  const ready = createTimerState(POMODORO_AND_DEEP_WORK)
  const running = ok(startTimer(ready, ctx(at(0))))
  const paused = ok(pauseTimer(running, ctx(at(5))))
  const offered = stopFocus(running, ctx(at(20))).state
  const onBreak = ok(startTimer(offered, ctx(at(21))))
  const breakPaused = ok(pauseTimer(onBreak, ctx(at(22))))
  return [
    ['a running focus session', running, at(1), PRESET_WORDS.focusUnderWay],
    ['a paused focus session', paused, at(6), PRESET_WORDS.focusUnderWay],
    ['a break on offer', offered, at(20.5), PRESET_WORDS.breakUnderWay],
    ['a running break', onBreak, at(21.5), PRESET_WORDS.breakUnderWay],
    ['a paused break', breakPaused, at(23), PRESET_WORDS.breakUnderWay],
  ]
}

describe('changing presets only before a focus session (W1; D-90, D-150)', () => {
  it('words the refusals as D-90 does', () => {
    expect(PRESET_WORDS.focusUnderWay).toBe('Stop or finish the session to change presets.')
    expect(PRESET_WORDS.breakUnderWay).toBe('Skip or finish the break to change presets.')
  })

  it.each(underWay())('refuses a switch, an add, an edit and a delete during %s, and changes nothing', (_name, state, now, error) => {
    expect(presetChangeRefusal(state)).toBe(error)
    refused(state, switchPreset(state, DEEP_WORK.id, ctx(now)), error)
    refused(state, addPreset(state, READING, ctx(now)), error)
    refused(state, editPreset(state, DEEP_WORK.id, { ...DEEP_WORK, name: 'Deep work 2' }, ctx(now)), error)
    refused(state, editPreset(state, POMODORO_ID, { ...POMODORO_PRESET, focusMinutes: 30 }, ctx(now)), error)
    refused(state, deletePreset(state, DEEP_WORK.id, ctx(now)), error)
    refused(state, movePreset(state, DEEP_WORK.id, 0, ctx(now)), error)
  })

  it('allows them when a focus session is ready', () => {
    const ready = createTimerState(POMODORO_AND_DEEP_WORK)
    expect(presetChangeRefusal(ready)).toBeNull()
    expect(ok(switchPreset(ready, DEEP_WORK.id, ctx(at(0)))).presetId).toBe(DEEP_WORK.id)
    expect(ok(addPreset(ready, READING, ctx(at(0)))).presetId).toBe(NEW_ID)
    expect(ok(editPreset(ready, DEEP_WORK.id, { ...DEEP_WORK, focusMinutes: 45 }, ctx(at(0)))).presets[1].focusMinutes).toBe(45)
    expect(ok(deletePreset(ready, DEEP_WORK.id, ctx(at(0)))).presets[1].deleted).toBe(true)
  })

  it('allows them again once the break on offer is skipped, or over', () => {
    const offered = stopFocus(ok(startTimer(createTimerState(POMODORO_AND_DEEP_WORK), ctx(at(0)))), ctx(at(20))).state
    expect(offered.timer).toMatchObject({ mode: 'short_break', countdown: { status: 'idle' } })
    const over = advanceTimer(ok(startTimer(offered, ctx(at(20)))), ctx(at(25))).state
    for (const ready of [ok(skipBreak(offered, ctx(at(20)))), over]) {
      expect(presetChangeRefusal(ready)).toBeNull()
      expect(ok(switchPreset(ready, DEEP_WORK.id, ctx(at(26)))).presetId).toBe(DEEP_WORK.id)
      expect(ok(addPreset(ready, READING, ctx(at(26)))).presetId).toBe(NEW_ID)
      expect(ok(editPreset(ready, POMODORO_ID, { ...POMODORO_PRESET, shortBreakMinutes: 7 }, ctx(at(26)))).preset.shortBreakMinutes).toBe(7)
      expect(ok(deletePreset(ready, DEEP_WORK.id, ctx(at(26)))).presets[1].deleted).toBe(true)
    }
  })

  it('refuses a change once the run has ended meanwhile, as every action does', () => {
    const running = ok(startTimer(createTimerState(POMODORO_AND_DEEP_WORK), ctx(at(0))))
    const step = switchPreset(running, DEEP_WORK.id, ctx(at(30)))
    expect(step.error).toBe(TIMER_ERRORS.alreadyEnded)
    expect(step.state.presetId).toBe(POMODORO_ID)
  })
})

describe('switchPreset (D-90)', () => {
  it('gives the focus timer on offer the new length and names the selected preset', () => {
    const switched = ok(switchPreset(createTimerState(POMODORO_AND_DEEP_WORK), DEEP_WORK.id, ctx(at(0))))
    expect(switched).toMatchObject({ presetId: DEEP_WORK.id, preset: DEEP_WORK_LENGTHS })
    expect(view(switched, at(0))).toMatchObject({ mode: 'focus', status: 'idle', plannedMinutes: 50 })
  })

  it('drops a one-off edit', () => {
    const edited = ok(setPlannedMinutes(createTimerState(POMODORO_AND_DEEP_WORK), 90, ctx(at(0))))
    expect(view(edited, at(0)).plannedMinutes).toBe(90)

    expect(view(ok(switchPreset(edited, DEEP_WORK.id, ctx(at(0)))), at(0)).plannedMinutes).toBe(50)
  })

  it('keeps the dots: 3 done with a long break after 4, switched to a preset with 2, shows 2 dots, and the next session offers the long break', () => {
    const three = readyAfter(createTimerState(POMODORO_AND_DEEP_WORK), 3)
    expect(view(three.state, three.now)).toMatchObject({ mode: 'focus', status: 'idle', dots: 3 })

    const switched = ok(switchPreset(three.state, DEEP_WORK.id, ctx(three.now)))
    expect(switched.cycle).toEqual(three.state.cycle)
    expect(view(switched, three.now)).toMatchObject({ mode: 'focus', status: 'idle', plannedMinutes: 50, dots: 2 })
    const next = sessionsDone(switched, 1, three.now)
    expect(view(next.state, next.now)).toMatchObject({ mode: 'long_break', status: 'idle', plannedMinutes: 20, dots: 2 })
  })

  it('keeps the count, so switching back shows the dots again, and the next session offers the break it would have', () => {
    const two = readyAfter(createTimerState(POMODORO_AND_DEEP_WORK), 2)
    const there = ok(switchPreset(two.state, DEEP_WORK.id, ctx(two.now)))
    const back = ok(switchPreset(there, POMODORO_ID, ctx(two.now)))
    expect(view(back, two.now)).toMatchObject({ mode: 'focus', plannedMinutes: 25, dots: 2 })
    const next = sessionsDone(back, 1, two.now)
    expect(view(next.state, next.now)).toMatchObject({ mode: 'short_break', plannedMinutes: 5, dots: 3 })
  })

  it('a session that would have earned the long break offers a short one under a larger "long break after"', () => {
    const presets = [presetRecord(DEEP_WORK.id, 'Deep work', DEEP_WORK_LENGTHS, 0), presetRecord(POMODORO_ID, 'Pomodoro', POMODORO, 1)]
    const one = readyAfter(createTimerState(presets), 1)
    const stayed = sessionsDone(one.state, 1, one.now)
    expect(view(stayed.state, stayed.now)).toMatchObject({ mode: 'long_break', plannedMinutes: 20, dots: 2 })

    const switched = sessionsDone(ok(switchPreset(one.state, POMODORO_ID, ctx(one.now))), 1, one.now)
    expect(view(switched.state, switched.now)).toMatchObject({ mode: 'short_break', plannedMinutes: 5, dots: 2 })
  })

  it('picking the preset already in use changes nothing but a one-off length, which it ends (O3)', () => {
    const ready = createTimerState(POMODORO_AND_DEEP_WORK)
    expect(switchPreset(ready, POMODORO_ID, ctx(at(0)))).toEqual({ state: ready, ended: null, error: null })

    const edited = ok(setPlannedMinutes(ready, 90, ctx(at(0))))
    expect(ok(switchPreset(edited, POMODORO_ID, ctx(at(0))))).toEqual(ready)
  })

  it('refuses a preset that is not in use: missing or deleted', () => {
    const ready = createTimerState([POMODORO_PRESET, { ...DEEP_WORK, deleted: true }])
    refused(ready, switchPreset(ready, DEEP_WORK.id, ctx(at(0))), PRESET_WORDS.unknownPreset)
    refused(ready, switchPreset(ready, NEW_ID, ctx(at(0))), PRESET_WORDS.unknownPreset)
  })

  it('applies the new lengths to the run after the one under way when it ends', () => {
    // Switched while ready, then started: the session and the break after it use Deep work.
    const switched = ok(switchPreset(createTimerState(POMODORO_AND_DEEP_WORK), DEEP_WORK.id, ctx(at(0))))
    const running = ok(startTimer(switched, ctx(at(0))))
    const ended = advanceTimer(running, ctx(at(50))).state
    expect(view(ended, at(50))).toMatchObject({ mode: 'short_break', plannedMinutes: 10, dots: 1 })
  })
})

describe('addPreset (D-90, D-91)', () => {
  it('adds the preset last, with the ID from the context and the times now, and selects it', () => {
    const one = readyAfter(createTimerState(POMODORO_AND_DEEP_WORK), 1)
    const added = ok(addPreset(one.state, { ...READING, name: '  Reading  ' }, ctx(at(26) + 500)))

    expect(added.presets).toEqual([
      POMODORO_PRESET,
      DEEP_WORK,
      {
        id: NEW_ID,
        name: 'Reading',
        focusMinutes: 40,
        shortBreakMinutes: 8,
        longBreakMinutes: 20,
        longBreakAfter: 3,
        deleted: false,
        order: Date.parse('2026-12-10T14:26:00.000Z') / 1000,
        createdAt: '2026-12-10T14:26:00.000Z',
        updatedAt: '2026-12-10T14:26:00.000Z',
      },
    ])
    expect(added.presetId).toBe(NEW_ID)
    // The session on offer has its length, and the break after it too.
    expect(view(added, at(26))).toMatchObject({ mode: 'focus', status: 'idle', plannedMinutes: 40, dots: 1 })
    const next = sessionsDone(added, 1, at(27))
    expect(view(next.state, next.now)).toMatchObject({ mode: 'short_break', status: 'idle', plannedMinutes: 8, dots: 2 })
  })

  it('refuses a name that clashes, ignoring case, or breaks a rule, with the first message in the editor', () => {
    const ready = createTimerState(POMODORO_AND_DEEP_WORK)
    refused(ready, addPreset(ready, { ...READING, name: 'deep work' }, ctx(at(0))), PRESET_WORDS.nameTaken)
    refused(ready, addPreset(ready, { ...READING, name: ' ' }, ctx(at(0))), PRESET_WORDS.enterName)
    refused(ready, addPreset(ready, { ...READING, name: 'A'.repeat(25) }, ctx(at(0))), PRESET_WORDS.nameTooLong)
    refused(ready, addPreset(ready, { ...READING, focusMinutes: 200, longBreakAfter: 1 }, ctx(at(0))), 'At most 180 min')
    refused(ready, addPreset(ready, { ...READING, longBreakAfter: 1 }, ctx(at(0))), 'At least 2 sessions')
  })

  it('comes after every other, a deleted one with a larger order included (P4)', () => {
    const deleted: Preset = { ...DEEP_WORK, deleted: true, order: 5_000_000_000 }
    const added = ok(addPreset(createTimerState([POMODORO_PRESET, deleted]), READING, ctx(at(0)))).presets
    expect(added.map((preset) => preset.name)).toEqual(['Pomodoro', 'Deep work', 'Reading'])
    expect(added[2]).toMatchObject({ order: 5_000_000_001, createdAt: '2026-12-10T14:00:00.000Z' })
  })

  it("takes a deleted preset's name", () => {
    const ready = createTimerState([POMODORO_PRESET, { ...DEEP_WORK, deleted: true }])
    expect(ok(addPreset(ready, { ...READING, name: 'Deep Work' }, ctx(at(0)))).presets.at(-1)).toMatchObject({ name: 'Deep Work', id: NEW_ID })
  })

  it('refuses a 13th preset in use; deleted presets do not count', () => {
    let ids = 0
    const nextId = () => `00000000-0000-4000-8000-${String(++ids).padStart(12, '0')}`
    let state = createTimerState(ONLY_POMODORO)
    for (let n = 2; n <= MAX_PRESETS; n += 1) {
      state = ok(addPreset(state, { ...READING, name: `Preset ${n}` }, ctx(at(n), nextId)))
    }
    expect(presetsInUse(state.presets)).toHaveLength(12)
    refused(state, addPreset(state, { ...READING, name: 'Preset 13' }, ctx(at(13), nextId)), PRESET_WORDS.tooMany)
    expect(PRESET_WORDS.tooMany).toBe('You can have up to 12 presets.')

    const fewer = ok(deletePreset(state, POMODORO_ID, ctx(at(14))))
    expect(fewer.presets).toHaveLength(12)
    const thirteenth = ok(addPreset(fewer, { ...READING, name: 'Preset 13' }, ctx(at(15), nextId)))
    expect(thirteenth.presets).toHaveLength(13)
    expect(presetsInUse(thirteenth.presets)).toHaveLength(12)
  })

  it('lists a preset added with the clock set back after the others', () => {
    const added = ok(addPreset(createTimerState(POMODORO_AND_DEEP_WORK), READING, ctx(Date.parse('2026-01-01T00:00:00Z'))))
    expect(added.presets.at(-1)).toMatchObject({ createdAt: '2026-12-01T12:01:01.000Z', updatedAt: '2026-01-01T00:00:00.000Z' })
  })

  it('throws if the context gives an ID that is not a UUID or is taken, a bug rather than a refusal', () => {
    const ready = createTimerState(POMODORO_AND_DEEP_WORK)
    expect(() => addPreset(ready, READING, ctx(at(0), () => 'preset-1'))).toThrow(Error)
    expect(() => addPreset(ready, READING, ctx(at(0), () => DEEP_WORK.id))).toThrow(Error)
  })
})

describe('editPreset (D-90, D-91)', () => {
  it('editing the selected preset: the run on offer takes the new length; a one-off one stays, and the runs after it take the new one (O2)', () => {
    const ready = createTimerState(POMODORO_AND_DEEP_WORK)
    const draft = { ...POMODORO_PRESET, name: 'Classic', focusMinutes: 30 }
    const saved = ok(editPreset(ready, POMODORO_ID, draft, ctx(at(1))))
    expect(saved.presets[0]).toEqual({ ...POMODORO_PRESET, name: 'Classic', focusMinutes: 30, updatedAt: '2026-12-10T14:01:00.000Z' })
    expect(saved).toMatchObject({ presetId: POMODORO_ID, preset: { ...POMODORO, focusMinutes: 30 } })
    expect(view(saved, at(1)).plannedMinutes).toBe(30)

    const edited = ok(editPreset(ok(setPlannedMinutes(ready, 90, ctx(at(0)))), POMODORO_ID, draft, ctx(at(1))))
    expect(edited).toMatchObject({ presets: saved.presets, preset: { ...POMODORO, focusMinutes: 30 } })
    expect(view(edited, at(1)).plannedMinutes).toBe(90)
    const after = readyAfter(edited, 1)
    expect(view(after.state, after.now)).toMatchObject({ mode: 'focus', plannedMinutes: 30 })
  })

  it('a changed "long break after" counts for the break the next session earns', () => {
    const two = readyAfter(createTimerState(POMODORO_AND_DEEP_WORK), 2)
    const saved = ok(editPreset(two.state, POMODORO_ID, { ...POMODORO_PRESET, longBreakAfter: 3 }, ctx(two.now)))
    const next = sessionsDone(saved, 1, two.now)
    expect(view(next.state, next.now)).toMatchObject({ mode: 'long_break', plannedMinutes: 15, dots: 3 })
  })

  it('editing another preset leaves the selection and the run on offer as they are', () => {
    const edited = ok(setPlannedMinutes(createTimerState(POMODORO_AND_DEEP_WORK), 90, ctx(at(0))))
    const saved = ok(editPreset(edited, DEEP_WORK.id, { ...DEEP_WORK, focusMinutes: 60 }, ctx(at(1))))

    expect(saved.presets[1]).toMatchObject({ focusMinutes: 60, createdAt: DEEP_WORK.createdAt, updatedAt: '2026-12-10T14:01:00.000Z' })
    expect(saved).toMatchObject({ presetId: POMODORO_ID, preset: POMODORO, timer: edited.timer, cycle: edited.cycle })
  })

  it('changes nothing, its time included, when nothing was changed', () => {
    const ready = createTimerState(POMODORO_AND_DEEP_WORK)
    expect(editPreset(ready, DEEP_WORK.id, { ...DEEP_WORK, name: ' Deep work ' }, ctx(at(1)))).toEqual({ state: ready, ended: null, error: null })
  })

  it("lets a preset keep its name in another case, but not take another preset's", () => {
    const ready = createTimerState(POMODORO_AND_DEEP_WORK)
    expect(ok(editPreset(ready, DEEP_WORK.id, { ...DEEP_WORK, name: 'DEEP WORK' }, ctx(at(1)))).presets[1].name).toBe('DEEP WORK')
    refused(ready, editPreset(ready, DEEP_WORK.id, { ...DEEP_WORK, name: 'pomodoro' }, ctx(at(1))), PRESET_WORDS.nameTaken)
    refused(ready, editPreset(ready, DEEP_WORK.id, { ...DEEP_WORK, shortBreakMinutes: 31 }, ctx(at(1))), 'At most 30 min')
  })

  it('refuses a preset that is not in use', () => {
    const ready = createTimerState([POMODORO_PRESET, { ...DEEP_WORK, deleted: true }])
    refused(ready, editPreset(ready, DEEP_WORK.id, DEEP_WORK, ctx(at(1))), PRESET_WORDS.unknownPreset)
  })
})

describe('deletePreset (D-90, D-91)', () => {
  it('marks the preset deleted, with the time, and keeps it in the list so the deletion can sync', () => {
    const ready = createTimerState(POMODORO_AND_DEEP_WORK)
    const deleted = ok(deletePreset(ready, DEEP_WORK.id, ctx(at(2))))
    expect(deleted.presets).toEqual([POMODORO_PRESET, { ...DEEP_WORK, deleted: true, updatedAt: '2026-12-10T14:02:00.000Z' }])
    expect(deleted.presetId).toBe(POMODORO_ID)
    expect(deleted.timer).toBe(ready.timer)
  })

  it("can't delete the last preset in use", () => {
    expect(PRESET_WORDS.onlyPreset).toBe("Your only preset can't be deleted.")
    const only = createTimerState(ONLY_POMODORO)
    refused(only, deletePreset(only, POMODORO_ID, ctx(at(0))), PRESET_WORDS.onlyPreset)

    const oneLeft = ok(deletePreset(createTimerState(POMODORO_AND_DEEP_WORK), POMODORO_ID, ctx(at(0))))
    refused(oneLeft, deletePreset(oneLeft, DEEP_WORK.id, ctx(at(1))), PRESET_WORDS.onlyPreset)
  })

  it('deleting the selected preset selects the first remaining one; a one-off length stays (D1, O2)', () => {
    const third: Preset = presetRecord(NEW_ID, 'Reading', { focusMinutes: 40, shortBreakMinutes: 8, longBreakMinutes: 20, longBreakAfter: 3 }, 2)
    const ready = createTimerState([POMODORO_PRESET, DEEP_WORK, third], third.id)
    const edited = ok(setPlannedMinutes(ready, 90, ctx(at(0))))
    const oneOff = ok(deletePreset(edited, third.id, ctx(at(1))))
    expect(oneOff).toMatchObject({ presetId: POMODORO_ID, preset: POMODORO })
    expect(view(oneOff, at(1)).plannedMinutes).toBe(90)

    const deleted = ok(deletePreset(ready, third.id, ctx(at(1))))
    expect(deleted).toMatchObject({ presetId: POMODORO_ID, preset: POMODORO })
    expect(view(deleted, at(1)).plannedMinutes).toBe(25)

    const pomodoroGone = ok(deletePreset(deleted, POMODORO_ID, ctx(at(2))))
    expect(pomodoroGone).toMatchObject({ presetId: DEEP_WORK.id, preset: DEEP_WORK_LENGTHS })
  })

  it('refuses a preset already deleted, or missing', () => {
    const ready = createTimerState([POMODORO_PRESET, DEEP_WORK, { ...presetRecord(NEW_ID, 'Old', POMODORO, 2), deleted: true }])
    refused(ready, deletePreset(ready, NEW_ID, ctx(at(0))), PRESET_WORDS.unknownPreset)
    refused(ready, deletePreset(ready, '00000000-0000-4000-8000-000000000099', ctx(at(0))), PRESET_WORDS.unknownPreset)
  })
})

describe('movePreset (P5, D-151)', () => {
  /** Four presets listed A, B, C, D, whose IDs and times say other things. */
  const order = 1000
  const preset = (n: number, name: string, place: number, extra: Partial<Preset> = {}): Preset => ({
    ...presetRecord(`00000000-0000-4000-8000-00000000000${n}`, name, DEEP_WORK_LENGTHS, 9 - place),
    order: order + place,
    ...extra,
  })
  const A = preset(7, 'A', 1)
  const B = preset(2, 'B', 2)
  const C = preset(9, 'C', 3)
  const D = preset(4, 'D', 4)
  const LIST = [A, B, C, D]
  const names = (state: TimerState) => presetsInUse(state.presets).map((item) => item.name).join('')
  const MOVED_AT = '2026-12-10T14:05:00.000Z'

  it.each<[string, Preset, number, string, number]>([
    ['between two others, going up', D, 1, 'ADBC', order + 1.5],
    ['between two others, going down', A, 2, 'BCAD', order + 3.5],
    ['to the start', C, 0, 'CABD', order],
    ['to the end', B, 3, 'ACDB', order + 5],
    ['one place down', B, 2, 'ACBD', order + 3.5],
    ['one place up', C, 1, 'ACBD', order + 1.5],
  ])('%s: it gets a number for its new place, and only its own record changes, with its time', (_what, moved, toIndex, list, number) => {
    const ready = createTimerState(LIST)
    const after = ok(movePreset(ready, moved.id, toIndex, ctx(at(5) + 700)))
    expect(names(after)).toBe(list)
    expect(after.presets.find((item) => item.id === moved.id)).toEqual({ ...moved, order: number, updatedAt: MOVED_AT })
    // The very same records, so a save writes only the one that moved.
    for (const other of LIST.filter((item) => item !== moved)) {
      expect(after.presets).toContain(other)
    }
  })

  it('keeps the selection, the run on offer, a one-off length, the dots and the rest of the timer', () => {
    const edited = ok(setPlannedMinutes(createTimerState(LIST, B.id), 90, ctx(at(0))))
    const { presets, ...rest } = ok(movePreset(edited, B.id, 0, ctx(at(5))))
    const { presets: _before, ...before } = edited
    expect(rest).toEqual(before)
    expect(presets[0].name).toBe('B')
  })

  it('works after a session, once its break is skipped, and keeps the dots', () => {
    const one = readyAfter(createTimerState(LIST), 1)
    const after = ok(movePreset(one.state, D.id, 0, ctx(one.now)))
    expect(names(after)).toBe('DABC')
    expect(view(after, one.now).dots).toBe(1)
  })

  it('moving it to where it already is changes nothing', () => {
    const ready = createTimerState(LIST)
    LIST.forEach((item, index) => {
      expect(movePreset(ready, item.id, index, ctx(at(5))).state).toBe(ready)
    })
  })

  it('counts places among the presets in use: deleted ones in between are stepped over and stay as they are', () => {
    const gone: Preset = { ...B, deleted: true }
    const ready = createTimerState([A, gone, C, D])
    const after = ok(movePreset(ready, D.id, 1, ctx(at(5))))
    expect(names(after)).toBe('ADC')
    // Halfway between A and C, which are its neighbors: where the deleted one was.
    expect(after.presets.find((item) => item.id === D.id)?.order).toBe(order + 2)
    expect(after.presets).toContain(gone)
  })

  it('refuses a deleted or unknown preset, and a place that does not exist is a bug', () => {
    const ready = createTimerState([A, { ...B, deleted: true }, C])
    refused(ready, movePreset(ready, B.id, 0, ctx(at(5))), PRESET_WORDS.unknownPreset)
    refused(ready, movePreset(ready, NEW_ID, 0, ctx(at(5))), PRESET_WORDS.unknownPreset)
    for (const place of [-1, 2, 0.5, Number.NaN]) {
      expect(() => movePreset(ready, A.id, place, ctx(at(5)))).toThrow(RangeError)
    }
  })

  it('two neighbors with the same number: this one step numbers them all again, and each keeps its place', () => {
    const tied = [A, { ...B, order: order + 1 }, C, D].sort((x, y) => x.order - y.order || (x.id < y.id ? -1 : 1))
    expect(tied.map((item) => item.name)).toEqual(['B', 'A', 'C', 'D'])
    const after = ok(movePreset(createTimerState(tied), D.id, 1, ctx(at(5))))
    expect(names(after)).toBe('BDAC')
    expect(after.presets.map((item) => item.order)).toEqual([order + 1, order + 2, order + 3, order + 4])
    // B's number is the same as before, so its record is too.
    expect(after.presets[0]).toBe(tied[0])
    expect(after.presets.slice(1).map((item) => item.updatedAt)).toEqual([MOVED_AT, MOVED_AT, MOVED_AT])
  })

  it('into the same gap 100 times: the list is right after every move, and all are numbered again only when no number is left', () => {
    let state = createTimerState([A, { ...B, deleted: true, order: order + 1.9 }, C, D])
    let numberedAgain = 0
    for (let move = 0; move < 100; move += 1) {
      const before = state.presets
      // C and D take turns going into the gap right after A.
      const [first, , last] = presetsInUse(before)
      expect(first.name).toBe('A')
      state = ok(movePreset(state, last.id, 1, ctx(at(5 + move))))
      expect(names(state)).toBe(move % 2 === 0 ? 'ADC' : 'ACD')
      const orders = state.presets.map((item) => item.order)
      expect(new Set(orders).size).toBe(4)
      expect([...orders].sort((x, y) => x - y)).toEqual(orders)
      const changed = state.presets.filter((item) => !before.includes(item))
      if (changed.length > 1) {
        numberedAgain += 1
        expect(orders.every((number) => Number.isInteger(number))).toBe(true)
        // The deleted one is numbered too, so Undo would put it back in its place.
        expect(state.presets.find((item) => item.id === B.id)?.deleted).toBe(true)
      } else {
        expect(changed.map((item) => item.id)).toEqual([last.id])
      }
    }
    expect(numberedAgain).toBeGreaterThan(0)
    expect(numberedAgain).toBeLessThan(5)
  })

  it('numbers from another device that are too large to count up from are replaced too', () => {
    const huge = [A, B, C].map((item, index) => ({ ...item, order: Number.MAX_VALUE - (2 - index) * 1e300 }))
    const after = ok(movePreset(createTimerState([huge[0], huge[1], { ...huge[2], order: Number.MAX_VALUE }]), A.id, 2, ctx(at(5))))
    expect(names(after)).toBe('BCA')
    expect(after.presets.map((item) => item.order)).toEqual([0, 1, 2])
  })
})

describe('createTimerState with presets', () => {
  it('names the selected preset: the one asked for if in use, otherwise the first in use', () => {
    expect(createTimerState(POMODORO_AND_DEEP_WORK)).toMatchObject({ presetId: POMODORO_ID, preset: POMODORO })
    expect(createTimerState(POMODORO_AND_DEEP_WORK, DEEP_WORK.id)).toMatchObject({ presetId: DEEP_WORK.id, preset: DEEP_WORK_LENGTHS })
    const pomodoroDeleted = [{ ...POMODORO_PRESET, deleted: true }, DEEP_WORK]
    expect(createTimerState(pomodoroDeleted, POMODORO_ID)).toMatchObject({ presetId: DEEP_WORK.id })
  })
})
