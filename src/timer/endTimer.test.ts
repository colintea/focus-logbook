import { describe, expect, it } from 'vitest'
import { ONLY_POMODORO } from '../testing/presets.ts'
import { END_TIMER_MARGIN_MS } from './alerts.ts'
import { type TimerClock, watchRunEnd } from './endTimer.ts'
import { createTimerStore, type TimerStore } from './timerStore.ts'
import { checkSavedTimer, toSavedTimer } from './savedTimer.ts'

// Spec 6.2 and 14, "Alerts" (D-111): the end timer is set at Start, Resume
// and a restored running timer, and cleared at Pause, Stop, Skip break and a
// hand-over; when it fires, the run ends on time even if nothing else ticks.

const SECOND = 1000
const MINUTE = 60 * SECOND
const T0 = Date.parse('2026-12-18T14:00:00Z')

/** A clock and timers the test moves by hand, keeping every timer set. */
class FakeClock implements TimerClock {
  time = T0
  private nextHandle = 1
  readonly pending = new Map<number, { at: number; callback: () => void }>()
  /** Every delay asked for, in order. */
  readonly delays: number[] = []

  readonly now = (): number => this.time

  readonly setTimeout = (callback: () => void, ms: number): number => {
    const handle = this.nextHandle++
    this.pending.set(handle, { at: this.time + ms, callback })
    this.delays.push(ms)
    return handle
  }

  readonly clearTimeout = (handle: number): void => {
    this.pending.delete(handle)
  }

  /** Moves the clock on, firing each timer that comes due, in order. */
  advance(ms: number): void {
    const until = this.time + ms
    for (;;) {
      const due = [...this.pending.entries()].filter(([, timer]) => timer.at <= until).sort((a, b) => a[1].at - b[1].at)[0]
      if (due === undefined) {
        break
      }
      this.pending.delete(due[0])
      this.time = due[1].at
      due[1].callback()
    }
    this.time = until
  }
}

/** A loaded timer store on the fake clock, followed by the end timer. */
function setUp(): { clock: FakeClock; store: TimerStore; stop: () => void } {
  const clock = new FakeClock()
  const store = createTimerStore(() => ({ now: clock.time, timeZone: 'America/Toronto', newId: () => crypto.randomUUID() }))
  store.load(null, ONLY_POMODORO)
  const stop = watchRunEnd(store, clock)
  return { clock, store, stop }
}

describe('the end timer (D-111)', () => {
  it('is set at Start for the end moment, and ends the run at zero with no other tick', () => {
    const { clock, store } = setUp()
    expect(clock.pending.size).toBe(0)

    store.act('start')
    expect(clock.delays).toEqual([25 * MINUTE + END_TIMER_MARGIN_MS])

    clock.advance(25 * MINUTE)
    expect(store.getSnapshot().view.mode).toBe('focus')
    clock.advance(END_TIMER_MARGIN_MS)
    // Ended by the end timer alone, noticed 20 ms after it really ended.
    expect(store.getSnapshot().view).toMatchObject({ mode: 'short_break', status: 'idle' })
    expect(store.getSnapshot().lastEnd).toMatchObject({ endedAt: T0 + 25 * MINUTE, noticedAt: T0 + 25 * MINUTE + END_TIMER_MARGIN_MS, replayed: false })
    expect(clock.pending.size).toBe(0)
  })

  it('is cleared at Pause and set again at Resume for what is left', () => {
    const { clock, store } = setUp()
    store.act('start')
    clock.advance(10 * MINUTE)
    store.act('pause')
    expect(clock.pending.size).toBe(0)

    clock.advance(7 * MINUTE)
    store.act('resume')
    expect(clock.delays).toEqual([25 * MINUTE + END_TIMER_MARGIN_MS, 15 * MINUTE + END_TIMER_MARGIN_MS])
    expect(clock.pending.size).toBe(1)
    clock.advance(15 * MINUTE + END_TIMER_MARGIN_MS)
    expect(store.getSnapshot().lastEnd?.endedAt).toBe(T0 + 32 * MINUTE)
  })

  it('is cleared at Stop and at Skip break, and set at a break’s Start', () => {
    const { clock, store } = setUp()
    store.act('start')
    clock.advance(20 * MINUTE)
    store.act('stop')
    expect(clock.pending.size).toBe(0)

    store.act('start')
    expect(clock.delays.at(-1)).toBe(5 * MINUTE + END_TIMER_MARGIN_MS)
    clock.advance(MINUTE)
    store.act('skip')
    expect(clock.pending.size).toBe(0)
  })

  it('is cleared when the timer is handed over (unload) and set for a running timer put in place at load or by Use here', () => {
    const { clock, store } = setUp()
    store.act('start')
    clock.advance(5 * MINUTE)
    const handedOver = store.unload()
    expect(clock.pending.size).toBe(0)

    // The same timer comes back, as at a reload or Use here, 10 minutes after it started.
    clock.advance(5 * MINUTE)
    const checked = checkSavedTimer(toSavedTimer(handedOver, clock.time), clock.time)
    if (!checked.ok) {
      throw new Error('The saved timer should pass its checks.')
    }
    store.load(checked.value, ONLY_POMODORO)
    expect(clock.pending.size).toBe(1)
    expect(clock.delays.at(-1)).toBe(15 * MINUTE + END_TIMER_MARGIN_MS)
  })

  it('is set once per run: the ticks of the once-a-second update never set it', () => {
    const { clock, store } = setUp()
    store.act('start')
    for (let second = 0; second < 120; second++) {
      clock.advance(SECOND)
      store.tick()
    }
    expect(clock.delays).toHaveLength(1)
  })

  it('if it fires a little before the end (a clock behind the timer), it is set again for what is left', () => {
    const { clock, store } = setUp()
    store.act('start')
    // The timer fires on time, but the wall clock reads 500 ms earlier.
    const [handle] = [...clock.pending.keys()]
    const timer = clock.pending.get(handle)
    if (timer === undefined) {
      throw new Error('Expected an end timer.')
    }
    clock.pending.delete(handle)
    clock.time = T0 + 25 * MINUTE - 500
    timer.callback()
    expect(store.getSnapshot().view.mode).toBe('focus')
    expect(clock.delays.at(-1)).toBe(500 + END_TIMER_MARGIN_MS)
    clock.advance(500 + END_TIMER_MARGIN_MS)
    expect(store.getSnapshot().view.mode).toBe('short_break')
  })

  it('stopping it clears a timer that is set', () => {
    const { clock, store, stop } = setUp()
    store.act('start')
    stop()
    expect(clock.pending.size).toBe(0)
  })
})
