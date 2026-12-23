import { describe, expect, it } from 'vitest'
import { DEEP_WORK, DEEP_WORK_LENGTHS, POMODORO_AND_DEEP_WORK, POMODORO_PRESET, presetRecord } from '../testing/presets.ts'
import { POMODORO_ID } from './defaults.ts'
import { PRESET_WORDS } from './presets.ts'
import { chipLabel, presetRow } from './presetScreen.ts'
import { createTimerState, pauseTimer, startTimer, type Step, stopFocus, type TimerContext, type TimerState } from './timer.ts'

// Spec 14 (D-90, D-94, D-150): the presets as the pop-out's switcher lists
// them, and greyed out with the right reason in every state where they can't
// change. The presets under the card: presetPanel.test.ts.

const MINUTE = 60_000
/** Thursday 2026-12-10, 09:00 in Toronto (14:00 UTC). */
const T0 = Date.parse('2026-12-10T14:00:00Z')
const at = (minutes: number): number => T0 + minutes * MINUTE
const NEW_ID = '7c1e4b2a-9d3f-4e8a-b6c5-0f2d1a3e5b79'

function ctx(now: number): TimerContext {
  return { now, timeZone: 'America/Toronto', newId: () => NEW_ID }
}

function ok(step: Step): TimerState {
  expect(step.error).toBeNull()
  return step.state
}

const READY = createTimerState(POMODORO_AND_DEEP_WORK)

/** Each state where presets can't change, and the words saying why (W1, W2; D-90, D-150). */
function underWay(): readonly [string, TimerState, string][] {
  const running = ok(startTimer(READY, ctx(at(0))))
  const paused = ok(pauseTimer(running, ctx(at(5))))
  const offered = stopFocus(running, ctx(at(20))).state
  const onBreak = ok(startTimer(offered, ctx(at(21))))
  const breakPaused = ok(pauseTimer(onBreak, ctx(at(22))))
  return [
    ['a running focus session', running, PRESET_WORDS.focusUnderWay],
    ['a paused focus session', paused, PRESET_WORDS.focusUnderWay],
    ['a break on offer', offered, PRESET_WORDS.breakUnderWay],
    ['a running break', onBreak, PRESET_WORDS.breakUnderWay],
    ['a paused break', breakPaused, PRESET_WORDS.breakUnderWay],
  ]
}

describe('the presets in the pop-out’s switcher (D-90, D-94)', () => {
  it('labels each one "Name · focus / short break"', () => {
    expect(chipLabel(POMODORO_PRESET)).toBe('Pomodoro · 25 / 5')
    expect(chipLabel(DEEP_WORK)).toBe('Deep work · 50 / 10')
  })

  it('has one per preset in use, in their order, with the one in use selected', () => {
    const deleted = { ...presetRecord('9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d', 'Old', DEEP_WORK_LENGTHS, 2), deleted: true }
    expect(presetRow(createTimerState([...POMODORO_AND_DEEP_WORK, deleted], DEEP_WORK.id)).chips).toEqual([
      { id: POMODORO_ID, label: 'Pomodoro · 25 / 5', selected: false },
      { id: DEEP_WORK.id, label: 'Deep work · 50 / 10', selected: true },
    ])
  })

  it('is active with a focus session ready to start', () => {
    expect(presetRow(READY).greyed).toBeNull()
  })

  it.each(underWay())('is greyed out during %s, saying why', (_name, state, words) => {
    expect(presetRow(state).greyed).toBe(words)
  })
})
