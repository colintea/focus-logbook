/**
 * For tests only (the app never imports it): Logbook "tabs" on one device,
 * each a timer store and a started session log on a clock the test moves, in
 * Toronto, sharing whatever IndexedDB the test has put in place (an in-memory
 * one from fake-indexeddb). Tests that read or write that database directly
 * do it in their own files, inside src/storage/ (D-84).
 */

import { type LogbookStorage, openLogbook } from '../storage/db.ts'
import { createSessionLog, type OpenEvents, type PersistentStorageManager, type SessionLog } from '../storage/sessionLog.ts'
import type { TabDevice } from '../tabs/tabCoordinator.ts'
import type { SessionRecord } from '../timer/session.ts'
import { createTimerState, type TimerContext, type TimerState } from '../timer/timer.ts'
import { createTimerStore, type TimerStore } from '../timer/timerStore.ts'

export const SECOND = 1000
export const MINUTE = 60 * SECOND
export const HOUR = 60 * MINUTE
export const DAY = 24 * HOUR

export const TORONTO = 'America/Toronto'

/** A time in Toronto in December 2026 (UTC-5), e.g. toronto('2026-12-10', '21:30'). */
export const toronto = (date: string, time: string): number => Date.parse(`${date}T${time}:00-05:00`)

export const iso = (instant: number): string => new Date(instant).toISOString()

/** The device clock, shared by the tabs of one test. */
export interface Clock {
  now: number
}

/** The timer store on a clock the test moves, in Toronto. IDs are UUIDs, as in the app, so a handed-over session or preset passes its checks (D-89). */
export function timerOn(clock: Clock): TimerStore {
  const contextAt = (): TimerContext => ({
    now: clock.now,
    timeZone: TORONTO,
    newId: () => crypto.randomUUID(),
  })
  return createTimerStore(contextAt)
}

export interface Tab {
  readonly clock: Clock
  readonly timer: TimerStore
  readonly log: SessionLog
  /** What React's cleanup does when the app unmounts. A reload or a crash never runs it. */
  readonly stop: () => void
}

export interface TabOptions {
  /** Share one clock between tabs; otherwise a new one starting at `at`. */
  readonly clock?: Clock
  readonly at?: number
  /** Opens the database; the real (in-memory) one by default. */
  readonly open?: (events: OpenEvents) => Promise<LogbookStorage>
  readonly storageManager?: PersistentStorageManager
  /** Locks, channel and timeouts; none by default, so the tab runs the timer without coordination. */
  readonly tabs?: TabDevice
  /** How long Try again shows that it tries. By default it is over as soon as the try is. */
  readonly after?: (ms: number, run: () => void) => void
}

/** Opens a tab: its session log starts at once, and its storage work (open, read the saved timer) is under way. */
export function openTab({
  at = toronto('2026-12-10', '09:00'),
  clock = { now: at },
  open = (events) => openLogbook({ ...events, now: () => clock.now }),
  storageManager,
  tabs,
  after = (_ms, run) => run(),
}: TabOptions = {}): Tab {
  const timer = timerOn(clock)
  const log = createSessionLog({ timer, open, storageManager, now: () => clock.now, tabs, after })
  const stop = log.start()
  return { clock, timer, log, stop }
}

/** Opens a tab and waits until its storage work is done: without other tabs, the saved timer has been read and loaded. */
export async function openedTab(options: TabOptions = {}): Promise<Tab> {
  const tab = openTab(options)
  await tab.log.settled()
  return tab
}

/** One 25-minute focus session run to zero, from the current time (an offered break is skipped first). */
export function completeFocus({ timer, clock }: Pick<Tab, 'timer' | 'clock'>): void {
  if (timer.getSnapshot().view.mode !== 'focus') {
    timer.act('skip')
  }
  timer.act('start')
  clock.now += 25 * MINUTE
  timer.tick()
}

/** Focus for `seconds`, then Stop (an offered break is skipped first). */
export function focusThenStop({ timer, clock }: Pick<Tab, 'timer' | 'clock'>, seconds: number): void {
  if (timer.getSnapshot().view.mode !== 'focus') {
    timer.act('skip')
  }
  timer.act('start')
  clock.now += seconds * SECOND
  timer.act('stop')
}

/**
 * A counted session on `localDate`, started at 08:00 Toronto time. It passes
 * the session checks if `id` is a UUID and `focusedSeconds` is at least 15
 * minutes: the session log leaves out every other one (D-135). Planned for
 * 25 minutes, or for longer when focused longer.
 */
export function sessionOn(id: string, localDate: string, focusedSeconds = 1500): SessionRecord {
  const start = toronto(localDate, '08:00')
  return {
    id,
    taskName: '',
    tagId: null,
    note: '',
    deleted: false,
    changedAt: null,
    startedAt: iso(start),
    endedAt: iso(start + focusedSeconds * SECOND),
    localDate,
    timeZone: TORONTO,
    utcOffsetMinutes: -300,
    plannedMinutes: Math.max(25, Math.ceil(focusedSeconds / 60)),
    focusedSeconds,
    stretches: [{ start: iso(start), end: iso(start + focusedSeconds * SECOND) }],
    outcome: 'completed',
  }
}

/** A fresh focus timer on the presets a tab loaded, the first in use selected: what a tab runs with no saved timer. */
export function freshTimerOf({ timer }: Pick<Tab, 'timer'>): TimerState {
  return createTimerState(timer.getSnapshot().state.presets)
}
