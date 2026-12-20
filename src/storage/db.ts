/**
 * The browser database (spec 10, D-84, D-85): one IndexedDB database,
 * `logbook`, with one store per kind of record. This is the only file that
 * imports `idb`; the rest of the app reaches storage through the
 * LogbookStorage interface it returns, and the timer logic never imports it.
 */

import { type DBSchema, type IDBPDatabase, type IDBPTransaction, openDB, type StoreNames } from 'idb'
import { type Preset, pomodoroPreset } from '../timer/presets.ts'
import type { SavedTimer } from '../timer/savedTimer.ts'
import type { SessionRecord } from '../timer/session.ts'
import type { SettingRecord } from '../timer/settings.ts'
import type { Tag } from '../timer/tags.ts'

export const DB_NAME = 'logbook'

/** Small values about this device. */
export type MetaKey =
  /** When the app last asked for persistent storage, UTC ISO 8601 (D-83). */
  | 'persistRequestedAt'
  /** When the app asked for the notification permission, UTC ISO 8601 (D-113). No upgrade: meta takes any key. */
  | 'notificationsAskedAt'

/** The one key in the `timer` store. */
export const TIMER_KEY = 'current'

interface LogbookSchema extends DBSchema {
  /**
   * Counted sessions in the spec 10.1 shape, keyed by their UUID (D-16), with
   * an index on the local date. Nothing reads through the index since slice
   * 14a reads them all (D-135); it stays, since removing it needs an upgrade.
   */
  sessions: { key: string; value: SessionRecord; indexes: { localDate: string } }
  meta: { key: MetaKey; value: string }
  /**
   * The in-progress timer (D-86, D-87): one record under TIMER_KEY. Typed as
   * unknown because what is read back is untrusted until checked
   * (checkSavedTimer); the app writes SavedTimer records.
   */
  timer: { key: typeof TIMER_KEY; value: unknown }
  /**
   * Presets in the spec 10.1 shape, keyed by their UUID, deleted ones
   * included (D-91). Typed as unknown because what is read back is untrusted
   * until checked (checkStoredPresets); the app writes Preset records.
   */
  presets: { key: string; value: unknown }
  /**
   * Tags in the spec 10.1 shape, keyed by their UUID, deleted ones included
   * (D-102). Typed as unknown because what is read back is untrusted until
   * checked (checkStoredTags); the app writes Tag records.
   */
  tags: { key: string; value: unknown }
  /**
   * Settings, one record per setting keyed by its name (D-114). A setting
   * with no record has its default. Typed as unknown because what is read
   * back is untrusted until checked (checkStoredSettings); the app writes
   * SettingRecord records.
   */
  settings: { key: string; value: unknown }
}

/** One upgrade step. `at` is when the upgrade runs, in milliseconds, for the records a step adds. */
type UpgradeStep = (
  db: IDBPDatabase<LogbookSchema>,
  transaction: IDBPTransaction<LogbookSchema, StoreNames<LogbookSchema>[], 'versionchange'>,
  at: number,
) => void

/**
 * One step per database version, in order: UPGRADES[0] makes version 1,
 * UPGRADES[1] turns version 1 into version 2, and so on. A browser on an
 * older version runs only the steps it is missing, so existing records stay.
 * Steps are never changed once released: a change is a new step. Each slice
 * adds the store it first needs (D-85): `timer` (7b), `presets` (8), `tags`
 * (9), `settings` (10a).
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
  // Version 3 (slice 8a): presets keyed by their ID, starting with Pomodoro under its fixed ID (D-91).
  // Pomodoro is added here, when the store is created, and nowhere else: never "if missing", so a deleted one stays deleted.
  (db, _transaction, at) => {
    const presets = db.createObjectStore('presets', { keyPath: 'id' })
    // If the write fails, the whole upgrade is undone and the open fails, so its own promise is left alone.
    presets.put(pomodoroPreset(at)).catch(() => undefined)
  },
  // Version 4 (slice 9a): tags keyed by their ID, with no records: there are no default tags (D-102, D-104).
  // It also ships saved timer format version 3 (D-95, D-104), which needs nothing here: older records are read as they are.
  (db) => {
    db.createObjectStore('tags', { keyPath: 'id' })
  },
  // Version 5 (slice 10a): settings keyed by their name, with no records (D-114). A missing record means the
  // default, so none is written here: phase 3 must never upload a default as a change. No saved timer format change.
  (db) => {
    db.createObjectStore('settings', { keyPath: 'name' })
  },
]

/** The version this code expects: one per upgrade step. */
export const DB_VERSION = UPGRADES.length

/**
 * What one timer step saves: the timer record, any counted sessions not saved
 * yet (oldest first), and the presets changed since the last save (D-93).
 */
export interface StepToSave {
  readonly timer: SavedTimer
  readonly sessions: readonly SessionRecord[]
  readonly presets: readonly Preset[]
}

/**
 * What a tag change writes, decided inside its transaction from the tags
 * stored then (D-103): the tag record to save (new, renamed, or deleted with
 * its flag set), or null to write nothing (a refused change); and, when it
 * drops the chosen tag in the tab running the timer, the timer step to save
 * with it (D-93, D-103), or null.
 */
export interface TagWrite {
  readonly tag: Tag | null
  readonly step: StepToSave | null
}

/** What the app can do with the database. */
export interface LogbookStorage {
  /**
   * Saves a timer step in one transaction over the sessions, presets and
   * timer stores (D-86, D-93): all of it is saved together or not at all, so
   * a crash can't leave a session saved with the timer still running, or a
   * preset changed with the timer record still naming the one before.
   * Sessions and presets are keyed by their UUID with `put`, so saving one
   * again leaves one record (D-16, D-85).
   */
  readonly saveStep: (step: StepToSave) => Promise<void>
  /** The saved timer record exactly as stored, unchecked, or undefined if there is none (D-87). */
  readonly readTimer: () => Promise<unknown>
  /** Every preset record exactly as stored, deleted ones included, unchecked (D-91). */
  readonly readPresets: () => Promise<unknown[]>
  /** Every tag record exactly as stored, deleted ones included, unchecked (D-102). */
  readonly readTags: () => Promise<unknown[]>
  /**
   * Changes a tag in one transaction (D-103): reads every stored tag record
   * again, unchecked, hands them to `decide`, and saves what it returns,
   * with the timer step if there is one, all together or not at all. The
   * rules run in `decide` against what is stored at that moment, not a tab's
   * copy in memory, and IndexedDB runs one write transaction on a store at a
   * time, so two tabs can't both add the same name or a 31st tag: the second
   * one's `decide` sees the first one's tag. `decide` must not wait for
   * anything, or the transaction would close under it. Rejects if anything
   * can't be saved, or if `decide` throws.
   */
  readonly changeTags: (decide: (stored: readonly unknown[]) => TagWrite) => Promise<void>
  /** Every setting record exactly as stored, unchecked (D-114). */
  readonly readSettings: () => Promise<unknown[]>
  /** Saves one setting's record in one transaction (D-114), replacing the one with its name. */
  readonly saveSetting: (record: SettingRecord) => Promise<void>
  /** Deletes the saved timer record (one that failed its checks, D-87). */
  readonly deleteTimer: () => Promise<void>
  /**
   * Every saved session record exactly as stored, unchecked (D-135): the
   * session log checks them (usableSessions, D-127), as for presets and tags.
   */
  readonly readSessions: () => Promise<unknown[]>
  /** When persistent storage was last requested, in milliseconds since the epoch, or null if never (D-83). */
  readonly persistRequestedAt: () => Promise<number | null>
  readonly setPersistRequestedAt: (at: number) => Promise<void>
  /** When the notification permission was asked for on this device, in milliseconds since the epoch, or null if never (D-113). */
  readonly notificationsAskedAt: () => Promise<number | null>
  readonly setNotificationsAskedAt: (at: number) => Promise<void>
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
  /** The clock for the records an upgrade adds (Pomodoro's times); Date.now by default. */
  readonly now?: () => number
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
export async function openLogbook({ version = DB_VERSION, onClosed, onBlocked, now = Date.now }: OpenOptions = {}): Promise<LogbookStorage> {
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
      const at = now()
      for (let step = oldVersion; step < version; step++) {
        UPGRADES[step](database, transaction, at)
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

  type WriteTransaction = IDBPTransaction<LogbookSchema, StoreNames<LogbookSchema>[], 'readwrite'>

  /** Queues a timer step's writes in `transaction`. */
  function writeStep(transaction: WriteTransaction, { timer, sessions, presets }: StepToSave, writes: Promise<unknown>[]): void {
    for (const session of sessions) {
      writes.push(transaction.objectStore('sessions').put(session))
    }
    for (const preset of presets) {
      writes.push(transaction.objectStore('presets').put(preset))
    }
    writes.push(transaction.objectStore('timer').put(timer, TIMER_KEY))
  }

  /**
   * Runs `queue`, which queues writes in one readwrite transaction, and
   * settles once the transaction has committed. If anything fails (a write
   * refused at once, a value that can't be stored, or `queue` throwing), the
   * transaction is aborted, so the writes already queued in it are undone
   * too, and the error is passed on.
   */
  async function inOneTransaction(
    stores: StoreNames<LogbookSchema>[],
    queue: (transaction: WriteTransaction, writes: Promise<unknown>[]) => Promise<void> | void,
  ): Promise<void> {
    const transaction: WriteTransaction = db.transaction(stores, 'readwrite')
    const writes: Promise<unknown>[] = []
    try {
      await queue(transaction, writes)
    } catch (error) {
      try {
        transaction.abort()
      } catch {
        // Already finished or aborted by the browser: nothing was saved either way.
      }
      await Promise.allSettled([...writes, transaction.done])
      throw error
    }
    await Promise.all([...writes, transaction.done])
  }

  /** A time kept in the meta store, or null if there is none or it isn't a time. */
  async function readTime(key: MetaKey): Promise<number | null> {
    const stored: unknown = await db.get('meta', key)
    const at = typeof stored === 'string' ? Date.parse(stored) : Number.NaN
    return Number.isFinite(at) ? at : null
  }

  async function saveTime(key: MetaKey, at: number): Promise<void> {
    await db.put('meta', new Date(at).toISOString(), key)
  }

  return {
    saveStep: (step) =>
      inOneTransaction(['sessions', 'presets', 'timer'], (transaction, writes) => {
        writeStep(transaction, step, writes)
      }),
    changeTags: (decide) =>
      inOneTransaction(['tags', 'sessions', 'presets', 'timer'], async (transaction, writes) => {
        const stored = await transaction.objectStore('tags').getAll()
        // No other wait between the read and the writes, so the transaction stays open.
        const { tag, step } = decide(stored)
        if (tag !== null) {
          writes.push(transaction.objectStore('tags').put(tag))
        }
        if (step !== null) {
          writeStep(transaction, step, writes)
        }
      }),
    readTimer: () => db.get('timer', TIMER_KEY),
    readPresets: () => db.getAll('presets'),
    readTags: () => db.getAll('tags'),
    readSettings: () => db.getAll('settings'),
    saveSetting: (record) =>
      inOneTransaction(['settings'], (transaction, writes) => {
        writes.push(transaction.objectStore('settings').put(record))
      }),
    deleteTimer: async () => {
      await db.delete('timer', TIMER_KEY)
    },
    // Typed as SessionRecord by the schema, but untrusted until checked.
    readSessions: async (): Promise<unknown[]> => db.getAll('sessions'),
    persistRequestedAt: () => readTime('persistRequestedAt'),
    setPersistRequestedAt: (at) => saveTime('persistRequestedAt', at),
    notificationsAskedAt: () => readTime('notificationsAskedAt'),
    setNotificationsAskedAt: (at) => saveTime('notificationsAskedAt', at),
    close: () => {
      // Closed by the app: not a reason to report.
      closed = true
      db.close()
    },
  }
}
