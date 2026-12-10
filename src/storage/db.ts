/**
 * The browser database (spec 10, D-84, D-85): one IndexedDB database,
 * `logbook`, with one store per kind of record. This is the only file that
 * imports `idb`; the rest of the app reaches storage through the
 * LogbookStorage interface it returns, and the timer logic never imports it.
 */

import { type DBSchema, type IDBPDatabase, type IDBPTransaction, openDB, type StoreNames } from 'idb'
import type { SessionRecord } from '../timer/session.ts'

export const DB_NAME = 'logbook'

/** Small values about this device. */
export type MetaKey =
  /** When the app last asked for persistent storage, UTC ISO 8601 (D-83). */
  'persistRequestedAt'

interface LogbookSchema extends DBSchema {
  /** Counted sessions in the spec 10.1 shape, keyed by their UUID (D-16), with an index on the local date. */
  sessions: { key: string; value: SessionRecord; indexes: { localDate: string } }
  meta: { key: MetaKey; value: string }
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
]

/** The version this code expects: one per upgrade step. */
export const DB_VERSION = UPGRADES.length

/** What the app can do with the database. */
export interface LogbookStorage {
  /**
   * Saves a counted session. Keyed by its UUID with `put`, so saving the same
   * session again leaves one record (D-16, D-85).
   */
  readonly saveSession: (record: SessionRecord) => Promise<void>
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
export async function openLogbook({ version = DB_VERSION, onClosed }: OpenOptions = {}): Promise<LogbookStorage> {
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
    saveSession: async (record) => {
      await db.put('sessions', record)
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
