/**
 * The timer that catches a countdown's end on time (D-111). Browsers slow
 * down timers in background tabs: Chrome runs a repeating chain of timers,
 * like the once-a-second update in TimerProvider, only once a minute after a
 * tab has been hidden for a while, but still checks a single timer about once
 * a second. So, while a countdown runs, one separate timer is set for the
 * moment it reaches zero, and when it fires the store catches up (tick),
 * which ends the run and lets the alert play.
 *
 * It follows the timer store: the moment comes from the store's state
 * (runEndsAt), so the timer is set when a countdown starts running (Start,
 * Resume, or a running timer restored at load or by Use here) and cleared
 * when it stops (Pause, Stop, Skip break, a hand-over, or the run ending).
 * A tick never changes that moment, so the repeating update never sets it.
 * Saved session times don't depend on it: they come from timestamps (D-64).
 */

import { endTimerDelay, runEndsAt } from './alerts.ts'
import type { TimerStore } from './timerStore.ts'

/** The browser's clock and timers (window's in the app), passed in so tests can drive them. */
export interface TimerClock {
  readonly now: () => number
  readonly setTimeout: (callback: () => void, ms: number) => number
  readonly clearTimeout: (handle: number) => void
}

/**
 * Starts following the store. Returns the function that stops it and clears
 * any end timer that is set.
 */
export function watchRunEnd(store: Pick<TimerStore, 'getSnapshot' | 'subscribe' | 'tick'>, clock: TimerClock): () => void {
  /** The end moment the timer is set for, or null when none is set. */
  let setFor: number | null = null
  let handle: number | null = null

  function clear(): void {
    if (handle !== null) {
      clock.clearTimeout(handle)
      handle = null
    }
    setFor = null
  }

  /** Sets, moves or clears the end timer to match the store, when its end moment changed. */
  function follow(): void {
    const { state, loaded } = store.getSnapshot()
    const endsAt = loaded ? runEndsAt(state) : null
    if (endsAt === setFor) {
      return
    }
    clear()
    const delay = endTimerDelay(state, clock.now())
    if (endsAt === null || delay === null) {
      return
    }
    setFor = endsAt
    handle = clock.setTimeout(() => {
      handle = null
      setFor = null
      store.tick()
      // Normally the run has ended now. If the clock was a little behind the timer, set it again for what is left.
      follow()
    }, delay)
  }

  const unsubscribe = store.subscribe(follow)
  follow()
  return () => {
    unsubscribe()
    clear()
  }
}
