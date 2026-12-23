import { describe, expect, it } from 'vitest'
import { DEEP_WORK, ONLY_POMODORO, POMODORO_AND_DEEP_WORK } from '../testing/presets.ts'
import { AZ_104, WRITING } from '../testing/tags.ts'
import { POMODORO, POMODORO_ID } from './defaults.ts'
import { nextLine, timerControls } from './display.ts'
import { popOutStep } from './popOut.ts'
import { presetRow, presetStep } from './presetScreen.ts'
import type { Preset } from './presets.ts'
import { runTagChoice, type TagPicker, type TagPickerContext, tagPickerOnTimerChange, tagPickerStep } from './tagPicker.ts'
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
  EDIT_POPOVER_ID,
  type FocusedControl,
  type FocusTarget,
  focusOnTimerChange,
  focusToMove,
  isFocusOnTimer,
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

/**
 * The timer screen as the page runs it: the real timer store on a clock the
 * test moves, and each user event through screenStep, with its command run on
 * the store (the page's dispatch). With `asks`, its button presses go
 * through the pop-out's step instead, the only one that still asks before it
 * discards a session (D-149).
 */
function timerScreen(presets: readonly Preset[] = ONLY_POMODORO, { asks = false } = {}) {
  const clock = { now: T0 }
  let ids = 0
  const store = createTimerStore(() => ({
    now: clock.now,
    timeZone: 'America/Toronto',
    newId: () => `session-${++ids}`,
  }))
  store.load(null, presets) // No saved timer: a fresh one, as the session log loads it (D-88).
  let stored = SCREEN_AT_REST
  const view = () => store.getSnapshot().view
  const page = {
    store,
    view,
    send(event: ScreenEvent): ScreenStep {
      store.tick()
      const pressed = event.type === 'act' || event.type === 'keep_going' || event.type === 'discard'
      const result = asks && pressed ? popOutStep(stored, event, view()) : screenStep(stored, event, view())
      stored = result.screen
      runScreenCommand(store, result.command)
      return result
    },
    /** What the screen shows now. */
    screen: () => currentScreen(stored, view()),
    /**
     * Moves the clock on and lets the timer catch up, as the page's ticks do.
     * Returns where focus goes if the timer changed by itself meanwhile.
     */
    wait(ms: number): FocusTarget | null {
      const before = view()
      clock.now += ms
      store.tick()
      const focus = focusOnTimerChange(stored, before, view())
      stored = currentScreen(stored, view())
      return focus
    },
    /** Space with focus on a timer button: the browser presses that button. */
    spaceOn(button: 'primary' | 'stop'): ScreenStep {
      const { primary, secondary } = timerControls(view())
      return page.send({ type: 'act', action: button === 'primary' ? primary.action : secondary.action })
    },
  }
  return page
}

type TimerScreen = ReturnType<typeof timerScreen>

/** The pop-out's timer, whose Stop asks first under 15 minutes. */
const popOutScreen = (): TimerScreen => timerScreen(ONLY_POMODORO, { asks: true })

/** Types a value into the popover's field, opening it first. */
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

describe('time edit popover: only before the run starts (D-35)', () => {
  it('opens with the length in whole minutes before a focus session or a break starts, focus in the field', () => {
    const page = timerScreen()
    expect(page.send({ type: 'open_edit' })).toEqual({
      screen: { edit: { text: '25', error: null }, askingStop: false },
      command: null,
      focus: 'edit_field',
    })
    page.send({ type: 'edit_cancel' })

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

  it('a second click on the time or E while it is open changes nothing', () => {
    const page = timerScreen()
    typeLength(page, '50')
    expect(page.send({ type: 'open_edit' })).toEqual({
      screen: { edit: { text: '50', error: null }, askingStop: false },
      command: null,
      focus: null,
    })
  })
})

describe('time edit popover: saving and closing (D-73, D-78)', () => {
  it('OK or Enter saves a valid value for this run; focus goes to Start (D-77)', () => {
    const page = timerScreen()
    typeLength(page, ' 50 ')
    expect(page.send({ type: 'edit_ok' })).toEqual({
      screen: SCREEN_AT_REST,
      command: { type: 'set_length', minutes: 50 },
      focus: 'primary',
    })
    expect(page.view()).toMatchObject({ plannedMinutes: 50, remainingSeconds: 50 * 60 })
  })

  it.each([
    { text: '14', error: 'At least 15 min' },
    { text: '181', error: 'At most 180 min' },
    { text: '', error: 'Enter a number' },
    { text: '25.5', error: 'Whole minutes only' },
    { text: '-25', error: 'Whole minutes only' },
    { text: 'abc', error: 'Whole minutes only' },
  ])('OK or Enter on "$text" keeps the popover open, says how to fix it ("$error") and changes nothing', ({ text, error }) => {
    const page = timerScreen()
    typeLength(page, text)
    expect(page.send({ type: 'edit_ok' })).toEqual({
      screen: { edit: { text, error }, askingStop: false },
      command: null,
      focus: null,
    })
    expect(page.view().plannedMinutes).toBe(25)
  })

  it('typing again puts the range line back to the allowed range until the next OK or Enter', () => {
    const page = timerScreen()
    typeLength(page, '200')
    page.send({ type: 'edit_ok' })
    expect(page.send({ type: 'edit_text', text: '20' }).screen.edit).toEqual({ text: '20', error: null })
  })

  it('Cancel or Esc closes it with no change, even with a valid value typed; focus goes back to the time', () => {
    const page = timerScreen()
    typeLength(page, '50')
    expect(page.send({ type: 'edit_cancel' })).toEqual({ screen: SCREEN_AT_REST, command: null, focus: 'time' })
    expect(page.view().plannedMinutes).toBe(25)

    typeLength(page, '200')
    page.send({ type: 'edit_ok' })
    expect(page.send({ type: 'edit_cancel' })).toEqual({ screen: SCREEN_AT_REST, command: null, focus: 'time' })
    expect(page.view().plannedMinutes).toBe(25)
  })

  it.each(['50', '181', ''])('clicking outside with "%s" typed closes it with no change; focus stays where the click put it', (text) => {
    const page = timerScreen()
    typeLength(page, text)
    expect(page.send({ type: 'edit_dismiss' })).toEqual({ screen: SCREEN_AT_REST, command: null, focus: null })
    expect(page.view().plannedMinutes).toBe(25)
  })

  it('a click outside that lands on Start only closes the popover: the timer stays as it was', () => {
    const page = timerScreen()
    typeLength(page, '50')
    const before = page.store.getSnapshot().state
    // The popover swallows the click itself; the page only ever sees the dismissal.
    page.send({ type: 'edit_dismiss' })
    expect(page.store.getSnapshot().state).toBe(before)
    expect(page.view()).toMatchObject({ status: 'idle', plannedMinutes: 25, remainingSeconds: 25 * 60 })
  })

  it('the timer buttons and their shortcuts do nothing while the popover is open', () => {
    const page = timerScreen()
    typeLength(page, '50')
    const before = page.store.getSnapshot().state
    for (const action of ['start', 'stop', 'skip'] as const) {
      expect(page.send({ type: 'act', action })).toEqual({
        screen: { edit: { text: '50', error: null }, askingStop: false },
        command: null,
        focus: null,
      })
    }
    expect(page.store.getSnapshot().state).toBe(before)
  })

  it('OK, Cancel and a click outside do nothing once it has closed', () => {
    const page = timerScreen()
    for (const type of ['edit_ok', 'edit_cancel', 'edit_dismiss', 'edit_text'] as const) {
      const event: ScreenEvent = type === 'edit_text' ? { type, text: '50' } : { type }
      expect(page.send(event)).toEqual({ screen: SCREEN_AT_REST, command: null, focus: null })
    }
    expect(page.view().plannedMinutes).toBe(25)
  })

  it.each([
    { mode: 'short break', below: '0', min: '1', max: '30', above: '31' },
    { mode: 'long break', below: '4', min: '5', max: '60', above: '61' },
    { mode: 'focus', below: '14', min: '15', max: '180', above: '181' },
  ])('a $mode takes $min and $max; $below says "At least $min min", $above "At most $max min"', ({ mode, below, min, max, above }) => {
    const page = timerScreen()
    if (mode === 'short break') {
      page.send({ type: 'act', action: 'start' })
      page.wait(25 * MINUTE)
    } else if (mode === 'long break') {
      reachLongBreak(page)
    }
    for (const [refused, error] of [
      [below, `At least ${min} min`],
      [above, `At most ${max} min`],
    ]) {
      typeLength(page, refused)
      const step = page.send({ type: 'edit_ok' })
      expect(step.command).toBeNull()
      expect(step.screen.edit).toEqual({ text: refused, error })
      page.send({ type: 'edit_cancel' })
    }
    for (const accepted of [min, max]) {
      typeLength(page, accepted)
      expect(page.send({ type: 'edit_ok' }).command).toEqual({ type: 'set_length', minutes: Number(accepted) })
      expect(page.view().plannedMinutes).toBe(Number(accepted))
    }
  })
})

describe('time edit popover: that run only (D-35, D-73)', () => {
  it('saves the session with the edited length; the preset, the next timer and Up next stay on the preset', () => {
    const page = timerScreen()
    typeLength(page, '50')
    page.send({ type: 'edit_ok' })
    page.send({ type: 'act', action: 'start' })
    page.wait(50 * MINUTE)

    const { records, state, view } = page.store.getSnapshot()
    expect(records).toHaveLength(1)
    expect(records[0]).toMatchObject({ plannedMinutes: 50, focusedSeconds: 50 * 60, outcome: 'completed' })
    expect(state.preset).toEqual(POMODORO)
    expect(view).toMatchObject({ mode: 'short_break', plannedMinutes: 5 })
    expect(nextLine(view, state.preset, null)).toBe('Up next: Focus · Session 2 · 25:00')

    page.send({ type: 'act', action: 'skip' })
    expect(page.view()).toMatchObject({ mode: 'focus', status: 'idle', plannedMinutes: 25 })
  })

  it('a session stopped early keeps the edited planned length too', () => {
    const page = timerScreen()
    typeLength(page, '90')
    page.send({ type: 'edit_ok' })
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
    page.send({ type: 'edit_ok' })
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
  const ctx = (now: number): TimerContext => ({ now, timeZone: 'America/Toronto', newId: () => 'session' })

  /** A focus session with `seconds` focused, still running or paused, and the time now. */
  function focusedFor(seconds: number, status: 'running' | 'paused'): { state: TimerState; now: number } {
    const running = startTimer(createTimerState(ONLY_POMODORO), ctx(T0)).state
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

// Only in the pop-out, until its own redesign (slice R11). On the Today page Stop works at once (below).
describe('Stop asks before discarding a session (D-74)', () => {
  it.each(['running', 'paused'] as const)('at 14:59 focused (%s), Stop asks first and Keep going gets focus', (status) => {
    const page = popOutScreen()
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
      focus: 'primary',
    })
    expect(page.store.getSnapshot().records).toHaveLength(1)
    expect(page.view()).toMatchObject({ mode: 'short_break', status: 'idle' })
  })

  it.each(['running', 'paused'] as const)('Keep going leaves a %s timer exactly as it was, focus back on Stop', (status) => {
    const page = popOutScreen()
    page.send({ type: 'act', action: 'start' })
    page.wait(5 * MINUTE)
    if (status === 'paused') {
      page.send({ type: 'act', action: 'pause' })
    }
    const before = page.store.getSnapshot().state
    page.send({ type: 'act', action: 'stop' })
    expect(page.send({ type: 'keep_going' })).toEqual({ screen: SCREEN_AT_REST, command: null, focus: 'stop' })
    expect(page.store.getSnapshot().state).toBe(before)
    expect(page.view().status).toBe(status)
  })

  it('the timer keeps running while the prompt is open', () => {
    const page = popOutScreen()
    page.send({ type: 'act', action: 'start' })
    page.wait(5 * MINUTE)
    page.send({ type: 'act', action: 'stop' })
    page.wait(30 * SECOND)
    expect(page.screen().askingStop).toBe(true)
    expect(page.view()).toMatchObject({ status: 'running', elapsedSeconds: 5 * 60 + 30 })
  })

  it('the timer buttons do nothing while the prompt is open', () => {
    const page = popOutScreen()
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
    const page = popOutScreen()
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

  it('closes by itself when focused time reaches 15:00, focus back on Stop, and Stop then stops at once', () => {
    const page = popOutScreen()
    page.send({ type: 'act', action: 'start' })
    page.wait(14 * MINUTE + 50 * SECOND)
    page.send({ type: 'act', action: 'stop' })
    expect(page.wait(9 * SECOND)).toBeNull()
    expect(page.screen().askingStop).toBe(true)
    expect(page.wait(1 * SECOND)).toBe('stop')
    expect(page.screen().askingStop).toBe(false)

    expect(page.send({ type: 'act', action: 'stop' }).command).toEqual({ type: 'act', action: 'stop' })
    expect(page.store.getSnapshot().records).toHaveLength(1)
  })

  it('a prompt that closed by itself stays closed for the next session', () => {
    const page = popOutScreen()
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
      focus: 'primary',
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

// Handoff 4.2 (D-149): no question on the Today page. The message with Undo is src/shell/message.ts's.
describe('Stop on the Today page works at once (D-149)', () => {
  it.each(['running', 'paused'] as const)('at 14:59 focused (%s), Stop throws the session away with Undo on offer; focus goes to Start focus', (status) => {
    const page = timerScreen()
    page.send({ type: 'act', action: 'start' })
    page.wait(14 * MINUTE + 59 * SECOND)
    if (status === 'paused') {
      page.send({ type: 'act', action: 'pause' })
    }
    expect(page.send({ type: 'act', action: 'stop' })).toEqual({
      screen: SCREEN_AT_REST,
      command: { type: 'stop_with_undo' },
      focus: 'primary',
    })
    expect(page.store.getSnapshot()).toMatchObject({ records: [], undoableStops: 1 })
    page.spaceOn('primary')
    expect(page.view()).toMatchObject({ mode: 'focus', status: 'running', elapsedSeconds: 0 })
  })

  it('at 15:00 focused, Stop saves the session and offers no Undo', () => {
    const page = timerScreen()
    page.send({ type: 'act', action: 'start' })
    page.wait(15 * MINUTE)
    page.send({ type: 'act', action: 'stop' })
    expect(page.store.getSnapshot()).toMatchObject({ records: [{ focusedSeconds: 900 }], undoableStops: 0 })
  })

  it('it never asks: at no moment is the question open', () => {
    const page = timerScreen()
    page.send({ type: 'act', action: 'start' })
    page.wait(MINUTE)
    page.send({ type: 'act', action: 'stop' })
    expect(page.screen()).toBe(SCREEN_AT_REST)
    expect(page.send({ type: 'keep_going' })).toEqual({ screen: SCREEN_AT_REST, command: null, focus: null })
    expect(page.send({ type: 'discard' })).toEqual({ screen: SCREEN_AT_REST, command: null, focus: null })
  })

  it('the pop-out’s Discard, which has asked, offers no Undo (U7)', () => {
    const popOut = popOutScreen()
    popOut.send({ type: 'act', action: 'start' })
    popOut.wait(5 * MINUTE)
    popOut.send({ type: 'act', action: 'stop' })
    popOut.send({ type: 'discard' })
    expect(popOut.view().status).toBe('idle')
    expect(popOut.store.getSnapshot().undoableStops).toBe(0)
    expect(popOut.store.undoStop()).toBe(false)
  })
})

// Spec 14 (D-77, D-78): after an edit saved with OK or Enter, Stop (15+
// minutes), Skip break, Discard, or a timer reaching zero, the next Space
// starts or pauses; after Cancel or Esc focus is back on the time.
describe('focus after each step (D-77)', () => {
  it('after OK or Enter, Space starts the edited timer', () => {
    const page = timerScreen()
    typeLength(page, '50')
    expect(page.send({ type: 'edit_ok' }).focus).toBe('primary')
    page.spaceOn('primary')
    expect(page.view()).toMatchObject({ mode: 'focus', status: 'running', plannedMinutes: 50 })
  })

  it('after Stop at 15+ minutes, Space starts the break instead of skipping it', () => {
    const page = timerScreen()
    page.send({ type: 'act', action: 'start' })
    page.wait(15 * MINUTE)
    expect(page.send({ type: 'act', action: 'stop' }).focus).toBe('primary')
    page.spaceOn('primary')
    expect(page.view()).toMatchObject({ mode: 'short_break', status: 'running' })

    // Focus left on the Stop button, now Skip break, would have skipped it:
    // what the review found, and what moving focus prevents.
    const left = timerScreen()
    left.send({ type: 'act', action: 'start' })
    left.wait(15 * MINUTE)
    left.send({ type: 'act', action: 'stop' })
    left.spaceOn('stop')
    expect(left.view()).toMatchObject({ mode: 'focus', status: 'idle' })
  })

  it('after Skip break, Space starts the focus timer', () => {
    const page = timerScreen()
    page.send({ type: 'act', action: 'start' })
    page.wait(25 * MINUTE)
    expect(page.send({ type: 'act', action: 'skip' }).focus).toBe('primary')
    page.spaceOn('primary')
    expect(page.view()).toMatchObject({ mode: 'focus', status: 'running' })
  })

  it('after Discard, Space starts a fresh focus timer', () => {
    const page = popOutScreen()
    page.send({ type: 'act', action: 'start' })
    page.wait(5 * MINUTE)
    page.send({ type: 'act', action: 'stop' })
    expect(page.send({ type: 'discard' }).focus).toBe('primary')
    page.spaceOn('primary')
    expect(page.view()).toMatchObject({ mode: 'focus', status: 'running', elapsedSeconds: 0 })
  })

  it('after a focus timer or a break reaches zero, Space starts the next one', () => {
    const page = timerScreen()
    page.send({ type: 'act', action: 'start' })
    expect(page.wait(25 * MINUTE - SECOND)).toBeNull()
    expect(page.wait(SECOND)).toBe('primary')
    page.spaceOn('primary')
    expect(page.view()).toMatchObject({ mode: 'short_break', status: 'running' })

    expect(page.wait(5 * MINUTE)).toBe('primary')
    page.spaceOn('primary')
    expect(page.view()).toMatchObject({ mode: 'focus', status: 'running' })
  })

  it('after a pause runs out at 60 minutes (D-65), focus goes to Start too', () => {
    const page = timerScreen()
    page.send({ type: 'act', action: 'start' })
    page.wait(20 * MINUTE)
    page.send({ type: 'act', action: 'pause' })
    expect(page.wait(60 * MINUTE)).toBe('primary')
    expect(page.view()).toMatchObject({ mode: 'focus', status: 'idle' })
  })

  it('Start, Pause and Resume keep focus on the same button, and a ticking timer moves nothing', () => {
    const page = timerScreen()
    expect(page.send({ type: 'act', action: 'start' }).focus).toBeNull()
    expect(page.wait(1 * MINUTE)).toBeNull()
    expect(page.send({ type: 'act', action: 'pause' }).focus).toBeNull()
    expect(page.wait(1 * MINUTE)).toBeNull()
    expect(page.send({ type: 'act', action: 'resume' }).focus).toBeNull()
  })

  it('after Cancel or Esc focus is back on the time; a click outside leaves it where it landed', () => {
    const page = timerScreen()
    typeLength(page, '50')
    expect(page.send({ type: 'edit_cancel' }).focus).toBe('time')
    typeLength(page, '50')
    expect(page.send({ type: 'edit_dismiss' }).focus).toBeNull()
  })
})

describe('focusToMove: only from the timer’s own controls (D-77)', () => {
  it.each(['primary', 'time', 'stop'] as const)('%s: moves from the time, the popover or the timer buttons, never from elsewhere', (target) => {
    expect(focusToMove(target, true)).toBe(target)
    expect(focusToMove(target, false)).toBeNull()
  })

  it.each(['edit_field', 'keep_going'] as const)('%s: the popover and the prompt always take focus when they open', (target) => {
    expect(focusToMove(target, true)).toBe(target)
    expect(focusToMove(target, false)).toBe(target)
  })

  it('no target, no move', () => {
    expect(focusToMove(null, true)).toBeNull()
  })
})

/**
 * A stand-in for a focused element, given from the element up through its
 * ancestors: closest() checks [attribute] and #id selectors against each, as
 * the browser's does. Other selectors aren't needed, so they throw.
 */
function focusedElement(...path: { readonly id?: string; readonly attributes?: readonly string[] }[]): FocusedControl {
  const matches = (node: (typeof path)[number], selector: string): boolean => {
    if (selector.startsWith('#')) {
      return node.id === selector.slice(1)
    }
    if (selector.startsWith('[') && selector.endsWith(']')) {
      return node.attributes?.includes(selector.slice(1, -1)) === true
    }
    throw new Error(`Selector not supported by this stand-in: ${selector}`)
  }
  return {
    closest: (selectors) => {
      const list = selectors.split(',').map((selector) => selector.trim())
      return path.find((node) => list.some((selector) => matches(node, selector))) ?? null
    },
  }
}

// Spec 14 (D-99, extends D-77): after S or a timer reaching zero with focus
// on a chip, the next Space starts or pauses and never switches presets.
// The places below are as the page marks them: the preset row carries
// data-timer-control (PresetRow.tsx, checked in PresetRow.test.tsx), and so
// do the time and the timer buttons (TimerPage.tsx).
describe('the preset row counts as the timer’s controls (D-99, extends D-77)', () => {
  const MARKED = { attributes: ['data-timer-control'] }
  /** A chip's button, in its chip, in the preset row. */
  const CHIP = focusedElement({}, {}, MARKED, {})
  /** The pencil, beside the selected chip's button. */
  const PENCIL = focusedElement({}, {}, MARKED, {})
  const ADD_PRESET = focusedElement({}, MARKED, {})
  const TIME = focusedElement(MARKED, {})
  const PRIMARY = focusedElement({}, MARKED, {})
  const EDIT_FIELD = focusedElement({ id: 'timer-edit-field' }, {}, { id: EDIT_POPOVER_ID }, {})
  const SIDEBAR_LINK = focusedElement({}, {}, {})
  const PAGE = focusedElement({})

  /** Where the page moves focus after a step that says `target`, with focus on `focused` (TimerPage's queueFocus). */
  const moveFrom = (focused: FocusedControl | null, target: FocusTarget | null) => focusToMove(target, isFocusOnTimer(focused))

  it('a chip, the pencil and + Preset count, like the time, the edit popover and the timer buttons; a sidebar link and the page don’t', () => {
    for (const focused of [CHIP, PENCIL, ADD_PRESET, TIME, PRIMARY, EDIT_FIELD]) {
      expect(isFocusOnTimer(focused)).toBe(true)
    }
    for (const focused of [SIDEBAR_LINK, PAGE, null]) {
      expect(isFocusOnTimer(focused)).toBe(false)
    }
  })

  it('focus on a chip, then S at 15+ minutes: focus goes to Start/Pause, and Space starts the break with the preset unchanged', () => {
    const page = timerScreen(POMODORO_AND_DEEP_WORK)
    page.send({ type: 'act', action: 'start' })
    page.wait(16 * MINUTE)
    // A click on the greyed Deep work chip does nothing and leaves focus on it.
    expect(presetStep(null, { type: 'chip', presetId: DEEP_WORK.id }, page.store.getSnapshot().state)).toEqual({
      editor: null,
      command: null,
      focus: null,
    })

    const stop = page.send({ type: 'act', action: 'stop' })
    // Once the break is on offer the chips work again: left there, Space would switch to Deep work.
    const offered = page.store.getSnapshot().state
    expect(presetRow(offered).greyed).toBeNull()
    expect(presetStep(null, { type: 'chip', presetId: DEEP_WORK.id }, offered).command).toMatchObject({ type: 'switch' })

    expect(moveFrom(CHIP, stop.focus)).toBe('primary')
    page.spaceOn('primary')
    expect(page.view()).toMatchObject({ mode: 'short_break', status: 'running' })
    expect(page.store.getSnapshot().state.presetId).toBe(POMODORO_ID)
  })

  it('focus on a chip or the pencil when a focus timer or a break reaches zero: focus goes to Start/Pause', () => {
    const page = timerScreen(POMODORO_AND_DEEP_WORK)
    page.send({ type: 'act', action: 'start' })
    expect(moveFrom(CHIP, page.wait(25 * MINUTE))).toBe('primary')
    page.spaceOn('primary')
    expect(page.view()).toMatchObject({ mode: 'short_break', status: 'running' })

    expect(moveFrom(PENCIL, page.wait(5 * MINUTE))).toBe('primary')
    page.spaceOn('primary')
    expect(page.view()).toMatchObject({ mode: 'focus', status: 'running' })
    expect(page.store.getSnapshot().state.presetId).toBe(POMODORO_ID)
  })

  it('focus on + Preset or a chip, then Skip break: focus goes to Start/Pause, and Space starts the focus timer', () => {
    const page = timerScreen(POMODORO_AND_DEEP_WORK)
    page.send({ type: 'act', action: 'start' })
    page.wait(25 * MINUTE)
    page.send({ type: 'act', action: 'start' })
    const skip = page.send({ type: 'act', action: 'skip' })
    expect(moveFrom(ADD_PRESET, skip.focus)).toBe('primary')
    expect(moveFrom(CHIP, skip.focus)).toBe('primary')
    page.spaceOn('primary')
    expect(page.view()).toMatchObject({ mode: 'focus', status: 'running' })
  })

  it('focus elsewhere on the page is left alone: a sidebar link, or nothing focused', () => {
    const page = timerScreen(POMODORO_AND_DEEP_WORK)
    page.send({ type: 'act', action: 'start' })
    page.wait(16 * MINUTE)
    const stop = page.send({ type: 'act', action: 'stop' })
    expect(stop.focus).toBe('primary')
    for (const focused of [SIDEBAR_LINK, PAGE, null]) {
      expect(moveFrom(focused, stop.focus)).toBeNull()
    }
    page.send({ type: 'act', action: 'start' })
    expect(moveFrom(SIDEBAR_LINK, page.wait(5 * MINUTE))).toBeNull()
  })
})

// Spec 14 (D-101, D-107, extends D-77): the tag pill and the open picker are
// the timer's controls too, so a step or a timer reaching zero with focus on
// either moves it to Start/Pause, and the next Space starts or pauses. The
// places below are as TagPicker.tsx marks them: the pill button and the
// picker carry data-timer-control (checked in App.test.tsx).
describe('the tag pill and the picker count as the timer’s controls (D-101, D-107, extends D-77)', () => {
  const MARKED = { attributes: ['data-timer-control'] }
  /** The pill: the button itself is marked. */
  const PILL = focusedElement(MARKED, {})
  /** The picker's field, in its label, in the picker. */
  const PICKER_FIELD = focusedElement({}, {}, MARKED, {})
  /** The picker itself, focused when it shows only the D-106 message. */
  const PICKER = focusedElement(MARKED, {})
  const moveFrom = (focused: FocusedControl | null, target: FocusTarget | null) => focusToMove(target, isFocusOnTimer(focused))

  /** The picker's context on this page, with AZ-104 study and Writing in use. */
  function tagsOn(page: TimerScreen): TagPickerContext {
    const { state, view } = page.store.getSnapshot()
    return { tags: [AZ_104, WRITING], chosen: state.tagId, mode: view.mode }
  }

  function withTags(): TimerScreen {
    const page = timerScreen()
    page.store.setTagsInUse([AZ_104, WRITING])
    return page
  }

  it('the pill, the picker’s field and the picker count', () => {
    for (const focused of [PILL, PICKER_FIELD, PICKER]) {
      expect(isFocusOnTimer(focused)).toBe(true)
    }
  })

  it('focus on the pill, then S at 16 minutes: focus goes to Start/Pause, and Space starts the break', () => {
    const page = withTags()
    page.send({ type: 'act', action: 'start' })
    page.wait(16 * MINUTE)
    const stop = page.send({ type: 'act', action: 'stop' })
    expect(moveFrom(PILL, stop.focus)).toBe('primary')
    page.spaceOn('primary')
    expect(page.view()).toMatchObject({ mode: 'short_break', status: 'running' })
  })

  it('a pick moves focus from the picker to Start/Pause: Space then starts the session, with the tag', () => {
    const page = withTags()
    const opened = tagPickerStep(null, { type: 'open', session: 1 }, tagsOn(page))
    const picked = tagPickerStep(opened.picker, { type: 'pick', key: AZ_104.id }, tagsOn(page))
    expect(picked.command).toMatchObject({ type: 'choose', tagId: AZ_104.id })
    if (picked.command?.type === 'choose') {
      expect(runTagChoice(page.store, picked.command)).toBeNull()
    }
    // The page sends 'primary' through the same focus rule as a timer step (TimerPage's queueFocus).
    expect(picked.focus).toBe('primary')
    expect(moveFrom(PICKER_FIELD, 'primary')).toBe('primary')
    page.spaceOn('primary')
    expect(page.view()).toMatchObject({ mode: 'focus', status: 'running', tagId: AZ_104.id })
  })

  it('focus in the picker when the session reaches zero: the picker closes with no change, focus goes to Start/Pause, and Space starts the break', () => {
    const page = withTags()
    page.send({ type: 'act', action: 'start' })
    let picker: TagPicker | null = tagPickerStep(null, { type: 'open', session: 1 }, tagsOn(page)).picker
    picker = tagPickerStep(picker, { type: 'move', by: 1 }, tagsOn(page)).picker
    expect(picker).not.toBeNull()

    const before = page.view()
    const focus = page.wait(25 * MINUTE)
    picker = tagPickerOnTimerChange(picker, before, page.view())
    expect(picker).toBeNull()
    expect(moveFrom(PICKER_FIELD, focus)).toBe('primary')
    page.spaceOn('primary')
    expect(page.view()).toMatchObject({ mode: 'short_break', status: 'running' })
    expect(page.store.getSnapshot().state.tagId).toBeNull()
  })
})
