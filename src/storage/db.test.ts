import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { openDB } from 'idb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { asVersion1, asVersion2, asVersion3, DEEP_WORK, ONLY_POMODORO, POMODORO_PRESET, withoutOrder } from '../testing/presets.ts'
import { asVersion5Session } from '../testing/sessions.ts'
import { AZ_104, READING_DELETED, tagRecord, WRITING } from '../testing/tags.ts'
import { POMODORO_ID } from '../timer/defaults.ts'
import { livingNote } from '../timer/notes.ts'
import { checkStoredPresets, type Preset, pomodoroPreset } from '../timer/presets.ts'
import { type SavedTimer, toSavedTimer } from '../timer/savedTimer.ts'
import type { SessionRecord } from '../timer/session.ts'
import { addTag, checkStoredTags, type Tag, TAG_WORDS } from '../timer/tags.ts'
import { createTimerState, setTag, startTimer } from '../timer/timer.ts'
import { type ClosedReason, DB_NAME, DB_VERSION, type LogbookStorage, openLogbook, type TagWrite, TIMER_KEY, UPGRADES } from './db.ts'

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
    taskName: '',
    tagId: null,
    note: '',
    deleted: false,
    changedAt: null,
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

/** The saved sessions with this local date, from readSessions (the tests' stand-in for the old by-date read). */
async function sessionsOn(storage: LogbookStorage, localDate: string): Promise<SessionRecord[]> {
  return ((await storage.readSessions()) as SessionRecord[]).filter((session) => session.localDate === localDate)
}

/** Reads a store directly, around the module under test. */
async function rawAll(store: 'sessions' | 'presets' | 'timer' | 'tags' | 'meta' | 'settings' | 'notes'): Promise<unknown[]> {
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
  it('creates version 7: a sessions store keyed by id and indexed on the local date, a meta store, a timer store, a presets store keyed by id holding Pomodoro, an empty tags store keyed by id, an empty settings store keyed by name, and an empty notes store keyed by key', async () => {
    const storage = await open()
    storage.close()

    const db = await openDB(DB_NAME)
    expect(db.version).toBe(7)
    expect([...db.objectStoreNames]).toEqual(['meta', 'notes', 'presets', 'sessions', 'settings', 'tags', 'timer'])
    const notes = db.transaction('notes').store
    expect(notes.keyPath).toBe('key')
    expect([...notes.indexNames]).toEqual([])
    expect(await notes.getAll()).toEqual([])
    const settings = db.transaction('settings').store
    expect(settings.keyPath).toBe('name')
    expect([...settings.indexNames]).toEqual([])
    // No default records: a missing record means the default (D-114).
    expect(await settings.getAll()).toEqual([])
    const tags = db.transaction('tags').store
    expect(tags.keyPath).toBe('id')
    expect([...tags.indexNames]).toEqual([])
    expect(await tags.getAll()).toEqual([])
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
    expect(DB_VERSION).toBe(7)
  })

  it('saving the same session twice leaves one record (put, keyed by the UUID)', async () => {
    const storage = await open()
    const session = record('3f2c9a4e-0000-4000-8000-000000000001')

    await storage.saveStep({ timer: timerRecord(), sessions: [session], presets: [] })
    await storage.saveStep({ timer: timerRecord(), sessions: [session], presets: [] })
    storage.close()

    expect(await rawAll('sessions')).toEqual([session])
  })

  it('reads back every saved session, every date, exactly as stored and unchecked (D-135)', async () => {
    const storage = await open()
    expect(await storage.readSessions()).toEqual([])
    const sessions = [record('a', '2026-12-09'), record('b', '2026-12-10'), record('c', '2026-12-10', 3000), record('d', '2026-12-11')]
    await storage.saveStep({ timer: timerRecord(), sessions, presets: [] })
    // One that would fail the session checks is handed back as it is: the session log checks it (D-127).
    const broken = { ...record('e'), stretches: 'not a list', extra: 'kept' }
    const raw = await openDB(DB_NAME)
    await raw.put('sessions', broken)
    raw.close()

    const read = await storage.readSessions()
    expect([...read].sort((x, y) => String((x as SessionRecord).id).localeCompare(String((y as SessionRecord).id)))).toEqual([...sessions, broken])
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

  it('keeps when the notification permission was asked for, next to it in the meta store, with no upgrade (D-113)', async () => {
    const storage = await open()
    expect(await storage.notificationsAskedAt()).toBeNull()
    await storage.setPersistRequestedAt(Date.parse('2026-12-10T15:00:00Z'))

    const at = Date.parse('2026-12-18T09:30:00Z')
    await storage.setNotificationsAskedAt(at)
    expect(await storage.notificationsAskedAt()).toBe(at)
    // Each key keeps its own time.
    expect(await storage.persistRequestedAt()).toBe(Date.parse('2026-12-10T15:00:00Z'))
    storage.close()

    const db = await openDB(DB_NAME)
    expect(db.version).toBe(DB_VERSION)
    expect(await db.get('meta', 'notificationsAskedAt')).toBe('2026-12-18T09:30:00.000Z')
    // A value that isn't a time reads as never asked.
    await db.put('meta', 'soon', 'notificationsAskedAt')
    db.close()
    const again = await open()
    expect(await again.notificationsAskedAt()).toBeNull()
    again.close()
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
    expect((await sessionsOn(after, '2026-12-09')).map((session) => session.id)).toEqual(['kept-1'])
    expect((await sessionsOn(after, '2026-12-10')).map((session) => session.id)).toEqual(['kept-2'])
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

  it('saves sessions on their own and leaves the timer record alone, whatever it is (D-176)', async () => {
    const storage = await open()
    const db = await openDB(DB_NAME)
    await db.put('timer', { not: 'a timer' }, TIMER_KEY)
    db.close()
    await storage.saveSessions([record('a'), record('b')])
    expect(await rawAll('sessions')).toEqual([record('a'), record('b')])
    expect(await storage.readTimer()).toEqual({ not: 'a timer' })
    storage.close()
  })

  it('puts the tag on the card back with a step only if none is stored under its ID (D-176)', async () => {
    const storage = await open()
    const step = { timer: timerRecord(), sessions: [], presets: [] }
    await storage.saveStep({ ...step, tag: AZ_104 })
    expect(await storage.readTags()).toEqual([AZ_104])
    const db = await openDB(DB_NAME)
    await db.put('tags', { ...AZ_104, deleted: true })
    db.close()
    await storage.saveStep({ ...step, tag: AZ_104 })
    expect(await storage.readTags()).toEqual([{ ...AZ_104, deleted: true }])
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
    expect((await sessionsOn(upgraded, '2026-12-10')).map((session) => session.id)).toEqual(['kept'])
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
    expect((await sessionsOn(upgraded, '2026-12-10')).map((session) => session.id)).toEqual(['kept'])
    expect(await upgraded.readTimer()).toBeUndefined()
    upgraded.close()
  })
})

describe('upgrading from version 2 to 3 (D-85, D-91, D-93)', () => {
  it('a version 2 database with sessions, meta and a running timer record opens as the current version, keeps all three, and adds Pomodoro', async () => {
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
    expect((await sessionsOn(after, '2026-12-09')).map((session) => session.id)).toEqual(['kept-1'])
    expect(await after.persistRequestedAt()).toBe(Date.parse('2026-12-01T12:00:00Z'))
    expect(await after.readTimer()).toEqual(running)
    expect(await after.readPresets()).toEqual([pomodoroPreset(OPENED_AT)])
    after.close()

    const db = await openDB(DB_NAME)
    expect(db.version).toBe(DB_VERSION)
    expect([...db.objectStoreNames]).toEqual(['meta', 'notes', 'presets', 'sessions', 'settings', 'tags', 'timer'])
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
    expect((await sessionsOn(upgraded, '2026-12-10')).map((session) => session.id)).toEqual(['kept'])
    expect(await upgraded.readPresets()).toEqual([pomodoroPreset(OPENED_AT)])
    upgraded.close()
  })
})

/** Every store's records at whatever version the database has, read directly, keys included (the timer and meta stores have no key path). */
async function everything(): Promise<Record<string, [unknown, unknown][]>> {
  const db = await openDB(DB_NAME)
  try {
    const all: Record<string, [unknown, unknown][]> = {}
    for (const name of db.objectStoreNames) {
      const store = db.transaction(name).store
      const keys = await store.getAllKeys()
      const values = await store.getAll()
      all[name] = keys.map((key, index) => [key, values[index]])
    }
    return all
  } finally {
    db.close()
  }
}

describe('upgrading from version 3 to 4 (D-85, D-104)', () => {
  it('a version 3 database (slice 8b) mid-session, with sessions, meta, presets (one deleted, one broken) and a version 2 timer record: every record is unchanged, and an empty tags store is added', async () => {
    // As 8b left it: version 3, a session saved, a preset added and Pomodoro deleted, a broken record someone wrote in the Console, and a focus session under way.
    ;(await open({ version: 3 })).close()
    const running = asVersion2(timerRecord())
    expect(running).toMatchObject({ version: 2, state: { timer: { mode: 'focus', tagId: null, countdown: { status: 'running' } } } })
    const v3 = await openDB(DB_NAME, 3)
    await v3.put('sessions', record('3f2c9a4e-0000-4000-8000-000000000001', '2026-12-09'))
    await v3.put('sessions', record('3f2c9a4e-0000-4000-8000-000000000002', '2026-12-10', 3000))
    await v3.put('meta', '2026-12-01T12:00:00.000Z', 'persistRequestedAt')
    await v3.put('presets', { ...pomodoroPreset(OPENED_AT), deleted: true, updatedAt: '2026-12-10T13:30:00.000Z' })
    await v3.put('presets', DEEP_WORK)
    await v3.put('presets', { id: '00000000-0000-4000-8000-0000000000bb', name: 42, focusMinutes: 'long' })
    await v3.put('timer', running, TIMER_KEY)
    expect([...v3.objectStoreNames]).toEqual(['meta', 'presets', 'sessions', 'timer'])
    v3.close()
    const before = await everything()

    const after = await open({ version: 4 })
    expect(await after.readTags()).toEqual([])
    expect(await after.readTimer()).toEqual(running)
    after.close()

    const upgraded = await everything()
    expect(upgraded).toEqual({ ...before, tags: [] })
    const db = await openDB(DB_NAME)
    expect(db.version).toBe(4)
    expect([...db.objectStoreNames]).toEqual(['meta', 'presets', 'sessions', 'tags', 'timer'])
    db.close()
  })

  it('a version 3 connection left open (8b, which steps aside) closes at once, and the version 4 open completes', async () => {
    ;(await open({ version: 3 })).close()
    const v3 = await openDB(DB_NAME, 3)
    await v3.put('sessions', record('kept'))
    v3.close()

    // A tab still on 8b: its connection steps aside for a newer version (the same code as 8b's).
    const onClosed = vi.fn<(reason: ClosedReason) => void>()
    await open({ version: 3, onClosed })

    const onBlocked = vi.fn()
    const upgraded = await within(open({ version: 4, onBlocked }), 'Opening version 4')

    expect(onClosed).toHaveBeenCalledExactlyOnceWith('newer_version')
    expect(onBlocked).not.toHaveBeenCalled()
    expect((await sessionsOn(upgraded, '2026-12-10')).map((session) => session.id)).toEqual(['kept'])
    expect(await upgraded.readTags()).toEqual([])
    upgraded.close()
  })

  it('an 8b tab can no longer open the database once it is version 4', async () => {
    ;(await open()).close()
    await expect(open({ version: 3 })).rejects.toThrow(expect.objectContaining({ name: 'VersionError' }))
  })
})

/** A focus session with AZ-104 study chosen, started at 09:00 Toronto time on 2026-12-10, in the saved timer's format version 3 (D-104), as slices 9a to 16 stored it. */
function taggedTimerRecord(): unknown {
  const at = Date.parse('2026-12-10T14:00:00Z')
  const context = { now: at, timeZone: 'America/Toronto', newId: () => 'unused' }
  const tagged = setTag(createTimerState(ONLY_POMODORO), AZ_104.id, [AZ_104], context).state
  return asVersion3(toSavedTimer(startTimer(tagged, context).state, at))
}

describe('upgrading from version 4 to 5 (D-85, D-114)', () => {
  it('a version 4 database (slice 9c) mid-session with a tag, with sessions, meta, presets (one deleted, one broken), tags (one deleted) and a format 3 timer record: every record is unchanged but for the order of the presets, and empty settings and notes stores are added', async () => {
    // As 9c left it: version 4, two sessions saved, Pomodoro deleted and a preset added, a broken preset written in
    // the Console, a tag in use and a deleted one, and a focus session with that tag under way.
    ;(await open({ version: 4 })).close()
    const running = taggedTimerRecord()
    expect(running).toMatchObject({ version: 3, state: { tagId: AZ_104.id, timer: { mode: 'focus', countdown: { status: 'running' } } } })
    const v4 = await openDB(DB_NAME, 4)
    await v4.put('sessions', record('3f2c9a4e-0000-4000-8000-000000000001', '2026-12-09'))
    await v4.put('sessions', { ...record('3f2c9a4e-0000-4000-8000-000000000002', '2026-12-10', 3000), tagId: AZ_104.id })
    await v4.put('meta', '2026-12-01T12:00:00.000Z', 'persistRequestedAt')
    const deletedPomodoro = { ...withoutOrder(pomodoroPreset(OPENED_AT)), deleted: true, updatedAt: '2026-12-10T13:30:00.000Z' }
    const brokenPreset = { id: '00000000-0000-4000-8000-0000000000bb', name: 42, focusMinutes: 'long' }
    await v4.put('presets', deletedPomodoro)
    await v4.put('presets', withoutOrder(DEEP_WORK))
    await v4.put('presets', brokenPreset)
    await v4.put('tags', AZ_104)
    await v4.put('tags', READING_DELETED)
    await v4.put('timer', running, TIMER_KEY)
    expect([...v4.objectStoreNames]).toEqual(['meta', 'presets', 'sessions', 'tags', 'timer'])
    v4.close()
    const before = await everything()
    expect(before.tags).toHaveLength(2)
    expect(before.presets).toHaveLength(3)

    const after = await open()
    expect(await after.readSettings()).toEqual([])
    expect(await after.readTimer()).toEqual(running)
    expect(await after.readTags()).toEqual([AZ_104, READING_DELETED])
    after.close()

    const upgraded = await everything()
    const presets = [brokenPreset, DEEP_WORK, { ...deletedPomodoro, order: OPENED_AT / 1000 }].map((preset) => [preset.id, preset])
    expect(upgraded).toEqual({ ...before, presets, settings: [], notes: [] })
    const db = await openDB(DB_NAME)
    expect(db.version).toBe(7)
    expect([...db.objectStoreNames]).toEqual(['meta', 'notes', 'presets', 'sessions', 'settings', 'tags', 'timer'])
    db.close()
  })

  it('a version 4 connection left open (9c, which steps aside) closes at once, and the version 5 open completes', async () => {
    ;(await open({ version: 4 })).close()
    const v4 = await openDB(DB_NAME, 4)
    await v4.put('sessions', record('kept'))
    v4.close()

    // A tab still on 9c: its connection steps aside for a newer version (the same code as 9c's).
    const onClosed = vi.fn<(reason: ClosedReason) => void>()
    await open({ version: 4, onClosed })

    const onBlocked = vi.fn()
    const upgraded = await within(open({ onBlocked }), 'Opening version 5')

    expect(onClosed).toHaveBeenCalledExactlyOnceWith('newer_version')
    expect(onBlocked).not.toHaveBeenCalled()
    expect((await sessionsOn(upgraded, '2026-12-10')).map((session) => session.id)).toEqual(['kept'])
    expect(await upgraded.readSettings()).toEqual([])
    upgraded.close()
  })

  it('a 9c tab can no longer open the database once it is version 5', async () => {
    ;(await open()).close()
    await expect(open({ version: 4 })).rejects.toThrow(expect.objectContaining({ name: 'VersionError' }))
  })
})

/** A preset as version 5 stored it: added at `createdAt`, with no order. */
function presetAtVersion5(n: number, name: string, createdAt: string, extra: Partial<Preset> = {}): Omit<Preset, 'order'> {
  return withoutOrder({ ...DEEP_WORK, id: `00000000-0000-4000-8000-0000000000${n}`, name, createdAt, updatedAt: '2026-12-09T09:09:09.000Z', ...extra })
}

describe('upgrading from version 5 to 6 (U1, P2, D-147, D-151)', () => {
  // By name: Apex, Mind, Zen. By ID: Mind, Zen, Apex. By time: Zen, Apex, Mind.
  const apex = presetAtVersion5(77, 'Apex', '2026-12-04T10:00:00.000Z', { deleted: true })
  const mind = presetAtVersion5(11, 'Mind', '2026-12-05T10:00:00.000Z')
  const zen = presetAtVersion5(44, 'Zen', '2026-12-03T10:00:01.000Z')
  /** Written in the Console: it fails the preset checks, and has no time an order could come from. */
  const broken = { id: '00000000-0000-4000-8000-0000000000bb', name: 42, createdAt: 'yesterday', extra: ['kept'] }
  const older = asVersion5Session({ ...record('3f2c9a4e-0000-4000-8000-000000000001', '2026-12-09'), tagId: AZ_104.id })
  /** One that fails the session checks is stored data like any other. */
  const brokenSession = { ...(asVersion5Session(record('3f2c9a4e-0000-4000-8000-000000000002')) as object), stretches: 'not a list' }
  const setting = { name: 'chime', value: false, updatedAt: '2026-12-08T10:00:00.000Z' }

  /** As slice 16 left it: mid-session with a tag, and something in every store. Returns the running timer record. */
  async function version5Database(): Promise<unknown> {
    ;(await open({ version: 5 })).close()
    const running = taggedTimerRecord()
    const v5 = await openDB(DB_NAME, 5)
    for (const session of [older, brokenSession]) {
      await v5.put('sessions', session)
    }
    await v5.put('meta', '2026-12-01T12:00:00.000Z', 'persistRequestedAt')
    await v5.put('meta', '2026-12-02T12:00:00.000Z', 'notificationsAskedAt')
    for (const preset of [apex, mind, zen, broken]) {
      await v5.put('presets', preset)
    }
    await v5.put('tags', AZ_104)
    await v5.put('tags', READING_DELETED)
    await v5.put('settings', setting)
    await v5.put('timer', running, TIMER_KEY)
    v5.close()
    return running
  }

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('version 5 itself is what it was: five stores to sync, one timer, and a Pomodoro with no order', async () => {
    ;(await open({ version: 5 })).close()
    expect(Object.keys(await everything())).toEqual(['meta', 'presets', 'sessions', 'settings', 'tags', 'timer'])
    expect(await rawAll('presets')).toEqual([withoutOrder(pomodoroPreset(OPENED_AT))])
  })

  it('a version 5 database mid-session: sessions, meta, tags, settings and the timer are unchanged, every preset has an order and nothing else new, and an empty notes store is added', async () => {
    const running = await version5Database()
    expect(running).toMatchObject({ version: 3 })
    const before = await everything()
    expect(before.sessions).toHaveLength(2)

    const after = await open()
    expect(await after.readTimer()).toEqual(running)
    expect(await after.readNotes()).toEqual([])
    after.close()

    const upgraded = await everything()
    const presets = [
      { ...mind, order: Date.parse('2026-12-05T10:00:00Z') / 1000 },
      { ...zen, order: Date.parse('2026-12-03T10:00:01Z') / 1000 },
      { ...apex, order: Date.parse('2026-12-04T10:00:00Z') / 1000 },
      broken,
      { ...withoutOrder(pomodoroPreset(OPENED_AT)), order: OPENED_AT / 1000 },
    ].map((preset) => [preset.id, preset])
    expect(upgraded).toEqual({ ...before, presets, notes: [] })

    const db = await openDB(DB_NAME)
    expect(db.version).toBe(7)
    expect([...db.objectStoreNames]).toEqual(['meta', 'notes', 'presets', 'sessions', 'settings', 'tags', 'timer'])
    db.close()
  })

  it('the list keeps the order it has: by when each was added, not by name or ID', async () => {
    await version5Database()
    const storage = await open()
    const stored = await storage.readPresets()
    storage.close()
    const { presets, leftOut } = checkStoredPresets(stored, OPENED_AT)
    expect(presets.map((preset) => preset.name)).toEqual(['Zen', 'Apex', 'Mind', 'Pomodoro'])
    expect(leftOut.map(({ check }) => check)).toEqual(['fields'])
  })

  it('a version 5 connection left open (slice 16, which steps aside) closes at once, and the open of this version completes', async () => {
    const onClosed = vi.fn<(reason: ClosedReason) => void>()
    await open({ version: 5, onClosed })
    const onBlocked = vi.fn()
    const upgraded = await within(open({ onBlocked }), 'Opening this version')
    expect(onClosed).toHaveBeenCalledExactlyOnceWith('newer_version')
    expect(onBlocked).not.toHaveBeenCalled()
    upgraded.close()
    await expect(open({ version: 5 })).rejects.toThrow(expect.objectContaining({ name: 'VersionError' }))
  })

  /** What can go wrong in the part of step 6 that comes after a wait, and the store method that does it. */
  const FAILURES: readonly [string, () => void][] = [
    [
      'the second write is refused at once',
      () => {
        const put = IDBObjectStore.prototype.put
        let writes = 0
        vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args) {
          writes += 1
          if (writes === 2) {
            throw new DOMException('No room.', 'QuotaExceededError')
          }
          return put.apply(this, args)
        })
      },
    ],
    [
      'the second write fails later',
      () => {
        const put = IDBObjectStore.prototype.put
        let writes = 0
        vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args) {
          writes += 1
          // `add` refuses a key that is taken, through its request.
          return writes === 2 ? this.add(...args) : put.apply(this, args)
        })
      },
    ],
    [
      "the presets can't be read",
      () => {
        vi.spyOn(IDBObjectStore.prototype, 'getAll').mockImplementation(() => {
          throw new DOMException('Unreadable.', 'UnknownError')
        })
      },
    ],
  ]

  it.each(FAILURES)('if %s, the whole upgrade is undone: version 5 with every record, and the open fails (U2)', async (_what, breakIt) => {
    await version5Database()
    const before = await everything()

    breakIt()
    await expect(within(open(), 'The upgrade')).rejects.toThrow()
    vi.restoreAllMocks()

    expect(await everything()).toEqual(before)
    const db = await openDB(DB_NAME)
    expect(db.version).toBe(5)
    db.close()

    // Nothing is broken for good: the next open upgrades it.
    const later = await open()
    expect(await later.readNotes()).toEqual([])
    later.close()
    expect((await rawAll('presets')).filter((preset) => 'order' in (preset as object))).toHaveLength(4)
  })

  it('a brand-new database whose upgrade fails is not left half made', async () => {
    FAILURES[0][1]() // Step 3 writes Pomodoro, then step 6 writes it again with its order: the second write.
    await expect(within(open(), 'The upgrade')).rejects.toThrow()
    vi.restoreAllMocks()
    const storage = await open()
    expect(await storage.readPresets()).toEqual([pomodoroPreset(OPENED_AT)])
    storage.close()
  })
})

describe('changing a session in the database (S6, D-148)', () => {
  const FIRST = record('3f2c9a4e-0000-4000-8000-000000000001')
  const OTHER = record('3f2c9a4e-0000-4000-8000-000000000002')

  async function withSessions(): Promise<LogbookStorage> {
    const storage = await open()
    await storage.saveStep({ timer: timerRecord(), sessions: [FIRST, OTHER], presets: [] })
    return storage
  }

  it('hands `decide` the record as stored, and puts what it returns in its place; null writes nothing', async () => {
    const storage = await withSessions()
    const seen: unknown[] = []
    await storage.changeSession(FIRST.id, (stored) => {
      seen.push(stored)
      return { ...FIRST, note: 'Changed' }
    })
    await storage.changeSession(FIRST.id, (stored) => {
      seen.push(stored)
      return null
    })
    expect(seen).toEqual([FIRST, { ...FIRST, note: 'Changed' }])
    expect(await rawAll('sessions')).toEqual([{ ...FIRST, note: 'Changed' }, OTHER])
    storage.close()
  })

  it('an ID that is not stored is undefined to `decide`', async () => {
    const storage = await withSessions()
    const decide = vi.fn(() => null)
    await storage.changeSession('3f2c9a4e-0000-4000-8000-0000000000ff', decide)
    expect(decide).toHaveBeenCalledExactlyOnceWith(undefined)
    storage.close()
  })

  it('if `decide` throws or the write fails, nothing is changed and it rejects', async () => {
    const storage = await withSessions()
    await expect(
      storage.changeSession(FIRST.id, () => {
        throw new Error('A bug in the rules.')
      }),
    ).rejects.toThrow('A bug in the rules.')
    await expect(storage.changeSession(FIRST.id, () => ({ ...FIRST, note: (() => 'x') as never }))).rejects.toThrow(
      expect.objectContaining({ name: 'DataCloneError' }),
    )
    expect(await rawAll('sessions')).toEqual([FIRST, OTHER])
    storage.close()
  })

  it('two tabs change one session at once: each change starts from what is stored, so neither is lost', async () => {
    const a = await withSessions()
    const b = await open()
    await Promise.all([
      a.changeSession(FIRST.id, (stored) => ({ ...(stored as SessionRecord), taskName: 'Plan the week' })),
      b.changeSession(FIRST.id, (stored) => ({ ...(stored as SessionRecord), note: 'Ask Sam' })),
    ])
    expect(await rawAll('sessions')).toEqual([{ ...FIRST, taskName: 'Plan the week', note: 'Ask Sam' }, OTHER])
    a.close()
    b.close()
  })
})

describe('living notes in the database (N1, N5, D-147)', () => {
  const at = Date.parse('2026-12-10T14:00:00Z')

  it('saves one note per key: the same task in other capitals replaces it, an emptied one included', async () => {
    const storage = await open()
    await storage.saveNote(livingNote('Reply to emails', 'one', at))
    await storage.saveNote(livingNote('', 'no name', at))
    await storage.saveNote(livingNote('  reply to EMAILS', 'two', at))
    expect(await storage.readNotes()).toEqual([livingNote('', 'no name', at), livingNote('reply to EMAILS', 'two', at)])
    await storage.saveNote(livingNote('Reply to emails', '', at))
    storage.close()
    expect(await rawAll('notes')).toEqual([livingNote('', 'no name', at), livingNote('Reply to emails', '', at)])
  })

  it('reads back every record as stored, broken ones included, unchecked', async () => {
    ;(await open()).close()
    const db = await openDB(DB_NAME)
    await db.put('notes', { key: 'x', text: 7 })
    db.close()
    const storage = await open()
    expect(await storage.readNotes()).toEqual([{ key: 'x', text: 7 }])
    storage.close()
  })

  it('a save that fails saves nothing and rejects', async () => {
    const storage = await open()
    await expect(storage.saveNote({ name: 'no key' } as never)).rejects.toThrow()
    expect(await storage.readNotes()).toEqual([])
    storage.close()
  })
})

describe('settings in the database (D-114)', () => {
  it('saves one record per setting, keyed by its name: saving again replaces it, and the other stays missing', async () => {
    const storage = await open()
    await storage.saveSetting({ name: 'keyboardShortcuts', value: false, updatedAt: '2026-12-10T14:00:00.000Z' })
    await storage.saveSetting({ name: 'keyboardShortcuts', value: true, updatedAt: '2026-12-10T14:05:00.000Z' })
    expect(await storage.readSettings()).toEqual([{ name: 'keyboardShortcuts', value: true, updatedAt: '2026-12-10T14:05:00.000Z' }])
    storage.close()
    expect(await rawAll('settings')).toEqual([{ name: 'keyboardShortcuts', value: true, updatedAt: '2026-12-10T14:05:00.000Z' }])
  })

  it('reads back every record as stored, broken ones included, unchecked', async () => {
    ;(await open()).close()
    const db = await openDB(DB_NAME)
    await db.put('settings', { name: 'chime', value: 'false', updatedAt: 'yesterday' })
    await db.put('settings', { name: 'volume', value: 11 })
    db.close()
    const storage = await open()
    expect(await storage.readSettings()).toEqual([
      { name: 'chime', value: 'false', updatedAt: 'yesterday' },
      { name: 'volume', value: 11 },
    ])
    storage.close()
  })

  it('a save that fails saves nothing and rejects', async () => {
    const storage = await open()
    // A record without its key can't be stored: the transaction is aborted.
    await expect(storage.saveSetting({ value: false } as never)).rejects.toThrow()
    expect(await storage.readSettings()).toEqual([])
    storage.close()
  })
})

/** Stores tag records as they are, around the module under test. */
async function writeTags(...tags: readonly unknown[]): Promise<void> {
  ;(await open()).close()
  const db = await openDB(DB_NAME)
  for (const tag of tags) {
    await db.put('tags', tag)
  }
  db.close()
}

describe('tags in the database (D-102, D-103)', () => {
  it('reads back every tag record as stored, deleted ones and broken ones included, unchecked', async () => {
    await writeTags(AZ_104, READING_DELETED, { id: 'not-a-uuid', name: 7 })
    const storage = await open()
    expect(await storage.readTags()).toEqual([AZ_104, READING_DELETED, { id: 'not-a-uuid', name: 7 }])
    storage.close()
  })

  it('a change hands `decide` the stored records, unchecked, and saves the tag it returns; null saves nothing', async () => {
    await writeTags(AZ_104, { id: 'not-a-uuid', name: 7 })
    const storage = await open()
    const seen: unknown[][] = []

    await storage.changeTags((stored) => {
      seen.push([...stored])
      return { tag: WRITING, step: null }
    })
    await storage.changeTags((stored) => {
      seen.push([...stored])
      return { tag: null, step: null }
    })

    expect(seen).toEqual([
      [AZ_104, { id: 'not-a-uuid', name: 7 }],
      [AZ_104, WRITING, { id: 'not-a-uuid', name: 7 }],
    ])
    expect(await storage.readTags()).toEqual([AZ_104, WRITING, { id: 'not-a-uuid', name: 7 }])
    // Only the tags store changed.
    expect(await storage.readTimer()).toBeUndefined()
    expect(await rawAll('sessions')).toEqual([])
    storage.close()
  })

  it('with a timer step, saves the tag, the timer record, the sessions and the presets in one transaction', async () => {
    const storage = await open()
    const deleted = { ...AZ_104, deleted: true, updatedAt: '2026-12-10T14:00:00.000Z' }
    const session = record('3f2c9a4e-0000-4000-8000-000000000001')

    await storage.changeTags(() => ({ tag: deleted, step: { timer: timerRecord(), sessions: [session], presets: [DEEP_WORK] } }))

    expect(await storage.readTags()).toEqual([deleted])
    expect(await storage.readTimer()).toEqual(timerRecord())
    expect(await rawAll('sessions')).toEqual([session])
    expect(await storage.readPresets()).toEqual([DEEP_WORK, pomodoroPreset(OPENED_AT)].sort((a, b) => a.id.localeCompare(b.id)))
    storage.close()
  })

  it('all or nothing: if the timer record cannot be written, the tag is not saved either', async () => {
    await writeTags(AZ_104)
    const storage = await open()
    const unstorable = { ...timerRecord(), savedAt: () => 'now' } as unknown as SavedTimer

    await expect(
      storage.changeTags(() => ({ tag: { ...AZ_104, deleted: true }, step: { timer: unstorable, sessions: [record('a')], presets: [] } })),
    ).rejects.toThrow(expect.objectContaining({ name: 'DataCloneError' }))

    expect(await storage.readTags()).toEqual([AZ_104])
    expect(await storage.readTimer()).toBeUndefined()
    expect(await rawAll('sessions')).toEqual([])
    storage.close()
  })

  it('if `decide` throws, nothing is saved and the change rejects', async () => {
    const storage = await open()
    await expect(
      storage.changeTags(() => {
        throw new Error('A bug in the rules.')
      }),
    ).rejects.toThrow('A bug in the rules.')
    expect(await storage.readTags()).toEqual([])
    storage.close()
  })
})

describe('two tabs change tags at once: the rules run inside the transaction (D-103)', () => {
  /** What one tab does to add a tag: the rules, run on what is stored now. Records the outcome. */
  function adding(name: string, id: string, outcomes: string[]): (stored: readonly unknown[]) => TagWrite {
    return (stored) => {
      const change = addTag(checkStoredTags(stored).tags, name, id, OPENED_AT)
      outcomes.push(change.ok ? `added ${name}` : change.error)
      return { tag: change.ok ? change.tag : null, step: null }
    }
  }

  /** Two storage handles on the one database, as two tabs have. */
  async function twoTabs(): Promise<[LogbookStorage, LogbookStorage]> {
    return [await open(), await open()]
  }

  it('both add "Writing" (one as "writing"): exactly one is saved, the other is refused with the message', async () => {
    const [a, b] = await twoTabs()
    const outcomes: string[] = []

    await Promise.all([
      a.changeTags(adding('Writing', tagRecord(10, '').id, outcomes)),
      b.changeTags(adding('writing', tagRecord(11, '').id, outcomes)),
    ])

    expect(outcomes).toEqual(['added Writing', TAG_WORDS.nameTaken])
    expect(((await a.readTags()) as Tag[]).map((tag) => tag.name)).toEqual(['Writing'])
    a.close()
    b.close()
  })

  it('29 tags stored, both add one more: one becomes the 30th, the other would be the 31st and is told about the limit', async () => {
    await writeTags(...Array.from({ length: 29 }, (_unused, n) => tagRecord(100 + n, `Tag ${n + 1}`)))
    const [a, b] = await twoTabs()
    const outcomes: string[] = []

    await Promise.all([
      a.changeTags(adding('Thirtieth', tagRecord(10, '').id, outcomes)),
      b.changeTags(adding('Also thirtieth', tagRecord(11, '').id, outcomes)),
    ])

    expect(outcomes).toEqual(['added Thirtieth', TAG_WORDS.tooMany])
    expect(await a.readTags()).toHaveLength(30)
    a.close()
    b.close()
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
    await expect(sessionsOn(storage, '2026-12-10')).rejects.toThrow()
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
