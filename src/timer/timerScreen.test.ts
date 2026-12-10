import { describe, expect, it } from 'vitest'
import { POMODORO } from './defaults.ts'
import { nextLine } from './display.ts'
import {
  createTimerState,
  pauseTimer,
  startTimer,
  stopFocus,
  type TimerContext,
  type TimerState,
  viewTimer,
} from './timer.ts'
import { createTimerStore } from './timerStore.ts'
import {
  currentScreen,
  runScreenCommand,
  SCREEN_AT_REST,
  type ScreenEvent,
  type ScreenStep,
  screenStep,
  stopWouldDiscard,
} from './timerScreen.ts'

const SECOND = 1000
const MINUTE = 60 * SECOND

/** Tuesday 2026-12-08, 09:00 in Toronto (14:00 UTC). */
const T0 = Date.parse('2026-12-08T14:00:00Z')

const FOCUS_RANGE = 'Focus: 15–180 min'

/**
 * The timer screen as the page runs it: the real timer store on a clock the
 * test moves, and each user event through screenStep, with its command run on
 * the store (the page's dispatch).
 */
function timerScreen() {
  const clock = { now: T0 }
  let ids = 0
  const store = createTimerStore(POMODORO, () => ({
    now: clock.now,
    timeZone: 'America/Toronto',
    newSessionId: () => `session-${++ids}`,
  }))
  let stored = SCREEN_AT_REST
  return {
    store,
    send(event: ScreenEvent): ScreenStep {
      store.tick()
      const result = screenStep(stored, event, store.getSnapshot().view)
      stored = result.screen
      runScreenCommand(store, result.command)
      return result
    },
    /** What the screen shows now. */
    screen: () => currentScreen(stored, store.getSnapshot().view),
    view: () => store.getSnapshot().view,
    /** Moves the clock on and lets the timer catch up, as the page's ticks do. */
    wait(ms: number): void {
      clock.now += ms
      store.tick()
    },
  }
}

type TimerScreen = ReturnType<typeof timerScreen>

/** Types a value into the edit field, opening it first. */
function typeLength(page: TimerScreen, text: string): void {
  page.send({ type: 'open_edit' })
  page.send({ type: 'edit_text', text })
}

/** Runs focus sessions to the end, skipping the short breaks, until the long break is on offer. */
function reachLongBreak(page: TimerScreen): void {
  for (let session = 1; session <= 4; session += 1) {
    if (page.view().mode === 'short_break') {
      page.send({ type: 'act', action: 'skip' })
    }
    page.send({ type: 'act', action: 'start' })
    page.wait(25 * MINUTE)
  }
  expect(page.view()).toMatchObject({ mode: 'long_break', status: 'idle' })
}

describe('inline time edit: only before the run starts (D-35)', () => {
  it('opens with the length in whole minutes before a focus session or a break starts', () => {
    const page = timerScreen()
    expect(page.send({ type: 'open_edit' })).toEqual({
      screen: { edit: { text: '25', error: null }, askingStop: false },
      command: null,
      focus: 'edit_field',
    })
    page.send({ type: 'edit_escape' })

    page.send({ type: 'act', action: 'start' })
    page.wait(25 * MINUTE)
    expect(page.send({ type: 'open_edit' }).screen.edit).toEqual({ text: '5', error: null })
  })

  it('does not open once a focus session or a break has started, running or paused', () => {
    const page = timerScreen()
    page.send({ type: 'act', action: 'start' })
    expect(page.send({ type: 'open_edit' })).toEqual({ screen: SCREEN_AT_REST, command: null, focus: null })
    page.send({ type: 'act', action: 'pause' })
    expect(page.send({ type: 'open_edit' })).toEqual({ screen: SCREEN_AT_REST, command: null, focus: null })

    page.send({ type: 'act', action: 'resume' })
    page.wait(25 * MINUTE)
    page.send({ type: 'act', action: 'start' })
    expect(page.send({ type: 'open_edit' }).screen.edit).toBeNull()
    page.send({ type: 'act', action: 'pause' })
    expect(page.send({ type: 'open_edit' }).screen.edit).toBeNull()
  })
})

describe('inline time edit: saving and cancelling (D-73)', () => {
  it('Enter saves a valid value for this run and returns focus to the time', () => {
    const page = timerScreen()
    typeLength(page, ' 50 ')
    expect(page.send({ type: 'edit_enter' })).toEqual({
      screen: SCREEN_AT_REST,
      command: { type: 'set_length', minutes: 50 },
      focus: 'time',
    })
    expect(page.view()).toMatchObject({ plannedMinutes: 50, remainingSeconds: 50 * 60 })
  })

  it.each(['14', '181', '', '25.5', '-25', 'abc'])(
    'Enter on "%s" keeps the field open with the allowed range and changes nothing',
    (text) => {
      const page = timerScreen()
      typeLength(page, text)
      expect(page.send({ type: 'edit_enter' })).toEqual({
        screen: { edit: { text, error: FOCUS_RANGE }, askingStop: false },
        command: null,
        focus: null,
      })
      expect(page.view().plannedMinutes).toBe(25)
    },
  )

  it('typing again clears the error until the next Enter', () => {
    const page = timerScreen()
    typeLength(page, '200')
    page.send({ type: 'edit_enter' })
    expect(page.send({ type: 'edit_text', text: '20' }).screen.edit).toEqual({ text: '20', error: null })
  })

  it('Esc cancels and returns focus to the time: the length is unchanged, even for a valid value', () => {
    const page = timerScreen()
    typeLength(page, '50')
    expect(page.send({ type: 'edit_escape' })).toEqual({ screen: SCREEN_AT_REST, command: null, focus: 'time' })
    expect(page.view().plannedMinutes).toBe(25)

    typeLength(page, '200')
    page.send({ type: 'edit_enter' })
    expect(page.send({ type: 'edit_escape' })).toEqual({ screen: SCREEN_AT_REST, command: null, focus: 'time' })
    expect(page.view().plannedMinutes).toBe(25)
  })

  it('clicking away saves a valid value and leaves focus where the user moved it', () => {
    const page = timerScreen()
    typeLength(page, '40')
    expect(page.send({ type: 'edit_blur' })).toEqual({
      screen: SCREEN_AT_REST,
      command: { type: 'set_length', minutes: 40 },
      focus: null,
    })
    expect(page.view().plannedMinutes).toBe(40)
  })

  it.each(['181', '14', '', '2.5', 'x'])('clicking away from "%s" cancels: the length is unchanged', (text) => {
    const page = timerScreen()
    typeLength(page, text)
    expect(page.send({ type: 'edit_blur' })).toEqual({ screen: SCREEN_AT_REST, command: null, focus: null })
    expect(page.view().plannedMinutes).toBe(25)
  })

  it('a blur after Enter or Esc has closed the field does nothing', () => {
    const page = timerScreen()
    typeLength(page, '50')
    page.send({ type: 'edit_escape' })
    expect(page.send({ type: 'edit_blur' })).toEqual({ screen: SCREEN_AT_REST, command: null, focus: null })
    expect(page.view().plannedMinutes).toBe(25)
  })

  it.each([
    { mode: 'short break', below: '0', min: '1', max: '30', above: '31' },
    { mode: 'long break', below: '4', min: '5', max: '60', above: '61' },
    { mode: 'focus', below: '14', min: '15', max: '180', above: '181' },
  ])('a $mode takes $min and $max, refuses $below and $above', ({ mode, below, min, max, above }) => {
    const page = timerScreen()
    if (mode === 'short break') {
      page.send({ type: 'act', action: 'start' })
      page.wait(25 * MINUTE)
    } else if (mode === 'long break') {
      reachLongBreak(page)
    }
    for (const refused of [below, above]) {
      typeLength(page, refused)
      expect(page.send({ type: 'edit_enter' }).command).toBeNull()
      page.send({ type: 'edit_escape' })
    }
    for (const accepted of [min, max]) {
      typeLength(page, accepted)
      expect(page.send({ type: 'edit_enter' }).command).toEqual({ type: 'set_length', minutes: Number(accepted) })
      expect(page.view().plannedMinutes).toBe(Number(accepted))
    }
  })
})

describe('inline time edit: that run only (D-35, D-73)', () => {
  it('saves the session with the edited length; the preset, the next timer and Up next stay on the preset', () => {
    const page = timerScreen()
    typeLength(page, '50')
    page.send({ type: 'edit_enter' })
    page.send({ type: 'act', action: 'start' })
    page.wait(50 * MINUTE)

    const { records, state, view } = page.store.getSnapshot()
    expect(records).toHaveLength(1)
    expect(records[0]).toMatchObject({ plannedMinutes: 50, focusedSeconds: 50 * 60, outcome: 'completed' })
    expect(state.preset).toEqual(POMODORO)
    expect(view).toMatchObject({ mode: 'short_break', plannedMinutes: 5 })
    expect(nextLine(view, state.preset)).toBe('Up next: Focus · Session 2 · 25:00')

    page.send({ type: 'act', action: 'skip' })
    expect(page.view()).toMatchObject({ mode: 'focus', status: 'idle', plannedMinutes: 25 })
  })

  it('a session stopped early keeps the edited planned length too', () => {
    const page = timerScreen()
    typeLength(page, '90')
    page.send({ type: 'edit_enter' })
    page.send({ type: 'act', action: 'start' })
    page.wait(20 * MINUTE)
    page.send({ type: 'act', action: 'stop' })
    expect(page.store.getSnapshot().records[0]).toMatchObject({ plannedMinutes: 90, outcome: 'stopped_early' })
    expect(page.store.getSnapshot().state.preset).toEqual(POMODORO)
  })

  it('an edited break is that break only: the next focus and the next break use the preset', () => {
    const page = timerScreen()
    page.send({ type: 'act', action: 'start' })
    page.wait(25 * MINUTE)
    typeLength(page, '12')
    page.send({ type: 'edit_enter' })
    expect(page.view()).toMatchObject({ mode: 'short_break', plannedMinutes: 12 })

    page.send({ type: 'act', action: 'start' })
    page.wait(12 * MINUTE)
    expect(page.view()).toMatchObject({ mode: 'focus', status: 'idle', plannedMinutes: 25 })
    page.send({ type: 'act', action: 'start' })
    page.wait(25 * MINUTE)
    expect(page.view()).toMatchObject({ mode: 'short_break', plannedMinutes: 5 })
    expect(page.store.getSnapshot().state.preset).toEqual(POMODORO)
  })
})

describe('stopWouldDiscard: under 15:00 focused (D-07, D-74)', () => {
  const ctx = (now: number): TimerContext => ({ now, timeZone: 'America/Toronto', newSessionId: () => 'session' })

  /** A focus session with `seconds` focused, still running or paused, and the time now. */
  function focusedFor(seconds: number, status: 'running' | 'paused'): { state: TimerState; now: number } {
    const running = startTimer(createTimerState(POMODORO), ctx(T0)).state
    const now = T0 + seconds * SECOND
    return { state: status === 'paused' ? pauseTimer(running, ctx(now)).state : running, now }
  }

  it.each([
    { focused: '14:59', seconds: 899, discards: true },
    { focused: '15:00', seconds: 900, discards: false },
    { focused: '15:01', seconds: 901, discards: false },
  ])('$focused focused: $discards, running or paused, and the timer logic agrees', ({ seconds, discards }) => {
    for (const status of ['running', 'paused'] as const) {
      const { state, now } = focusedFor(seconds, status)
      expect(stopWouldDiscard(viewTimer(state, ctx(now)))).toBe(discards)
      expect(stopFocus(state, ctx(now)).ended?.type).toBe(discards ? 'focus_discarded' : 'focus_saved')
    }
  })

  it('is false before the session starts and during a break, which Stop never ends', () => {
    expect(stopWouldDiscard({ mode: 'focus', status: 'idle', elapsedSeconds: 0 })).toBe(false)
    for (const status of ['idle', 'running', 'paused'] as const) {
      expect(stopWouldDiscard({ mode: 'short_break', status, elapsedSeconds: 60 })).toBe(false)
      expect(stopWouldDiscard({ mode: 'long_break', status, elapsedSeconds: 60 })).toBe(false)
    }
  })
})

describe('Stop asks before discarding a session (D-74)', () => {
  it.each(['running', 'paused'] as const)('at 14:59 focused (%s), Stop asks first and Keep going gets focus', (status) => {
    const page = timerScreen()
    page.send({ type: 'act', action: 'start' })
    page.wait(14 * MINUTE + 59 * SECOND)
    if (status === 'paused') {
      page.send({ type: 'act', action: 'pause' })
    }
    const before = page.store.getSnapshot().state
    expect(page.send({ type: 'act', action: 'stop' })).toEqual({
      screen: { edit: null, askingStop: true },
      command: null,
      focus: 'keep_going',
    })
    expect(page.store.getSnapshot().state).toBe(before)
  })

  it.each(['running', 'paused'] as const)('at 15:00 focused (%s), Stop stops at once and the session is saved', (status) => {
    const page = timerScreen()
    page.send({ type: 'act', action: 'start' })
    page.wait(15 * MINUTE)
    if (status === 'paused') {
      page.send({ type: 'act', action: 'pause' })
    }
    expect(page.send({ type: 'act', action: 'stop' })).toEqual({
      screen: SCREEN_AT_REST,
      command: { type: 'act', action: 'stop' },
      focus: null,
    })
    expect(page.store.getSnapshot().records).toHaveLength(1)
    expect(page.view()).toMatchObject({ mode: 'short_break', status: 'idle' })
  })

  it.each(['running', 'paused'] as const)('Keep going leaves a %s timer exactly as it was', (status) => {
    const page = timerScreen()
    page.send({ type: 'act', action: 'start' })
    page.wait(5 * MINUTE)
    if (status === 'paused') {
      page.send({ type: 'act', action: 'pause' })
    }
    const before = page.store.getSnapshot().state
    page.send({ type: 'act', action: 'stop' })
    expect(page.send({ type: 'keep_going' })).toEqual({ screen: SCREEN_AT_REST, command: null, focus: 'prompt_opener' })
    expect(page.store.getSnapshot().state).toBe(before)
    expect(page.view().status).toBe(status)
  })

  it('the timer keeps running while the prompt is open', () => {
    const page = timerScreen()
    page.send({ type: 'act', action: 'start' })
    page.wait(5 * MINUTE)
    page.send({ type: 'act', action: 'stop' })
    page.wait(30 * SECOND)
    expect(page.screen().askingStop).toBe(true)
    expect(page.view()).toMatchObject({ status: 'running', elapsedSeconds: 5 * 60 + 30 })
  })

  it('the timer buttons do nothing while the prompt is open', () => {
    const page = timerScreen()
    page.send({ type: 'act', action: 'start' })
    page.wait(5 * MINUTE)
    page.send({ type: 'act', action: 'stop' })
    const before = page.store.getSnapshot().state
    for (const action of ['pause', 'stop'] as const) {
      expect(page.send({ type: 'act', action })).toEqual({
        screen: { edit: null, askingStop: true },
        command: null,
        focus: null,
      })
    }
    expect(page.store.getSnapshot().state).toBe(before)
  })

  it('Discard ends the session without saving it and puts focus on the main button', () => {
    const page = timerScreen()
    page.send({ type: 'act', action: 'start' })
    page.wait(10 * MINUTE)
    page.send({ type: 'act', action: 'stop' })
    expect(page.send({ type: 'discard' })).toEqual({
      screen: SCREEN_AT_REST,
      command: { type: 'act', action: 'stop' },
      focus: 'primary',
    })
    expect(page.store.getSnapshot().records).toEqual([])
    expect(page.view()).toMatchObject({ mode: 'focus', status: 'idle', dots: 0 })
  })

  it('closes by itself when focused time reaches 15:00, and Stop then stops at once', () => {
    const page = timerScreen()
    page.send({ type: 'act', action: 'start' })
    page.wait(14 * MINUTE + 50 * SECOND)
    page.send({ type: 'act', action: 'stop' })
    page.wait(9 * SECOND)
    expect(page.screen().askingStop).toBe(true)
    page.wait(1 * SECOND)
    expect(page.screen().askingStop).toBe(false)

    expect(page.send({ type: 'act', action: 'stop' }).command).toEqual({ type: 'act', action: 'stop' })
    expect(page.store.getSnapshot().records).toHaveLength(1)
  })

  it('a prompt that closed by itself stays closed for the next session', () => {
    const page = timerScreen()
    page.send({ type: 'act', action: 'start' })
    page.wait(14 * MINUTE)
    page.send({ type: 'act', action: 'stop' })
    page.wait(11 * MINUTE)
    expect(page.view()).toMatchObject({ mode: 'short_break', status: 'idle' })

    page.send({ type: 'act', action: 'skip' })
    page.send({ type: 'act', action: 'start' })
    page.wait(1 * MINUTE)
    expect(page.screen().askingStop).toBe(false)
  })

  it.each(['idle', 'running', 'paused'] as const)('Skip break never asks (break %s)', (status) => {
    const page = timerScreen()
    page.send({ type: 'act', action: 'start' })
    page.wait(25 * MINUTE)
    if (status !== 'idle') {
      page.send({ type: 'act', action: 'start' })
      page.wait(1 * MINUTE)
    }
    if (status === 'paused') {
      page.send({ type: 'act', action: 'pause' })
    }
    expect(page.send({ type: 'act', action: 'skip' })).toEqual({
      screen: SCREEN_AT_REST,
      command: { type: 'act', action: 'skip' },
      focus: null,
    })
    expect(page.view()).toMatchObject({ mode: 'focus', status: 'idle' })
  })

  it('Stop does nothing before the session starts, and a press meant for a state that has passed does nothing', () => {
    const page = timerScreen()
    expect(page.send({ type: 'act', action: 'stop' }).command).toBeNull()
    expect(page.send({ type: 'act', action: 'pause' }).command).toBeNull()
    expect(page.send({ type: 'keep_going' }).command).toBeNull()
    expect(page.send({ type: 'discard' }).command).toBeNull()
  })
})
