import type { TimerContext } from './timer.ts'

/** The time zone the device is in now. */
export function deviceTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone
}

/**
 * The real device inputs for a timer operation. The app calls this with
 * Date.now(); the timer logic never reads the clock, time zone or random IDs
 * itself, so tests pass their own instead.
 */
export function deviceContext(now: number): TimerContext {
  return {
    now,
    timeZone: deviceTimeZone(),
    newId: () => crypto.randomUUID(),
  }
}
