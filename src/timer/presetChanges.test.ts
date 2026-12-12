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

/** Completes `count` focus sessions from at(0), skipping the short breaks between them; the last break is left on offer. */
function sessionsDone(state: TimerState, count: number): { state: TimerState; now: number } {
  let current = state
  let now = at(0)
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

/** Each state where a run is under way, with the time it was reached and the words that refuse a preset change there. */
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
    ['a running break', onBreak, at(21.5), PRESET_WORDS.breakUnderWay],
    ['a paused break', breakPaused, at(23), PRESET_WORDS.breakUnderWay],
  ]
}

describe('changing presets only when no run is under way (D-90)', () => {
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
  })

  it('allows them when a focus session is ready', () => {
    const ready = createTimerState(POMODORO_AND_DEEP_WORK)
    expect(presetChangeRefusal(ready)).toBeNull()
    expect(ok(switchPreset(ready, DEEP_WORK.id, ctx(at(0)))).presetId).toBe(DEEP_WORK.id)
    expect(ok(addPreset(ready, READING, ctx(at(0)))).presetId).toBe(NEW_ID)
    expect(ok(editPreset(ready, DEEP_WORK.id, { ...DEEP_WORK, focusMinutes: 45 }, ctx(at(0)))).presets[1].focusMinutes).toBe(45)
    expect(ok(deletePreset(ready, DEEP_WORK.id, ctx(at(0)))).presets[1].deleted).toBe(true)
  })

  it('allows them when a break is on offer', () => {
    const offered = stopFocus(ok(startTimer(createTimerState(POMODORO_AND_DEEP_WORK), ctx(at(0)))), ctx(at(20))).state
    expect(offered.timer).toMatchObject({ mode: 'short_break', countdown: { status: 'idle' } })
    expect(presetChangeRefusal(offered)).toBeNull()
    expect(ok(switchPreset(offered, DEEP_WORK.id, ctx(at(21)))).presetId).toBe(DEEP_WORK.id)
    expect(ok(addPreset(offered, READING, ctx(at(21)))).presetId).toBe(NEW_ID)
    expect(ok(editPreset(offered, POMODORO_ID, { ...POMODORO_PRESET, shortBreakMinutes: 7 }, ctx(at(21)))).preset.shortBreakMinutes).toBe(7)
    expect(ok(deletePreset(offered, DEEP_WORK.id, ctx(at(21)))).presets[1].deleted).toBe(true)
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

  it('keeps the dots: 3 done with a long break after 4, switched to a preset with 2, offers the long break and shows 2 dots', () => {
    const three = sessionsDone(createTimerState(POMODORO_AND_DEEP_WORK), 3)
    expect(view(three.state, three.now)).toMatchObject({ mode: 'short_break', status: 'idle', plannedMinutes: 5, dots: 3 })

    const switched = ok(switchPreset(three.state, DEEP_WORK.id, ctx(three.now)))
    expect(switched.cycle).toEqual(three.state.cycle)
    expect(view(switched, three.now)).toMatchObject({ mode: 'long_break', status: 'idle', plannedMinutes: 20, dots: 2 })
  })

  it('keeps the count, so switching back offers the short break and shows the 3 dots again', () => {
    const three = sessionsDone(createTimerState(POMODORO_AND_DEEP_WORK), 3)
    const there = ok(switchPreset(three.state, DEEP_WORK.id, ctx(three.now)))
    const back = ok(switchPreset(there, POMODORO_ID, ctx(three.now)))
    expect(view(back, three.now)).toMatchObject({ mode: 'short_break', plannedMinutes: 5, dots: 3 })
  })

  it('works out a long break on offer again as a short one under a larger "long break after"', () => {
    const presets = [presetRecord(DEEP_WORK.id, 'Deep work', DEEP_WORK_LENGTHS, 0), presetRecord(POMODORO_ID, 'Pomodoro', POMODORO, 1)]
    const two = sessionsDone(createTimerState(presets), 2)
    expect(view(two.state, two.now)).toMatchObject({ mode: 'long_break', plannedMinutes: 20, dots: 2 })

    const switched = ok(switchPreset(two.state, POMODORO_ID, ctx(two.now)))
    expect(view(switched, two.now)).toMatchObject({ mode: 'short_break', plannedMinutes: 5, dots: 2 })
  })

  it('changes nothing when switching to the preset already selected', () => {
    const edited = ok(setPlannedMinutes(createTimerState(POMODORO_AND_DEEP_WORK), 90, ctx(at(0))))
    const step = switchPreset(edited, POMODORO_ID, ctx(at(0)))
    expect(step).toEqual({ state: edited, ended: null, error: null })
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
    const offered = stopFocus(ok(startTimer(createTimerState(POMODORO_AND_DEEP_WORK), ctx(at(0)))), ctx(at(20))).state
    const added = ok(addPreset(offered, { ...READING, name: '  Reading  ' }, ctx(at(21) + 500)))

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
        createdAt: '2026-12-10T14:21:00.000Z',
        updatedAt: '2026-12-10T14:21:00.000Z',
      },
    ])
    expect(added.presetId).toBe(NEW_ID)
    // The break on offer is worked out again with the new preset.
    expect(view(added, at(21))).toMatchObject({ mode: 'short_break', status: 'idle', plannedMinutes: 8, dots: 1 })
  })

  it('refuses a name that clashes, ignoring case, or breaks a rule, with the first message in the editor', () => {
    const ready = createTimerState(POMODORO_AND_DEEP_WORK)
    refused(ready, addPreset(ready, { ...READING, name: 'deep work' }, ctx(at(0))), PRESET_WORDS.nameTaken)
    refused(ready, addPreset(ready, { ...READING, name: ' ' }, ctx(at(0))), PRESET_WORDS.enterName)
    refused(ready, addPreset(ready, { ...READING, name: 'A'.repeat(25) }, ctx(at(0))), PRESET_WORDS.nameTooLong)
    refused(ready, addPreset(ready, { ...READING, focusMinutes: 200, longBreakAfter: 1 }, ctx(at(0))), 'At most 180 min')
    refused(ready, addPreset(ready, { ...READING, longBreakAfter: 1 }, ctx(at(0))), 'At least 2 sessions')
  })

  it("takes a deleted preset's name", () => {
    const ready = createTimerState([POMODORO_PRESET, { ...DEEP_WORK, deleted: true }])
    expect(ok(addPreset(ready, { ...READING, name: 'Deep Work' }, ctx(at(0)))).presets.at(-1)).toMatchObject({ name: 'Deep Work', id: NEW_ID })
  })

  it('refuses a 9th preset in use; deleted presets do not count', () => {
    let ids = 0
    const nextId = () => `00000000-0000-4000-8000-${String(++ids).padStart(12, '0')}`
    let state = createTimerState(ONLY_POMODORO)
    for (let n = 2; n <= MAX_PRESETS; n += 1) {
      state = ok(addPreset(state, { ...READING, name: `Preset ${n}` }, ctx(at(n), nextId)))
    }
    expect(presetsInUse(state.presets)).toHaveLength(8)
    refused(state, addPreset(state, { ...READING, name: 'Preset 9' }, ctx(at(10), nextId)), PRESET_WORDS.tooMany)
    expect(PRESET_WORDS.tooMany).toBe('You can have up to 8 presets.')

    const fewer = ok(deletePreset(state, POMODORO_ID, ctx(at(11))))
    expect(fewer.presets).toHaveLength(8)
    const ninth = ok(addPreset(fewer, { ...READING, name: 'Preset 9' }, ctx(at(12), nextId)))
    expect(ninth.presets).toHaveLength(9)
    expect(presetsInUse(ninth.presets)).toHaveLength(8)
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
  it('editing the selected preset applies like a switch: the run on offer takes the new length, a one-off edit is dropped', () => {
    const edited = ok(setPlannedMinutes(createTimerState(POMODORO_AND_DEEP_WORK), 90, ctx(at(0))))
    const saved = ok(editPreset(edited, POMODORO_ID, { ...POMODORO_PRESET, name: 'Classic', focusMinutes: 30 }, ctx(at(1))))

    expect(saved.presets[0]).toEqual({ ...POMODORO_PRESET, name: 'Classic', focusMinutes: 30, updatedAt: '2026-12-10T14:01:00.000Z' })
    expect(saved).toMatchObject({ presetId: POMODORO_ID, preset: { ...POMODORO, focusMinutes: 30 } })
    expect(view(saved, at(1)).plannedMinutes).toBe(30)
  })

  it('editing the selected preset with a break on offer works the break out again', () => {
    const three = sessionsDone(createTimerState(POMODORO_AND_DEEP_WORK), 3)
    const saved = ok(editPreset(three.state, POMODORO_ID, { ...POMODORO_PRESET, longBreakAfter: 3 }, ctx(three.now)))
    expect(view(saved, three.now)).toMatchObject({ mode: 'long_break', plannedMinutes: 15, dots: 3 })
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

  it('deleting the selected preset selects the first remaining one, as a switch would', () => {
    const third: Preset = presetRecord(NEW_ID, 'Reading', { focusMinutes: 40, shortBreakMinutes: 8, longBreakMinutes: 20, longBreakAfter: 3 }, 2)
    const ready = createTimerState([POMODORO_PRESET, DEEP_WORK, third], third.id)
    const edited = ok(setPlannedMinutes(ready, 90, ctx(at(0))))

    const deleted = ok(deletePreset(edited, third.id, ctx(at(1))))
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

describe('createTimerState with presets', () => {
  it('names the selected preset: the one asked for if in use, otherwise the first in use', () => {
    expect(createTimerState(POMODORO_AND_DEEP_WORK)).toMatchObject({ presetId: POMODORO_ID, preset: POMODORO })
    expect(createTimerState(POMODORO_AND_DEEP_WORK, DEEP_WORK.id)).toMatchObject({ presetId: DEEP_WORK.id, preset: DEEP_WORK_LENGTHS })
    const pomodoroDeleted = [{ ...POMODORO_PRESET, deleted: true }, DEEP_WORK]
    expect(createTimerState(pomodoroDeleted, POMODORO_ID)).toMatchObject({ presetId: DEEP_WORK.id })
  })
})
