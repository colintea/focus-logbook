import type { TimerContext } from './timer.ts'

/**
 * The real device inputs for a timer operation. The app calls this with
 * Date.now(); the timer logic never reads the clock, time zone or random IDs
 * itself, so tests pass their own instead.
 */
export function deviceContext(now: number): TimerContext {
  return {
    now,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    newSessionId: () => crypto.randomUUID(),
  }
}
