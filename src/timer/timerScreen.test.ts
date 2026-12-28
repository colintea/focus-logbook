import { describe, expect, it } from 'vitest'
import { ONLY_POMODORO } from '../testing/presets.ts'
import { AZ_104, WRITING } from '../testing/tags.ts'
import { POMODORO } from './defaults.ts'
import { nextLine, timerControls } from './display.ts'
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
  type FocusedControl,
  type FocusTarget,
  focusOnTimerChange,
  focusToMove,
  isFocusOnTimer,
  runScreenCommand,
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
 * the store (the page's dispatch).
 */
function timerScreen() {
  const clock = { now: T0 }
  let ids = 0
  const store = createTimerStore(() => ({
    now: clock.now,
    timeZone: 'America/Toronto',
    newId: () => `session-${++ids}`,
  }))
  store.load(null, ONLY_POMODORO) // No saved timer: a fresh one, as the session log loads it (D-88).
  const view = () => store.getSnapshot().view
  const page = {
    store,
    view,
    send(event: ScreenEvent): ScreenStep {
      store.tick()
      const result = screenStep(event, view())
      runScreenCommand(store, result.command)
      return result
    },
    /**
     * Moves the clock on and lets the timer catch up, as the page's ticks do.
     * Returns where focus goes if the timer changed by itself meanwhile.
     */
    wait(ms: number): FocusTarget | null {
      const before = view()
      clock.now += ms
      store.tick()
      return focusOnTimerChange(before, view())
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

// Typing it is presetPanel.test.ts's.
describe('a length just for that run (D-35, D-73)', () => {
  it('saves the session with that length; the preset, the next timer and Up next stay on the preset', () => {
    const page = timerScreen()
    page.store.editLength(50)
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

  it('a session stopped early keeps it as its planned length too', () => {
    const page = timerScreen()
    page.store.editLength(90)
    page.send({ type: 'act', action: 'start' })
    page.wait(20 * MINUTE)
    page.send({ type: 'act', action: 'stop' })
    expect(page.store.getSnapshot().records[0]).toMatchObject({ plannedMinutes: 90, outcome: 'stopped_early' })
    expect(page.store.getSnapshot().state.preset).toEqual(POMODORO)
  })

  it('a break with one is that break only: the next focus and the next break use the preset', () => {
    const page = timerScreen()
    page.send({ type: 'act', action: 'start' })
    page.wait(25 * MINUTE)
    page.store.editLength(12)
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

describe('stopWouldDiscard: under 15:00 focused (D-07)', () => {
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

describe('Stop, and Skip break', () => {
  it.each(['running', 'paused'] as const)('at 15:00 focused (%s), Stop stops at once and the session is saved', (status) => {
    const page = timerScreen()
    page.send({ type: 'act', action: 'start' })
    page.wait(15 * MINUTE)
    if (status === 'paused') {
      page.send({ type: 'act', action: 'pause' })
    }
    expect(page.send({ type: 'act', action: 'stop' })).toEqual({
      command: { type: 'act', action: 'stop' },
      focus: 'primary',
    })
    expect(page.store.getSnapshot().records).toHaveLength(1)
    expect(page.view()).toMatchObject({ mode: 'short_break', status: 'idle' })
  })

  it.each(['idle', 'running', 'paused'] as const)('Skip break goes to the next focus session (break %s)', (status) => {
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
      command: { type: 'act', action: 'skip' },
      focus: 'primary',
    })
    expect(page.view()).toMatchObject({ mode: 'focus', status: 'idle' })
  })

  it('Stop does nothing before the session starts, and a press meant for a state that has passed does nothing', () => {
    const page = timerScreen()
    expect(page.send({ type: 'act', action: 'stop' }).command).toBeNull()
    expect(page.send({ type: 'act', action: 'pause' }).command).toBeNull()
  })
})

// Handoff 4.2 (D-149): no question, in either window. The message with Undo is src/shell/message.ts's.
describe('Stop under 15 minutes works at once (D-149)', () => {
  it.each(['running', 'paused'] as const)('at 14:59 focused (%s), Stop throws the session away with Undo on offer; focus goes to Start focus', (status) => {
    const page = timerScreen()
    page.send({ type: 'act', action: 'start' })
    page.wait(14 * MINUTE + 59 * SECOND)
    if (status === 'paused') {
      page.send({ type: 'act', action: 'pause' })
    }
    expect(page.send({ type: 'act', action: 'stop' })).toEqual({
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
})

// Spec 14 (D-77): after Stop, Skip break, or a timer reaching zero, the next
// Space starts or pauses. After the presets and "Just this once" (D-177):
// presetPanel.test.ts.
describe('focus after each step (D-77)', () => {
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
})

describe('focusToMove: only from the timer’s own controls (D-77)', () => {
  it('moves from the timer’s controls, never from elsewhere', () => {
    expect(focusToMove('primary', true)).toBe('primary')
    expect(focusToMove('primary', false)).toBeNull()
  })

  it('no target, no move', () => {
    expect(focusToMove(null, true)).toBeNull()
  })
})

/**
 * A stand-in for a focused element, given from the element up through its
 * ancestors: closest() checks [attribute] selectors against each, as the
 * browser's does. Other selectors aren't needed, so they throw.
 */
function focusedElement(...path: { readonly attributes?: readonly string[] }[]): FocusedControl {
  const matches = (node: (typeof path)[number], selector: string): boolean => {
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

// Spec 14 (D-77, D-177). The places below are as the page marks them: the
// clock and the timer buttons (TimerPage.tsx), "Just this once" (JustOnce.tsx),
// the preset's name and the panel (PresetPanel.tsx) carry data-timer-control,
// which App.test.tsx checks.
describe('the clock, the presets and the timer buttons are the timer’s controls (D-77, D-177)', () => {
  const MARKED = { attributes: ['data-timer-control'] }
  const CLOCK = focusedElement(MARKED, {})
  const PRIMARY = focusedElement({}, MARKED, {})
  const ONCE_FIELD = focusedElement({}, {}, MARKED, {})
  const PRESET_NAME = focusedElement(MARKED, {})
  const IN_PANEL = focusedElement({}, {}, {}, MARKED, {})
  const SIDEBAR_LINK = focusedElement({}, {}, {})
  const PAGE = focusedElement({})

  /** Where the page moves focus after a step that says `target`, with focus on `focused` (TimerPage's queueFocus). */
  const moveFrom = (focused: FocusedControl | null, target: FocusTarget | null) => focusToMove(target, isFocusOnTimer(focused))

  it('they count; a sidebar link and the page don’t', () => {
    for (const focused of [CLOCK, PRIMARY, ONCE_FIELD, PRESET_NAME, IN_PANEL]) {
      expect(isFocusOnTimer(focused)).toBe(true)
    }
    for (const focused of [SIDEBAR_LINK, PAGE, null]) {
      expect(isFocusOnTimer(focused)).toBe(false)
    }
  })

  it('focus on the clock of a break on offer, then Skip break: focus goes to Start focus, and Space starts the session', () => {
    const page = timerScreen()
    page.send({ type: 'act', action: 'start' })
    page.wait(25 * MINUTE)
    const skip = page.send({ type: 'act', action: 'skip' })
    expect(moveFrom(CLOCK, skip.focus)).toBe('primary')
    page.spaceOn('primary')
    expect(page.view()).toMatchObject({ mode: 'focus', status: 'running' })
  })

  it('focus elsewhere on the page is left alone: a sidebar link, or nothing focused', () => {
    const page = timerScreen()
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
