import { describe, expect, it } from 'vitest'
import type { CurrentStreak } from '../stats/streaks.ts'
import { DEEP_WORK, ONLY_POMODORO, POMODORO_AND_DEEP_WORK, POMODORO_PRESET } from '../testing/presets.ts'
import {
  addedByShowMore,
  homeAtShowMore,
  chimeToggleStep,
  chimeToggleView,
  expandButton,
  greyedSwitcherStops,
  mainTabAfterPopOutSwitch,
  POP_OUT_SIZE,
  POP_OUT_WINDOW_OPTIONS,
  POP_OUT_WORDS,
  popOutNumbers,
  popOutSpoken,
  presetSwitcherChange,
  presetSwitcherView,
  runPresetSwitch,
  showLessPlan,
  showMoreGrowth,
  showMoreTarget,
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
import { presetStep } from './presetScreen.ts'
import type { Preset } from './presets.ts'
import { SETTINGS_WORDS } from './settings.ts'
import { SETTINGS_PAGE_AT_REST, type SettingsLog, type SettingsPage } from './settingsPage.ts'
import { type KeyPress, type KeyTarget, keyTargetOf } from './shortcuts.ts'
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

/** The real timer store on a clock the test moves, with a fresh timer loaded: Pomodoro alone unless other presets are given. */
function timer(presets: readonly Preset[] = ONLY_POMODORO) {
  const clock = { now: T0 }
  let ids = 0
  const store = createTimerStore(() => ({ now: clock.now, timeZone: 'America/Toronto', newId: () => `session-${++ids}` }))
  store.load(null, presets)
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

  it('opens at that size every time, not at the size the last window closed at (a section left open would come back that tall)', () => {
    expect(POP_OUT_WINDOW_OPTIONS).toEqual({ width: 320, height: 60, preferInitialWindowPlacement: true })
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

  it('reads "Pop out", and "Close the pop-out" while the pop-out is open', () => {
    expect(popOutButtonLabel(false)).toBe('Pop out')
    expect(popOutButtonLabel(true)).toBe('Close the pop-out')
    expect(POP_OUT_WORDS.open).toBe('Pop out')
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

  it('the question is the pop-out’s alone: asking leaves the main tab as it is, a pause there leaves it open, and ending the session from either closes it', () => {
    const t = timer()
    t.store.act('start')
    t.pass(5 * MINUTE)
    const main: ScreenState = SCREEN_AT_REST
    let popOut = popOutStep(SCREEN_AT_REST, { type: 'act', action: 'stop' }, t.view()).screen
    expect(popOut.askingStop).toBe(true)
    expect(currentScreen(main, t.view()).askingStop).toBe(false)

    // Pause and Resume from the main tab leave the pop-out's question open: it is still true (D-120, refined in the PR #17 review).
    runScreenCommand(t.store, screenStep(main, { type: 'act', action: 'pause' }, t.view()).command)
    expect(t.view().status).toBe('paused')
    expect(currentScreen(popOut, t.view()).askingStop).toBe(true)
    runScreenCommand(t.store, screenStep(main, { type: 'act', action: 'resume' }, t.view()).command)
    expect(currentScreen(popOut, t.view()).askingStop).toBe(true)

    // The pop-out's Discard ends the session: neither window asks.
    const discarded = popOutStep(popOut, { type: 'discard' }, t.view())
    runScreenCommand(t.store, discarded.command)
    popOut = discarded.screen
    expect(t.view().status).toBe('idle')
    expect(currentScreen(main, t.view()).askingStop).toBe(false)
    expect(currentScreen(popOut, t.view()).askingStop).toBe(false)

    // Stop in the main tab doesn't ask (D-149): it ends the session at once, which closes the pop-out's question.
    t.store.act('start')
    t.pass(5 * MINUTE)
    popOut = popOutStep(popOut, { type: 'act', action: 'stop' }, t.view()).screen
    expect(currentScreen(popOut, t.view()).askingStop).toBe(true)
    const stopped = screenStep(main, { type: 'act', action: 'stop' }, t.view())
    expect(stopped.screen.askingStop).toBe(false)
    runScreenCommand(t.store, stopped.command)
    expect(t.view().status).toBe('idle')
    expect(currentScreen(popOut, t.view()).askingStop).toBe(false)
  })

  it('a run reaching zero or a step in the main tab moves pop-out focus to Start/Pause; 15:00 closing the question, to Stop', () => {
    const t = timer()
    t.store.act('start')
    const running = t.view()
    t.pass(25 * MINUTE)
    const breakOffered = t.view()
    expect(popOutFocusOnTimerChange(SCREEN_AT_REST, running, breakOffered, 'elsewhere')).toBe('primary')
    // Skip break in the main tab on a break on offer: Skip break leaves the pop-out, so focus goes to Start/Pause.
    t.store.act('skip')
    expect(popOutFocusOnTimerChange(SCREEN_AT_REST, breakOffered, t.view(), 'elsewhere')).toBe('primary')
    // Start and Pause in the main tab keep the pop-out's buttons where they are.
    const ready = t.view()
    t.store.act('start')
    expect(popOutFocusOnTimerChange(SCREEN_AT_REST, ready, t.view(), 'elsewhere')).toBeNull()

    const atFourteen = { mode: 'focus', status: 'running', elapsedSeconds: 14 * 60 + 59, plannedMinutes: 25 } as const
    const atFifteen = { ...atFourteen, elapsedSeconds: 15 * 60 }
    expect(popOutFocusOnTimerChange({ edit: null, askingStop: true }, atFourteen, atFifteen, 'elsewhere')).toBe('stop')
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

// Spec 14, "Pop-out", the parts built in slice 11b (D-118, D-121): it opens
// collapsed; Show more grows it only by what the section needs (nothing if it
// is already big enough) and Show less gives back exactly what Show more
// added, never changing the width; opening and closing the section ten times
// leaves the window the same size, even when the browser lands each resize a
// pixel or two off (refined in the PR #18 review); its numbers match the main tab (Today,
// Sessions today, To long break, frozen during a break), and Today and
// Sessions today hide while sessions can't be read; its Chime toggle and
// preset switcher change the same setting and preset as the main tab; a switch
// from it does everything a chip switch does, closes the main tab's edit
// popover or preset editor without applying, leaves focus on the switcher
// (even when the break on offer turns from short to long) and isn't announced
// twice; while presets can't change the switcher is greyed out, stays
// focusable, never opens or changes, and Space on it starts or pauses (nothing
// with shortcuts off); a Chime change that can't be saved flips back with its
// message, read out again when a retry fails the same way.

describe('Show more and Show less (D-118)', () => {
  it('Show more while the section is closed, Show less while it is open, the chevron pointing the way it will go', () => {
    expect(expandButton(false)).toEqual({ label: 'Show more', icon: 'chevron_down' })
    expect(expandButton(true)).toEqual({ label: 'Show less', icon: 'chevron_up' })
  })
})

describe('how big the window is made (D-121, refined in the PR #18 review)', () => {
  /** The 60 px bar and a 121.5 px section. */
  const HEIGHTS = { bar: 60, section: 121.5 }
  /** Chrome and Edge's window: 60 px inside, a 30 px frame, 320 px wide. */
  const HOME = { outerWidth: 320, outerHeight: 90, innerHeight: 60 }

  it('Show more grows the home size by what the bar and the section need beyond its inner height, rounded up so the section fits', () => {
    expect(showMoreGrowth(HOME, HEIGHTS)).toBe(122)
    expect(showMoreTarget(HOME, HEIGHTS)).toEqual({ width: 320, height: 212 })
    // A window a little taller than the bar: only what is missing.
    expect(showMoreTarget({ ...HOME, outerHeight: 130, innerHeight: 100 }, HEIGHTS)).toEqual({ width: 320, height: 212 })
  })

  it('Show more grows it by nothing when it is already big enough: dragged bigger, or Firefox’s taller window', () => {
    for (const innerHeight of [181.5, 182, 300, 446]) {
      const home = { ...HOME, outerHeight: innerHeight + 30, innerHeight }
      expect(showMoreGrowth(home, HEIGHTS)).toBe(0)
      expect(showMoreTarget(home, HEIGHTS)).toBeNull()
    }
  })

  it('the home size: read from the window at the first Show more, kept while the window isn’t dragged, read again after a drag', () => {
    const now = { outerWidth: 322, outerHeight: 92, innerHeight: 62 }
    expect(homeAtShowMore(null, false, now)).toBe(now)
    // Not dragged: the remembered home, not the window's size a pixel or two off.
    expect(homeAtShowMore(HOME, false, now)).toBe(HOME)
    // Dragged while the section was closed: the dragged size is the new home.
    const dragged = { outerWidth: 400, outerHeight: 150, innerHeight: 120 }
    expect(homeAtShowMore(HOME, true, dragged)).toBe(dragged)
  })

  it('Show less, not dragged: back to the home size exactly, whatever the window’s size now; nothing if Show more added nothing', () => {
    const now = { outerWidth: 322, outerHeight: 214, innerHeight: 184 }
    expect(showLessPlan(HOME, false, now, 122)).toEqual({ target: { width: 320, height: 90 }, home: HOME })
    // The browser capped it, and gave only 90: still back to the home size.
    expect(showLessPlan(HOME, false, { ...now, outerHeight: 180, innerHeight: 150 }, 90)).toEqual({ target: { width: 320, height: 90 }, home: HOME })
    // Show more added nothing (big enough, or the browser refused): no resize.
    expect(showLessPlan(HOME, false, now, 0)).toEqual({ target: null, home: HOME })
  })

  it('Show less after a drag while the section was open gives back what Show more added from the dragged size, which becomes the new home', () => {
    // Opened to 320 × 212, then dragged to 400 × 300.
    const now = { outerWidth: 400, outerHeight: 300, innerHeight: 270 }
    const newHome = { outerWidth: 400, outerHeight: 178, innerHeight: 148 }
    expect(showLessPlan(HOME, true, now, 122)).toEqual({ target: { width: 400, height: 178 }, home: newHome })
    // A browser that gave only 90 of the 122 asked for: 90 back.
    expect(showLessPlan(HOME, true, now, 90).target).toEqual({ width: 400, height: 210 })
    // Show more added nothing: the dragged size stays, and is the new home.
    expect(showLessPlan(HOME, true, now, 0)).toEqual({ target: null, home: now })
  })

  it('what Show more added is measured: what the window grew, no more than asked for, nothing if refused', () => {
    expect(addedByShowMore(122, 60, 182)).toBe(122)
    // A browser that caps the window: what it gave.
    expect(addedByShowMore(122, 60, 150)).toBe(90)
    // Refused, or not applied yet.
    expect(addedByShowMore(122, 60, 60)).toBe(0)
    // Chrome's 2 px of landing error, or a drag before the measurement: not Show more’s to give back.
    expect(addedByShowMore(122, 60, 184)).toBe(122)
    expect(addedByShowMore(122, 60, 300)).toBe(122)
    // Shrunk meanwhile: nothing.
    expect(addedByShowMore(122, 60, 40)).toBe(0)
    expect(addedByShowMore(0, 446, 446)).toBe(0)
  })

  it('the width is never changed by Logbook: always the home’s, or the dragged one', () => {
    for (const outerWidth of [200, 320, 333, 640]) {
      for (const innerHeight of [0, 60, 100, 181.5, 446]) {
        const home = { outerWidth, outerHeight: innerHeight + 30, innerHeight }
        expect(showMoreTarget(home, HEIGHTS)?.width ?? outerWidth).toBe(outerWidth)
        for (const added of [0, 50, 122]) {
          const now = { outerWidth: outerWidth + 2, outerHeight: home.outerHeight + added + 2, innerHeight: innerHeight + added + 2 }
          expect(showLessPlan(home, false, now, added).target?.width ?? outerWidth).toBe(outerWidth)
          const dragged = { outerWidth: outerWidth + 80, outerHeight: now.outerHeight + 50, innerHeight: now.innerHeight + 50 }
          expect(showLessPlan(home, true, dragged, added).target?.width ?? dragged.outerWidth).toBe(dragged.outerWidth)
        }
      }
    }
  })

  /**
   * A stand-in window like Chrome 159 on Windows at pixel ratio 1.2: each
   * resizeTo lands 2 px larger than asked, in both directions.
   */
  function chromeLikeWindow(start: { outerWidth: number; outerHeight: number; innerHeight: number }) {
    const frame = start.outerHeight - start.innerHeight
    let size = start
    return {
      size: () => size,
      resizeTo: (width: number, height: number) => {
        size = { outerWidth: width + 2, outerHeight: height + 2, innerHeight: height + 2 - frame }
      },
    }
  }

  it('ten rounds of Show more and Show less against a window that lands each resize 2 px off: the same two sizes asked every round, and the window stays within 2 px of home', () => {
    const window = chromeLikeWindow(HOME)
    let home: typeof HOME | null = null
    const asked: { width: number; height: number }[] = []
    for (let round = 0; round < 10; round++) {
      const before = window.size()
      home = homeAtShowMore(home, false, before)
      const grow = showMoreGrowth(home, HEIGHTS)
      const more = showMoreTarget(home, HEIGHTS)
      expect(more).not.toBeNull()
      if (more === null) {
        return
      }
      window.resizeTo(more.width, more.height)
      asked.push(more)
      const plan = showLessPlan(home, false, window.size(), addedByShowMore(grow, before.innerHeight, window.size().innerHeight))
      home = plan.home
      expect(plan.target).not.toBeNull()
      if (plan.target === null) {
        return
      }
      window.resizeTo(plan.target.width, plan.target.height)
      asked.push(plan.target)
      expect(Math.abs(window.size().outerWidth - HOME.outerWidth)).toBeLessThanOrEqual(2)
      expect(Math.abs(window.size().outerHeight - HOME.outerHeight)).toBeLessThanOrEqual(2)
    }
    expect(new Set(asked.map(({ width, height }) => `${width} × ${height}`))).toEqual(new Set(['320 × 212', '320 × 90']))
    expect(asked).toHaveLength(20)
  })
})

describe('the preset switcher (D-121)', () => {
  it('lists the presets as the chips label them, in the chips’ order, the selected one as its value, named "Preset"', () => {
    const t = timer(POMODORO_AND_DEEP_WORK)
    expect(presetSwitcherView(t.store.getSnapshot().state)).toEqual({
      label: 'Preset',
      options: [
        { id: POMODORO_PRESET.id, label: 'Pomodoro · 25 / 5' },
        { id: DEEP_WORK.id, label: 'Deep work · 50 / 10' },
      ],
      selected: POMODORO_PRESET.id,
      greyed: null,
    })
  })

  it('follows preset changes from anywhere: a switch, an edit, a delete', () => {
    const t = timer(POMODORO_AND_DEEP_WORK)
    t.store.switchPreset(DEEP_WORK.id)
    expect(presetSwitcherView(t.store.getSnapshot().state).selected).toBe(DEEP_WORK.id)
    t.store.editPreset(DEEP_WORK.id, { name: 'Writing', focusMinutes: 45, shortBreakMinutes: 15, longBreakMinutes: 30, longBreakAfter: 3 })
    expect(presetSwitcherView(t.store.getSnapshot().state).options.map((option) => option.label)).toEqual(['Pomodoro · 25 / 5', 'Writing · 45 / 15'])
    t.store.deletePreset(DEEP_WORK.id)
    expect(presetSwitcherView(t.store.getSnapshot().state)).toMatchObject({ options: [{ label: 'Pomodoro · 25 / 5' }], selected: POMODORO_PRESET.id })
  })

  it('is greyed out with the reason during a session or a break, and while a break is on offer (W2; D-90, D-150)', () => {
    const t = timer(POMODORO_AND_DEEP_WORK)
    t.store.act('start')
    expect(presetSwitcherView(t.store.getSnapshot().state).greyed).toBe('Stop or finish the session to change presets.')
    t.store.act('pause')
    expect(presetSwitcherView(t.store.getSnapshot().state).greyed).toBe('Stop or finish the session to change presets.')
    t.pass(1)
    t.store.act('resume')
    t.pass(25 * MINUTE)
    expect(t.view()).toMatchObject({ mode: 'short_break', status: 'idle' })
    expect(presetSwitcherView(t.store.getSnapshot().state).greyed).toBe('Skip or finish the break to change presets.')
    expect(presetSwitcherChange(t.store.getSnapshot().state, DEEP_WORK.id)).toBeNull()
    t.store.act('start')
    expect(presetSwitcherView(t.store.getSnapshot().state).greyed).toBe('Skip or finish the break to change presets.')
    t.store.act('skip')
    expect(presetSwitcherView(t.store.getSnapshot().state).greyed).toBeNull()
  })

  it('a choice switches as a chip press would; the preset already selected, an unknown one, or any while greyed, switch nothing', () => {
    const t = timer(POMODORO_AND_DEEP_WORK)
    const state = () => t.store.getSnapshot().state
    expect(presetSwitcherChange(state(), DEEP_WORK.id)).toBe(DEEP_WORK.id)
    // The same preset as presetStep's chip press switches to.
    expect(presetStep(null, { type: 'chip', presetId: DEEP_WORK.id }, state()).command).toMatchObject({ type: 'switch', presetId: DEEP_WORK.id })
    expect(presetSwitcherChange(state(), POMODORO_PRESET.id)).toBeNull()
    expect(presetSwitcherChange(state(), 'no-such-preset')).toBeNull()
    t.store.act('start')
    expect(presetSwitcherChange(state(), DEEP_WORK.id)).toBeNull()
  })

  it('a switch from the pop-out does what a chip switch does, through the same store call, and announces nothing', () => {
    const t = timer(POMODORO_AND_DEEP_WORK)
    t.store.act('start')
    t.pass(10 * MINUTE)
    t.store.act('stop') // A discarded session leaves a fresh focus timer, and an announcement.
    const before = t.store.getSnapshot()
    expect(runPresetSwitch(t.store, presetSwitcherChange(before.state, DEEP_WORK.id))).toBe(true)
    const after = t.store.getSnapshot()
    expect(after.state.presetId).toBe(DEEP_WORK.id)
    expect(after.view).toMatchObject({ mode: 'focus', status: 'idle', plannedMinutes: 50, longBreakAfter: 2 })
    // The select reads out its own new value: no "Deep work selected" (D-121), nothing else said.
    expect(after.announcementCount).toBe(before.announcementCount)
    expect(after.announcement).toBe(before.announcement)
  })

  it('the timer logic refuses a switch while greyed even if the switcher sends one, and says nothing new is selected', () => {
    const t = timer(POMODORO_AND_DEEP_WORK)
    t.store.act('start')
    expect(runPresetSwitch(t.store, DEEP_WORK.id)).toBe(false)
    expect(t.store.getSnapshot().state.presetId).toBe(POMODORO_PRESET.id)
    expect(runPresetSwitch(t.store, null)).toBe(false)
  })

  it('closes the main tab’s time edit popover without applying: OK then applies no one-off length to the new preset', () => {
    const t = timer(POMODORO_AND_DEEP_WORK)
    let screen = screenStep(SCREEN_AT_REST, { type: 'open_edit' }, t.view()).screen
    screen = screenStep(screen, { type: 'edit_text', text: '40' }, t.view()).screen
    runPresetSwitch(t.store, presetSwitcherChange(t.store.getSnapshot().state, DEEP_WORK.id))
    const open = mainTabAfterPopOutSwitch({ screen, editor: null })
    expect(open.screen.edit).toBeNull()

    const ok = screenStep(open.screen, { type: 'edit_ok' }, t.view())
    runScreenCommand(t.store, ok.command)
    expect(ok.command).toBeNull()
    expect(t.view().plannedMinutes).toBe(50)
  })

  it('closes the main tab’s preset editor without applying, and leaves a main tab with nothing open as it is', () => {
    const t = timer(POMODORO_AND_DEEP_WORK)
    const editor = presetStep(null, { type: 'open_edit' }, t.store.getSnapshot().state).editor
    expect(editor).not.toBeNull()
    runPresetSwitch(t.store, DEEP_WORK.id)
    expect(mainTabAfterPopOutSwitch({ screen: SCREEN_AT_REST, editor })).toEqual({ screen: SCREEN_AT_REST, editor: null })
    expect(t.store.getSnapshot().state.presets).toEqual(POMODORO_AND_DEEP_WORK)

    const nothing = { screen: SCREEN_AT_REST, editor: null }
    expect(mainTabAfterPopOutSwitch(nothing)).toBe(nothing)
  })
})

describe('focus after a switch from the switcher (D-121)', () => {
  it('stays on the switcher: the switch changes no mode', () => {
    const t = timer(POMODORO_AND_DEEP_WORK)
    const before = t.view()
    runPresetSwitch(t.store, DEEP_WORK.id)
    expect(popOutFocusOnTimerChange(SCREEN_AT_REST, before, t.view(), 'switcher')).toBeNull()
  })

  it('stays on the switcher whatever the change was, while a new mode from anywhere else moves it to Start/Pause (D-120)', () => {
    // No switch changes the mode any more: with a break on offer it is greyed (D-150). The rule doesn't rely on that.
    const t = timer(POMODORO_AND_DEEP_WORK)
    t.completeFocus()
    const shortBreak = t.view()
    expect(shortBreak.mode).toBe('short_break')
    t.store.act('skip')
    runPresetSwitch(t.store, DEEP_WORK.id)
    t.store.act('start')
    t.pass(50 * MINUTE)
    const longBreak = t.view()
    expect(longBreak.mode).toBe('long_break')
    expect(popOutFocusOnTimerChange(SCREEN_AT_REST, shortBreak, longBreak, 'switcher')).toBeNull()
    expect(popOutFocusOnTimerChange(SCREEN_AT_REST, longBreak, shortBreak, 'switcher')).toBeNull()
    expect(popOutFocusOnTimerChange(SCREEN_AT_REST, shortBreak, longBreak, 'elsewhere')).toBe('primary')
  })
})

describe('the greyed switcher’s keys (D-99, D-115, D-121)', () => {
  const press = (key: string, more: Partial<KeyPress> = {}): KeyPress => ({ key, ctrlKey: false, metaKey: false, altKey: false, repeat: false, ...more })

  it.each(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown', 'Enter', ' ', 'F4'])('stops %j, which would open or change it', (key) => {
    expect(greyedSwitcherStops(press(key))).toBe(true)
  })

  it('stops Alt+Down and Alt+Up, which open it', () => {
    expect(greyedSwitcherStops(press('ArrowDown', { altKey: true }))).toBe(true)
    expect(greyedSwitcherStops(press('ArrowUp', { altKey: true }))).toBe(true)
  })

  it.each(['d', 'D', 'p', '2', '9', 'é'])('stops %j, which would jump to the preset it starts', (key) => {
    expect(greyedSwitcherStops(press(key))).toBe(true)
  })

  it('lets Tab and Shift+Tab move on, and leaves Esc and the browser’s Ctrl or Cmd shortcuts alone', () => {
    expect(greyedSwitcherStops(press('Tab'))).toBe(false)
    // Shift+Tab is the Tab key with Shift held.
    const shiftTab = Object.assign(press('Tab'), { shiftKey: true })
    expect(greyedSwitcherStops(shiftTab)).toBe(false)
    expect(greyedSwitcherStops(press('Escape'))).toBe(false)
    expect(greyedSwitcherStops(press('Shift'))).toBe(false)
    expect(greyedSwitcherStops(press('r', { ctrlKey: true }))).toBe(false)
    expect(greyedSwitcherStops(press('w', { metaKey: true }))).toBe(false)
  })

  it('Space on it starts or pauses once, as on a greyed chip; with shortcuts off it does nothing, and still doesn’t open it', () => {
    const target = keyTargetOf({ tagName: 'SELECT', ariaDisabled: 'true' })
    const context = { target, promptOpen: false, shortcutsOn: true, view: { mode: 'focus', status: 'running' } } as const
    expect(popOutShortcutFor(press(' '), context)).toEqual({ event: { type: 'act', action: 'pause' }, preventDefault: true })
    expect(popOutShortcutFor(press(' '), { ...context, view: { mode: 'focus', status: 'paused' } })).toEqual({
      event: { type: 'act', action: 'resume' },
      preventDefault: true,
    })
    expect(popOutShortcutFor(press(' '), { ...context, shortcutsOn: false })).toEqual({ event: null, preventDefault: false })
    // Kept from the select either way, so it never opens.
    expect(greyedSwitcherStops(press(' '))).toBe(true)
    // A switcher that works keeps Space for itself: it opens the list.
    expect(popOutShortcutFor(press(' '), { ...context, target: keyTargetOf({ tagName: 'SELECT' }) })).toEqual({ event: null, preventDefault: false })
  })
})

describe('the Chime toggle (D-114, D-121)', () => {
  const settings = { chime: true, keyboardShortcuts: true }
  const READY: SettingsLog = { status: 'ready', settings, lastReadSettings: settings, settingsPending: false }

  it('named "Chime", pressed while the chime is on, with "Chime on" or "Chime off" as its tooltip', () => {
    expect(chimeToggleView(SETTINGS_PAGE_AT_REST, READY)).toEqual({ name: 'Chime', pressed: true, greyed: false, tooltip: 'Chime on', problem: null, describedBy: null })
    const off = { ...READY, settings: { ...settings, chime: false } }
    expect(chimeToggleView(SETTINGS_PAGE_AT_REST, off)).toMatchObject({ pressed: false, tooltip: 'Chime off' })
  })

  it('flips at once and saves the new value; presses are ignored while its save runs', () => {
    const pressed = chimeToggleStep(SETTINGS_PAGE_AT_REST, { type: 'toggle' }, READY)
    expect(pressed.command).toEqual({ type: 'save', name: 'chime', value: false })
    expect(chimeToggleView(pressed.page, READY)).toMatchObject({ pressed: false, tooltip: 'Chime off' })
    const again = chimeToggleStep(pressed.page, { type: 'toggle' }, READY)
    expect(again).toEqual({ page: pressed.page, command: null })
    const saved = chimeToggleStep(pressed.page, { type: 'saved', result: { type: 'applied' } }, READY)
    // Saved: the session log reads the settings again, and the toggle shows them from there.
    expect(chimeToggleView(saved.page, { ...READY, settings: { ...settings, chime: false } })).toMatchObject({ pressed: false, problem: null })
  })

  it('a failed save flips it back, shows the message in the numbers’ place as its description, and says it again when a retry fails the same way', () => {
    let page: SettingsPage = chimeToggleStep(SETTINGS_PAGE_AT_REST, { type: 'toggle' }, READY).page
    page = chimeToggleStep(page, { type: 'saved', result: { type: 'failed' } }, READY).page
    expect(chimeToggleView(page, READY)).toEqual({
      name: 'Chime',
      pressed: true,
      greyed: false,
      tooltip: 'Chime on',
      problem: SETTINGS_WORDS.saveFailed,
      describedBy: 'popout-chime-message',
    })
    expect(page.spoken).toEqual({ text: SETTINGS_WORDS.saveFailed, count: 1 })

    // The next press takes the message away; a second failure brings it back, said again.
    page = chimeToggleStep(page, { type: 'toggle' }, READY).page
    expect(chimeToggleView(page, READY).problem).toBeNull()
    page = chimeToggleStep(page, { type: 'saved', result: { type: 'failed' } }, READY).page
    expect(chimeToggleView(page, READY).problem).toBe(SETTINGS_WORDS.saveFailed)
    expect(page.spoken).toEqual({ text: SETTINGS_WORDS.saveFailed, count: 2 })
  })

  it('while settings can’t be read: greyed out with the reason as its tooltip and description, and a press does nothing', () => {
    const unreadable = { ...READY, settings: null }
    expect(chimeToggleView(SETTINGS_PAGE_AT_REST, unreadable)).toEqual({
      name: 'Chime',
      pressed: true,
      greyed: true,
      tooltip: "Settings can't be changed in this tab right now.",
      problem: null,
      describedBy: 'popout-chime-reason',
    })
    expect(chimeToggleStep(SETTINGS_PAGE_AT_REST, { type: 'toggle' }, unreadable)).toEqual({ page: SETTINGS_PAGE_AT_REST, command: null })
    // The last values read stay in effect.
    expect(chimeToggleView(SETTINGS_PAGE_AT_REST, { ...unreadable, lastReadSettings: { ...settings, chime: false } }).pressed).toBe(false)
  })
})

describe('the pop-out’s status region (D-109, D-121)', () => {
  it('reads out the timer’s announcements and the Chime toggle’s message, whichever is newer, and a repeated message again', () => {
    let spoken = popOutSpoken(null, { text: 'Focus started.', count: 3 }, { text: '', count: 0 })
    expect(spoken).toMatchObject({ text: 'Focus started.', count: 3 })
    expect(popOutSpoken(spoken, { text: 'Focus started.', count: 3 }, { text: '', count: 0 })).toBe(spoken)

    spoken = popOutSpoken(spoken, { text: 'Focus started.', count: 3 }, { text: SETTINGS_WORDS.saveFailed, count: 1 })
    expect(spoken).toMatchObject({ text: SETTINGS_WORDS.saveFailed, count: 4 })
    // The same words again, with a higher count: read out again (useStatusRegion).
    spoken = popOutSpoken(spoken, { text: 'Focus started.', count: 3 }, { text: SETTINGS_WORDS.saveFailed, count: 2 })
    expect(spoken).toMatchObject({ text: SETTINGS_WORDS.saveFailed, count: 5 })

    spoken = popOutSpoken(spoken, { text: 'Focus paused.', count: 4 }, { text: SETTINGS_WORDS.saveFailed, count: 2 })
    expect(spoken).toMatchObject({ text: 'Focus paused.', count: 6 })
  })
})

describe('the numbers (D-82, D-121, D-133, D-137)', () => {
  const today = { todaySeconds: 75 * 60, todaySessions: 3, weekSeconds: 10 * 3600 + 30 * 60, streak: { days: 12, state: 'going' } } as const

  it('five, in order: Today, This week, Streak, Sessions today, To long break as the dots; each read out with its label', () => {
    const t = timer()
    t.completeFocus()
    t.store.act('skip')
    t.completeFocus()
    t.store.act('skip')
    expect(popOutNumbers({ ...today, view: t.view() })).toEqual([
      { key: 'today', label: 'Today', value: '1h 15m', accent: true, spoken: 'Today, 1 hour 15 minutes' },
      { key: 'week', label: 'This week', value: '10h 30m', accent: true, spoken: 'This week, 10 hours 30 minutes' },
      { key: 'streak', label: 'Streak', value: '12 days', accent: true, spoken: 'Streak, 12 days' },
      { key: 'sessions', label: 'Sessions today', value: '3', accent: true, spoken: 'Sessions today, 3' },
      { key: 'long_break', label: 'To long break', value: '2 of 4', accent: false, spoken: 'To long break, 2 of 4' },
    ])
  })

  const streakOf = (streak: CurrentStreak) => popOutNumbers({ ...today, streak, view: timer().view() }).find((number) => number.key === 'streak')

  it('at risk, the streak’s label is "Streak · focus today", still in the accent, and the sentence is spoken, never the "·" (D-131)', () => {
    expect(streakOf({ days: 11, state: 'at_risk' })).toEqual({
      key: 'streak',
      label: 'Streak · focus today',
      value: '11 days',
      accent: true,
      spoken: 'Streak, 11 days, at risk. Focus today to keep it going.',
    })
  })

  it('a streak of 0 is "0 days" in primary text, with the plain label (D-137)', () => {
    expect(streakOf({ days: 0, state: 'none' })).toEqual({ key: 'streak', label: 'Streak', value: '0 days', accent: false, spoken: 'Streak, 0 days' })
  })

  it('This week shows and speaks hours only from 100 hours (D-127)', () => {
    const week = (weekSeconds: number) => popOutNumbers({ ...today, weekSeconds, view: timer().view() }).find((number) => number.key === 'week')
    expect(week(100 * 3600 - 1)).toMatchObject({ value: '99h 59m', spoken: 'This week, 99 hours 59 minutes' })
    expect(week(100 * 3600 + 30 * 60)).toMatchObject({ value: '100h', spoken: 'This week, 100 hours' })
  })

  it('all but To long break hide while saved sessions can’t be read, so it comes first', () => {
    const t = timer()
    const unread = { todaySeconds: null, todaySessions: null, weekSeconds: null, streak: null }
    expect(popOutNumbers({ ...unread, view: t.view() }).map((number) => number.key)).toEqual(['long_break'])
    expect(
      popOutNumbers({ todaySeconds: 0, todaySessions: 0, weekSeconds: 0, streak: { days: 0, state: 'none' }, view: t.view() }).map((number) => number.value),
    ).toEqual(['0m', '0m', '0 days', '0', '0 of 4'])
  })

  it('To long break counts up to the selected preset’s "long break after"', () => {
    const t = timer(POMODORO_AND_DEEP_WORK)
    t.store.switchPreset(DEEP_WORK.id)
    expect(popOutNumbers({ ...today, view: t.view() }).at(-1)?.value).toBe('0 of 2')
  })

  it('To long break is frozen during a break, as the dots are: all four through the long break, on offer and running', () => {
    const t = timer()
    reachLongBreak(t)
    expect(t.view().mode).toBe('long_break')
    expect(popOutNumbers({ ...today, view: t.view() }).at(-1)?.value).toBe('4 of 4')
    t.store.act('start')
    t.pass(5 * MINUTE)
    expect(popOutNumbers({ ...today, view: t.view() }).at(-1)?.value).toBe('4 of 4')
    t.store.act('skip')
    expect(popOutNumbers({ ...today, view: t.view() }).at(-1)?.value).toBe('0 of 4')
  })

  it('a break that crosses midnight keeps the dots that earned it, though the new day’s count is zero (D-67)', () => {
    const t = timer()
    // 22:30 in Toronto: two sessions, the second ending at 23:20, then a short break on offer.
    t.pass(13 * 60 * MINUTE + 30 * MINUTE)
    t.completeFocus()
    t.store.act('skip')
    t.completeFocus()
    expect(t.view()).toMatchObject({ mode: 'short_break', today: '2026-12-08' })
    expect(popOutNumbers({ ...today, view: t.view() }).at(-1)?.value).toBe('2 of 4')
    t.pass(60 * MINUTE)
    expect(t.view().today).toBe('2026-12-09')
    expect(popOutNumbers({ ...today, view: t.view() }).at(-1)?.value).toBe('2 of 4')
    // The next focus timer belongs to the new day.
    t.store.act('skip')
    expect(popOutNumbers({ ...today, view: t.view() }).at(-1)?.value).toBe('0 of 4')
  })
})
