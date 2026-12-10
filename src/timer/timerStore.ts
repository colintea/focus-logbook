/**
 * Holds the app's timer while the app is open: the logic's state, what the
 * screen shows now, the latest screen-reader announcement, and the counted
 * session records. Records are never logged. The session log (src/storage)
 * follows this store and saves each new record (D-85); the timer never waits
 * for it and knows nothing about storage. Resuming a timer after a reload
 * (D-66, D-86) arrives in slice 7b.
 *
 * No timer rules live here. Each button press or tick runs one timer.ts
 * operation with the device inputs from `contextAt`, and the words come from
 * display.ts. It is plain TypeScript with a subscribe/getSnapshot pair: React
 * reads it with useSyncExternalStore, and tests drive it with their own clock.
 */

import { announcement, type TimerAction } from './display.ts'
import type { SessionRecord } from './session.ts'
import {
  advanceTimer,
  createTimerState,
  pauseTimer,
  resumeTimer,
  setPlannedMinutes,
  skipBreak,
  startTimer,
  type Step,
  stopFocus,
  type TimerContext,
  type TimerState,
  type TimerView,
  viewTimer,
} from './timer.ts'
import type { PresetLengths } from './validation.ts'

export interface TimerSnapshot {
  readonly state: TimerState
  /** What to show, as of the last button press or tick. */
  readonly view: TimerView
  /** The latest change of state, for the screen reader status region; empty until the first one. */
  readonly announcement: string
  /** Counted sessions that ended since the app opened, oldest first. Only ever added to; the session log saves each one. */
  readonly records: readonly SessionRecord[]
}

export interface TimerStore {
  readonly getSnapshot: () => TimerSnapshot
  readonly subscribe: (listener: () => void) => () => void
  /**
   * Catches up with the clock. The app calls it about once a second while a
   * timer has started, and as soon as the tab is visible again; a run that
   * ended meanwhile is reported at the moment it really ended (D-64).
   */
  readonly tick: () => void
  /** A button press. */
  readonly act: (action: TimerAction) => void
  /**
   * The inline time edit (D-35, D-73): this run's length in whole minutes,
   * before it starts. The preset is not changed, so the next run uses it again.
   */
  readonly editLength: (minutes: number) => void
}

type Operation = (state: TimerState, context: TimerContext) => Step

const OPERATIONS: { readonly [A in TimerAction]: Operation } = {
  start: startTimer,
  pause: pauseTimer,
  resume: resumeTimer,
  stop: stopFocus,
  skip: skipBreak,
}

function sameView(a: TimerView, b: TimerView): boolean {
  return (Object.keys(a) as (keyof TimerView)[]).every((key) => a[key] === b[key])
}

/**
 * Starts on a fresh focus timer with the given preset. `contextAt` returns
 * the device inputs at the moment it is called: the current time, the time
 * zone and a session ID maker (deviceContext(Date.now()) in the app).
 */
export function createTimerStore(preset: PresetLengths, contextAt: () => TimerContext): TimerStore {
  const initial = createTimerState(preset)
  let snapshot: TimerSnapshot = { state: initial, view: viewTimer(initial, contextAt()), announcement: '', records: [] }
  const listeners = new Set<() => void>()

  function apply(operation: Operation): void {
    const context = contextAt()
    const step = operation(snapshot.state, context)
    const { ended } = step
    const next: TimerSnapshot = {
      state: step.state,
      view: viewTimer(step.state, context),
      announcement: announcement(snapshot.state, step) ?? snapshot.announcement,
      records: ended?.type === 'focus_saved' ? [...snapshot.records, ended.record] : snapshot.records,
    }
    const unchanged =
      next.state === snapshot.state &&
      next.announcement === snapshot.announcement &&
      next.records === snapshot.records &&
      sameView(next.view, snapshot.view)
    if (unchanged) {
      return // Keep the same snapshot, so nothing re-renders.
    }
    snapshot = next
    for (const listener of listeners) {
      listener()
    }
  }

  return {
    getSnapshot: () => snapshot,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    tick: () => apply(advanceTimer),
    act: (action) => apply(OPERATIONS[action]),
    editLength: (minutes) => apply((state, context) => setPlannedMinutes(state, minutes, context)),
  }
}
