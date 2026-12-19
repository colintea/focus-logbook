import { type ReactNode, useEffect, useState, useSyncExternalStore } from 'react'
import { deviceContext } from './device.ts'
import { watchRunEnd } from './endTimer.ts'
import { createTimerStore, type TimerStore } from './timerStore.ts'
import { TimerStoreContext } from './useTimer.ts'

/**
 * Before a timer starts, tick once a minute, so today's dots empty (D-62) and
 * Today's total moves to the new day (D-82) soon after midnight. Once a timer
 * has started, the ticks each second do the same.
 */
const IDLE_TICK_MS = 60_000

/**
 * Time until just after the next whole second. The logic counts whole seconds
 * of the device clock, so that is when the remaining time changes.
 */
function msToNextSecond(now: number): number {
  return 1000 - (now % 1000) + 20
}

function readStatus(store: TimerStore): string {
  return store.getSnapshot().view.status
}

/**
 * Keeps the timer for the whole app, so it carries on while another page is
 * open, and wakes it up on time. The device inputs are read here and passed
 * into the logic: the time from Date.now(), the time zone from Intl and
 * session IDs from crypto.randomUUID (device.ts).
 */
export function TimerProvider({ children }: { children: ReactNode }) {
  const [store] = useState(() => createTimerStore(() => deviceContext(Date.now())))
  const status = useSyncExternalStore(
    store.subscribe,
    () => readStatus(store),
    () => readStatus(store),
  )

  // About once a second while a timer has started (running, or paused, which
  // auto-ends after 60 minutes); once a minute before it starts. So the view's
  // local date (view.today) is never more than a minute behind, in any state.
  useEffect(() => {
    let timeout = 0
    function schedule(): void {
      const delay = status === 'idle' ? IDLE_TICK_MS : msToNextSecond(Date.now())
      timeout = window.setTimeout(() => {
        store.tick()
        schedule()
      }, delay)
    }
    schedule()
    return () => window.clearTimeout(timeout)
  }, [store, status])

  // One more timer, for the exact moment a running countdown reaches zero, so
  // the end is caught on time in a background tab, where the chain above is
  // slowed to once a minute (D-111). It follows the store, not this chain.
  useEffect(
    () =>
      watchRunEnd(store, {
        now: () => Date.now(),
        setTimeout: (callback, ms) => window.setTimeout(callback, ms),
        clearTimeout: (handle) => window.clearTimeout(handle),
      }),
    [store],
  )

  // Background tabs get their timers slowed down by the browser, so catch up
  // as soon as the tab is visible again.
  useEffect(() => {
    function handleVisibilityChange(): void {
      if (document.visibilityState === 'visible') {
        store.tick()
      }
    }
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange)
  }, [store])

  return <TimerStoreContext value={store}>{children}</TimerStoreContext>
}
