import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { type IDBPDatabase, openDB } from 'idb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ALL_TAGS } from '../stats/filter.ts'
import { statsPageLoading, statsPageView } from '../stats/statsPage.ts'
import { formatTotal } from '../stats/today.ts'
import { FakeChannels, FakeLocks, FakeTimeouts } from '../testing/fakeTabs.ts'
import { type Clock, completeFocus, iso, openTab, SECOND, type Tab, type TabOptions, TORONTO, toronto } from '../testing/logHarness.ts'
import { ADDED_AT } from '../testing/presets.ts'
import type { SessionRecord } from '../timer/session.ts'
import { DB_NAME, DB_VERSION, type LogbookStorage, openLogbook } from './db.ts'
import type { OpenEvents } from './sessionLog.ts'

// Slice 14a (D-135): every tab reads all saved sessions in one go, keeps the
// ones that pass the session checks (D-127), and builds Today from them.

/** Runs `action` on the database at the current version, opened directly around the code under test; creates it first if needed. */
async function withDatabase<T>(action: (db: IDBPDatabase) => Promise<T>): Promise<T> {
  ;(await openLogbook({ now: () => ADDED_AT })).close()
  const db = await openDB(DB_NAME)
  try {
    return await action(db)
  } finally {
    db.close()
  }
}

/** Stores records in the sessions store as they are, as an earlier visit (or someone in the Console) would. */
function preload(...records: unknown[]): Promise<void> {
  return withDatabase(async (db) => {
    for (const record of records) {
      await db.put('sessions', record)
    }
  })
}

/** A valid counted session on `localDate`, started at `time` Toronto time, focused for `focused` seconds in one stretch. */
function sessionAt(localDate: string, time: string, focused: number): SessionRecord {
  const start = toronto(localDate, time)
  return {
    id: crypto.randomUUID(),
    taskName: '',
    tagId: null,
    note: '',
    deleted: false,
    changedAt: null,
    startedAt: iso(start),
    endedAt: iso(start + focused * SECOND),
    localDate,
    timeZone: TORONTO,
    utcOffsetMinutes: -300,
    plannedMinutes: Math.max(25, Math.ceil(focused / 60)),
    focusedSeconds: focused,
    stretches: [{ start: iso(start), end: iso(start + focused * SECOND) }],
    outcome: 'completed',
  }
}

/** A session whose stretches don't add up to its focused time: it fails the "stretch_sum" check. */
function stretchesDontAddUp(localDate: string, time: string): SessionRecord {
  const session = sessionAt(localDate, time, 25 * 60)
  return { ...session, focusedSeconds: 20 * 60 }
}

/** A session with a time that doesn't parse: it fails the "timestamps" check. */
function badTimestamp(localDate: string, time: string): SessionRecord {
  return { ...sessionAt(localDate, time, 25 * 60), endedAt: 'half past nine' }
}

let locks: FakeLocks
let channels: FakeChannels
let timeouts: FakeTimeouts
let clock: Clock

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory()
  locks = new FakeLocks()
  channels = new FakeChannels()
  timeouts = new FakeTimeouts()
  clock = { now: toronto('2026-12-10', '09:00') }
})

afterEach(() => {
  vi.restoreAllMocks()
})

/**
 * Opens the real database, counting the reads of every session; while `failing` holds an error, those
 * reads fail with it. `stepAside` makes the tab step aside for a newer version (D-85).
 */
function countedStorage() {
  const readSessions = vi.fn<() => Promise<unknown[]>>()
  let events: OpenEvents | undefined
  let real: LogbookStorage | undefined
  const control = {
    failing: null as Error | null,
    readSessions,
    open: async (opened: OpenEvents): Promise<LogbookStorage> => {
      events = opened
      const storage = await openLogbook(opened)
      real = storage
      readSessions.mockImplementation(() => (control.failing === null ? storage.readSessions() : Promise.reject(control.failing)))
      return { ...storage, readSessions }
    },
    stepAside: () => {
      real?.close()
      events?.onClosed('newer_version')
    },
  }
  return control
}

/** A Logbook tab on the shared fake locks and channel. */
function tabNamed(name: string, options: TabOptions = {}): Tab {
  return openTab({
    clock,
    tabs: { locks: locks.forTab(name), openChannel: channels.forTab(name), after: timeouts.after, databaseVersion: DB_VERSION },
    ...options,
  })
}

/** Lets every tab's storage work, lock grants and channel messages run until things are quiet. */
async function settle(...tabs: Tab[]): Promise<void> {
  for (let round = 0; round < 5; round++) {
    await new Promise((resolve) => setTimeout(resolve, 0))
    await Promise.all(tabs.map((tab) => tab.log.settled()))
  }
}

function watchWarnings() {
  for (const method of ['log', 'info', 'error', 'debug'] as const) {
    vi.spyOn(console, method).mockImplementation(() => undefined)
  }
  return vi.spyOn(console, 'warn').mockImplementation(() => undefined)
}

const idsOf = (tab: Tab): string[] | null => tab.log.getSnapshot().sessions?.map((session) => session.id).sort() ?? null
const sorted = (...sessions: SessionRecord[]): string[] => sessions.map((session) => session.id).sort()

describe('one checked read of all sessions (D-135)', () => {
  it('reads every saved session, of every date, when the database opens, in a tab that never runs the timer', async () => {
    const yesterday = sessionAt('2026-12-09', '08:00', 50 * 60)
    const today = sessionAt('2026-12-10', '08:00', 25 * 60)
    const lastYear = sessionAt('2025-06-01', '08:00', 25 * 60)
    await preload(yesterday, today, lastYear)
    const a = tabNamed('A')
    await settle(a)
    const storage = countedStorage()

    const b = tabNamed('B', { open: storage.open })
    await settle(a, b)

    expect(b.log.getSnapshot().tab).toBe('waiting')
    expect(storage.readSessions).toHaveBeenCalledTimes(1)
    expect(idsOf(b)).toEqual(sorted(yesterday, today, lastYear))
    expect(b.log.getSnapshot()).toMatchObject({ status: 'ready', todaySeconds: 25 * 60, todaySessions: 1 })
  })

  it('in the tab that takes the timer, reads them again as it takes over, as Today always has (D-82)', async () => {
    const storage = countedStorage()

    const tab = tabNamed('A', { open: storage.open })
    await settle(tab)

    // Once at the open, once as the timer loads: a frozen page may have missed session_saved messages.
    expect(tab.log.getSnapshot().tab).toBe('in_charge')
    expect(storage.readSessions).toHaveBeenCalledTimes(2)
  })

  it('reads them again after this tab saves a session, and the list has the new one', async () => {
    const storage = countedStorage()
    const tab = tabNamed('A', { open: storage.open })
    await settle(tab)
    expect(tab.log.getSnapshot().sessions).toEqual([])
    const reads = storage.readSessions.mock.calls.length

    completeFocus(tab)
    await settle(tab)

    expect(storage.readSessions.mock.calls.length).toBe(reads + 1)
    expect(tab.log.getSnapshot().sessions).toEqual(tab.timer.getSnapshot().records)
    expect(tab.log.getSnapshot()).toMatchObject({ todaySeconds: 25 * 60, todaySessions: 1 })
  })

  it("reads them again when another tab's session_saved arrives, in a tab that doesn't run the timer (D-81, D-82)", async () => {
    const a = tabNamed('A')
    await settle(a)
    const storage = countedStorage()
    const b = tabNamed('B', { open: storage.open })
    await settle(a, b)
    expect(b.log.getSnapshot()).toMatchObject({ tab: 'waiting', sessions: [], todaySeconds: 0 })
    const reads = storage.readSessions.mock.calls.length

    completeFocus(a)
    await settle(a, b)

    expect(storage.readSessions.mock.calls.length).toBe(reads + 1)
    expect(b.log.getSnapshot().sessions).toEqual(a.timer.getSnapshot().records)
    expect(b.log.getSnapshot()).toMatchObject({ tab: 'waiting', todaySeconds: 25 * 60, todaySessions: 1 })
  })

  it('the message alone is enough: a session_saved with no data makes a tab read what is stored now', async () => {
    const b = tabNamed('B')
    await settle(b)
    const other = sessionAt('2026-12-10', '07:00', 30 * 60)
    await preload(other)

    channels.forTab('X')().postMessage({ type: 'session_saved' })
    await settle(b)

    expect(idsOf(b)).toEqual(sorted(other))
    expect(b.log.getSnapshot().todaySeconds).toBe(30 * 60)
  })

  it('leaves a record that fails its checks out of the list and out of Today; it stays stored', async () => {
    const good = sessionAt('2026-12-10', '07:00', 25 * 60)
    const broken = stretchesDontAddUp('2026-12-10', '08:00')
    await preload(good, broken)
    watchWarnings()

    const tab = tabNamed('A')
    await settle(tab)

    expect(idsOf(tab)).toEqual(sorted(good))
    expect(tab.log.getSnapshot()).toMatchObject({ todaySeconds: 25 * 60, todaySessions: 1 })
    expect(await withDatabase((db) => db.count('sessions'))).toBe(2)
  })

  it('counts overlapping time once in Today, and both sessions in Sessions today (D-15, D-127)', async () => {
    // Two devices at once: 07:00–07:25 and 07:10–07:40 cover 40 minutes, not 55.
    await preload(sessionAt('2026-12-10', '07:00', 25 * 60), sessionAt('2026-12-10', '07:10', 30 * 60))

    const tab = tabNamed('A')
    await settle(tab)

    expect(tab.log.getSnapshot()).toMatchObject({ todaySeconds: 40 * 60, todaySessions: 2 })
    expect(formatTotal(tab.log.getSnapshot().todaySeconds ?? -1)).toBe('40m')
  })

  it('a local date change updates Today from the list in memory, with no new read', async () => {
    const tonight = sessionAt('2026-12-10', '08:00', 25 * 60)
    // Saved before flying west: dated tomorrow, and already in the list.
    const tomorrow = sessionAt('2026-12-11', '06:00', 45 * 60)
    await preload(tonight, tomorrow)
    clock.now = toronto('2026-12-10', '23:59')
    const storage = countedStorage()
    const tab = tabNamed('A', { open: storage.open })
    await settle(tab)
    expect(tab.log.getSnapshot()).toMatchObject({ todaySeconds: 25 * 60, todaySessions: 1 })
    const reads = storage.readSessions.mock.calls.length

    // The timer store ticks at least once a minute in every tab (TimerProvider).
    clock.now = toronto('2026-12-11', '00:00') + 30 * SECOND
    tab.timer.tick()

    // At once, before any storage work runs: nothing is read.
    expect(tab.timer.getSnapshot().view.today).toBe('2026-12-11')
    expect(tab.log.getSnapshot()).toMatchObject({ todaySeconds: 45 * 60, todaySessions: 1 })
    await settle(tab)
    expect(storage.readSessions.mock.calls.length).toBe(reads)
  })

  it("a date change in a tab that doesn't run the timer moves Today too", async () => {
    await preload(sessionAt('2026-12-10', '08:00', 25 * 60))
    clock.now = toronto('2026-12-10', '23:59')
    const a = tabNamed('A')
    await settle(a)
    const b = tabNamed('B')
    await settle(a, b)
    expect(b.log.getSnapshot()).toMatchObject({ tab: 'waiting', todaySeconds: 25 * 60 })

    clock.now = toronto('2026-12-11', '00:00') + 30 * SECOND
    b.timer.tick()

    expect(b.log.getSnapshot()).toMatchObject({ todaySeconds: 0, todaySessions: 0 })
    expect(b.log.getSnapshot().sessions).toHaveLength(1)
  })
})

describe("null while the sessions can't be read (D-82, D-135)", () => {
  it('while the database is opening', () => {
    const tab = tabNamed('A', { open: () => new Promise(() => undefined) })

    expect(tab.log.getSnapshot()).toMatchObject({ status: 'opening', sessions: null, todaySeconds: null, todaySessions: null })
  })

  it("when the database can't be opened", async () => {
    const tab = tabNamed('A', {
      open: async () => {
        throw new DOMException('IndexedDB is not available.', 'InvalidStateError')
      },
    })
    await settle(tab)

    expect(tab.log.getSnapshot()).toMatchObject({ status: 'unavailable', sessions: null, todaySeconds: null, todaySessions: null })
  })

  it('once the tab steps aside for a newer version, and a session_saved after that reads nothing', async () => {
    await preload(sessionAt('2026-12-10', '08:00', 25 * 60))
    const storage = countedStorage()
    const tab = tabNamed('A', { open: storage.open })
    await settle(tab)
    expect(tab.log.getSnapshot().sessions).toHaveLength(1)

    storage.stepAside()
    expect(tab.log.getSnapshot()).toMatchObject({ status: 'stepped_aside', sessions: null, todaySeconds: null, todaySessions: null })

    const reads = storage.readSessions.mock.calls.length
    channels.forTab('X')().postMessage({ type: 'session_saved' })
    clock.now = toronto('2026-12-11', '00:00') + 30 * SECOND
    tab.timer.tick()
    await settle(tab)
    expect(storage.readSessions.mock.calls.length).toBe(reads)
    expect(tab.log.getSnapshot()).toMatchObject({ sessions: null, todaySeconds: null, todaySessions: null })
  })

  it('in a tab that is out of date: the database is already newer than it can open (D-95)', async () => {
    ;(await openDB(DB_NAME, DB_VERSION + 1)).close()

    const tab = tabNamed('A')
    await settle(tab)

    expect(tab.log.getSnapshot()).toMatchObject({ status: 'stepped_aside', tab: 'out_of_date', sessions: null, todaySeconds: null, todaySessions: null })
  })
})

describe("the timer's This week and Streak in the snapshot (D-137, slice 16)", () => {
  it("come from the same checked read as Today, whatever the sessions' tags: a deleted tag, an unknown one, none", async () => {
    const deleted = { id: crypto.randomUUID(), name: 'Reading', deleted: true, updatedAt: iso(toronto('2026-12-01', '09:00')) }
    await withDatabase((db) => db.put('tags', deleted))
    await preload(
      { ...sessionAt('2026-12-08', '08:00', 25 * 60), tagId: deleted.id },
      { ...sessionAt('2026-12-09', '08:00', 25 * 60), tagId: crypto.randomUUID() },
      sessionAt('2026-12-10', '08:00', 25 * 60),
      // Fails a session check, so it makes no streak day.
      stretchesDontAddUp('2026-12-07', '08:00'),
    )
    watchWarnings()

    const tab = tabNamed('A')
    await settle(tab)

    expect(tab.log.getSnapshot().tags).toEqual([])
    expect(tab.log.getSnapshot()).toMatchObject({ todaySeconds: 25 * 60, weekSeconds: 75 * 60, streak: { days: 3, state: 'going' } })
  })

  it('at a date change, a streak that was going turns at risk and a new week starts from the list in memory, with no new read', async () => {
    // December 12, 2026 is a Saturday.
    await preload(sessionAt('2026-12-11', '08:00', 50 * 60), sessionAt('2026-12-12', '08:00', 25 * 60))
    clock.now = toronto('2026-12-12', '23:59')
    const storage = countedStorage()
    const tab = tabNamed('A', { open: storage.open })
    await settle(tab)
    expect(tab.log.getSnapshot()).toMatchObject({ weekSeconds: 75 * 60, streak: { days: 2, state: 'going' } })
    const reads = storage.readSessions.mock.calls.length

    clock.now = toronto('2026-12-13', '00:00') + 30 * SECOND
    tab.timer.tick()

    // At once, before any storage work runs: nothing is read.
    expect(tab.log.getSnapshot()).toMatchObject({ todaySeconds: 0, weekSeconds: 0, streak: { days: 2, state: 'at_risk' } })
    await settle(tab)
    expect(storage.readSessions.mock.calls.length).toBe(reads)
  })

  it('a session saved in another tab turns an at-risk streak back to going; a tick in between works nothing out again', async () => {
    await preload(sessionAt('2026-12-09', '08:00', 25 * 60))
    const a = tabNamed('A')
    await settle(a)
    const b = tabNamed('B')
    await settle(a, b)
    const before = b.log.getSnapshot().streak
    expect(before).toEqual({ days: 1, state: 'at_risk' })

    // Same object: a tick on the same day doesn't work the numbers out again.
    a.timer.act('start')
    clock.now += 60 * SECOND
    a.timer.tick()
    b.timer.tick()
    expect(b.log.getSnapshot().streak).toBe(before)

    clock.now += 24 * 60 * SECOND
    a.timer.tick()
    await settle(a, b)
    expect(a.log.getSnapshot()).toMatchObject({ weekSeconds: 50 * 60, streak: { days: 2, state: 'going' } })
    expect(b.log.getSnapshot()).toMatchObject({ weekSeconds: 50 * 60, streak: { days: 2, state: 'going' } })
  })

  /** Which of the timer's four numbers are null, for every snapshot from the first one on. */
  function nullsSeen(tab: Tab): () => string[] {
    const seen = new Set<string>()
    const look = (): void => {
      const { sessions, todaySeconds, todaySessions, weekSeconds, streak } = tab.log.getSnapshot()
      seen.add([sessions, todaySeconds, todaySessions, weekSeconds, streak].map((value) => (value === null ? 'null' : 'read')).join(' '))
    }
    look()
    tab.log.subscribe(look)
    return () => [...seen]
  }
  const ALL_NULL = 'null null null null null'
  const ALL_READ = 'read read read read read'

  it('are null exactly when Today is: while the database opens, and once the tab steps aside or the browser closes it', async () => {
    await preload(sessionAt('2026-12-10', '08:00', 25 * 60))
    const storage = countedStorage()
    const tab = tabNamed('A', { open: storage.open })
    const seen = nullsSeen(tab)
    expect(seen()).toEqual([ALL_NULL])
    await settle(tab)
    expect(seen()).toEqual([ALL_NULL, ALL_READ])

    storage.stepAside()

    expect(tab.log.getSnapshot()).toMatchObject({ status: 'stepped_aside', weekSeconds: null, streak: null })
    expect(seen()).toEqual([ALL_NULL, ALL_READ])
  })

  it("are null when the database can't be opened, or is newer than this tab can open", async () => {
    const unavailable = tabNamed('A', {
      open: async () => {
        throw new DOMException('IndexedDB is not available.', 'InvalidStateError')
      },
    })
    const seenUnavailable = nullsSeen(unavailable)
    await settle(unavailable)
    expect(unavailable.log.getSnapshot().status).toBe('unavailable')
    expect(seenUnavailable()).toEqual([ALL_NULL])

    ;(await openDB(DB_NAME, DB_VERSION + 1)).close()
    const outOfDate = tabNamed('B')
    const seenOutOfDate = nullsSeen(outOfDate)
    await settle(outOfDate)
    expect(outOfDate.log.getSnapshot().tab).toBe('out_of_date')
    expect(seenOutOfDate()).toEqual([ALL_NULL])
  })
})

describe('the console warning for records left out (D-135)', () => {
  it('says once per page load how many and which checks, never a record or any field of one', async () => {
    const broken = stretchesDontAddUp('2026-12-10', '08:00')
    const unparsable = badTimestamp('2026-12-10', '09:00')
    await preload(sessionAt('2026-12-10', '07:00', 25 * 60), broken, unparsable)
    const warn = watchWarnings()

    const tab = tabNamed('A')
    await settle(tab)

    expect(warn.mock.calls).toEqual([['2 saved sessions were left out of the stats: they failed the "stretch_sum" and "timestamps" checks.']])
    const said = JSON.stringify(warn.mock.calls)
    for (const record of [broken, unparsable]) {
      for (const field of [record.id, record.startedAt, record.endedAt, record.stretches[0].start, record.stretches[0].end]) {
        expect(said).not.toContain(field)
      }
    }
    expect(said).not.toContain(String(broken.focusedSeconds))
  })

  it('one record: "1 saved session was left out of the stats: it failed the "stretch_sum" check."', async () => {
    await preload(stretchesDontAddUp('2026-12-10', '08:00'))
    const warn = watchWarnings()

    const tab = tabNamed('A')
    await settle(tab)

    expect(warn.mock.calls).toEqual([['1 saved session was left out of the stats: it failed the "stretch_sum" check.']])
  })

  it("doesn't warn again at later reads with the same failures, here or after another tab's save", async () => {
    await preload(stretchesDontAddUp('2026-12-10', '08:00'))
    const warn = watchWarnings()
    const storage = countedStorage()
    const a = tabNamed('A', { open: storage.open })
    await settle(a)
    const b = tabNamed('B')
    await settle(a, b)
    expect(warn).toHaveBeenCalledTimes(2) // One per page load: tab A's and tab B's.

    completeFocus(a)
    await settle(a, b)
    completeFocus(a)
    await settle(a, b)

    expect(storage.readSessions.mock.calls.length).toBeGreaterThanOrEqual(3)
    expect(b.log.getSnapshot().sessions).toHaveLength(2)
    expect(warn).toHaveBeenCalledTimes(2)
  })

  it('warns again when the count changes, and when the checks change', async () => {
    await preload(stretchesDontAddUp('2026-12-10', '08:00'))
    const warn = watchWarnings()
    const tab = tabNamed('A')
    await settle(tab)
    expect(warn).toHaveBeenCalledTimes(1)

    // Another record with the same check: the count changes.
    await preload(stretchesDontAddUp('2026-12-10', '10:00'))
    channels.forTab('X')().postMessage({ type: 'session_saved' })
    await settle(tab)
    expect(warn.mock.calls.at(-1)).toEqual(['2 saved sessions were left out of the stats: they failed the "stretch_sum" check.'])

    // A different check, same count: replace one with a bad timestamp.
    const [first] = (await withDatabase((db) => db.getAll('sessions'))) as SessionRecord[]
    await withDatabase((db) => db.delete('sessions', first.id))
    await preload(badTimestamp('2026-12-10', '11:00'))
    channels.forTab('X')().postMessage({ type: 'session_saved' })
    await settle(tab)
    expect(warn.mock.calls.at(-1)).toEqual(['2 saved sessions were left out of the stats: they failed the "stretch_sum" and "timestamps" checks.'])
    expect(warn).toHaveBeenCalledTimes(3)

    // The same again: nothing more.
    channels.forTab('X')().postMessage({ type: 'session_saved' })
    await settle(tab)
    expect(warn).toHaveBeenCalledTimes(3)
  })

  it('says nothing when every record passes', async () => {
    await preload(sessionAt('2026-12-10', '07:00', 25 * 60))
    const warn = watchWarnings()

    const tab = tabNamed('A')
    await settle(tab)
    completeFocus(tab)
    await settle(tab)

    expect(warn).not.toHaveBeenCalled()
    expect(tab.log.getSnapshot().sessions).toHaveLength(2)
  })
})

describe('a read of the sessions that fails (D-135, refined in the PR #21 review)', () => {
  /** Tab A with one session of 25 minutes today, read; its reads of the sessions go through `storage`. */
  async function readOnce(storage: ReturnType<typeof countedStorage>): Promise<{ tab: Tab; saved: SessionRecord }> {
    const saved = sessionAt('2026-12-10', '07:00', 25 * 60)
    await preload(saved)
    const tab = tabNamed('A', { open: storage.open })
    await settle(tab)
    expect(tab.log.getSnapshot()).toMatchObject({ status: 'ready', todaySeconds: 25 * 60, todaySessions: 1 })
    return { tab, saved }
  }

  /** Another tab says it saved a session, so this one reads them all again. */
  async function readAgain(tab: Tab): Promise<void> {
    channels.forTab('X')().postMessage({ type: 'session_saved' })
    await settle(tab)
  }

  it('hides the list and every number, a later one like the first, until a read works again (L1, D-171)', async () => {
    watchWarnings()
    const storage = countedStorage()
    const { tab, saved } = await readOnce(storage)
    await preload(sessionAt('2026-12-10', '08:00', 30 * 60))
    const reads = storage.readSessions.mock.calls.length

    storage.failing = new DOMException('The read failed.', 'UnknownError')
    await readAgain(tab)

    expect(storage.readSessions.mock.calls.length).toBe(reads + 1)
    expect(tab.log.getSnapshot()).toMatchObject({
      status: 'ready',
      sessions: null,
      sessionsPending: false,
      todaySeconds: null,
      todaySessions: null,
      weekSeconds: null,
      streak: null,
      tagSecondsToday: null,
    })

    storage.failing = null
    await readAgain(tab)
    expect(idsOf(tab)).toHaveLength(2)
    expect(idsOf(tab)).toEqual(expect.arrayContaining([saved.id]))
    expect(tab.log.getSnapshot()).toMatchObject({ status: 'ready', todaySeconds: 55 * 60, todaySessions: 2 })
  })

  it('warns once for two failed reads in a row: "Couldn\'t read the saved sessions."', async () => {
    const warn = watchWarnings()
    const storage = countedStorage()
    const { tab } = await readOnce(storage)
    expect(warn).not.toHaveBeenCalled()

    storage.failing = new DOMException('The read failed.', 'UnknownError')
    await readAgain(tab)
    await readAgain(tab)

    expect(storage.readSessions).toHaveBeenCalledTimes(4) // The open's, the take-over's, then the two that failed.
    expect(warn.mock.calls).toEqual([["Couldn't read the saved sessions."]])
  })

  it('warns again at a failure after a read that worked, and not at the read that worked', async () => {
    const warn = watchWarnings()
    const storage = countedStorage()
    const { tab } = await readOnce(storage)
    const failure = new DOMException('The read failed.', 'UnknownError')

    storage.failing = failure
    await readAgain(tab)
    expect(warn).toHaveBeenCalledTimes(1)

    storage.failing = null
    await preload(sessionAt('2026-12-10', '08:00', 30 * 60))
    await readAgain(tab)
    expect(warn).toHaveBeenCalledTimes(1)
    expect(tab.log.getSnapshot()).toMatchObject({ todaySeconds: 55 * 60, todaySessions: 2 })

    storage.failing = failure
    await readAgain(tab)
    await readAgain(tab)
    expect(warn.mock.calls).toEqual([["Couldn't read the saved sessions."], ["Couldn't read the saved sessions."]])
  })

  it('the warning holds no record data, not even what the error carried', async () => {
    const warn = watchWarnings()
    const storage = countedStorage()
    const { tab, saved } = await readOnce(storage)

    // An error whose message quotes a record: the console gets the fixed words only.
    storage.failing = new DOMException(`Couldn't read ${JSON.stringify(saved)}.`, 'DataError')
    await readAgain(tab)

    expect(warn.mock.calls).toEqual([["Couldn't read the saved sessions."]])
    const said = JSON.stringify(warn.mock.calls)
    for (const field of [saved.id, saved.startedAt, saved.endedAt, saved.localDate, String(saved.focusedSeconds)]) {
      expect(said).not.toContain(field)
    }
  })
})

describe('sessionsPending: the Stats page waits for the first read of the sessions (D-134, slice 14b)', () => {
  /**
   * Every value sessionsPending takes in the tab, in order, from its first
   * snapshot on: a run of the same value counts once.
   */
  function pendingTrail(tab: Tab): boolean[] {
    const trail = [tab.log.getSnapshot().sessionsPending]
    tab.log.subscribe(() => {
      const now = tab.log.getSnapshot().sessionsPending
      if (now !== trail.at(-1)) {
        trail.push(now)
      }
    })
    return trail
  }

  /** The real database, with its reads of the sessions held until `release`; `stepAside` as in countedStorage. */
  function gatedStorage() {
    let release: () => void = () => undefined
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    let events: OpenEvents | undefined
    let real: LogbookStorage | undefined
    return {
      release: () => release(),
      open: async (opened: OpenEvents): Promise<LogbookStorage> => {
        events = opened
        const storage = await openLogbook(opened)
        real = storage
        return { ...storage, readSessions: () => gate.then(() => storage.readSessions()) }
      },
      stepAside: () => {
        real?.close()
        events?.onClosed('newer_version')
      },
    }
  }

  const readAgain = async (tab: Tab): Promise<void> => {
    channels.forTab('X')().postMessage({ type: 'session_saved' })
    await settle(tab)
  }

  it('is true while the database opens, false once the first read has worked, and never true again through saves and later reads', async () => {
    await preload(sessionAt('2026-12-10', '07:00', 25 * 60))
    const tab = tabNamed('A')
    const trail = pendingTrail(tab)
    expect(tab.log.getSnapshot()).toMatchObject({ status: 'opening', sessions: null, sessionsPending: true })
    expect(statsPageLoading(tab.log.getSnapshot())).toBe(true)

    await settle(tab)
    expect(tab.log.getSnapshot()).toMatchObject({ status: 'ready', sessionsPending: false })
    expect(tab.log.getSnapshot().sessions).toHaveLength(1)
    expect(statsPageLoading(tab.log.getSnapshot())).toBe(false)

    completeFocus(tab)
    await settle(tab)
    await readAgain(tab)
    expect(tab.log.getSnapshot().sessions).toHaveLength(2)
    expect(trail).toEqual([true, false])
  })

  it('stays true while the database is open and the first read is under way, so the page shows only its title', async () => {
    const storage = gatedStorage()
    const tab = tabNamed('A', { open: storage.open })
    const trail = pendingTrail(tab)

    await vi.waitFor(() => expect(tab.log.getSnapshot().status).toBe('ready'))
    expect(tab.log.getSnapshot()).toMatchObject({ sessions: null, sessionsPending: true })
    expect(statsPageLoading(tab.log.getSnapshot())).toBe(true)

    storage.release()
    await settle(tab)
    expect(tab.log.getSnapshot()).toMatchObject({ sessions: [], sessionsPending: false })
    expect(trail).toEqual([true, false])
  })

  it("a first read that fails settles it too: the page says the sessions can't be read; a read that works later doesn't make it pending again", async () => {
    watchWarnings()
    const storage = countedStorage()
    storage.failing = new DOMException('The read failed.', 'UnknownError')
    const tab = tabNamed('A', { open: storage.open })
    const trail = pendingTrail(tab)

    await settle(tab)
    expect(tab.log.getSnapshot()).toMatchObject({ status: 'ready', sessions: null, sessionsPending: false })
    expect(statsPageLoading(tab.log.getSnapshot())).toBe(false)
    expect(statsPageView({ sessions: tab.log.getSnapshot().sessions, today: '2026-12-10', filter: ALL_TAGS, tags: [], lastReadTags: [] }).state).toBe('unreadable')

    storage.failing = null
    await readAgain(tab)
    expect(tab.log.getSnapshot()).toMatchObject({ sessions: [], sessionsPending: false })
    expect(trail).toEqual([true, false])
  })

  it("is false once the database can't be opened", async () => {
    const tab = tabNamed('A', {
      open: async () => {
        throw new DOMException('IndexedDB is not available.', 'InvalidStateError')
      },
    })
    const trail = pendingTrail(tab)
    await settle(tab)

    expect(tab.log.getSnapshot()).toMatchObject({ status: 'unavailable', sessions: null, sessionsPending: false })
    expect(statsPageLoading(tab.log.getSnapshot())).toBe(false)
    expect(trail).toEqual([true, false])
  })

  it('is false once the tab steps aside during the first read, and stays false when that read ends', async () => {
    const storage = gatedStorage()
    const tab = tabNamed('A', { open: storage.open })
    const trail = pendingTrail(tab)
    await vi.waitFor(() => expect(tab.log.getSnapshot().status).toBe('ready'))

    storage.stepAside()
    expect(tab.log.getSnapshot()).toMatchObject({ status: 'stepped_aside', sessions: null, sessionsPending: false })
    expect(statsPageLoading(tab.log.getSnapshot())).toBe(false)

    storage.release()
    await settle(tab)
    expect(tab.log.getSnapshot()).toMatchObject({ status: 'stepped_aside', sessions: null, sessionsPending: false })
    expect(trail).toEqual([true, false])
  })

  it('is false in a tab that is out of date: the database is already newer than it can open (D-95)', async () => {
    ;(await openDB(DB_NAME, DB_VERSION + 1)).close()

    const tab = tabNamed('A')
    const trail = pendingTrail(tab)
    await settle(tab)

    expect(tab.log.getSnapshot()).toMatchObject({ status: 'stepped_aside', tab: 'out_of_date', sessions: null, sessionsPending: false })
    expect(statsPageLoading(tab.log.getSnapshot())).toBe(false)
    expect(trail).toEqual([true, false])
  })
})
