/**
 * The browser database (spec 10, D-84, D-85): one IndexedDB database,
 * `logbook`, with one store per kind of record. This is the only file that
 * imports `idb`; the rest of the app reaches storage through the
 * LogbookStorage interface it returns, and the timer logic never imports it.
 */

import { type DBSchema, type IDBPDatabase, type IDBPTransaction, openDB, type StoreNames, unwrap } from 'idb'
import type { LivingNote } from '../timer/notes.ts'
import type { StoredNow } from '../timer/noteSaving.ts'
import { orderFromTime, type Preset, pomodoroPreset } from '../timer/presets.ts'
import type { SavedTimer } from '../timer/savedTimer.ts'
import type { SessionRecord } from '../timer/session.ts'
import type { SettingRecord } from '../timer/settings.ts'
import type { Tag } from '../timer/tags.ts'
import { parseUtcSecond } from '../timer/validation.ts'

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
   * Counted sessions in the spec 10.1 shape, keyed by their UUID (D-16),
   * deleted ones included (D-148), with an index on the local date. Nothing
   * reads through the index since slice 14a reads them all (D-135); it stays,
   * since removing it needs an upgrade. A session saved before version 6 has no
   * task name, note, deleted flag or time of change, and is left as it is.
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
  /**
   * Living notes, one per task name, keyed by the name in the form names are
   * compared in (D-147), emptied ones included (D-173). Typed as unknown
   * because what is read back is untrusted until checked (checkStoredNotes);
   * the app writes LivingNote records.
   */
  notes: { key: string; value: unknown }
}

type UpgradeTransaction = IDBPTransaction<LogbookSchema, StoreNames<LogbookSchema>[], 'versionchange'>

/** One upgrade step. `at` is when the upgrade runs, in milliseconds, for the records a step adds. */
type UpgradeStep = (db: IDBPDatabase<LogbookSchema>, transaction: UpgradeTransaction, at: number) => void

/**
 * Runs the part of an upgrade step that has to wait, for a read say. Nothing
 * outside waits for it: the browser commits the upgrade once no request is
 * left, whatever happened in between. So if `work` fails at any point, the
 * whole upgrade is undone here: the database stays at its old version with
 * every record as it was, and the open fails.
 */
function undoIfItFails(transaction: UpgradeTransaction, work: () => Promise<void>): void {
  work().catch(() => {
    try {
      transaction.abort()
    } catch {
      // The browser has already undone it: a write it refused does that by itself.
    }
  })
}

/** Pomodoro as version 3 has always written it: with no order, which version 6 gives every preset. */
function pomodoroAtVersion3(at: number): Omit<Preset, 'order'> {
  const { order: _order, ...pomodoro } = pomodoroPreset(at)
  return pomodoro
}

/**
 * A stored preset with its place in the list, which is where it was until now:
 * the order they were added (D-151). Nothing else changes, its updatedAt
 * included. Null for a record with no createdAt that can be read, which stays
 * as it is; it fails the preset checks either way.
 */
function withOrder(record: unknown): unknown {
  if (typeof record !== 'object' || record === null || !('createdAt' in record)) {
    return null
  }
  const { createdAt } = record
  return typeof createdAt === 'string' && parseUtcSecond(createdAt) !== null ? { ...record, order: orderFromTime(createdAt) } : null
}

/**
 * One step per database version, in order: UPGRADES[0] makes version 1,
 * UPGRADES[1] turns version 1 into version 2, and so on. A browser on an
 * older version runs only the steps it is missing, so existing records stay.
 * Steps are never changed once released: a change is a new step. Each slice
 * adds the store it first needs (D-85): `timer` (7b), `presets` (8), `tags`
 * (9), `settings` (10a), `notes` (R1). Version 7 (R6a) adds none.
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
    presets.put(pomodoroAtVersion3(at)).catch(() => undefined)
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
  // Version 6 (slice R1): living notes keyed by their task's name as names are compared, with no records (D-147),
  // and a place in the list for every preset, deleted ones included (D-151). It also ships saved timer format
  // version 4 (D-95, D-147), which needs nothing here, and new session fields, which old sessions do without.
  (db, transaction) => {
    db.createObjectStore('notes', { keyPath: 'key' })
    undoIfItFails(transaction, async () => {
      const presets = transaction.objectStore('presets')
      // After version 3's Pomodoro in a new database: requests in one transaction run in order.
      const ordered = (await presets.getAll()).map(withOrder).filter((record) => record !== null)
      // Each in its own async function, so a write refused at once doesn't leave the ones before it unhandled.
      await Promise.all(
        ordered.map(async (record) => {
          await presets.put(record)
        }),
      )
    })
  },
  // Version 7 (slice R6a): nothing to change. It ships saved timer format version 5 (D-95, D-178); older timers and
  // living notes are read as they are.
  () => undefined,
]

/** The version this code expects: one per upgrade step. */
export const DB_VERSION = UPGRADES.length

/**
 * The notes in one timer step, decided inside its transaction from what is
 * stored then (D-178): what to read, and what to write once it is read. The
 * rules are in timer/noteSaving.ts.
 */
export interface NotesInStep {
  /** The living notes and the sessions to read again, by key and by ID. */
  readonly noteKeys: readonly string[]
  readonly sessionIds: readonly string[]
  /**
   * For a step that replaces a saved timer that was never read (D-176): that
   * record is read here after all, for what was written while a name waited.
   * Returns the keys of the living notes that is decided from.
   */
  readonly noteKeysForTimer?: (record: unknown) => readonly string[]
  /** Every session is read too: one saved now was renamed or deleted while it waited, and the others decide what becomes of its task's note (D-179). */
  readonly allSessions?: boolean
  /**
   * What to write: the living notes, and the sessions, the step's own ones
   * included. Must not wait for anything, or the transaction would close
   * under it.
   */
  readonly decide: (stored: StoredNow) => { readonly notes: readonly LivingNote[]; readonly sessions: readonly SessionRecord[] }
}

/**
 * What one timer step saves: the timer record, any counted sessions not saved
 * yet (oldest first), the presets changed since the last save (D-93), and the
 * notes (D-178).
 */
export interface StepToSave {
  readonly timer: SavedTimer
  readonly sessions: readonly SessionRecord[]
  readonly presets: readonly Preset[]
  /**
   * The tag on the card, after the browser cleared the database (D-176): put
   * back if no tag is stored under its ID, a deleted one included.
   */
  readonly tag?: Tag
  /** Left out when there is nothing to write about the notes. */
  readonly notes?: NotesInStep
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

/**
 * What a session change writes, decided inside its transaction from the
 * record stored then (D-148): the record to put in its place, or null to
 * write nothing (a refused change, or one that changes nothing).
 */
export type SessionWrite = SessionRecord | null

/** What is read around a session that changes, to decide what the change does to its task's living note (D-179). */
export interface AroundSessionChange {
  /** The living notes, by key. */
  readonly noteKeys: readonly string[]
  /**
   * The sessions: all of them, or those from this local date on, or none.
   * Reading thousands takes a while, and a letter in a note doesn't need them.
   */
  readonly sessions: 'all' | { readonly from: string } | 'none'
  /** The saved timer, for the name on the card, in a tab that doesn't have the timer. */
  readonly timer: boolean
}

/** What is stored around it as the transaction runs, unchecked. */
export interface StoredAround {
  readonly notes: readonly unknown[]
  readonly sessions: readonly unknown[]
  readonly timer?: unknown
}

/**
 * The living notes that change with a session (D-179), decided and written in
 * the same transaction: both are saved, or neither. Only asked for once there
 * is a session to write. Neither part may wait for anything, or the
 * transaction would close under it.
 */
export interface NotesWithSession {
  readonly needs: () => AroundSessionChange
  readonly decide: (around: StoredAround) => readonly LivingNote[]
}

/** What the app can do with the database. */
export interface LogbookStorage {
  /**
   * Saves a timer step in one transaction over the sessions, presets, notes
   * and timer stores (D-86, D-93, D-178): all of it is saved together or not
   * at all, so a crash can't leave a session saved with the timer still
   * running, a preset changed with the timer record still naming the one
   * before, or a session saved without its note.
   * Sessions and presets are keyed by their UUID with `put`, so saving one
   * again leaves one record (D-16, D-85).
   */
  readonly saveStep: (step: StepToSave) => Promise<void>
  /**
   * Saves counted sessions on their own, in one transaction, and leaves the
   * stored timer alone: it couldn't be read, so nothing is written over it
   * before the first Start (D-176).
   */
  readonly saveSessions: (sessions: readonly SessionRecord[]) => Promise<void>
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
  /**
   * Changes one saved session in one transaction (D-148): reads the record
   * stored under `sessionId` again, unchecked (undefined if there is none),
   * hands it to `decide`, and saves what it returns in its place. As with
   * changeTags, the rules run against what is stored at that moment, and
   * `decide` must not wait for anything. With `notes`, what the change does to
   * the living notes is decided and saved with it (D-179). Rejects if it can't
   * be saved, or if anything it is given throws.
   */
  readonly changeSession: (sessionId: string, decide: (stored: unknown) => SessionWrite, notes?: NotesWithSession) => Promise<void>
  /** Every living note exactly as stored, emptied ones included, unchecked (D-147, D-173). */
  readonly readNotes: () => Promise<unknown[]>
  /** Saves one living note in one transaction, replacing the one with its key (D-147). */
  readonly saveNote: (note: LivingNote) => Promise<void>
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
      // The open reports an upgrade that was undone; the transaction's own promise would report it a second time.
      transaction.done.catch(() => undefined)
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

  /** What the notes in a step are decided from, read in its own transaction. */
  async function readForNotes(transaction: WriteTransaction, { noteKeys, sessionIds, noteKeysForTimer, allSessions }: NotesInStep): Promise<StoredNow> {
    const timer = noteKeysForTimer === undefined ? undefined : await readReplaced(transaction)
    const keys = new Set([...noteKeys, ...(noteKeysForTimer?.(timer) ?? [])])
    const [notes, sessions, around] = await Promise.all([
      readNotesUnder(transaction, [...keys]),
      Promise.all(sessionIds.map((id) => transaction.objectStore('sessions').get(id))),
      allSessions === true ? transaction.objectStore('sessions').getAll() : [],
    ])
    return { notes, sessions: sessions.filter((session) => session !== undefined), around, timer }
  }

  /** The living notes stored under these keys, those there are. */
  async function readNotesUnder(transaction: WriteTransaction, keys: readonly string[]): Promise<readonly unknown[]> {
    const notes = await Promise.all(keys.map((key) => transaction.objectStore('notes').get(key)))
    return notes.filter((note) => note !== undefined)
  }

  /** What is stored around a session that changes, read in its own transaction. */
  async function readAround(transaction: WriteTransaction, { noteKeys, sessions, timer }: AroundSessionChange): Promise<StoredAround> {
    const store = transaction.objectStore('sessions')
    const [notes, others, saved] = await Promise.all([
      readNotesUnder(transaction, noteKeys),
      sessions === 'all' ? store.getAll() : sessions === 'none' ? [] : store.index('localDate').getAll(IDBKeyRange.lowerBound(sessions.from)),
      timer ? transaction.objectStore('timer').get(TIMER_KEY) : undefined,
    ])
    return { notes, sessions: others, timer: saved }
  }

  /**
   * The saved timer that this transaction writes over, or undefined if it
   * can't be read here either: it is replaced all the same (D-176), so that
   * failure doesn't undo the transaction.
   */
  function readReplaced(transaction: WriteTransaction): Promise<unknown> {
    return new Promise((resolve) => {
      const request = unwrap(transaction.objectStore('timer')).get(TIMER_KEY)
      request.onsuccess = () => resolve(request.result)
      request.onerror = (event) => {
        event.preventDefault()
        event.stopPropagation()
        resolve(undefined)
      }
    })
  }

  /** Queues a timer step's writes in `transaction`. The only waits are its own reads, so the transaction stays open. */
  async function writeStep(transaction: WriteTransaction, step: StepToSave, writes: Promise<unknown>[]): Promise<void> {
    const { timer, presets } = step
    const decided = step.notes === undefined ? null : step.notes.decide(await readForNotes(transaction, step.notes))
    const sessions = decided?.sessions ?? step.sessions
    for (const note of decided?.notes ?? []) {
      writes.push(transaction.objectStore('notes').put(note))
    }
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
    saveStep: (step) => {
      const { tag } = step
      const stores: StoreNames<LogbookSchema>[] = ['sessions', 'presets', 'timer', ...(step.notes === undefined ? [] : ['notes' as const])]
      return tag === undefined
        ? inOneTransaction(stores, (transaction, writes) => writeStep(transaction, step, writes))
        : inOneTransaction(['tags', ...stores], async (transaction, writes) => {
            const tags = transaction.objectStore('tags')
            // No wait but for reads in this transaction, so it stays open.
            if ((await tags.getKey(tag.id)) === undefined) {
              writes.push(tags.put(tag))
            }
            await writeStep(transaction, step, writes)
          })
    },
    saveSessions: (sessions) =>
      inOneTransaction(['sessions'], (transaction, writes) => {
        for (const session of sessions) {
          writes.push(transaction.objectStore('sessions').put(session))
        }
      }),
    changeTags: (decide) =>
      inOneTransaction(['tags', 'sessions', 'presets', 'notes', 'timer'], async (transaction, writes) => {
        const stored = await transaction.objectStore('tags').getAll()
        // No wait but for reads in this transaction, so it stays open.
        const { tag, step } = decide(stored)
        if (tag !== null) {
          writes.push(transaction.objectStore('tags').put(tag))
        }
        if (step !== null) {
          await writeStep(transaction, step, writes)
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
    changeSession: (sessionId, decide, notes) =>
      inOneTransaction(notes === undefined ? ['sessions'] : ['sessions', 'notes', 'timer'], async (transaction, writes) => {
        const sessions = transaction.objectStore('sessions')
        // No wait but for reads in this transaction, so it stays open.
        const record = decide(await sessions.get(sessionId))
        if (record === null) {
          return
        }
        const changed = notes === undefined ? [] : notes.decide(await readAround(transaction, notes.needs()))
        writes.push(sessions.put(record))
        for (const note of changed) {
          writes.push(transaction.objectStore('notes').put(note))
        }
      }),
    readNotes: () => db.getAll('notes'),
    saveNote: (note) =>
      inOneTransaction(['notes'], (transaction, writes) => {
        writes.push(transaction.objectStore('notes').put(note))
      }),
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
