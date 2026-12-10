import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { openDB } from 'idb'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { formatTotal } from '../stats/today.ts'
import { POMODORO } from '../timer/defaults.ts'
import type { SessionRecord } from '../timer/session.ts'
import type { TimerContext } from '../timer/timer.ts'
import { createTimerStore, type TimerStore } from '../timer/timerStore.ts'
import { DB_NAME, type LogbookStorage, openLogbook } from './db.ts'
import {
  createSessionLog,
  deviceStatus,
  PERSIST_RETRY_MS,
  type PersistentStorageManager,
  type SessionLog,
} from './sessionLog.ts'

// A fresh, empty in-memory IndexedDB for every test.
beforeEach(() => {
  globalThis.indexedDB = new IDBFactory()
})

const SECOND = 1000
const MINUTE = 60 * SECOND

/** A time in Toronto in December 2026 (UTC-5), e.g. toronto('2026-12-10', '21:30'). */
const toronto = (date: string, time: string): number => Date.parse(`${date}T${time}:00-05:00`)

interface Harness {
  readonly clock: { now: number }
  readonly timer: TimerStore
  readonly log: SessionLog
  readonly stop: () => void
}

/** The timer store on a clock the test moves, in Toronto. */
function timerOn(clock: { now: number }): TimerStore {
  let ids = 0
  const contextAt = (): TimerContext => ({
    now: clock.now,
    timeZone: 'America/Toronto',
    newSessionId: () => `session-${++ids}`,
  })
  return createTimerStore(POMODORO, contextAt)
}

/** A timer store and a started session log on the same clock. By default the log opens the real (in-memory) database. */
function harness({
  at = toronto('2026-12-10', '09:00'),
  open = () => openLogbook(),
  storageManager = undefined as PersistentStorageManager | undefined,
} = {}): Harness {
  const clock = { now: at }
  const timer = timerOn(clock)
  const log = createSessionLog({ timer, open, storageManager, now: () => clock.now })
  const stop = log.start()
  return { clock, timer, log, stop }
}

/** One 25-minute focus session run to zero, from the current time (an offered break is skipped first). */
function completeFocus({ timer, clock }: Pick<Harness, 'timer' | 'clock'>): void {
  if (timer.getSnapshot().view.mode !== 'focus') {
    timer.act('skip')
  }
  timer.act('start')
  clock.now += 25 * MINUTE
  timer.tick()
}

/** Focus for `seconds`, then Stop (an offered break is skipped first). */
function focusThenStop({ timer, clock }: Pick<Harness, 'timer' | 'clock'>, seconds: number): void {
  if (timer.getSnapshot().view.mode !== 'focus') {
    timer.act('skip')
  }
  timer.act('start')
  clock.now += seconds * SECOND
  timer.act('stop')
}

/** Every saved session, read straight from the database. */
async function savedSessions(): Promise<SessionRecord[]> {
  const db = await openDB(DB_NAME)
  try {
    return (await db.getAll('sessions')) as SessionRecord[]
  } finally {
    db.close()
  }
}

async function storedPersistTime(): Promise<unknown> {
  const db = await openDB(DB_NAME)
  try {
    return db.objectStoreNames.contains('meta') ? await db.get('meta', 'persistRequestedAt') : undefined
  } finally {
    db.close()
  }
}

/** Saves sessions into the database before the app opens, as an earlier visit would have. */
async function preload(...records: Pick<SessionRecord, 'id' | 'localDate' | 'focusedSeconds'>[]): Promise<void> {
  const storage = await openLogbook()
  for (const { id, localDate, focusedSeconds } of records) {
    const start = toronto(localDate, '08:00')
    const iso = (instant: number) => new Date(instant).toISOString()
    await storage.saveSession({
      id,
      tagId: null,
      startedAt: iso(start),
      endedAt: iso(start + focusedSeconds * SECOND),
      localDate,
      timeZone: 'America/Toronto',
      utcOffsetMinutes: -300,
      plannedMinutes: 25,
      focusedSeconds,
      stretches: [{ start: iso(start), end: iso(start + focusedSeconds * SECOND) }],
      outcome: 'completed',
    })
  }
  storage.close()
}

/** Opens the real database, with saveSession wrapped in a spy that fails while `control.failing` is true. */
function spiedStorage(control = { failing: false }) {
  const saveSession = vi.fn<(record: SessionRecord) => Promise<void>>()
  const open = async (): Promise<LogbookStorage> => {
    const storage = await openLogbook()
    saveSession.mockImplementation(async (record) => {
      if (control.failing) {
        throw new DOMException('The disk is full.', 'QuotaExceededError')
      }
      await storage.saveSession(record)
    })
    return { ...storage, saveSession }
  }
  return { open, saveSession, control }
}

/** A storage manager whose persisted() answers `granted`. */
function spiedManager(granted = false) {
  return {
    persisted: vi.fn(async () => granted),
    persist: vi.fn(async () => true),
  }
}

describe('saving counted sessions (D-85)', () => {
  it('saves a counted session once, exactly as the timer recorded it', async () => {
    const h = harness()
    completeFocus(h)
    await h.log.settled()

    expect(await savedSessions()).toEqual([h.timer.getSnapshot().records[0]])

    // Later steps don't save it again.
    h.timer.act('start')
    h.timer.act('pause')
    await h.log.settled()
    expect(await savedSessions()).toHaveLength(1)
  })

  it('never writes a discarded session: 14:59 is not saved, 15:00 is', async () => {
    const storage = spiedStorage()
    const h = harness({ open: storage.open })

    focusThenStop(h, 14 * 60 + 59)
    await h.log.settled()
    expect(storage.saveSession).not.toHaveBeenCalled()
    expect(await savedSessions()).toEqual([])

    focusThenStop(h, 15 * 60)
    await h.log.settled()
    expect(storage.saveSession).toHaveBeenCalledTimes(1)
    expect(await savedSessions()).toMatchObject([{ focusedSeconds: 900, outcome: 'stopped_early' }])
  })

  it('saves a session that ended while the database was still opening, once it opens', async () => {
    let finishOpening: () => void = () => undefined
    const opened = new Promise<void>((resolve) => {
      finishOpening = resolve
    })
    const h = harness({
      open: async () => {
        await opened
        return openLogbook()
      },
    })

    completeFocus(h)
    expect(h.log.getSnapshot()).toEqual({ status: 'opening', todaySeconds: null, unsaved: false })

    finishOpening()
    await h.log.settled()
    expect(h.log.getSnapshot()).toEqual({ status: 'ready', todaySeconds: 1500, unsaved: false })
    expect(await savedSessions()).toHaveLength(1)
  })

  it('opens the database once when started, stopped and started again (React development mode), and saves once', async () => {
    const clock = { now: toronto('2026-12-10', '09:00') }
    const timer = timerOn(clock)
    const open = vi.fn(() => openLogbook())
    const log = createSessionLog({ timer, open, storageManager: undefined, now: () => clock.now })

    const stopFirst = log.start()
    stopFirst()
    const stop = log.start()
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
    await preload(
      { id: 'yesterday', localDate: '2026-12-09', focusedSeconds: 3000 },
      { id: 'earlier-today', localDate: '2026-12-10', focusedSeconds: 1500 },
    )
    const h = harness()
    await h.log.settled()
    expect(h.log.getSnapshot()).toEqual({ status: 'ready', todaySeconds: 1500, unsaved: false })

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
    const h = harness({ at: toronto('2026-12-10', '21:00') })
    completeFocus(h)
    await h.log.settled()

    expect(await savedSessions()).toMatchObject([{ localDate: '2026-12-10', startedAt: '2026-12-11T02:00:00.000Z' }])
    expect(h.log.getSnapshot().todaySeconds).toBe(1500)
  })

  it('sums seconds before rounding: two 15:30 sessions show 31m', async () => {
    const h = harness()
    focusThenStop(h, 15 * 60 + 30)
    focusThenStop(h, 15 * 60 + 30)
    await h.log.settled()

    expect(h.log.getSnapshot().todaySeconds).toBe(31 * 60)
    expect(formatTotal(h.log.getSnapshot().todaySeconds ?? -1)).toBe('31m')
  })

  it("leaves a session started at 23:55 and saved after midnight out of the new day's total (D-11)", async () => {
    const h = harness({ at: toronto('2026-12-10', '20:00') })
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

  /** Puts the timer, which has a break on offer, into a state at 23:50 or later on 2026-12-10. */
  const STATES: readonly [string, (h: Harness) => void][] = [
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
    const h = harness({ at: toronto('2026-12-10', '21:00') })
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
    await preload({ id: 'earlier', localDate: '2026-12-10', focusedSeconds: 1500 })
    const manager = spiedManager()
    const h = harness({ storageManager: manager })
    await h.log.settled()

    expect(h.log.getSnapshot().status).toBe('ready')
    expect(manager.persist).not.toHaveBeenCalled()
    expect(manager.persisted).not.toHaveBeenCalled()
    expect(await storedPersistTime()).toBeUndefined()
  })

  it('is requested right after the first save, and the time is kept', async () => {
    const manager = spiedManager()
    const h = harness({ storageManager: manager })
    completeFocus(h)
    await h.log.settled()

    expect(manager.persist).toHaveBeenCalledTimes(1)
    expect(await storedPersistTime()).toBe(new Date(toronto('2026-12-10', '09:25')).toISOString())
  })

  it('is not requested when the browser already keeps the data', async () => {
    const manager = spiedManager(true)
    const h = harness({ storageManager: manager })
    completeFocus(h)
    await h.log.settled()

    expect(manager.persisted).toHaveBeenCalledTimes(1)
    expect(manager.persist).not.toHaveBeenCalled()
    expect(await storedPersistTime()).toBeUndefined()
  })

  it('is not requested again within 30 days, and is again at 30 days, each time right after a save', async () => {
    const manager = spiedManager()
    const h = harness({ storageManager: manager })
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
    const h = harness({ storageManager: manager })
    completeFocus(h)
    await h.log.settled()

    expect(manager.persist).toHaveBeenCalledTimes(asks ? 1 : 0)
    expect(await storedPersistTime()).toBe(new Date(asks ? saveAt : saveAt - age).toISOString())
  })

  it.each([
    ['no storage manager', undefined],
    ['a storage manager without persist()', {}],
  ])('does nothing with %s', async (_name, manager) => {
    const h = harness({ storageManager: manager })
    completeFocus(h)
    await h.log.settled()

    expect(h.log.getSnapshot()).toEqual({ status: 'ready', todaySeconds: 1500, unsaved: false })
    expect(await storedPersistTime()).toBeUndefined()
  })
})

describe('a failed save (D-85)', () => {
  it('leaves the timer as it would be, says so, retries at the next timer step and clears the message once saved', async () => {
    const storage = spiedStorage({ failing: true })
    const manager = spiedManager()
    const h = harness({ open: storage.open, storageManager: manager })
    // The same timer with nothing saving, on its own clock, for comparison.
    const controlClock = { now: h.clock.now }
    const control = timerOn(controlClock)
    await h.log.settled()

    completeFocus(h)
    completeFocus({ timer: control, clock: controlClock })
    await h.log.settled()
    expect(storage.saveSession).toHaveBeenCalledTimes(1)
    expect(h.log.getSnapshot()).toEqual({ status: 'ready', todaySeconds: 0, unsaved: true })
    expect(h.timer.getSnapshot().state).toEqual(control.getSnapshot().state)
    expect(h.timer.getSnapshot().view).toMatchObject({ mode: 'short_break', status: 'idle', dots: 1 })
    expect(manager.persist).not.toHaveBeenCalled()

    // Ticks are not steps: no retry.
    h.clock.now += 30 * SECOND
    h.timer.tick()
    await h.log.settled()
    expect(storage.saveSession).toHaveBeenCalledTimes(1)

    // The next step retries; it fails again, so the message stays.
    h.timer.act('start')
    await h.log.settled()
    expect(storage.saveSession).toHaveBeenCalledTimes(2)
    expect(h.log.getSnapshot().unsaved).toBe(true)

    // The step after that succeeds: saved once, the message clears, the total and the request follow.
    storage.control.failing = false
    h.clock.now += MINUTE
    h.timer.act('pause')
    await h.log.settled()
    expect(storage.saveSession).toHaveBeenCalledTimes(3)
    expect(h.log.getSnapshot()).toEqual({ status: 'ready', todaySeconds: 1500, unsaved: false })
    expect(await savedSessions()).toEqual([h.timer.getSnapshot().records[0]])
    expect(manager.persist).toHaveBeenCalledTimes(1)
    expect(h.timer.getSnapshot().view).toMatchObject({ mode: 'short_break', status: 'paused' })
  })

  it('keeps every unsaved session in memory and saves them all, oldest first', async () => {
    const storage = spiedStorage({ failing: true })
    const h = harness({ open: storage.open })
    completeFocus(h)
    completeFocus(h)
    await h.log.settled()
    expect(await savedSessions()).toEqual([])

    storage.control.failing = false
    h.timer.act('start')
    await h.log.settled()

    const [first, second] = h.timer.getSnapshot().records
    expect(storage.saveSession.mock.calls.slice(-2)).toEqual([[first], [second]])
    expect(await savedSessions()).toHaveLength(2)
    expect(h.log.getSnapshot()).toEqual({ status: 'ready', todaySeconds: 3000, unsaved: false })
  })
})

describe('a database that cannot be opened (D-85)', () => {
  it('says "Not saving on this device", keeps the timer working and never tries to save', async () => {
    const open = vi.fn(async (): Promise<LogbookStorage> => {
      throw new DOMException('IndexedDB is not available.', 'InvalidStateError')
    })
    const manager = spiedManager()
    const h = harness({ open, storageManager: manager })
    await h.log.settled()

    expect(h.log.getSnapshot()).toEqual({ status: 'unavailable', todaySeconds: 0, unsaved: false })
    expect(deviceStatus(h.log.getSnapshot().status).label).toBe('Not saving on this device')

    completeFocus(h)
    h.timer.act('start')
    await h.log.settled()

    expect(h.timer.getSnapshot().records).toHaveLength(1)
    expect(h.timer.getSnapshot().view).toMatchObject({ mode: 'short_break', status: 'running', dots: 1 })
    expect(h.log.getSnapshot()).toEqual({ status: 'unavailable', todaySeconds: 0, unsaved: false })
    expect(open).toHaveBeenCalledTimes(1)
    expect(manager.persisted).not.toHaveBeenCalled()
    expect(manager.persist).not.toHaveBeenCalled()
  })

  it('says "On this device" otherwise, including while the database is opening', () => {
    expect(deviceStatus('opening').label).toBe('On this device')
    expect(deviceStatus('ready').label).toBe('On this device')
  })
})
