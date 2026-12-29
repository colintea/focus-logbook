import { globSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { TimerPagePhase } from '../storage/sessionLog.ts'
import { ONLY_POMODORO } from '../testing/presets.ts'
import { createTimerStore } from '../timer/timerStore.ts'
import { type Stopwatch, stopwatchOf } from './stopwatch.ts'

// Slice R13 (D-193): the stopwatch beside Focus, on a real timer. The numbers
// in the names (S1 to S9) are the rules in the slice's brief. How it looks and
// how it fades is checked in a browser.

const MINUTE = 60_000

const FULL = 'M9 6.65a3.75 3.75 0 1 1 0 7.5a3.75 3.75 0 1 1 0-7.5z'
/** The hand straight down: the left half is left. */
const HALF = 'M9 10.4L9.00 14.15A3.75 3.75 0 0 1 9 6.65z'

const GOLD_AND_FULL: Stopwatch = { isBreak: false, face: FULL }
const GREEN_AND_FULL: Stopwatch = { isBreak: true, face: FULL }

/** Pomodoro on a clock the test moves: 25 minutes, breaks of 5 and, after 4 sessions, 15. */
function timer() {
  const clock = { now: Date.parse('2026-12-08T14:00:00Z') }
  let ids = 0
  const store = createTimerStore(() => ({ now: clock.now, timeZone: 'America/Toronto', newId: () => `session-${(ids += 1)}` }))
  store.load(null, ONLY_POMODORO)
  const pass = (ms: number): void => {
    clock.now += ms
    store.tick()
  }
  const run = (minutes: number): void => {
    store.act('start')
    pass(minutes * MINUTE)
  }
  return { store, pass, run, shows: (phase: TimerPagePhase = 'ready') => stopwatchOf(phase, store.getSnapshot().view) }
}

/** The face for a share that is done, from 0 to 1. */
const faceAt = (progress: number): string | null => stopwatchOf('ready', { mode: 'focus', progress }).face

describe('the face (S1, S3; handoff 3.5)', () => {
  it('is full before a session, and shows 16:24 of 25:00 as the handoff draws it', () => {
    const { store, pass, shows } = timer()
    expect(shows()).toEqual(GOLD_AND_FULL)
    store.act('start')
    pass(8 * MINUTE + 36_000)
    expect(store.getSnapshot().view.remainingSeconds).toBe(16 * 60 + 24)
    expect(shows()).toEqual({ isBreak: false, face: 'M9 10.4L12.11 12.49A3.75 3.75 0 1 1 9 6.65z' })
  })

  it('what is left goes from the hand clockwise to the top: over a half it is the larger part of the circle, from a half down the smaller', () => {
    expect(faceAt(0.25)).toBe('M9 10.4L12.75 10.40A3.75 3.75 0 1 1 9 6.65z')
    expect(faceAt(0.499)).toBe('M9 10.4L9.02 14.15A3.75 3.75 0 1 1 9 6.65z')
    expect(faceAt(0.5)).toBe(HALF)
    expect(faceAt(0.501)).toBe('M9 10.4L8.98 14.15A3.75 3.75 0 0 1 9 6.65z')
    expect(faceAt(0.75)).toBe('M9 10.4L5.25 10.40A3.75 3.75 0 0 1 9 6.65z')
  })

  it('is the whole circle over 0.999, and nothing under 0.004', () => {
    expect(faceAt(0.0009)).toBe(FULL)
    expect(faceAt(0.0011)).not.toBe(FULL)
    expect(faceAt(0.995)).not.toBeNull()
    expect(faceAt(0.997)).toBeNull()
    expect(faceAt(1)).toBeNull()
  })
})

describe('the session it follows (S3)', () => {
  it('has half of it left at half the time: 25 minutes, a one-off 40, and both breaks', () => {
    const focus = timer()
    focus.run(12.5)
    expect(focus.shows()).toEqual({ isBreak: false, face: HALF })

    const once = timer()
    once.store.editLength(40, true)
    expect(once.shows()).toEqual(GOLD_AND_FULL)
    once.run(20)
    expect(once.shows()).toEqual({ isBreak: false, face: HALF })

    const short = timer()
    short.run(25)
    short.run(2.5)
    expect(short.store.getSnapshot().view.mode).toBe('short_break')
    expect(short.shows()).toEqual({ isBreak: true, face: HALF })

    const long = timer()
    for (const pause of [5, 5, 5]) {
      long.run(25)
      long.run(pause)
    }
    long.run(25)
    long.run(7.5)
    expect(long.store.getSnapshot().view.mode).toBe('long_break')
    expect(long.shows()).toEqual({ isBreak: true, face: HALF })
  })

  it('steps with the clock, and waits while paused', () => {
    const { store, pass, run, shows } = timer()
    run(5)
    const before = shows()
    pass(30_000)
    const later = shows()
    expect(later).not.toEqual(before)
    store.act('pause')
    pass(20 * MINUTE)
    expect(shows()).toEqual(later)
    store.act('resume')
    pass(30_000)
    expect(shows()).not.toEqual(later)
  })
})

describe('gold, and green on a break (S4, S5)', () => {
  it('is green and full from the moment a break is on offer, and gold and full again once it is over', () => {
    const { run, shows } = timer()
    run(25)
    expect(shows()).toEqual(GREEN_AND_FULL)
    run(5)
    expect(shows()).toEqual(GOLD_AND_FULL)
  })

  it('is gold and full after a skipped break, on offer or under way, and after a session that was stopped', () => {
    const { store, run, shows } = timer()
    run(25)
    store.act('skip')
    expect(shows()).toEqual(GOLD_AND_FULL)
    run(25)
    run(2)
    expect(shows().isBreak).toBe(true)
    store.act('skip')
    expect(shows()).toEqual(GOLD_AND_FULL)
    run(3)
    store.act('stop')
    expect(shows()).toEqual(GOLD_AND_FULL)
  })

  it.each(['upgrading', 'out_of_date', 'elsewhere', 'loading'] as const)('is full and gold in a tab without the timer (%s), whatever its own timer holds', (phase) => {
    const { run, shows } = timer()
    run(10)
    expect(shows().face).not.toBe(FULL)
    expect(shows(phase)).toEqual(GOLD_AND_FULL)
    run(15)
    expect(shows()).toEqual(GREEN_AND_FULL)
    expect(shows(phase)).toEqual(GOLD_AND_FULL)
  })
})

describe('its color, in the stylesheets (S6, S7)', () => {
  const SRC = new URL('../', import.meta.url)
  const read = (file: string): string => readFileSync(new URL(file, SRC), 'utf8').replaceAll('\r\n', '\n').replace(/\/\*[\s\S]*?\*\//g, '')
  const flat = (css: string): string => css.trim().replace(/\s+/g, ' ')
  /** Every rule about it, in any stylesheet. */
  const rules = globSync('**/*.css', { cwd: SRC }).flatMap((name) =>
    [...read(name.replaceAll('\\', '/')).matchAll(/([^{}]*\.stopwatch-icon[^{}]*)\{([^{}]*)\}/g)].map(([, selector, body]) => [flat(selector), flat(body)]),
  )

  it('only a registered number takes time, and the color is mixed by it: so a theme that changes on the device shows at once (D-187)', () => {
    expect(rules).toEqual([
      ['.stopwatch-icon', 'color: color-mix(in srgb, var(--color-break) calc(var(--on-break) * 100%), var(--color-today)); transition: --on-break 0.45s;'],
      [".stopwatch-icon[data-break='true']", '--on-break: 1;'],
    ])
    expect(flat(read('App.css'))).toContain("@property --on-break { syntax: '<number>'; inherits: false; initial-value: 0; }")
  })

  it('with reduced motion there is no fade: nothing here holds out against the rule that stops every transition', () => {
    const [, reduced] = /@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/.exec(read('styles/global.css')) ?? []
    expect(flat(reduced ?? '')).toBe('*, *::before, *::after { animation: none !important; transition: none !important; }')
    expect(rules.map(([, body]) => body).join()).not.toContain('!important')
  })
})
