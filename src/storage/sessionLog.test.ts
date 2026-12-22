import 'fake-indexeddb/auto'
import { forceCloseDatabase, IDBFactory } from 'fake-indexeddb'
import { type IDBPDatabase, openDB } from 'idb'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { formatTotal } from '../stats/today.ts'
import {
  completeFocus,
  focusThenStop,
  MINUTE,
  openedTab,
  SECOND,
  sessionOn,
  type Tab,
  timerOn,
  toronto,
} from '../testing/logHarness.ts'
import { ADDED_AT } from '../testing/presets.ts'
import { AZ_104 } from '../testing/tags.ts'
import { toSavedTimer } from '../timer/savedTimer.ts'
import type { SessionRecord } from '../timer/session.ts'
import { DB_NAME, DB_VERSION, type LogbookStorage, openLogbook, type StepToSave, TIMER_KEY } from './db.ts'
import {
  createSessionLog,
  deviceStatus,
  type OpenEvents,
  PERSIST_RETRY_MS,
  STORAGE_WORDS,
  type StorageStatus,
  timerPageMessage,
  type TimerPagePhase,
  type Unsaved,
  unsavedMessage,
} from './sessionLog.ts'

// A fresh, empty in-memory IndexedDB for every test.
beforeEach(() => {
  globalThis.indexedDB = new IDBFactory()
})

/** The storage half of the session log's snapshot. */
function storageOf(tab: Pick<Tab, 'log'>) {
  const { status, todaySeconds, unsaved } = tab.log.getSnapshot()
  return { status, todaySeconds, unsaved }
}

/** Runs `action` on the database at the current version, opened directly around the code under test; creates it first if needed. */
async function withDatabase<T>(action: (db: IDBPDatabase) => Promise<T>): Promise<T> {
  // Pomodoro, if this creates the database, gets the same time as POMODORO_PRESET.
  ;(await openLogbook({ now: () => ADDED_AT })).close()
  const db = await openDB(DB_NAME)
  try {
    return await action(db)
  } finally {
    db.close()
  }
}

/** Every saved session, read straight from the database. */
function savedSessions(): Promise<SessionRecord[]> {
  return withDatabase(async (db) => (await db.getAll('sessions')) as SessionRecord[])
}

/** The saved timer record exactly as stored, or undefined. */
function savedTimerRecord(): Promise<unknown> {
  return withDatabase((db) => db.get('timer', TIMER_KEY))
}

/** Saves sessions into the database before the app opens, as an earlier visit would have. */
function preload(...sessions: SessionRecord[]): Promise<void> {
  return withDatabase(async (db) => {
    for (const session of sessions) {
      await db.put('sessions', session)
    }
  })
}

async function storedPersistTime(): Promise<unknown> {
  const db = await openDB(DB_NAME)
  try {
    return db.objectStoreNames.contains('meta') ? await db.get('meta', 'persistRequestedAt') : undefined
  } finally {
    db.close()
  }
}

/** Opens the real database, with saveStep wrapped in a spy that fails while `control.failing` is true. */
function spiedStorage(control = { failing: false }) {
  const saveStep = vi.fn<(step: StepToSave) => Promise<void>>()
  const open = async (events: OpenEvents): Promise<LogbookStorage> => {
    const storage = await openLogbook(events)
    saveStep.mockImplementation(async (step) => {
      if (control.failing) {
        throw new DOMException('The disk is full.', 'QuotaExceededError')
      }
      await storage.saveStep(step)
    })
    return { ...storage, saveStep }
  }
  /** The sessions each call tried to save, call by call. */
  const sessionsTried = () => saveStep.mock.calls.map(([step]) => step.sessions)
  return { open, saveStep, control, sessionsTried }
}

/** A storage manager whose persisted() answers `granted`. */
function spiedManager(granted = false) {
  return {
    persisted: vi.fn(async () => granted),
    persist: vi.fn(async () => true),
  }
}

describe('saving counted sessions (D-85, D-86)', () => {
  it('saves a counted session once, exactly as the timer recorded it, with the timer record', async () => {
    const h = await openedTab()
    completeFocus(h)
    await h.log.settled()

    expect(await savedSessions()).toEqual([h.timer.getSnapshot().records[0]])
    expect(await savedTimerRecord()).toEqual(toSavedTimer(h.timer.getSnapshot().state, h.clock.now))

    // Later steps don't save it again.
    h.timer.act('start')
    h.timer.act('pause')
    await h.log.settled()
    expect(await savedSessions()).toHaveLength(1)
  })

  it('never writes a discarded session: 14:59 is not saved, 15:00 is', async () => {
    const storage = spiedStorage()
    const h = await openedTab({ open: storage.open })

    focusThenStop(h, 14 * 60 + 59)
    await h.log.settled()
    expect(storage.sessionsTried().flat()).toEqual([])
    expect(await savedSessions()).toEqual([])

    focusThenStop(h, 15 * 60)
    await h.log.settled()
    expect(storage.sessionsTried().flat()).toHaveLength(1)
    expect(await savedSessions()).toMatchObject([{ focusedSeconds: 900, outcome: 'stopped_early' }])
  })

  it('opens the database once when started, stopped and started again (React development mode), and saves once', async () => {
    const clock = { now: toronto('2026-12-10', '09:00') }
    const timer = timerOn(clock)
    const open = vi.fn((events: OpenEvents) => openLogbook(events))
    const log = createSessionLog({ timer, open, storageManager: undefined, now: () => clock.now })

    const stopFirst = log.start()
    stopFirst()
    const stop = log.start()
    await log.settled()
    completeFocus({ timer, clock })
    await log.settled()

    expect(open).toHaveBeenCalledTimes(1)
    expect(await savedSessions()).toHaveLength(1)

    // Once stopped for good, nothing more is saved.
    stop()
    completeFocus({ timer, clock })
    await log.settled()
    expect(await savedSessions()).toHaveLength(1)
  })
})

describe("Today's total (D-82)", () => {
  it('starts from what is saved for today and changes after each save, never while a session runs', async () => {
    await preload(sessionOn(crypto.randomUUID(), '2026-12-09', 3000), sessionOn(crypto.randomUUID(), '2026-12-10', 1500))
    const h = await openedTab()
    expect(storageOf(h)).toEqual({ status: 'ready', todaySeconds: 1500, unsaved: null })

    h.timer.act('start')
    h.clock.now += 24 * MINUTE
    h.timer.tick()
    await h.log.settled()
    expect(h.log.getSnapshot().todaySeconds).toBe(1500)

    h.clock.now += 1 * MINUTE
    h.timer.tick()
    await h.log.settled()
    expect(h.log.getSnapshot().todaySeconds).toBe(3000)
    expect(formatTotal(3000)).toBe('50m')
  })

  it("counts today's local date, not the UTC date: a 21:00 session in Toronto (02:00 UTC the next day) is in today's total", async () => {
    const h = await openedTab({ at: toronto('2026-12-10', '21:00') })
    completeFocus(h)
    await h.log.settled()

    expect(await savedSessions()).toMatchObject([{ localDate: '2026-12-10', startedAt: '2026-12-11T02:00:00.000Z' }])
    expect(h.log.getSnapshot().todaySeconds).toBe(1500)
  })

  it('sums seconds before rounding: two 15:30 sessions show 31m', async () => {
    const h = await openedTab()
    focusThenStop(h, 15 * 60 + 30)
    focusThenStop(h, 15 * 60 + 30)
    await h.log.settled()

    expect(h.log.getSnapshot().todaySeconds).toBe(31 * 60)
    expect(formatTotal(h.log.getSnapshot().todaySeconds ?? -1)).toBe('31m')
  })

  it("leaves a session started at 23:55 and saved after midnight out of the new day's total (D-11)", async () => {
    const h = await openedTab({ at: toronto('2026-12-10', '20:00') })
    completeFocus(h)
    await h.log.settled()
    expect(h.log.getSnapshot().todaySeconds).toBe(1500)

    h.timer.act('skip')
    h.clock.now = toronto('2026-12-10', '23:55')
    h.timer.act('start')
    h.clock.now = toronto('2026-12-11', '00:20')
    h.timer.tick()
    await h.log.settled()

    const saved = await savedSessions()
    expect(saved).toHaveLength(2)
    expect(saved.find((session) => session.startedAt === '2026-12-11T04:55:00.000Z')).toMatchObject({
      localDate: '2026-12-10',
      endedAt: '2026-12-11T05:20:00.000Z',
    })
    expect(h.log.getSnapshot().todaySeconds).toBe(0)
  })

  it("Sessions today (D-121) comes from the same read as the total: today's sessions only, after each save and at midnight", async () => {
    await preload(sessionOn(crypto.randomUUID(), '2026-12-09', 3000), sessionOn(crypto.randomUUID(), '2026-12-10', 1500))
    const h = await openedTab({ at: toronto('2026-12-10', '21:00') })
    expect(h.log.getSnapshot()).toMatchObject({ todaySeconds: 1500, todaySessions: 1 })

    // Not while a session runs: only once it is saved.
    h.timer.act('start')
    h.clock.now += 24 * MINUTE
    h.timer.tick()
    await h.log.settled()
    expect(h.log.getSnapshot()).toMatchObject({ todaySeconds: 1500, todaySessions: 1 })
    h.clock.now += 1 * MINUTE
    h.timer.tick()
    await h.log.settled()
    expect(h.log.getSnapshot()).toMatchObject({ todaySeconds: 3000, todaySessions: 2 })

    // A short session counts like any saved session.
    h.timer.act('skip')
    focusThenStop(h, 15 * 60)
    await h.log.settled()
    expect(h.log.getSnapshot()).toMatchObject({ todaySeconds: 3900, todaySessions: 3 })

    h.clock.now = toronto('2026-12-11', '00:00') + 30 * SECOND
    h.timer.tick()
    await h.log.settled()
    expect(h.log.getSnapshot()).toMatchObject({ todaySeconds: 0, todaySessions: 0 })
  })

  it("each tag's time today comes from the same read, and changes when the date does with no new read (handoff 4.1)", async () => {
    const tagged = (localDate: string, focusedSeconds: number): SessionRecord => ({ ...sessionOn(crypto.randomUUID(), localDate, focusedSeconds), tagId: AZ_104.id })
    await preload(tagged('2026-12-09', 3000), tagged('2026-12-10', 1500), sessionOn(crypto.randomUUID(), '2026-12-10', 900), tagged('2026-12-11', 1200))
    const readSessions = vi.fn<LogbookStorage['readSessions']>()
    const h = await openedTab({
      at: toronto('2026-12-10', '21:00'),
      open: async (events) => {
        const storage = await openLogbook(events)
        readSessions.mockImplementation(() => storage.readSessions())
        return { ...storage, readSessions }
      },
    })
    const times = () => [...(h.log.getSnapshot().tagSecondsToday ?? [])]
    expect(times()).toEqual([[AZ_104.id, 1500]])
    const reads = readSessions.mock.calls.length

    // Ticks don't work it out again: it is the same map.
    const before = h.log.getSnapshot().tagSecondsToday
    h.clock.now += 5 * MINUTE
    h.timer.tick()
    await h.log.settled()
    expect(h.log.getSnapshot().tagSecondsToday).toBe(before)

    h.clock.now = toronto('2026-12-11', '00:00') + 30 * SECOND
    h.timer.tick()
    await h.log.settled()
    expect(times()).toEqual([[AZ_104.id, 1200]])
    expect(readSessions).toHaveBeenCalledTimes(reads)
  })

  /** Puts the timer, which has a break on offer, into a state at 23:50 or later on 2026-12-10. */
  const STATES: readonly [string, (h: Tab) => void][] = [
    ['ready to start', (h) => h.timer.act('skip')],
    ['running', (h) => {
      h.timer.act('skip')
      h.clock.now = toronto('2026-12-10', '23:50')
      h.timer.act('start')
    }],
    ['paused', (h) => {
      h.timer.act('skip')
      h.clock.now = toronto('2026-12-10', '23:50')
      h.timer.act('start')
      h.clock.now = toronto('2026-12-10', '23:55')
      h.timer.act('pause')
    }],
    ['offering a break', () => undefined],
    ['running a break', (h) => {
      h.clock.now = toronto('2026-12-10', '23:58')
      h.timer.act('start')
    }],
  ]

  it.each(STATES)('moves to the new day at the first tick after midnight with the timer %s', async (_name, putInState) => {
    const h = await openedTab({ at: toronto('2026-12-10', '21:00') })
    completeFocus(h)
    await h.log.settled()
    expect(h.log.getSnapshot().todaySeconds).toBe(1500)

    putInState(h)
    h.clock.now = toronto('2026-12-10', '23:59') + 59 * SECOND
    h.timer.tick()
    await h.log.settled()
    expect(h.log.getSnapshot().todaySeconds).toBe(1500)

    // TimerProvider ticks at least once a minute in every state.
    h.clock.now = toronto('2026-12-11', '00:00') + 30 * SECOND
    h.timer.tick()
    await h.log.settled()
    expect(h.timer.getSnapshot().view.today).toBe('2026-12-11')
    expect(h.log.getSnapshot().todaySeconds).toBe(0)
  })
})

describe('persistent storage (D-83)', () => {
  it('is never requested on page load', async () => {
    await preload(sessionOn(crypto.randomUUID(), '2026-12-10'))
    const manager = spiedManager()
    const h = await openedTab({ storageManager: manager })

    expect(h.log.getSnapshot().status).toBe('ready')
    expect(manager.persist).not.toHaveBeenCalled()
    expect(manager.persisted).not.toHaveBeenCalled()
    expect(await storedPersistTime()).toBeUndefined()
  })

  it('is requested right after the first save, and the time is kept', async () => {
    const manager = spiedManager()
    const h = await openedTab({ storageManager: manager })
    completeFocus(h)
    await h.log.settled()

    expect(manager.persist).toHaveBeenCalledTimes(1)
    expect(await storedPersistTime()).toBe(new Date(toronto('2026-12-10', '09:25')).toISOString())
  })

  it('is not requested when the browser already keeps the data', async () => {
    const manager = spiedManager(true)
    const h = await openedTab({ storageManager: manager })
    completeFocus(h)
    await h.log.settled()

    expect(manager.persisted).toHaveBeenCalledTimes(1)
    expect(manager.persist).not.toHaveBeenCalled()
    expect(await storedPersistTime()).toBeUndefined()
  })

  it('is not requested again within 30 days, and is again at 30 days, each time right after a save', async () => {
    const manager = spiedManager()
    const h = await openedTab({ storageManager: manager })
    completeFocus(h)
    await h.log.settled()
    const first = toronto('2026-12-10', '09:25')
    expect(manager.persist).toHaveBeenCalledTimes(1)

    // A save one minute short of 30 days later: not asked.
    h.clock.now = first + PERSIST_RETRY_MS - MINUTE - 25 * MINUTE
    h.timer.tick()
    completeFocus(h)
    await h.log.settled()
    expect(manager.persist).toHaveBeenCalledTimes(1)
    expect(await storedPersistTime()).toBe(new Date(first).toISOString())

    // Days pass with no save: nothing is asked.
    h.clock.now = first + PERSIST_RETRY_MS + 60 * MINUTE
    h.timer.tick()
    await h.log.settled()
    expect(manager.persist).toHaveBeenCalledTimes(1)

    // The next save asks again.
    completeFocus(h)
    await h.log.settled()
    expect(manager.persist).toHaveBeenCalledTimes(2)
    expect(await storedPersistTime()).toBe(new Date(h.clock.now).toISOString())
  })

  it.each([
    ['30 days less a second', PERSIST_RETRY_MS - SECOND, false],
    ['exactly 30 days', PERSIST_RETRY_MS, true],
  ])('with the last request %s before a save, asks again: %s', async (_name, age, asks) => {
    const saveAt = toronto('2026-12-10', '09:25')
    const storage = await openLogbook()
    await storage.setPersistRequestedAt(saveAt - age)
    storage.close()
    const manager = spiedManager()
    const h = await openedTab({ storageManager: manager })
    completeFocus(h)
    await h.log.settled()

    expect(manager.persist).toHaveBeenCalledTimes(asks ? 1 : 0)
    expect(await storedPersistTime()).toBe(new Date(asks ? saveAt : saveAt - age).toISOString())
  })

  it.each([
    ['no storage manager', undefined],
    ['a storage manager without persist()', {}],
  ])('does nothing with %s', async (_name, manager) => {
    const h = await openedTab({ storageManager: manager })
    completeFocus(h)
    await h.log.settled()

    expect(storageOf(h)).toEqual({ status: 'ready', todaySeconds: 1500, unsaved: null })
    expect(await storedPersistTime()).toBeUndefined()
  })
})

describe('a failed save (D-85, D-86)', () => {
  it('leaves the timer as it would be, says so, retries at the next timer step and clears the message once saved', async () => {
    const storage = spiedStorage()
    const manager = spiedManager()
    const h = await openedTab({ open: storage.open, storageManager: manager })
    // The same timer with nothing saving, on its own clock, for comparison.
    const controlClock = { now: h.clock.now }
    const control = timerOn(controlClock)
    control.load(null, h.timer.getSnapshot().state.presets)

    storage.control.failing = true
    completeFocus(h)
    completeFocus({ timer: control, clock: controlClock })
    await h.log.settled()
    // Start, then the end of the run: two steps, both failed.
    expect(storage.saveStep).toHaveBeenCalledTimes(2)
    expect(storageOf(h)).toEqual({ status: 'ready', todaySeconds: 0, unsaved: 'retrying' })
    expect(h.timer.getSnapshot().state).toEqual(control.getSnapshot().state)
    expect(h.timer.getSnapshot().view).toMatchObject({ mode: 'short_break', status: 'idle', dots: 1 })
    expect(manager.persist).not.toHaveBeenCalled()

    // Ticks are not steps: no retry.
    h.clock.now += 30 * SECOND
    h.timer.tick()
    await h.log.settled()
    expect(storage.saveStep).toHaveBeenCalledTimes(2)

    // The next step retries; it fails again, so the message stays.
    h.timer.act('start')
    await h.log.settled()
    expect(storage.saveStep).toHaveBeenCalledTimes(3)
    expect(h.log.getSnapshot().unsaved).toBe('retrying')

    // The step after that succeeds: saved once with the timer as it is now, the message clears, the total and the request follow.
    storage.control.failing = false
    h.clock.now += MINUTE
    h.timer.act('pause')
    await h.log.settled()
    expect(storage.saveStep).toHaveBeenCalledTimes(4)
    expect(storageOf(h)).toEqual({ status: 'ready', todaySeconds: 1500, unsaved: null })
    expect(await savedSessions()).toEqual([h.timer.getSnapshot().records[0]])
    expect(await savedTimerRecord()).toEqual(toSavedTimer(h.timer.getSnapshot().state, h.clock.now))
    expect(manager.persist).toHaveBeenCalledTimes(1)
    expect(h.timer.getSnapshot().view).toMatchObject({ mode: 'short_break', status: 'paused' })
  })

  it('keeps every unsaved session in memory and saves them all at the next step, oldest first, with the timer record', async () => {
    const storage = spiedStorage()
    const h = await openedTab({ open: storage.open })
    storage.control.failing = true
    completeFocus(h)
    completeFocus(h)
    await h.log.settled()
    expect(await savedSessions()).toEqual([])

    storage.control.failing = false
    h.timer.act('start')
    await h.log.settled()

    const [first, second] = h.timer.getSnapshot().records
    expect(storage.sessionsTried().at(-1)).toEqual([first, second])
    expect(await savedSessions()).toHaveLength(2)
    expect(storageOf(h)).toEqual({ status: 'ready', todaySeconds: 3000, unsaved: null })
  })

  it('says nothing when only the timer record failed to save, and saves it at the next step', async () => {
    const storage = spiedStorage()
    const h = await openedTab({ open: storage.open })

    storage.control.failing = true
    h.timer.act('start')
    await h.log.settled()
    expect(storageOf(h)).toEqual({ status: 'ready', todaySeconds: 0, unsaved: null })
    expect(await savedTimerRecord()).toBeUndefined()

    storage.control.failing = false
    h.clock.now += 5 * MINUTE
    h.timer.act('pause')
    await h.log.settled()
    expect(await savedTimerRecord()).toEqual(toSavedTimer(h.timer.getSnapshot().state, h.clock.now))
  })
})

describe('a database that cannot be opened (D-85, D-88)', () => {
  it('says "Not saving", hides Today, runs a fresh timer and never tries to save', async () => {
    const open = vi.fn(async (): Promise<LogbookStorage> => {
      throw new DOMException('IndexedDB is not available.', 'InvalidStateError')
    })
    const manager = spiedManager()
    const h = await openedTab({ open, storageManager: manager })

    expect(storageOf(h)).toEqual({ status: 'unavailable', todaySeconds: null, unsaved: null })
    // Sessions today hides with Today (D-121).
    expect(h.log.getSnapshot().todaySessions).toBeNull()
    expect(h.log.getSnapshot().restoreFailed).toBe(false)
    expect(deviceStatus(h.log.getSnapshot().status)).toEqual({
      label: 'Not saving',
      tooltip: "This browser's storage can't be opened, so sessions aren't saved. The timer still works.",
      saving: false,
    })
    expect(h.timer.getSnapshot()).toMatchObject({ loaded: true, view: { mode: 'focus', status: 'idle', dots: 0 } })

    completeFocus(h)
    h.timer.act('start')
    await h.log.settled()

    expect(h.timer.getSnapshot().records).toHaveLength(1)
    expect(h.timer.getSnapshot().view).toMatchObject({ mode: 'short_break', status: 'running', dots: 1 })
    expect(storageOf(h)).toEqual({ status: 'unavailable', todaySeconds: null, unsaved: null })
    expect(open).toHaveBeenCalledTimes(1)
    expect(manager.persisted).not.toHaveBeenCalled()
    expect(manager.persist).not.toHaveBeenCalled()
  })

  it('says "On this device" otherwise, including while the database is opening or its upgrade waits', () => {
    const saving = { label: 'On this device', tooltip: 'Sessions are saved in this browser. Sync arrives with accounts.', saving: true }
    expect(deviceStatus('opening')).toEqual(saving)
    expect(deviceStatus('upgrade_blocked')).toEqual(saving)
    expect(deviceStatus('ready')).toEqual(saving)
  })
})

/**
 * Another tab, on a newer version of the app, opens the database at the next
 * version, with an empty upgrade step here (not in UPGRADES). If the open is
 * still blocked after `timeoutMs`, it fails, so a tab that doesn't step aside
 * fails fast instead of at the test timeout.
 */
async function openNewerVersion(timeoutMs = 500): Promise<{ readonly db: IDBPDatabase; readonly blocked: boolean }> {
  let blocked = false
  let timeout: ReturnType<typeof setTimeout> | undefined
  const tooLong = new Promise<never>((_resolve, reject) => {
    timeout = setTimeout(() => {
      reject(new Error(`Opening version ${DB_VERSION + 1} was still blocked after ${timeoutMs} ms.`))
    }, timeoutMs)
  })
  try {
    const db = await Promise.race([
      openDB(DB_NAME, DB_VERSION + 1, {
        upgrade() {},
        blocked() {
          blocked = true
        },
      }),
      tooLong,
    ])
    return { db, blocked }
  } finally {
    clearTimeout(timeout)
  }
}

/** Keeps every connection opened on the current in-memory IndexedDB from now on, so a test can act as the browser on it. */
function captureConnections(): IDBDatabase[] {
  const connections: IDBDatabase[] = []
  const factory = globalThis.indexedDB
  const open = factory.open.bind(factory)
  factory.open = (name, version) => {
    const request = open(name, version)
    request.addEventListener('success', () => connections.push(request.result))
    return request
  }
  return connections
}

describe('an older tab steps aside for a newer version (D-85)', () => {
  it('lets a newer version open without a blocked event, hides Today, leaves the timer alone, and writes nothing more', async () => {
    const storage = spiedStorage()
    const h = await openedTab({ open: storage.open })
    completeFocus(h)
    await h.log.settled()
    expect(storageOf(h)).toEqual({ status: 'ready', todaySeconds: 1500, unsaved: null })

    // Focusing again when the newer version arrives.
    h.timer.act('skip')
    h.timer.act('start')
    h.clock.now += 10 * MINUTE
    h.timer.tick()
    await h.log.settled()
    const timerBefore = h.timer.getSnapshot()
    const savesBefore = storage.saveStep.mock.calls.length

    const newer = await openNewerVersion()
    await h.log.settled()

    expect(newer.blocked).toBe(false)
    expect(newer.db.version).toBe(DB_VERSION + 1)
    expect(storageOf(h)).toEqual({ status: 'stepped_aside', todaySeconds: null, unsaved: null })
    expect(h.log.getSnapshot().todaySessions).toBeNull()
    expect(deviceStatus('stepped_aside')).toEqual({
      label: 'Not saving',
      tooltip: 'Wellspent was updated in another tab. Reload this tab to keep saving sessions.',
      saving: false,
    })
    // The timer is exactly as it was: same snapshot, still running.
    expect(h.timer.getSnapshot()).toBe(timerBefore)
    expect(h.timer.getSnapshot().view).toMatchObject({ mode: 'focus', status: 'running' })

    // The session ends: the timer records it, this tab doesn't write it, and the page says so.
    h.clock.now += 15 * MINUTE
    h.timer.tick()
    await h.log.settled()
    expect(h.timer.getSnapshot().records).toHaveLength(2)
    expect(storage.saveStep).toHaveBeenCalledTimes(savesBefore)
    expect(await newer.db.getAll('sessions')).toEqual([h.timer.getSnapshot().records[0]])
    expect(storageOf(h)).toEqual({ status: 'stepped_aside', todaySeconds: null, unsaved: 'stopped' })
    expect(unsavedMessage('stopped')).toBe(
      "This session wasn't saved because this tab has stopped saving. Reload it to save new sessions.",
    )

    // Later steps don't try again.
    h.timer.act('start')
    await h.log.settled()
    expect(storage.saveStep).toHaveBeenCalledTimes(savesBefore)
    newer.db.close()
  })

  it('reports a session waiting for a retry as not saved, never "Trying again", and stops retrying', async () => {
    const storage = spiedStorage()
    const h = await openedTab({ open: storage.open })
    storage.control.failing = true
    completeFocus(h)
    await h.log.settled()
    expect(unsavedMessage(h.log.getSnapshot().unsaved)).toBe(STORAGE_WORDS.saveFailed)
    const savesBefore = storage.saveStep.mock.calls.length

    const newer = await openNewerVersion()
    await h.log.settled()
    expect(newer.blocked).toBe(false)
    expect(storageOf(h)).toEqual({ status: 'stepped_aside', todaySeconds: null, unsaved: 'stopped' })
    expect(unsavedMessage(h.log.getSnapshot().unsaved)).toBe(STORAGE_WORDS.stoppedSaving)

    // The next step would have retried; it doesn't, even though saving would work now.
    storage.control.failing = false
    h.timer.act('start')
    await h.log.settled()
    expect(storage.saveStep).toHaveBeenCalledTimes(savesBefore)
    expect(await newer.db.getAll('sessions')).toEqual([])
    newer.db.close()
  })

  it('stops saving the same way when the browser closes the connection (idb terminated), with its own words', async () => {
    const connections = captureConnections()
    const storage = spiedStorage()
    const h = await openedTab({ open: storage.open })
    expect(connections).toHaveLength(1)
    h.timer.act('start')
    await h.log.settled()
    const timerBefore = h.timer.getSnapshot()
    const savesBefore = storage.saveStep.mock.calls.length

    // The close event comes once the connection's transactions have finished.
    const closed = new Promise((resolve) => connections[0].addEventListener('close', resolve, { once: true }))
    // fake-indexeddb's typing asks for the IDBDatabase class, but it takes a connection.
    forceCloseDatabase(connections[0] as unknown as Parameters<typeof forceCloseDatabase>[0])
    await closed
    await h.log.settled()

    expect(storageOf(h)).toEqual({ status: 'closed_by_browser', todaySeconds: null, unsaved: null })
    expect(h.log.getSnapshot().todaySessions).toBeNull()
    expect(deviceStatus('closed_by_browser')).toEqual({
      label: 'Not saving',
      tooltip: "This browser closed Wellspent's storage. Reload this tab to keep saving sessions.",
      saving: false,
    })
    expect(h.timer.getSnapshot()).toBe(timerBefore)

    h.clock.now += 25 * MINUTE
    h.timer.tick()
    await h.log.settled()
    expect(h.timer.getSnapshot().records).toHaveLength(1)
    expect(storage.saveStep).toHaveBeenCalledTimes(savesBefore)
    expect(await savedSessions()).toEqual([])
    expect(storageOf(h)).toEqual({ status: 'closed_by_browser', todaySeconds: null, unsaved: 'stopped' })
  })
})

describe('the one message on the Today page (D-85, D-87, slice R2)', () => {
  const CANT_OPEN = "This browser's storage can't be opened, so sessions aren't saved. The timer still works."
  const UPDATED = 'Wellspent was updated in another tab. Reload this tab to keep saving sessions.'
  const CLOSED = "This browser closed Wellspent's storage. Reload this tab to keep saving sessions."
  const message = (status: StorageStatus, options: { unsaved?: Unsaved; restoreFailed?: boolean; phase?: TimerPagePhase } = {}) =>
    timerPageMessage({ status, unsaved: options.unsaved ?? null, restoreFailed: options.restoreFailed ?? false }, options.phase ?? 'ready')

  it.each([
    ['opening', null],
    ['upgrade_blocked', null],
    ['ready', null],
    ['unavailable', CANT_OPEN],
    ['stepped_aside', UPDATED],
    ['closed_by_browser', CLOSED],
  ] as const)('in the tab with the timer, says when it isn’t saving (%s)', (status, words) => {
    expect(message(status)).toBe(words)
  })

  it.each(['upgrading', 'out_of_date', 'elsewhere', 'loading'] as const)('says nothing about it where the timer isn’t (%s)', (phase) => {
    for (const status of ['opening', 'upgrade_blocked', 'ready', 'unavailable', 'stepped_aside', 'closed_by_browser'] as const) {
      expect(message(status, { phase })).toBeNull()
    }
  })

  it('a session that isn’t saved is said alone, before anything else', () => {
    for (const status of ['ready', 'unavailable', 'stepped_aside', 'closed_by_browser'] as const) {
      expect(message(status, { unsaved: 'stopped', restoreFailed: true })).toBe(STORAGE_WORDS.stoppedSaving)
      expect(message(status, { unsaved: 'retrying', restoreFailed: true })).toBe(STORAGE_WORDS.saveFailed)
    }
    // It shows in a tab without the timer too, as before.
    expect(message('ready', { unsaved: 'stopped', phase: 'elsewhere' })).toBe(STORAGE_WORDS.stoppedSaving)
  })

  it('then that the last timer couldn’t be restored, only with the timer here', () => {
    expect(message('ready', { restoreFailed: true })).toBe(STORAGE_WORDS.restoreFailed)
    expect(message('ready', { restoreFailed: true, phase: 'loading' })).toBeNull()
  })
})
