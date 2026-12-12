import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { openDB } from 'idb'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { asVersion1, DEEP_WORK, ONLY_POMODORO, POMODORO_PRESET } from '../testing/presets.ts'
import { POMODORO_ID } from '../timer/defaults.ts'
import { pomodoroPreset } from '../timer/presets.ts'
import { type SavedTimer, toSavedTimer } from '../timer/savedTimer.ts'
import type { SessionRecord } from '../timer/session.ts'
import { createTimerState, startTimer } from '../timer/timer.ts'
import { type ClosedReason, DB_NAME, DB_VERSION, openLogbook, TIMER_KEY, UPGRADES } from './db.ts'

/** When the tests open the database: Pomodoro, added by the version 3 upgrade, gets this time. */
const OPENED_AT = Date.parse('2026-12-10T13:00:00Z')

/** Opens the logbook on the test clock. */
function open(options: Parameters<typeof openLogbook>[0] = {}) {
  return openLogbook({ now: () => OPENED_AT, ...options })
}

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

/** Reads a store directly, around the module under test. */
async function rawAll(store: 'sessions' | 'presets' | 'timer'): Promise<unknown[]> {
  const db = await openDB(DB_NAME)
  try {
    return await db.getAll(store)
  } finally {
    db.close()
  }
}

/** A timer record: focus started at 09:00 Toronto time on 2026-12-10. */
function timerRecord(): SavedTimer {
  const at = Date.parse('2026-12-10T14:00:00Z')
  const context = { now: at, timeZone: 'America/Toronto', newId: () => 'unused' }
  return toSavedTimer(startTimer(createTimerState(ONLY_POMODORO), context).state, at)
}

describe('the logbook database (D-85)', () => {
  it('creates version 3: a sessions store keyed by id and indexed on the local date, a meta store, a timer store, and a presets store keyed by id holding Pomodoro', async () => {
    const storage = await open()
    storage.close()

    const db = await openDB(DB_NAME)
    expect(db.version).toBe(3)
    expect([...db.objectStoreNames]).toEqual(['meta', 'presets', 'sessions', 'timer'])
    const sessions = db.transaction('sessions').store
    expect(sessions.keyPath).toBe('id')
    expect([...sessions.indexNames]).toEqual(['localDate'])
    expect(sessions.index('localDate').keyPath).toBe('localDate')
    const timer = db.transaction('timer').store
    expect(timer.keyPath).toBeNull()
    expect([...timer.indexNames]).toEqual([])
    const presets = db.transaction('presets').store
    expect(presets.keyPath).toBe('id')
    expect([...presets.indexNames]).toEqual([])
    expect(await presets.getAll()).toEqual([pomodoroPreset(OPENED_AT)])
    expect(await presets.get(POMODORO_ID)).toMatchObject({ name: 'Pomodoro', focusMinutes: 25, deleted: false })
    db.close()
  })

  it('has one upgrade step per version', () => {
    expect(DB_VERSION).toBe(UPGRADES.length)
    expect(DB_VERSION).toBe(3)
  })

  it('saving the same session twice leaves one record (put, keyed by the UUID)', async () => {
    const storage = await open()
    const session = record('3f2c9a4e-0000-4000-8000-000000000001')

    await storage.saveStep({ timer: timerRecord(), sessions: [session], presets: [] })
    await storage.saveStep({ timer: timerRecord(), sessions: [session], presets: [] })
    storage.close()

    expect(await rawAll('sessions')).toEqual([session])
  })

  it("reads back a day's sessions through the local-date index", async () => {
    const storage = await open()
    await storage.saveStep({
      timer: timerRecord(),
      sessions: [record('a', '2026-12-09'), record('b', '2026-12-10'), record('c', '2026-12-10', 3000), record('d', '2026-12-11')],
      presets: [],
    })

    const today = await storage.sessionsOn('2026-12-10')
    expect(today.map((session) => session.id).sort()).toEqual(['b', 'c'])
    expect(await storage.sessionsOn('2026-12-12')).toEqual([])
    storage.close()
  })

  it('keeps when persistent storage was last requested, as a UTC time in the meta store (D-83)', async () => {
    const storage = await open()
    expect(await storage.persistRequestedAt()).toBeNull()

    const at = Date.parse('2026-12-10T15:00:00Z')
    await storage.setPersistRequestedAt(at)
    expect(await storage.persistRequestedAt()).toBe(at)
    storage.close()

    const db = await openDB(DB_NAME)
    expect(await db.get('meta', 'persistRequestedAt')).toBe('2026-12-10T15:00:00.000Z')
    db.close()
  })

  it('reopening a version 1 database keeps its sessions and meta, and adds an empty timer store and the presets store with Pomodoro (the check each new version repeats)', async () => {
    // A browser that last ran version 1 (slice 7a), with data in it: written directly, as 7a's saveSession did.
    const before = await open({ version: 1 })
    await before.setPersistRequestedAt(Date.parse('2026-12-01T12:00:00Z'))
    before.close()
    const v1 = await openDB(DB_NAME, 1)
    await v1.put('sessions', record('kept-1', '2026-12-09'))
    await v1.put('sessions', record('kept-2', '2026-12-10'))
    expect([...v1.objectStoreNames]).toEqual(['meta', 'sessions'])
    v1.close()

    // The app opens the current version, running only the upgrade steps it is missing.
    const after = await open()
    expect((await after.sessionsOn('2026-12-09')).map((session) => session.id)).toEqual(['kept-1'])
    expect((await after.sessionsOn('2026-12-10')).map((session) => session.id)).toEqual(['kept-2'])
    expect(await after.persistRequestedAt()).toBe(Date.parse('2026-12-01T12:00:00Z'))
    expect(await after.readTimer()).toBeUndefined()
    after.close()

    const db = await openDB(DB_NAME)
    expect(db.version).toBe(DB_VERSION)
    expect(await db.getAll('sessions')).toEqual([record('kept-1', '2026-12-09'), record('kept-2', '2026-12-10')])
    expect(await db.getAll('presets')).toEqual([pomodoroPreset(OPENED_AT)])
    db.close()
  })

  it('refuses a version this code has no upgrade step for', async () => {
    await expect(open({ version: 0 })).rejects.toThrow(RangeError)
    await expect(open({ version: DB_VERSION + 1 })).rejects.toThrow(RangeError)
  })
})

describe('the timer record and presets (D-86, D-87, D-93)', () => {
  it('keeps one record under one key: saving again replaces it, and it reads back exactly as stored', async () => {
    const storage = await open()
    expect(await storage.readTimer()).toBeUndefined()

    const first = timerRecord()
    await storage.saveStep({ timer: first, sessions: [], presets: [] })
    const second = { ...first, savedAt: '2026-12-10T14:05:00.000Z' }
    await storage.saveStep({ timer: second, sessions: [], presets: [] })

    expect(await storage.readTimer()).toEqual(second)
    expect(await rawAll('timer')).toEqual([second])
    storage.close()
  })

  it('reads back whatever is stored, unchecked, and deletes it', async () => {
    const storage = await open()
    const db = await openDB(DB_NAME)
    await db.put('timer', { not: 'a timer' }, TIMER_KEY)
    db.close()

    expect(await storage.readTimer()).toEqual({ not: 'a timer' })
    await storage.deleteTimer()
    expect(await storage.readTimer()).toBeUndefined()
    storage.close()
  })

  it('saves the sessions, the presets and the timer record in one transaction: if the timer record cannot be written, none is saved', async () => {
    const storage = await open()
    await storage.saveStep({ timer: timerRecord(), sessions: [], presets: [] })
    const kept = await storage.readTimer()

    // A value the browser can't store (here, one holding a function) is refused when it is written.
    const unstorable = { ...timerRecord(), savedAt: () => 'now' } as unknown as SavedTimer
    const deletedPomodoro = { ...POMODORO_PRESET, deleted: true }
    await expect(
      storage.saveStep({ timer: unstorable, sessions: [record('a'), record('b')], presets: [DEEP_WORK, deletedPomodoro] }),
    ).rejects.toThrow(expect.objectContaining({ name: 'DataCloneError' }))

    expect(await rawAll('sessions')).toEqual([])
    expect(await rawAll('presets')).toEqual([pomodoroPreset(OPENED_AT)])
    expect(await storage.readTimer()).toEqual(kept)

    // The same step again, storable this time: all of it is saved.
    await storage.saveStep({ timer: timerRecord(), sessions: [record('a'), record('b')], presets: [DEEP_WORK, deletedPomodoro] })
    expect(await rawAll('sessions')).toHaveLength(2)
    expect(await storage.readPresets()).toEqual([DEEP_WORK, deletedPomodoro].sort((a, b) => a.id.localeCompare(b.id)))
    storage.close()
  })

  it('reads back every preset record as stored, deleted ones and broken ones included, unchecked', async () => {
    const storage = await open()
    const db = await openDB(DB_NAME)
    await db.put('presets', { id: 'not-a-uuid', name: 42 })
    db.close()

    expect(await storage.readPresets()).toEqual([pomodoroPreset(OPENED_AT), { id: 'not-a-uuid', name: 42 }])
    storage.close()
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

describe('upgrading from version 1 to 2 (D-85, D-88)', () => {
  it('a version 1 connection left open (7a, which steps aside) closes at once, and the current open completes, keeping the sessions', async () => {
    const created = await open({ version: 1 })
    created.close()
    const v1 = await openDB(DB_NAME, 1)
    await v1.put('sessions', record('kept'))
    v1.close()

    // A tab still on 7a: its connection steps aside for a newer version (the same code as 7a's).
    const onClosed = vi.fn<(reason: ClosedReason) => void>()
    await open({ version: 1, onClosed })

    const onBlocked = vi.fn()
    const upgraded = await within(open({ onBlocked }), 'Opening the current version')

    expect(onClosed).toHaveBeenCalledExactlyOnceWith('newer_version')
    expect(onBlocked).not.toHaveBeenCalled()
    expect((await upgraded.sessionsOn('2026-12-10')).map((session) => session.id)).toEqual(['kept'])
    upgraded.close()
  })

  it('an older connection that does not close (a frozen tab) blocks the upgrade: says so, then carries on by itself once it closes', async () => {
    const created = await open({ version: 1 })
    created.close()
    // A connection with no handler for a newer version, so it stays open.
    const stuck = await openDB(DB_NAME, 1)
    await stuck.put('sessions', record('kept'))

    const onBlocked = vi.fn()
    let opened = false
    const opening = open({ onBlocked }).then((storage) => {
      opened = true
      return storage
    })
    await vi.waitFor(() => expect(onBlocked).toHaveBeenCalledTimes(1))
    expect(opened).toBe(false)

    stuck.close()
    const upgraded = await within(opening, 'Opening the current version once the old connection closed')
    expect(onBlocked).toHaveBeenCalledTimes(1)
    expect((await upgraded.sessionsOn('2026-12-10')).map((session) => session.id)).toEqual(['kept'])
    expect(await upgraded.readTimer()).toBeUndefined()
    upgraded.close()
  })
})

describe('upgrading from version 2 to 3 (D-85, D-91, D-93)', () => {
  it('a version 2 database with sessions, meta and a running timer record opens as version 3, keeps all three, and adds Pomodoro', async () => {
    // A browser that last ran version 2 (slice 7b), mid-session: its timer record is in 7b's format (version 1).
    const before = await open({ version: 2 })
    await before.setPersistRequestedAt(Date.parse('2026-12-01T12:00:00Z'))
    before.close()
    const running = asVersion1(timerRecord())
    const v2 = await openDB(DB_NAME, 2)
    await v2.put('sessions', record('kept-1', '2026-12-09'))
    await v2.put('timer', running, TIMER_KEY)
    expect([...v2.objectStoreNames]).toEqual(['meta', 'sessions', 'timer'])
    v2.close()

    const after = await open()
    expect((await after.sessionsOn('2026-12-09')).map((session) => session.id)).toEqual(['kept-1'])
    expect(await after.persistRequestedAt()).toBe(Date.parse('2026-12-01T12:00:00Z'))
    expect(await after.readTimer()).toEqual(running)
    expect(await after.readPresets()).toEqual([pomodoroPreset(OPENED_AT)])
    after.close()

    const db = await openDB(DB_NAME)
    expect(db.version).toBe(3)
    expect([...db.objectStoreNames]).toEqual(['meta', 'presets', 'sessions', 'timer'])
    db.close()
  })

  it('adds Pomodoro only in the upgrade: deleted, it stays deleted after reopening; removed from the store, it is not added again', async () => {
    const storage = await open()
    const deletedPomodoro = { ...pomodoroPreset(OPENED_AT), deleted: true, updatedAt: '2026-12-10T13:30:00.000Z' }
    await storage.saveStep({ timer: timerRecord(), sessions: [], presets: [DEEP_WORK, deletedPomodoro] })
    storage.close()

    const reopened = await open()
    expect(await reopened.readPresets()).toEqual([DEEP_WORK, deletedPomodoro])
    reopened.close()

    // Even gone from the store altogether (not something the app does), it is not added back on open.
    const db = await openDB(DB_NAME)
    await db.delete('presets', POMODORO_ID)
    db.close()
    const again = await open()
    expect(await again.readPresets()).toEqual([DEEP_WORK])
    again.close()
  })

  it('a version 2 connection left open (7b, which steps aside) closes at once, and the version 3 open completes', async () => {
    const created = await open({ version: 2 })
    created.close()
    const v2 = await openDB(DB_NAME, 2)
    await v2.put('sessions', record('kept'))
    v2.close()

    // A tab still on 7b: its connection steps aside for a newer version (the same code as 7b's).
    const onClosed = vi.fn<(reason: ClosedReason) => void>()
    await open({ version: 2, onClosed })

    const onBlocked = vi.fn()
    const upgraded = await within(open({ onBlocked }), 'Opening version 3')

    expect(onClosed).toHaveBeenCalledExactlyOnceWith('newer_version')
    expect(onBlocked).not.toHaveBeenCalled()
    expect((await upgraded.sessionsOn('2026-12-10')).map((session) => session.id)).toEqual(['kept'])
    expect(await upgraded.readPresets()).toEqual([pomodoroPreset(OPENED_AT)])
    upgraded.close()
  })
})

describe('an open tab steps aside for a newer version (D-85)', () => {
  it('closes at once when another tab opens a newer version, so that open is not blocked, and says why', async () => {
    const onClosed = vi.fn<(reason: ClosedReason) => void>()
    const storage = await open({ onClosed })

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
    await open({ onClosed })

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
    const storage = await open({ onClosed })
    storage.close()

    // A newer version now opens with nothing to close.
    const newer = await openDB(DB_NAME, DB_VERSION + 1, { upgrade() {} })
    newer.close()
    expect(onClosed).not.toHaveBeenCalled()
  })
})
