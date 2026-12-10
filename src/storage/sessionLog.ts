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
 *   ending, a saved edit); until then the page says so in words. If the page
 *   closes first, it is lost (D-85).
 * - If the database can't be opened at all, nothing tries to save, and the
 *   status says "Not saving".
 * - If the connection closes while the app is open (a newer version in
 *   another tab, or the browser), this tab stops saving: the status says
 *   "Not saving" and asks for a reload, and a session that ends afterwards
 *   is reported as not saved. The timer carries on; nothing reloads by itself.
 * - Today's total is read from the saved sessions after each save, and again
 *   when the timer's view moves to a new local date. The timer ticks at least
 *   once a minute in every state (TimerProvider), so that is within a minute.
 *   While the sessions can't be read, it is null, and Today is hidden.
 * - Right after a save, it may ask the browser for persistent storage (D-83).
 *
 * Storage work runs one task at a time, in order, so a retry, a total read and
 * a persistent storage request never overlap.
 */

import { todayTotalSeconds } from '../stats/today.ts'
import type { SessionRecord } from '../timer/session.ts'
import type { TimerState } from '../timer/timer.ts'
import type { TimerStore } from '../timer/timerStore.ts'
import type { ClosedReason, LogbookStorage } from './db.ts'

export type StorageStatus =
  /** Until the database answers. Sessions that end meanwhile are saved once it is open. */
  | 'opening'
  | 'ready'
  /** The database couldn't be opened, so nothing is saved. */
  | 'unavailable'
  /** This tab closed its connection so a newer version in another tab could upgrade the database. */
  | 'stepped_aside'
  /** The browser closed the connection, or the database was deleted. */
  | 'closed_by_browser'

/** Why a counted session isn't saved. */
export type Unsaved =
  /** A save failed; it is tried again at the next timer step. */
  | 'retrying'
  /** This tab has stopped saving (stepped aside, or closed by the browser), so it never will be. */
  | 'stopped'

export interface SessionLogSnapshot {
  readonly status: StorageStatus
  /**
   * Today's total in seconds (D-82), or null while the saved sessions can't
   * be read: the database is opening, can't be opened, or this tab has
   * stopped saving. Null hides Today, rather than showing a total that could
   * be wrong.
   */
  readonly todaySeconds: number | null
  /** Why a counted session isn't saved, or null when there is none (or nothing tries to save). */
  readonly unsaved: Unsaved | null
}

/** The browser's storage manager (navigator.storage); older or locked-down browsers lack it or its methods. */
export interface PersistentStorageManager {
  readonly persist?: () => Promise<boolean>
  readonly persisted?: () => Promise<boolean>
}

export interface SessionLogOptions {
  readonly timer: Pick<TimerStore, 'getSnapshot' | 'subscribe'>
  /**
   * Opens the database (openLogbook in the app). `onClosed` must be called if
   * the connection closes while the app is using it.
   */
  readonly open: (onClosed: (reason: ClosedReason) => void) => Promise<LogbookStorage>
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
  stoppedSaving: "This session wasn't saved because this tab has stopped saving. Reload it to save new sessions.",
} as const

/** The message near the timer footer for a session that isn't saved, or null for none. */
export function unsavedMessage(unsaved: Unsaved | null): string | null {
  if (unsaved === 'retrying') {
    return STORAGE_WORDS.saveFailed
  }
  return unsaved === 'stopped' ? STORAGE_WORDS.stoppedSaving : null
}

/** Has this tab stopped saving for good (until it is reloaded)? */
function hasStoppedSaving(status: StorageStatus): boolean {
  return status === 'stepped_aside' || status === 'closed_by_browser'
}

/**
 * The sidebar status line (spec 6.3, D-57, D-85): its label, its tooltip and
 * which icon it shows (`saving`). "Not saving" has its own icon, so the icon
 * rail shows it without a tooltip.
 */
export function deviceStatus(status: StorageStatus): {
  readonly label: string
  readonly tooltip: string
  readonly saving: boolean
} {
  switch (status) {
    case 'unavailable':
      return {
        label: 'Not saving',
        tooltip: "This browser's storage can't be opened, so sessions aren't saved. The timer still works.",
        saving: false,
      }
    case 'stepped_aside':
      return {
        label: 'Not saving',
        tooltip: 'Logbook was updated in another tab. Reload this tab to keep saving sessions.',
        saving: false,
      }
    case 'closed_by_browser':
      return {
        label: 'Not saving',
        tooltip: "This browser closed Logbook's storage. Reload this tab to keep saving sessions.",
        saving: false,
      }
    default:
      return { label: 'On this device', tooltip: 'Sessions are saved in this browser. Sync arrives with accounts.', saving: true }
  }
}

export function createSessionLog({ timer, open, storageManager, now }: SessionLogOptions): SessionLog {
  let snapshot: SessionLogSnapshot = { status: 'opening', todaySeconds: null, unsaved: null }
  const listeners = new Set<() => void>()

  let storage: LogbookStorage | null = null
  /** Counted sessions not saved yet, oldest first. In memory only. */
  let pending: SessionRecord[] = []
  /** The last try to save `pending` failed. */
  let lastSaveFailed = false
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

  /** Why the sessions in `pending` aren't saved, as of now. A save that is under way shows nothing. */
  function unsavedNow(): Unsaved | null {
    if (pending.length === 0) {
      return null
    }
    if (hasStoppedSaving(snapshot.status)) {
      return 'stopped'
    }
    return lastSaveFailed ? 'retrying' : null
  }

  function enqueue(task: () => Promise<void>): void {
    work = work.then(task).catch((error: unknown) => {
      // Each task handles its own storage errors, so this is a bug; report it and keep the queue going.
      console.error(error)
    })
  }

  /** The connection closed under this tab (D-85): stop saving, hide Today, and say why. The timer carries on. */
  function onClosed(thisRun: number, reason: ClosedReason): void {
    if (thisRun !== run) {
      return
    }
    storage = null
    update({
      status: reason === 'newer_version' ? 'stepped_aside' : 'closed_by_browser',
      todaySeconds: null,
      // Sessions still waiting for a retry will never be saved here now.
      unsaved: pending.length > 0 ? 'stopped' : null,
    })
  }

  async function openStorage(thisRun: number): Promise<void> {
    if (thisRun !== run) {
      return
    }
    let opened: LogbookStorage
    try {
      opened = await open((reason) => onClosed(thisRun, reason))
    } catch {
      if (thisRun === run) {
        // Nothing tries to save from now on, and today's total can't be read (D-82, D-85).
        pending = []
        update({ status: 'unavailable', todaySeconds: null, unsaved: null })
      }
      return
    }
    if (thisRun !== run || hasStoppedSaving(snapshot.status)) {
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
    const target = storage
    if (target === null) {
      return
    }
    const today = timer.getSnapshot().view.today
    try {
      const sessions = await target.sessionsOn(today)
      // If the date moved on meanwhile, a read for the new date is already queued; if the tab stopped saving, Today stays hidden.
      if (storage === target && timer.getSnapshot().view.today === today) {
        update({ todaySeconds: todayTotalSeconds(sessions, today) })
      }
    } catch {
      // Keep the last total; it is read again after the next save or date change.
    }
  }

  /** Saves the sessions not saved yet, oldest first, stopping at the first failure. */
  async function saveUnsaved(): Promise<void> {
    const target = storage
    if (target === null || pending.length === 0) {
      return
    }
    let saved = false
    lastSaveFailed = false
    while (pending.length > 0) {
      const record = pending[0]
      try {
        await target.saveSession(record)
      } catch {
        lastSaveFailed = true
        break // Kept in memory and tried again at the next timer step, if this tab still saves.
      }
      // Saved, even if the connection closed just after.
      pending = pending.filter((waiting) => waiting !== record)
      saved = true
    }
    update({ unsaved: unsavedNow() })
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
    const target = storage
    if (target === null || manager?.persist === undefined) {
      return
    }
    try {
      if (manager.persisted !== undefined && (await manager.persisted())) {
        return
      }
      const last = await target.persistRequestedAt()
      const at = now()
      if (last !== null && at - last < PERSIST_RETRY_MS) {
        return
      }
      // Kept first, so a second save while Firefox's prompt is still open doesn't ask again.
      await target.setPersistRequestedAt(at)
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
    if (hasStoppedSaving(snapshot.status)) {
      // These can't be saved in this tab any more: say so (D-85).
      update({ unsaved: unsavedNow() })
      return
    }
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
