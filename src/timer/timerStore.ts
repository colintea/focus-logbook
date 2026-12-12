/**
 * Holds the app's timer while the app is open: the logic's state, what the
 * screen shows now, the latest screen-reader announcement, and the counted
 * session records. Records are never logged. The session log (src/storage)
 * follows this store, saves the timer at each step and each new record
 * (D-85, D-86), and decides when this tab runs the timer (D-81, D-88); the
 * timer never waits for it and knows nothing about storage.
 *
 * The store starts with no timer loaded: until the saved timer has been read
 * (D-88), and after the timer has moved to another tab (D-81), button presses
 * and edits do nothing and ticks don't advance it. `load` puts the timer in
 * place, `unload` takes it away again.
 *
 * No timer rules live here. Each button press or tick runs one timer.ts
 * operation with the device inputs from `contextAt`, and the words come from
 * display.ts. It is plain TypeScript with a subscribe/getSnapshot pair: React
 * reads it with useSyncExternalStore, and tests drive it with their own clock.
 */

import { announcement, type TimerAction } from './display.ts'
import { type Preset, type PresetDraft, pomodoroPreset } from './presets.ts'
import { type CheckedSavedTimer, restoreTimer, type RestoredTimer } from './savedTimer.ts'
import type { SessionRecord } from './session.ts'
import {
  addPreset,
  advanceTimer,
  createTimerState,
  deletePreset,
  editPreset,
  pauseTimer,
  resumeTimer,
  setPlannedMinutes,
  skipBreak,
  startTimer,
  type Step,
  stopFocus,
  switchPreset,
  TIMER_ERRORS,
  type TimerContext,
  type TimerState,
  type TimerView,
  viewTimer,
} from './timer.ts'

export interface TimerSnapshot {
  readonly state: TimerState
  /** What to show, as of the last button press or tick. */
  readonly view: TimerView
  /** The latest change of state, for the screen reader status region; empty until the first one. */
  readonly announcement: string
  /** Counted sessions that ended since the app opened, oldest first. Only ever added to; the session log saves each one. */
  readonly records: readonly SessionRecord[]
  /**
   * This tab runs the timer: the saved one has been read, or there was none
   * (D-88). False until then, and after the timer moves to another tab
   * (D-81): the Timer page shows no timer, and input does nothing.
   */
  readonly loaded: boolean
}

export interface TimerStore {
  readonly getSnapshot: () => TimerSnapshot
  readonly subscribe: (listener: () => void) => () => void
  /**
   * Catches up with the clock. The app calls it about once a second while a
   * timer has started, and as soon as the tab is visible again; a run that
   * ended meanwhile is reported at the moment it really ended (D-64). Before
   * the timer is loaded it only moves the view's date along (D-82).
   */
  readonly tick: () => void
  /** A button press. Does nothing until the timer is loaded. */
  readonly act: (action: TimerAction) => void
  /**
   * The inline time edit (D-35, D-73): this run's length in whole minutes,
   * before it starts. The preset is not changed, so the next run uses it again.
   * Does nothing until the timer is loaded.
   */
  readonly editLength: (minutes: number) => void
  /**
   * The preset changes (D-90, D-91): select a preset, add one (it is
   * selected), save changes to one, delete one. Each is a timer step, and is
   * refused while a run is under way. Returns why it was refused, in the
   * words the screen shows, or null once applied.
   */
  readonly switchPreset: (presetId: string) => string | null
  readonly addPreset: (draft: PresetDraft) => string | null
  readonly editPreset: (presetId: string, draft: PresetDraft) => string | null
  readonly deletePreset: (presetId: string) => string | null
  /**
   * Makes `text` the latest announcement, for a change the screen words
   * itself: a preset switch, "Deep work selected" (D-99). It is read out from
   * the same status region as the timer's own announcements. Does nothing
   * until the timer is loaded.
   */
  readonly announce: (text: string) => void
  /**
   * Puts the timer in place and runs it from now on, with the presets read
   * from storage (D-93): a checked saved timer, replayed at the current time
   * (D-64, D-86), or a fresh focus timer for null. A focus session that ended
   * while the app was closed joins `records`. Returns whether the replay
   * changed the saved state, in which case the record is saved again.
   */
  readonly load: (saved: CheckedSavedTimer | null, presets: readonly Preset[]) => boolean
  /**
   * Stops running the timer here, because another tab takes it over (D-81):
   * input is ignored from now on, and the store holds a fresh, idle timer
   * that ticks can't end. Returns the state it had, to save for that tab.
   */
  readonly unload: () => TimerState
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
 * Starts with no timer loaded; until one is, it holds a fresh timer on
 * Pomodoro, which nothing runs or saves. `contextAt` returns the device
 * inputs at the moment it is called: the current time, the time zone and an
 * ID maker (deviceContext(Date.now()) in the app).
 */
export function createTimerStore(contextAt: () => TimerContext): TimerStore {
  const initial = createTimerState([pomodoroPreset(contextAt().now)])
  let snapshot: TimerSnapshot = {
    state: initial,
    view: viewTimer(initial, contextAt()),
    announcement: '',
    records: [],
    loaded: false,
  }
  const listeners = new Set<() => void>()

  function publish(next: TimerSnapshot): void {
    const unchanged =
      next.state === snapshot.state &&
      next.announcement === snapshot.announcement &&
      next.records === snapshot.records &&
      next.loaded === snapshot.loaded &&
      sameView(next.view, snapshot.view)
    if (unchanged) {
      return // Keep the same snapshot, so nothing re-renders.
    }
    snapshot = next
    for (const listener of listeners) {
      listener()
    }
  }

  /** Runs one operation on the loaded timer; returns why it was refused, or null once applied. */
  function apply(operation: Operation): string | null {
    if (!snapshot.loaded) {
      return TIMER_ERRORS.notLoaded // No timer runs here yet, or any more (D-81, D-88).
    }
    const context = contextAt()
    const step = operation(snapshot.state, context)
    const { ended } = step
    publish({
      state: step.state,
      view: viewTimer(step.state, context),
      announcement: announcement(snapshot.state, step) ?? snapshot.announcement,
      records: ended?.type === 'focus_saved' ? [...snapshot.records, ended.record] : snapshot.records,
      loaded: true,
    })
    return step.error
  }

  return {
    getSnapshot: () => snapshot,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    tick: () => {
      if (snapshot.loaded) {
        apply(advanceTimer)
      } else {
        // Nothing to advance, but the view's local date moves on, so Today's total follows midnight here too.
        publish({ ...snapshot, view: viewTimer(snapshot.state, contextAt()) })
      }
    },
    act: (action) => {
      apply(OPERATIONS[action])
    },
    editLength: (minutes) => {
      apply((state, context) => setPlannedMinutes(state, minutes, context))
    },
    switchPreset: (presetId) => apply((state, context) => switchPreset(state, presetId, context)),
    addPreset: (draft) => apply((state, context) => addPreset(state, draft, context)),
    editPreset: (presetId, draft) => apply((state, context) => editPreset(state, presetId, draft, context)),
    deletePreset: (presetId) => apply((state, context) => deletePreset(state, presetId, context)),
    announce: (text) => {
      if (snapshot.loaded) {
        publish({ ...snapshot, announcement: text })
      }
    },
    load: (saved, presets) => {
      const context = contextAt()
      const restored: RestoredTimer =
        saved === null ? { state: createTimerState(presets), ended: null, changed: false } : restoreTimer(saved, presets, context)
      const { state, ended } = restored
      publish({
        state,
        view: viewTimer(state, context),
        // A run that ended while the app was closed is announced with what comes next.
        announcement: ended === null ? '' : (announcement(state, { state, ended, error: null }) ?? ''),
        records: ended?.type === 'focus_saved' ? [...snapshot.records, ended.record] : snapshot.records,
        loaded: true,
      })
      return restored.changed
    },
    unload: () => {
      const { state } = snapshot
      const fresh = createTimerState(state.presets, state.presetId)
      publish({ ...snapshot, state: fresh, view: viewTimer(fresh, contextAt()), announcement: '', loaded: false })
      return state
    },
  }
}
