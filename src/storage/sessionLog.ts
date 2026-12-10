/**
 * Saves the timer's counted sessions in this browser and keeps Today's total
 * (D-82, D-83, D-85). Plain TypeScript with a subscribe/getSnapshot pair, like
 * the timer store: React reads it with useSyncExternalStore, and tests drive
 * it with a timer store on their own clock and an in-memory database.
 *
 * It follows the timer store and never changes it, so the timer never waits
 * for storage:
 * - A counted session record (the slice 4 shape) is saved as soon as the timer
 *   produces it. Discarded sessions produce no record, so they never get here.
 * - If a save fails, the record stays in memory and is tried again at the
 *   next change of the timer's state (start, pause, resume, stop, skip, a run
 *   ending, an edited length); until then the page says so in words. If the
 *   page closes first, it is lost (D-85).
 * - If the database can't be opened at all, nothing tries to save, and the
 *   status says "Not saving on this device".
 * - Today's total is read from the saved sessions after each save, and again
 *   when the timer's view moves to a new local date. The timer ticks at least
 *   once a minute in every state (TimerProvider), so that is within a minute.
 * - Right after a save, it may ask the browser for persistent storage (D-83).
 *
 * Storage work runs one task at a time, in order, so a retry, a total read and
 * a persistent storage request never overlap.
 */

import { todayTotalSeconds } from '../stats/today.ts'
import type { SessionRecord } from '../timer/session.ts'
import type { TimerState } from '../timer/timer.ts'
import type { TimerStore } from '../timer/timerStore.ts'
import type { LogbookStorage } from './db.ts'

/** 'opening' until the database answers; 'unavailable' if it couldn't be opened, so nothing is saved. */
export type StorageStatus = 'opening' | 'ready' | 'unavailable'

export interface SessionLogSnapshot {
  readonly status: StorageStatus
  /** Today's total in seconds (D-82), or null until it has been read. 0 when nothing can be saved. */
  readonly todaySeconds: number | null
  /** A counted session isn't saved yet: the last try failed, and it will be tried again (D-85). */
  readonly unsaved: boolean
}

/** The browser's storage manager (navigator.storage); older or locked-down browsers lack it or its methods. */
export interface PersistentStorageManager {
  readonly persist?: () => Promise<boolean>
  readonly persisted?: () => Promise<boolean>
}

export interface SessionLogOptions {
  readonly timer: Pick<TimerStore, 'getSnapshot' | 'subscribe'>
  /** Opens the database (openLogbook in the app). */
  readonly open: () => Promise<LogbookStorage>
  /** navigator.storage in the app; undefined where the browser has none. */
  readonly storageManager: PersistentStorageManager | undefined
  /** The current time in milliseconds (Date.now in the app), for when persistent storage was requested. */
  readonly now: () => number
}

export interface SessionLog {
  readonly getSnapshot: () => SessionLogSnapshot
  readonly subscribe: (listener: () => void) => () => void
  /**
   * Opens the database and starts following the timer. Returns the function
   * that stops following it and closes the database. Starting again after
   * that opens it again (React's development mode does this once).
   */
  readonly start: () => () => void
  /** Settles once the storage work queued so far, and any work it queued, is done. For tests. */
  readonly settled: () => Promise<void>
}

/** If the browser didn't grant persistent storage, ask again at most this often (D-83). */
export const PERSIST_RETRY_MS = 30 * 24 * 60 * 60 * 1000

/** The words for storage on the page. */
export const STORAGE_WORDS = {
  saveFailed: "Couldn't save this session in this browser. Trying again at the next step.",
} as const

/** The sidebar status line (spec 6.3, D-57, D-85): what it says, and its tooltip. */
export function deviceStatus(status: StorageStatus): { readonly label: string; readonly tooltip: string } {
  if (status === 'unavailable') {
    return {
      label: 'Not saving on this device',
      tooltip: "This browser's storage can't be opened, so sessions aren't saved. The timer still works.",
    }
  }
  return { label: 'On this device', tooltip: 'Sessions are saved in this browser. Sync arrives with accounts.' }
}

export function createSessionLog({ timer, open, storageManager, now }: SessionLogOptions): SessionLog {
  let snapshot: SessionLogSnapshot = { status: 'opening', todaySeconds: null, unsaved: false }
  const listeners = new Set<() => void>()

  let storage: LogbookStorage | null = null
  /** Counted sessions not saved yet, oldest first. In memory only. */
  let pending: SessionRecord[] = []
  /** How many of the timer's records have been taken into `pending`. */
  let taken = timer.getSnapshot().records.length
  let lastState: TimerState = timer.getSnapshot().state
  let lastToday = timer.getSnapshot().view.today
  /** The current start() call, numbered; 0 while stopped. Work from an earlier start does nothing. */
  let run = 0
  let runs = 0
  let work: Promise<void> = Promise.resolve()

  function update(change: Partial<SessionLogSnapshot>): void {
    const next = { ...snapshot, ...change }
    if (next.status === snapshot.status && next.todaySeconds === snapshot.todaySeconds && next.unsaved === snapshot.unsaved) {
      return
    }
    snapshot = next
    for (const listener of listeners) {
      listener()
    }
  }

  function enqueue(task: () => Promise<void>): void {
    work = work.then(task).catch((error: unknown) => {
      // Each task handles its own storage errors, so this is a bug; report it and keep the queue going.
      console.error(error)
    })
  }

  async function openStorage(thisRun: number): Promise<void> {
    if (thisRun !== run) {
      return
    }
    let opened: LogbookStorage
    try {
      opened = await open()
    } catch {
      if (thisRun === run) {
        // Nothing tries to save from now on, and nothing is saved today (D-85).
        pending = []
        update({ status: 'unavailable', todaySeconds: 0, unsaved: false })
      }
      return
    }
    if (thisRun !== run) {
      opened.close()
      return
    }
    storage = opened
    update({ status: 'ready' })
    await refreshToday()
    await saveUnsaved()
  }

  /** Reads today's total from the saved sessions, for the date the timer shows now. */
  async function refreshToday(): Promise<void> {
    if (storage === null) {
      return
    }
    const today = timer.getSnapshot().view.today
    try {
      const sessions = await storage.sessionsOn(today)
      // If the date moved on meanwhile, a read for the new date is already queued.
      if (timer.getSnapshot().view.today === today) {
        update({ todaySeconds: todayTotalSeconds(sessions, today) })
      }
    } catch {
      // Keep the last total; it is read again after the next save or date change.
    }
  }

  /** Saves the sessions not saved yet, oldest first, stopping at the first failure. */
  async function saveUnsaved(): Promise<void> {
    if (storage === null || pending.length === 0) {
      return
    }
    let saved = false
    while (pending.length > 0) {
      try {
        await storage.saveSession(pending[0])
      } catch {
        break // Kept in memory and tried again at the next timer step.
      }
      pending.shift()
      saved = true
    }
    update({ unsaved: pending.length > 0 })
    if (saved) {
      await refreshToday()
      await requestPersistence()
    }
  }

  /**
   * D-83: only right after a successful save, ask the browser to keep this
   * site's data under storage pressure, unless that's unsupported, already
   * granted, or was asked less than 30 days ago. The answer changes nothing.
   */
  async function requestPersistence(): Promise<void> {
    const manager = storageManager
    if (storage === null || manager?.persist === undefined) {
      return
    }
    try {
      if (manager.persisted !== undefined && (await manager.persisted())) {
        return
      }
      const last = await storage.persistRequestedAt()
      const at = now()
      if (last !== null && at - last < PERSIST_RETRY_MS) {
        return
      }
      // Kept first, so a second save while Firefox's prompt is still open doesn't ask again.
      await storage.setPersistRequestedAt(at)
      // Not awaited: Firefox waits for the user's answer, and the next save mustn't wait with it.
      manager.persist().catch(() => {
        // Refused or failed: the app works the same either way.
      })
    } catch {
      // Same: no request this time; the next save tries again.
    }
  }

  function onTimerChange(): void {
    const { state, view, records } = timer.getSnapshot()
    const fresh = records.slice(taken)
    taken = records.length
    const stepped = state !== lastState
    lastState = state
    const newDay = view.today !== lastToday
    lastToday = view.today

    if (snapshot.status === 'unavailable') {
      return // Nothing tries to save (D-85).
    }
    pending.push(...fresh)
    if (snapshot.status === 'opening') {
      return // Saved, and the total read, once the database is open.
    }
    if (newDay) {
      enqueue(refreshToday)
    }
    // A session that just ended is a step too, so it is saved at once.
    if (stepped && pending.length > 0) {
      enqueue(saveUnsaved)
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
    start: () => {
      const thisRun = ++runs
      run = thisRun
      const unsubscribe = timer.subscribe(onTimerChange)
      onTimerChange() // Anything the timer did before this start.
      enqueue(() => openStorage(thisRun))
      return () => {
        if (run === thisRun) {
          run = 0
        }
        unsubscribe()
        enqueue(async () => {
          storage?.close()
          storage = null
        })
      }
    },
    settled: async () => {
      let current: Promise<void>
      do {
        current = work
        await current
      } while (current !== work)
    },
  }
}
