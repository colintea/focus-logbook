/**
 * The browser database (spec 10, D-84, D-85): one IndexedDB database,
 * `logbook`, with one store per kind of record. This is the only file that
 * imports `idb`; the rest of the app reaches storage through the
 * LogbookStorage interface it returns, and the timer logic never imports it.
 */

import { type DBSchema, type IDBPDatabase, type IDBPTransaction, openDB, type StoreNames } from 'idb'
import type { SavedTimer } from '../timer/savedTimer.ts'
import type { SessionRecord } from '../timer/session.ts'

export const DB_NAME = 'logbook'

/** Small values about this device. */
export type MetaKey =
  /** When the app last asked for persistent storage, UTC ISO 8601 (D-83). */
  'persistRequestedAt'

/** The one key in the `timer` store. */
export const TIMER_KEY = 'current'

interface LogbookSchema extends DBSchema {
  /** Counted sessions in the spec 10.1 shape, keyed by their UUID (D-16), with an index on the local date. */
  sessions: { key: string; value: SessionRecord; indexes: { localDate: string } }
  meta: { key: MetaKey; value: string }
  /**
   * The in-progress timer (D-86, D-87): one record under TIMER_KEY. Typed as
   * unknown because what is read back is untrusted until checked
   * (checkSavedTimer); the app writes SavedTimer records.
   */
  timer: { key: typeof TIMER_KEY; value: unknown }
}

type UpgradeStep = (
  db: IDBPDatabase<LogbookSchema>,
  transaction: IDBPTransaction<LogbookSchema, StoreNames<LogbookSchema>[], 'versionchange'>,
) => void

/**
 * One step per database version, in order: UPGRADES[0] makes version 1,
 * UPGRADES[1] turns version 1 into version 2, and so on. A browser on an
 * older version runs only the steps it is missing, so existing records stay.
 * Steps are never changed once released: a change is a new step. Each slice
 * adds the store it first needs (D-85): `timer` (7b), `presets` (8), `tags`
 * (9), `settings` (10).
 */
export const UPGRADES: readonly UpgradeStep[] = [
  // Version 1 (slice 7a): saved sessions, and the meta store.
  (db) => {
    const sessions = db.createObjectStore('sessions', { keyPath: 'id' })
    sessions.createIndex('localDate', 'localDate')
    db.createObjectStore('meta')
  },
  // Version 2 (slice 7b): the in-progress timer, one record under TIMER_KEY (D-86, D-87).
  (db) => {
    db.createObjectStore('timer')
  },
]

/** The version this code expects: one per upgrade step. */
export const DB_VERSION = UPGRADES.length

/** What one timer step saves: the timer record, and any counted sessions not saved yet, oldest first. */
export interface StepToSave {
  readonly timer: SavedTimer
  readonly sessions: readonly SessionRecord[]
}

/** What the app can do with the database. */
export interface LogbookStorage {
  /**
   * Saves a timer step in one transaction over both stores (D-86): the
   * sessions and the timer record are saved together or not at all, so a
   * crash can't leave a session saved with the timer still running, or the
   * other way round. Sessions are keyed by their UUID with `put`, so saving
   * one again leaves one record (D-16, D-85).
   */
  readonly saveStep: (step: StepToSave) => Promise<void>
  /** The saved timer record exactly as stored, unchecked, or undefined if there is none (D-87). */
  readonly readTimer: () => Promise<unknown>
  /** Deletes the saved timer record (one that failed its checks, D-87). */
  readonly deleteTimer: () => Promise<void>
  /** The saved sessions whose local date (D-10) is `localDate`, through the index. */
  readonly sessionsOn: (localDate: string) => Promise<SessionRecord[]>
  /** When persistent storage was last requested, in milliseconds since the epoch, or null if never (D-83). */
  readonly persistRequestedAt: () => Promise<number | null>
  readonly setPersistRequestedAt: (at: number) => Promise<void>
  readonly close: () => void
}

/** Why the connection closed while the app was using it (D-85). */
export type ClosedReason =
  /** A newer version of the app, in another tab, is upgrading the database. */
  | 'newer_version'
  /** The browser closed the connection itself, or the database is being deleted (site data cleared). */
  | 'closed_by_browser'

export interface OpenOptions {
  /** The version to open; the app always opens DB_VERSION. */
  readonly version?: number
  /** Called once if the connection closes while the app is using it; the storage can't be used after that. */
  readonly onClosed?: (reason: ClosedReason) => void
  /**
   * Called if the upgrade has to wait for an older connection that hasn't
   * closed (a Logbook tab older than 7a, or one that is frozen). The open
   * carries on by itself once that connection closes (D-88).
   */
  readonly onBlocked?: () => void
}

/**
 * Opens the database, creating it or upgrading it to `version` first. The
 * app always opens DB_VERSION; tests open older versions to check that each
 * upgrade keeps existing records. Rejects if the browser won't open it.
 *
 * An open tab steps aside for a newer version (D-85): when another tab asks
 * to upgrade the database, this connection closes at once, so the upgrade
 * isn't blocked, and `onClosed` says why. This has to be in every version,
 * because a tab already running a version can't be changed later.
 */
export async function openLogbook({ version = DB_VERSION, onClosed, onBlocked }: OpenOptions = {}): Promise<LogbookStorage> {
  if (!Number.isInteger(version) || version < 1 || version > DB_VERSION) {
    throw new RangeError(`The database version must be a whole number from 1 to ${DB_VERSION}.`)
  }
  let closed = false
  function closeFor(reason: ClosedReason): void {
    if (closed) {
      return
    }
    closed = true
    db.close()
    onClosed?.(reason)
  }
  const db = await openDB<LogbookSchema>(DB_NAME, version, {
    upgrade(database, oldVersion, _newVersion, transaction) {
      for (let step = oldVersion; step < version; step++) {
        UPGRADES[step](database, transaction)
      }
    },
    // An older connection hasn't closed for this upgrade yet; the open waits for it.
    blocked() {
      onBlocked?.()
    },
    // Another tab wants a newer version (or, with no version, to delete the database): close at once.
    blocking(_currentVersion, blockedVersion) {
      closeFor(blockedVersion === null ? 'closed_by_browser' : 'newer_version')
    },
    // The browser closed the connection itself, for example when site data is cleared.
    terminated() {
      closeFor('closed_by_browser')
    },
  })

  return {
    saveStep: async ({ timer, sessions }) => {
      const transaction = db.transaction(['sessions', 'timer'], 'readwrite')
      const writes: Promise<unknown>[] = []
      try {
        for (const session of sessions) {
          writes.push(transaction.objectStore('sessions').put(session))
        }
        writes.push(transaction.objectStore('timer').put(timer, TIMER_KEY))
      } catch (error) {
        // A write refused at once (a value that can't be stored, say): abort,
        // so the writes already queued in this transaction are undone too.
        transaction.abort()
        await Promise.allSettled([...writes, transaction.done])
        throw error
      }
      await Promise.all([...writes, transaction.done])
    },
    readTimer: () => db.get('timer', TIMER_KEY),
    deleteTimer: async () => {
      await db.delete('timer', TIMER_KEY)
    },
    sessionsOn: (localDate) => db.getAllFromIndex('sessions', 'localDate', localDate),
    persistRequestedAt: async () => {
      const stored = await db.get('meta', 'persistRequestedAt')
      const at = stored === undefined ? Number.NaN : Date.parse(stored)
      return Number.isFinite(at) ? at : null
    },
    setPersistRequestedAt: async (at) => {
      await db.put('meta', new Date(at).toISOString(), 'persistRequestedAt')
    },
    close: () => {
      // Closed by the app: not a reason to report.
      closed = true
      db.close()
    },
  }
}
