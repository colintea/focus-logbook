import { describe, expect, it } from 'vitest'
import { ONLY_POMODORO } from '../testing/presets.ts'
import {
  POP_OUT_SIZE,
  POP_OUT_WORDS,
  popOutAllowed,
  popOutButtonLabel,
  popOutButtonShown,
  type PopOutKeyContext,
  popOutFocusOnTimerChange,
  popOutFocusToMove,
  popOutShortcutFor,
  popOutStep,
  type PopOutView,
  popOutView,
} from './popOut.ts'
import type { KeyPress, KeyTarget } from './shortcuts.ts'
import type { TimerView } from './timer.ts'
import { createTimerStore } from './timerStore.ts'
import { currentScreen, runScreenCommand, SCREEN_AT_REST, type ScreenState, screenStep } from './timerScreen.ts'

// Spec 14, "Pop-out" (D-117, D-119, D-120), the parts built in slice 11a:
// the button is hidden where the browser can't open the window, in a tab not
// running the timer and in an out-of-date tab, and while the pop-out is
// open it reads "Close pop-out"; the pop-out and the main tab show the same
// time and state (one timer store, two views); Start/Pause, Stop and Skip
// break in the pop-out act on the same timer, and Stop under 15 minutes asks
// first there; Space and S work there with the main tab's guards and the
// setting, and E and T do nothing; after each step focus is on its
// Start/Pause; Use here in another tab, or this tab going out of date,
// closes it. (Opening, closing and drawing the window are checked in a
// browser: these tests run in Node without a DOM, D-69.)

const SECOND = 1000
const MINUTE = 60 * SECOND
/** Tuesday 2026-12-08, 09:00 in Toronto (14:00 UTC). */
const T0 = Date.parse('2026-12-08T14:00:00Z')

/** The real timer store on a clock the test moves, with a fresh Pomodoro timer loaded. */
function timer() {
  const clock = { now: T0 }
  let ids = 0
  const store = createTimerStore(() => ({ now: clock.now, timeZone: 'America/Toronto', newId: () => `session-${++ids}` }))
  store.load(null, ONLY_POMODORO)
  const view = () => store.getSnapshot().view
  const pass = (ms: number) => {
    clock.now += ms
    store.tick()
  }
  /** A whole focus session to zero: a break is offered. */
  const completeFocus = () => {
    store.act('start')
    pass(25 * MINUTE)
  }
  return { clock, store, view, pass, completeFocus }
}

type Timer = ReturnType<typeof timer>

/** Four counted sessions with the short breaks skipped: the long break is offered (Pomodoro: after 4). */
function reachLongBreak(t: Timer): void {
  for (let session = 1; session <= 3; session += 1) {
    t.completeFocus()
    t.store.act('skip')
  }
  t.completeFocus()
}

describe('popOutView: the bar in every timer state (D-117)', () => {
  it('ready: Start focus, no Stop (it would do nothing), an empty ring, the full time', () => {
    const t = timer()
    expect(popOutView(t.view(), SCREEN_AT_REST)).toEqual<PopOutView>({
      asking: false,
      tone: 'focus',
      ring: 0,
      time: '25:00',
      mode: 'Focus',
      primary: { action: 'start', label: 'Start focus', icon: 'play' },
      secondary: null,
    })
  })

  it('running: Pause and Stop, the ring at the main progress bar’s share', () => {
    const t = timer()
    t.store.act('start')
    t.pass(6 * MINUTE + 15 * SECOND)
    const shown = popOutView(t.view(), SCREEN_AT_REST)
    expect(shown).toEqual<PopOutView>({
      asking: false,
      tone: 'focus',
      ring: 0.25,
      time: '18:45',
      mode: 'Focus',
      primary: { action: 'pause', label: 'Pause', icon: 'pause' },
      secondary: { action: 'stop', label: 'Stop', icon: 'stop' },
    })
    expect(shown.ring).toBe(t.view().progress)
  })

  it('paused: Resume and Stop, the label still just "Focus", and the ring stands still while paused (running time only)', () => {
    const t = timer()
    t.store.act('start')
    t.pass(5 * MINUTE)
    t.store.act('pause')
    const atPause = popOutView(t.view(), SCREEN_AT_REST)
    t.pass(30 * MINUTE)
    const later = popOutView(t.view(), SCREEN_AT_REST)
    expect(later).toEqual<PopOutView>({
      asking: false,
      tone: 'focus',
      ring: 0.2,
      time: '20:00',
      mode: 'Focus',
      primary: { action: 'resume', label: 'Resume', icon: 'play' },
      secondary: { action: 'stop', label: 'Stop', icon: 'stop' },
    })
    expect(later.ring).toBe(atPause.ring)
    // Resumed: it fills from where it stood, not from the wall clock.
    t.store.act('resume')
    t.pass(5 * MINUTE)
    expect(popOutView(t.view(), SCREEN_AT_REST).ring).toBe(0.4)
  })

  it('break on offer: Start break and Skip break, green, an empty ring', () => {
    const t = timer()
    t.completeFocus()
    expect(popOutView(t.view(), SCREEN_AT_REST)).toEqual<PopOutView>({
      asking: false,
      tone: 'break',
      ring: 0,
      time: '05:00',
      mode: 'Short break',
      primary: { action: 'start', label: 'Start break', icon: 'play' },
      secondary: { action: 'skip', label: 'Skip break', icon: 'skip' },
    })
  })

  it('break running and paused: Pause or Resume, Skip break, the label still just "Short break"', () => {
    const t = timer()
    t.completeFocus()
    t.store.act('start')
    t.pass(1 * MINUTE)
    expect(popOutView(t.view(), SCREEN_AT_REST)).toMatchObject({
      tone: 'break',
      ring: 0.2,
      time: '04:00',
      mode: 'Short break',
      primary: { action: 'pause', label: 'Pause', icon: 'pause' },
      secondary: { action: 'skip', label: 'Skip break', icon: 'skip' },
    })
    t.store.act('pause')
    expect(popOutView(t.view(), SCREEN_AT_REST)).toMatchObject({
      mode: 'Short break',
      primary: { action: 'resume', label: 'Resume', icon: 'play' },
      secondary: { action: 'skip', label: 'Skip break', icon: 'skip' },
    })
  })

  it('long break: the label is "Long break" on offer, running and paused', () => {
    const t = timer()
    reachLongBreak(t)
    expect(popOutView(t.view(), SCREEN_AT_REST)).toMatchObject({ tone: 'break', time: '15:00', mode: 'Long break', primary: { label: 'Start break' } })
    t.store.act('start')
    t.pass(3 * MINUTE)
    expect(popOutView(t.view(), SCREEN_AT_REST)).toMatchObject({ ring: 0.2, time: '12:00', mode: 'Long break', primary: { label: 'Pause' } })
    t.store.act('pause')
    expect(popOutView(t.view(), SCREEN_AT_REST)).toMatchObject({ mode: 'Long break', primary: { action: 'resume', label: 'Resume', icon: 'play' } })
  })

  it('the label is exactly the mode name in every state, never with "paused" (D-117, refined in the PR #17 review)', () => {
    const t = timer()
    const labels: string[] = []
    const record = (): void => {
      const shown = popOutView(t.view(), SCREEN_AT_REST)
      labels.push(`${t.view().mode} ${t.view().status}: ${shown.mode} / ${shown.primary.label}`)
    }
    record() // ready
    t.store.act('start')
    t.pass(1 * MINUTE)
    record() // running
    t.store.act('pause')
    record() // paused
    t.store.act('resume')
    t.completeFocus()
    record() // break on offer
    t.store.act('start')
    t.pass(1 * MINUTE)
    record() // break running
    t.store.act('pause')
    record() // break paused
    t.store.act('skip')
    for (let session = 2; session <= 4; session += 1) {
      t.completeFocus()
      if (session < 4) {
        t.store.act('skip')
      }
    }
    record() // long break on offer
    t.store.act('start')
    t.pass(1 * MINUTE)
    record() // long break running
    t.store.act('pause')
    record() // long break paused
    expect(labels).toEqual([
      'focus idle: Focus / Start focus',
      'focus running: Focus / Pause',
      'focus paused: Focus / Resume',
      'short_break idle: Short break / Start break',
      'short_break running: Short break / Pause',
      'short_break paused: Short break / Resume',
      'long_break idle: Long break / Start break',
      'long_break running: Long break / Pause',
      'long_break paused: Long break / Resume',
    ])
  })

  it('shows the same time as the main timer, and keeps the ring between empty and full', () => {
    const facts = { mode: 'focus', status: 'running', elapsedSeconds: 0, plannedMinutes: 25 } as const
    expect(popOutView({ ...facts, remainingSeconds: 299.2, progress: 0.8 }, SCREEN_AT_REST).time).toBe('05:00')
    expect(popOutView({ ...facts, remainingSeconds: 0, progress: 1.02 }, SCREEN_AT_REST).ring).toBe(1)
    expect(popOutView({ ...facts, remainingSeconds: 1500, progress: -0.1 }, SCREEN_AT_REST).ring).toBe(0)
    expect(popOutView({ ...facts, remainingSeconds: 1500, progress: Number.NaN }, SCREEN_AT_REST).ring).toBe(0)
  })

  it('asks "Discard this session?" only while its question is open and Stop would still discard', () => {
    const t = timer()
    t.store.act('start')
    t.pass(14 * MINUTE)
    const asking: ScreenState = { edit: null, askingStop: true }
    expect(popOutView(t.view(), asking).asking).toBe(true)
    // 15:00 focused: the question closes by itself (D-74).
    t.pass(1 * MINUTE)
    expect(popOutView(t.view(), asking).asking).toBe(false)
  })

  it('asks for a window the size of the bar, about 320 px wide (D-117)', () => {
    expect(POP_OUT_SIZE).toEqual({ width: 320, height: 60 })
  })
})

describe('the pop-out button (D-119)', () => {
  const SUPPORTED = { apiPresent: true, secureContext: true }
  const RUNNING_HERE = { runsTimer: true, outOfDate: false }

  it('shows in the tab running the timer, where the browser can open the window', () => {
    expect(popOutButtonShown(RUNNING_HERE, SUPPORTED)).toBe(true)
  })

  it('is hidden without the API (Safari, phones) or outside a secure context', () => {
    expect(popOutButtonShown(RUNNING_HERE, { apiPresent: false, secureContext: true })).toBe(false)
    expect(popOutButtonShown(RUNNING_HERE, { apiPresent: true, secureContext: false })).toBe(false)
    expect(popOutButtonShown(RUNNING_HERE, { apiPresent: false, secureContext: false })).toBe(false)
  })

  it('is hidden in a tab not running the timer, and in an out-of-date tab, even one still running the timer (D-95)', () => {
    expect(popOutButtonShown({ runsTimer: false, outOfDate: false }, SUPPORTED)).toBe(false)
    expect(popOutButtonShown({ runsTimer: true, outOfDate: true }, SUPPORTED)).toBe(false)
    expect(popOutButtonShown({ runsTimer: false, outOfDate: true }, SUPPORTED)).toBe(false)
  })

  it('an open pop-out may stay open only while this tab runs the timer and isn’t out of date (Use here, D-95)', () => {
    expect(popOutAllowed(RUNNING_HERE)).toBe(true)
    // Use here in another tab: this one no longer runs the timer.
    expect(popOutAllowed({ runsTimer: false, outOfDate: false })).toBe(false)
    expect(popOutAllowed({ runsTimer: true, outOfDate: true })).toBe(false)
  })

  it('reads "Pop out timer", and "Close pop-out" while the pop-out is open', () => {
    expect(popOutButtonLabel(false)).toBe('Pop out timer')
    expect(popOutButtonLabel(true)).toBe('Close pop-out')
    expect(POP_OUT_WORDS.open).toBe('Pop out timer')
  })
})

describe('keys in the pop-out (D-120)', () => {
  type Facts = Pick<TimerView, 'mode' | 'status'>
  const STATES: { readonly [name: string]: Facts } = {
    ready: { mode: 'focus', status: 'idle' },
    running: { mode: 'focus', status: 'running' },
    paused: { mode: 'focus', status: 'paused' },
    'break offered': { mode: 'short_break', status: 'idle' },
    'break running': { mode: 'short_break', status: 'running' },
    'break paused': { mode: 'short_break', status: 'paused' },
    'long break offered': { mode: 'long_break', status: 'idle' },
  }
  const press = (key: string, more: Partial<KeyPress> = {}): KeyPress => ({ key, ctrlKey: false, metaKey: false, altKey: false, repeat: false, ...more })
  const key = (state: string, pressed: KeyPress, more: Partial<PopOutKeyContext> = {}) =>
    popOutShortcutFor(pressed, { target: 'other', promptOpen: false, shortcutsOn: true, view: STATES[state], ...more })
  const act = (action: 'start' | 'pause' | 'resume' | 'stop' | 'skip') => ({ event: { type: 'act', action }, preventDefault: true })
  const IGNORED = { event: null, preventDefault: false }
  const IGNORED_NO_SCROLL = { event: null, preventDefault: true }

  it.each([
    { state: 'ready', space: act('start'), s: IGNORED },
    { state: 'running', space: act('pause'), s: act('stop') },
    { state: 'paused', space: act('resume'), s: act('stop') },
    { state: 'break offered', space: act('start'), s: act('skip') },
    { state: 'break running', space: act('pause'), s: act('skip') },
    { state: 'break paused', space: act('resume'), s: act('skip') },
    { state: 'long break offered', space: act('start'), s: act('skip') },
  ])('$state: Space and S, and E and T do nothing', ({ state, space, s }) => {
    expect(key(state, press(' '))).toEqual(space)
    expect(key(state, press('s'))).toEqual(s)
    expect(key(state, press('S'))).toEqual(s)
    for (const letter of ['e', 'E', 't', 'T']) {
      expect(key(state, press(letter))).toEqual(IGNORED)
    }
  })

  it('with the setting off, Space, S, E and T do nothing and nothing is kept from the browser (D-115)', () => {
    for (const state of Object.keys(STATES)) {
      for (const letter of [' ', 's', 'S', 'e', 't']) {
        expect(key(state, press(letter), { shortcutsOn: false })).toEqual(IGNORED)
      }
    }
  })

  it('Space on a focused button is left to the button: it never acts twice', () => {
    for (const state of Object.keys(STATES)) {
      expect(key(state, press(' '), { target: 'space_control' })).toEqual(IGNORED)
    }
  })

  it('the main tab’s guards: not in a field, not with Ctrl, Cmd or Alt, not on auto-repeat', () => {
    expect(key('running', press(' '), { target: 'field' as KeyTarget })).toEqual(IGNORED)
    expect(key('running', press('s'), { target: 'field' })).toEqual(IGNORED)
    for (const modifier of ['ctrlKey', 'metaKey', 'altKey'] as const) {
      expect(key('running', press('s', { [modifier]: true }))).toEqual(IGNORED)
      expect(key('running', press(' ', { [modifier]: true }))).toEqual(IGNORED)
    }
    expect(key('running', press('s', { repeat: true }))).toEqual(IGNORED)
    // A held Space still mustn't scroll the window.
    expect(key('running', press(' ', { repeat: true }))).toEqual(IGNORED_NO_SCROLL)
  })

  it('while the discard question is open, only Esc acts (Keep going), with the setting on or off', () => {
    for (const shortcutsOn of [true, false]) {
      expect(key('running', press('Escape'), { promptOpen: true, shortcutsOn })).toEqual({ event: { type: 'keep_going' }, preventDefault: true })
      expect(key('running', press('s'), { promptOpen: true, shortcutsOn })).toEqual(IGNORED)
    }
    expect(key('running', press(' '), { promptOpen: true })).toEqual(IGNORED_NO_SCROLL)
    // Space or Enter on the focused Keep going is the button's own press.
    expect(key('running', press(' '), { promptOpen: true, target: 'space_control' })).toEqual(IGNORED)
  })
})

describe('the discard question and focus in the pop-out (D-74, D-120)', () => {
  it('Stop under 15 minutes asks first, with Keep going focused; Keep going returns focus to Stop and leaves the timer as it was', () => {
    const t = timer()
    t.store.act('start')
    t.pass(14 * MINUTE + 59 * SECOND)
    const asked = popOutStep(SCREEN_AT_REST, { type: 'act', action: 'stop' }, t.view())
    expect(asked).toEqual({ screen: { edit: null, askingStop: true }, command: null, focus: 'keep_going' })
    const kept = popOutStep(asked.screen, { type: 'keep_going' }, t.view())
    expect(kept).toEqual({ screen: SCREEN_AT_REST, command: null, focus: 'stop' })
    expect(t.view().status).toBe('running')
  })

  it('Discard stops the session and moves focus to Start/Pause; at 15:00 Stop acts at once', () => {
    const t = timer()
    t.store.act('start')
    t.pass(3 * MINUTE)
    const asked = popOutStep(SCREEN_AT_REST, { type: 'act', action: 'stop' }, t.view())
    const discarded = popOutStep(asked.screen, { type: 'discard' }, t.view())
    expect(discarded).toEqual({ screen: SCREEN_AT_REST, command: { type: 'act', action: 'stop' }, focus: 'primary' })

    const u = timer()
    u.store.act('start')
    u.pass(15 * MINUTE)
    expect(popOutStep(SCREEN_AT_REST, { type: 'act', action: 'stop' }, u.view())).toEqual({
      screen: SCREEN_AT_REST,
      command: { type: 'act', action: 'stop' },
      focus: 'primary',
    })
  })

  it('every step in the pop-out moves focus to its Start/Pause: Start, Pause, Resume and Skip break too', () => {
    const t = timer()
    for (const action of ['start', 'pause', 'resume'] as const) {
      const result = popOutStep(SCREEN_AT_REST, { type: 'act', action }, t.view())
      expect(result).toEqual({ screen: SCREEN_AT_REST, command: { type: 'act', action }, focus: 'primary' })
      runScreenCommand(t.store, result.command)
    }
    t.pass(25 * MINUTE)
    expect(popOutStep(SCREEN_AT_REST, { type: 'act', action: 'skip' }, t.view())).toEqual({
      screen: SCREEN_AT_REST,
      command: { type: 'act', action: 'skip' },
      focus: 'primary',
    })
  })

  it('a press meant for a state that has passed does nothing and moves nothing', () => {
    const t = timer()
    expect(popOutStep(SCREEN_AT_REST, { type: 'act', action: 'stop' }, t.view())).toEqual({ screen: SCREEN_AT_REST, command: null, focus: null })
    expect(popOutStep(SCREEN_AT_REST, { type: 'act', action: 'pause' }, t.view())).toEqual({ screen: SCREEN_AT_REST, command: null, focus: null })
  })

  it('the question is per window: the pop-out asking leaves the main tab as it is, a pause there leaves it open, and ending the session closes it in both', () => {
    const t = timer()
    t.store.act('start')
    t.pass(5 * MINUTE)
    let main: ScreenState = SCREEN_AT_REST
    let popOut = popOutStep(SCREEN_AT_REST, { type: 'act', action: 'stop' }, t.view()).screen
    expect(popOut.askingStop).toBe(true)
    expect(currentScreen(main, t.view()).askingStop).toBe(false)

    // Pause and Resume from the main tab leave the pop-out's question open: it is still true (D-120, refined in the PR #17 review).
    runScreenCommand(t.store, screenStep(main, { type: 'act', action: 'pause' }, t.view()).command)
    expect(t.view().status).toBe('paused')
    expect(currentScreen(popOut, t.view()).askingStop).toBe(true)
    runScreenCommand(t.store, screenStep(main, { type: 'act', action: 'resume' }, t.view()).command)
    expect(currentScreen(popOut, t.view()).askingStop).toBe(true)

    // The main tab asks too, then the pop-out's Discard ends the session: neither window still asks.
    main = screenStep(main, { type: 'act', action: 'stop' }, t.view()).screen
    const discarded = popOutStep(popOut, { type: 'discard' }, t.view())
    runScreenCommand(t.store, discarded.command)
    popOut = discarded.screen
    expect(t.view().status).toBe('idle')
    expect(currentScreen(main, t.view()).askingStop).toBe(false)
    expect(currentScreen(popOut, t.view()).askingStop).toBe(false)
  })

  it('a run reaching zero or a step in the main tab moves pop-out focus to Start/Pause; 15:00 closing the question, to Stop', () => {
    const t = timer()
    t.store.act('start')
    const running = t.view()
    t.pass(25 * MINUTE)
    const breakOffered = t.view()
    expect(popOutFocusOnTimerChange(SCREEN_AT_REST, running, breakOffered)).toBe('primary')
    // Skip break in the main tab on a break on offer: Skip break leaves the pop-out, so focus goes to Start/Pause.
    t.store.act('skip')
    expect(popOutFocusOnTimerChange(SCREEN_AT_REST, breakOffered, t.view())).toBe('primary')
    // Start and Pause in the main tab keep the pop-out's buttons where they are.
    const ready = t.view()
    t.store.act('start')
    expect(popOutFocusOnTimerChange(SCREEN_AT_REST, ready, t.view())).toBeNull()

    const atFourteen = { mode: 'focus', status: 'running', elapsedSeconds: 14 * 60 + 59, plannedMinutes: 25 } as const
    const atFifteen = { ...atFourteen, elapsedSeconds: 15 * 60 }
    expect(popOutFocusOnTimerChange({ edit: null, askingStop: true }, atFourteen, atFifteen)).toBe('stop')
  })

  it('focus moves only if it was in the pop-out, so a step in the main tab never pulls focus into it; Keep going always takes it', () => {
    for (const target of ['primary', 'stop'] as const) {
      expect(popOutFocusToMove(target, true)).toBe(target)
      expect(popOutFocusToMove(target, false)).toBeNull()
    }
    expect(popOutFocusToMove('keep_going', false)).toBe('keep_going')
    expect(popOutFocusToMove(null, true)).toBeNull()
  })
})
