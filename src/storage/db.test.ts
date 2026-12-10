import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { openDB } from 'idb'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SessionRecord } from '../timer/session.ts'
import { type ClosedReason, DB_NAME, DB_VERSION, openLogbook, UPGRADES } from './db.ts'

// A fresh, empty in-memory IndexedDB for every test.
beforeEach(() => {
  globalThis.indexedDB = new IDBFactory()
})

/** A counted 25-minute session started at 09:00 Toronto time on `localDate`. */
function record(id: string, localDate = '2026-12-10', focusedSeconds = 1500): SessionRecord {
  const start = Date.parse(`${localDate}T14:00:00Z`)
  const end = new Date(start + focusedSeconds * 1000).toISOString()
  return {
    id,
    tagId: null,
    startedAt: new Date(start).toISOString(),
    endedAt: end,
    localDate,
    timeZone: 'America/Toronto',
    utcOffsetMinutes: -300,
    plannedMinutes: 25,
    focusedSeconds,
    stretches: [{ start: new Date(start).toISOString(), end }],
    outcome: 'completed',
  }
}

/** Reads the database directly, around the module under test. */
async function rawSessions(): Promise<unknown[]> {
  const db = await openDB(DB_NAME)
  try {
    return await db.getAll('sessions')
  } finally {
    db.close()
  }
}

describe('the logbook database (D-85)', () => {
  it('creates version 1 with a sessions store keyed by id, indexed on the local date, and a meta store', async () => {
    const storage = await openLogbook()
    storage.close()

    const db = await openDB(DB_NAME)
    expect(db.version).toBe(1)
    expect([...db.objectStoreNames]).toEqual(['meta', 'sessions'])
    const sessions = db.transaction('sessions').store
    expect(sessions.keyPath).toBe('id')
    expect([...sessions.indexNames]).toEqual(['localDate'])
    expect(sessions.index('localDate').keyPath).toBe('localDate')
    db.close()
  })

  it('has one upgrade step per version', () => {
    expect(DB_VERSION).toBe(UPGRADES.length)
    expect(DB_VERSION).toBe(1)
  })

  it('saving the same session twice leaves one record (put, keyed by the UUID)', async () => {
    const storage = await openLogbook()
    const session = record('3f2c9a4e-0000-4000-8000-000000000001')

    await storage.saveSession(session)
    await storage.saveSession(session)
    storage.close()

    expect(await rawSessions()).toEqual([session])
  })

  it("reads back a day's sessions through the local-date index", async () => {
    const storage = await openLogbook()
    await storage.saveSession(record('a', '2026-12-09'))
    await storage.saveSession(record('b', '2026-12-10'))
    await storage.saveSession(record('c', '2026-12-10', 3000))
    await storage.saveSession(record('d', '2026-12-11'))

    const today = await storage.sessionsOn('2026-12-10')
    expect(today.map((session) => session.id).sort()).toEqual(['b', 'c'])
    expect(await storage.sessionsOn('2026-12-12')).toEqual([])
    storage.close()
  })

  it('keeps when persistent storage was last requested, as a UTC time in the meta store (D-83)', async () => {
    const storage = await openLogbook()
    expect(await storage.persistRequestedAt()).toBeNull()

    const at = Date.parse('2026-12-10T15:00:00Z')
    await storage.setPersistRequestedAt(at)
    expect(await storage.persistRequestedAt()).toBe(at)
    storage.close()

    const db = await openDB(DB_NAME)
    expect(await db.get('meta', 'persistRequestedAt')).toBe('2026-12-10T15:00:00.000Z')
    db.close()
  })

  it('reopening a version 1 database keeps its sessions and meta (the check each new version repeats)', async () => {
    // A browser that last ran version 1, with data in it.
    const before = await openLogbook({ version: 1 })
    await before.saveSession(record('kept-1', '2026-12-09'))
    await before.saveSession(record('kept-2', '2026-12-10'))
    await before.setPersistRequestedAt(Date.parse('2026-12-01T12:00:00Z'))
    before.close()

    // The app opens the current version, running any upgrade steps it needs.
    const after = await openLogbook()
    expect((await after.sessionsOn('2026-12-09')).map((session) => session.id)).toEqual(['kept-1'])
    expect((await after.sessionsOn('2026-12-10')).map((session) => session.id)).toEqual(['kept-2'])
    expect(await after.persistRequestedAt()).toBe(Date.parse('2026-12-01T12:00:00Z'))
    after.close()

    const db = await openDB(DB_NAME)
    expect(db.version).toBe(DB_VERSION)
    db.close()
  })

  it('refuses a version this code has no upgrade step for', async () => {
    await expect(openLogbook({ version: 0 })).rejects.toThrow(RangeError)
    await expect(openLogbook({ version: DB_VERSION + 1 })).rejects.toThrow(RangeError)
  })
})

/**
 * Fails if `promise` hasn't settled within `ms`, so an open or a delete that a
 * tab blocks fails fast instead of at the test timeout.
 */
async function within<T>(promise: Promise<T>, what: string, ms = 500): Promise<T> {
  let timeout: ReturnType<typeof setTimeout> | undefined
  const tooLong = new Promise<never>((_resolve, reject) => {
    timeout = setTimeout(() => reject(new Error(`${what} was still blocked after ${ms} ms.`)), ms)
  })
  try {
    return await Promise.race([promise, tooLong])
  } finally {
    clearTimeout(timeout)
  }
}

describe('an open tab steps aside for a newer version (D-85)', () => {
  it('closes at once when another tab opens a newer version, so that open is not blocked, and says why', async () => {
    const onClosed = vi.fn<(reason: ClosedReason) => void>()
    const storage = await openLogbook({ onClosed })

    // Another tab, on a newer version of the app (an empty step in the test, not in UPGRADES).
    let blocked = false
    const newer = await within(
      openDB(DB_NAME, DB_VERSION + 1, {
        upgrade() {},
        blocked() {
          blocked = true
        },
      }),
      `Opening version ${DB_VERSION + 1}`,
    )

    expect(blocked).toBe(false)
    expect(newer.version).toBe(DB_VERSION + 1)
    expect(onClosed).toHaveBeenCalledExactlyOnceWith('newer_version')
    await expect(storage.sessionsOn('2026-12-10')).rejects.toThrow()
    newer.close()
  })

  it('closes when the database is deleted, and says the browser closed it', async () => {
    const onClosed = vi.fn<(reason: ClosedReason) => void>()
    await openLogbook({ onClosed })

    let blocked = false
    const deleting = globalThis.indexedDB.deleteDatabase(DB_NAME)
    deleting.addEventListener('blocked', () => {
      blocked = true
    })
    await within(
      new Promise((resolve) => deleting.addEventListener('success', resolve)),
      'Deleting the database',
    )

    expect(blocked).toBe(false)
    expect(onClosed).toHaveBeenCalledExactlyOnceWith('closed_by_browser')
  })

  it('does not report its own close', async () => {
    const onClosed = vi.fn<(reason: ClosedReason) => void>()
    const storage = await openLogbook({ onClosed })
    storage.close()

    // A newer version now opens with nothing to close.
    const newer = await openDB(DB_NAME, DB_VERSION + 1, { upgrade() {} })
    newer.close()
    expect(onClosed).not.toHaveBeenCalled()
  })
})
