import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { type IDBPDatabase, openDB } from 'idb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ANSWER_TIMEOUT_MS, HANDOVER_LOCK, MESSAGE_WAIT_MS, TIMER_LOCK } from '../tabs/tabCoordinator.ts'
import { FakeChannels, FakeLocks, FakeTimeouts } from '../testing/fakeTabs.ts'
import {
  type Clock,
  completeFocus,
  freshTimerOf,
  MINUTE,
  openTab,
  sessionOn,
  type Tab,
  type TabOptions,
  timerOn,
  toronto,
} from '../testing/logHarness.ts'
import { ADDED_AT, asVersion2, asVersion3, ONLY_POMODORO } from '../testing/presets.ts'
import { AZ_104 } from '../testing/tags.ts'
import { type SavedTimer, toSavedTimer } from '../timer/savedTimer.ts'
import type { SessionRecord } from '../timer/session.ts'
import { createTimerState } from '../timer/timer.ts'
import { DB_NAME, DB_VERSION, type LogbookStorage, openLogbook, TIMER_KEY } from './db.ts'
import { type OpenEvents, popOutTabOf, timerPagePhase } from './sessionLog.ts'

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

/** Stores a timer record, as an earlier visit (or someone in the Console) would. */
function writeTimerRecord(record: unknown): Promise<void> {
  return withDatabase(async (db) => {
    await db.put('timer', record, TIMER_KEY)
  })
}

let locks: FakeLocks
let channels: FakeChannels
let timeouts: FakeTimeouts
/** The device clock all tabs share. */
let clock: Clock

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory()
  locks = new FakeLocks()
  channels = new FakeChannels()
  timeouts = new FakeTimeouts()
  clock = { now: toronto('2026-12-10', '09:00') }
})

// The lock is never taken by force (D-81).
afterEach(() => {
  vi.restoreAllMocks()
  expect(locks.requests.filter((request) => request.options.steal === true)).toEqual([])
})

/** A Logbook tab on this device: its own timer and session log, the shared database, lock and channel. */
function tabNamed(name: string, options: TabOptions = {}): Tab & { readonly crash: () => void } {
  const tab = openTab({
    clock,
    tabs: { locks: locks.forTab(name), openChannel: channels.forTab(name), after: timeouts.after, databaseVersion: DB_VERSION },
    ...options,
  })
  return {
    ...tab,
    /** The browser closes the tab, or it crashes: no code runs, its locks are let go. */
    crash: () => {
      locks.closeTab(name)
      channels.closeTab(name)
    },
  }
}

/** Lets every tab's storage work, lock grants and channel messages run until things are quiet. */
async function settle(...tabs: Tab[]): Promise<void> {
  for (let round = 0; round < 5; round++) {
    await new Promise((resolve) => setTimeout(resolve, 0))
    await Promise.all(tabs.map((tab) => tab.log.settled()))
  }
}

/** What the Timer page shows in a tab. */
const phaseOf = (tab: Tab) => timerPagePhase(tab.log.getSnapshot(), tab.timer.getSnapshot().loaded)

/**
 * Opens the real database for one tab and keeps hold of it, so a test can
 * make that tab step aside as when another tab upgrades the database (D-85):
 * the connection closes under it, as db.ts closes it, and the app is told
 * why. Or stall its saves, as in a tab that hangs mid-save.
 */
function storageHandle() {
  let events: OpenEvents | undefined
  let storage: LogbookStorage | undefined
  let stalled = false
  return {
    open: async (opened: OpenEvents): Promise<LogbookStorage> => {
      events = opened
      const real = await openLogbook(opened)
      storage = real
      return { ...real, saveStep: (step) => (stalled ? new Promise<void>(() => undefined) : real.saveStep(step)) }
    },
    stepAside: () => {
      storage?.close()
      events?.onClosed('newer_version')
    },
    stallSaves: () => {
      stalled = true
    },
  }
}

/**
 * A tab in charge running other code (an older or broken version): it holds
 * the timer lock, answers Use here with `state` in its hand-over message, and
 * lets go. For handing over what this version never would (D-89).
 */
async function scriptedTabInCharge(name: string, state: unknown): Promise<void> {
  const channel = channels.forTab(name)()
  await new Promise<void>((granted) => {
    void locks.forTab(name).request(
      TIMER_LOCK,
      {},
      () =>
        new Promise<void>((letGo) => {
          channel.onmessage = (event) => {
            const { type, request } = event.data as { readonly type?: unknown; readonly request?: unknown }
            if (type === 'use_here') {
              channel.postMessage({ type: 'handover', request, state })
              letGo()
            }
          }
          granted()
        }),
    )
  })
}

/** A tag ID found only in a handed-over timer or session, to show the console never prints them. A UUID, as a tag must be (D-104). */
const MARKER = '5b1e0000-5b1e-4000-8000-00000000f00d'

function watchConsole() {
  return (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) => vi.spyOn(console, method).mockImplementation(() => undefined))
}

/** Hand-over messages posted so far, with the tab that sent each. */
const handovers = () => channels.posted.filter(({ message }) => (message as { readonly type?: unknown }).type === 'handover')

describe('one tab runs the timer (D-81)', () => {
  it('the second tab waits: its Timer page shows the notice, its input does nothing, and it writes nothing; Today still shows', async () => {
    const a = tabNamed('A')
    await settle(a)
    a.timer.act('start')
    await settle(a)
    const record = await savedTimerRecord()

    const b = tabNamed('B')
    await settle(a, b)

    expect(a.log.getSnapshot().tab).toBe('in_charge')
    expect(phaseOf(a)).toBe('ready')
    expect(b.log.getSnapshot()).toMatchObject({ tab: 'waiting', status: 'ready', todaySeconds: 0 })
    expect(phaseOf(b)).toBe('elsewhere')
    // Only the tab running the timer may have the pop-out (D-119).
    expect(popOutTabOf(a.log.getSnapshot(), a.timer.getSnapshot().loaded)).toEqual({ runsTimer: true, outOfDate: false })
    expect(popOutTabOf(b.log.getSnapshot(), b.timer.getSnapshot().loaded)).toEqual({ runsTimer: false, outOfDate: false })

    // The shortcuts' actions, a press, an edit: nothing happens in B.
    const before = b.timer.getSnapshot()
    b.timer.act('stop')
    b.timer.act('start')
    b.timer.editLength(50)
    expect(b.timer.getSnapshot()).toBe(before)
    clock.now += 30 * MINUTE
    b.timer.tick()
    await settle(a, b)
    expect(b.timer.getSnapshot().records).toEqual([])
    expect(await savedTimerRecord()).toEqual(record)
    expect(locks.holder(TIMER_LOCK)).toBe('A')
  })

  it('Use here before a session: the timer is saved and carries on in the other tab, and a length that the first tab would still set does nothing there', async () => {
    const a = tabNamed('A')
    await settle(a)
    completeFocus(a)
    a.timer.act('skip')
    await settle(a)
    const b = tabNamed('B')
    await settle(a, b)
    const stateInA = a.timer.getSnapshot().state

    b.log.askForTimer()
    expect(b.log.getSnapshot().tab).toBe('asking')
    await settle(a, b)

    // A shows the notice instead of the timer, and "Just this once" has gone with it.
    expect(a.log.getSnapshot().tab).toBe('waiting')
    expect(phaseOf(a)).toBe('elsewhere')
    a.timer.editLength(50)
    a.timer.act('start')
    expect(a.timer.getSnapshot().loaded).toBe(false)

    // B carries on with A's timer, read from the record A saved.
    expect(b.log.getSnapshot().tab).toBe('in_charge')
    expect(phaseOf(b)).toBe('ready')
    expect(b.timer.getSnapshot().state).toEqual(stateInA)
    expect(b.timer.getSnapshot().view).toMatchObject({ mode: 'focus', status: 'idle', plannedMinutes: 25, dots: 1 })
    expect(await savedTimerRecord()).toEqual(toSavedTimer(stateInA, clock.now))
    expect(b.log.getSnapshot().todaySeconds).toBe(1500)
  })

  it('Use here with the discard prompt open: the running session is not discarded, and carries on in the other tab', async () => {
    const a = tabNamed('A')
    await settle(a)
    a.timer.act('start')
    clock.now += 5 * MINUTE
    a.timer.tick()
    const b = tabNamed('B')
    await settle(a, b)
    // In A, Stop was pressed under 15 minutes: the prompt asks before discarding.

    b.log.askForTimer()
    await settle(a, b)
    a.timer.act('stop') // The prompt's Discard, too late: nothing happens.
    // Use here: A's pop-out closes, and B may open one (D-120).
    expect(popOutTabOf(a.log.getSnapshot(), a.timer.getSnapshot().loaded)).toEqual({ runsTimer: false, outOfDate: false })
    expect(popOutTabOf(b.log.getSnapshot(), b.timer.getSnapshot().loaded)).toEqual({ runsTimer: true, outOfDate: false })

    expect(b.timer.getSnapshot().view).toMatchObject({ mode: 'focus', status: 'running', remainingSeconds: 20 * 60 })
    clock.now += 20 * MINUTE
    b.timer.tick()
    await settle(a, b)
    expect(await savedSessions()).toMatchObject([{ outcome: 'completed', focusedSeconds: 1500 }])
  })

  it("Today's total follows in a waiting tab when the tab in charge saves a session, and when it takes over", async () => {
    const a = tabNamed('A')
    await settle(a)
    const b = tabNamed('B')
    await settle(a, b)
    expect(b.log.getSnapshot().todaySeconds).toBe(0)

    completeFocus(a)
    await settle(a, b)
    expect(b.log.getSnapshot().todaySeconds).toBe(1500)

    // B misses the next message (its page was frozen), then takes over: it reads the total again.
    channels.freeze('B')
    completeFocus(a)
    await settle(a, b)
    expect(a.log.getSnapshot().todaySeconds).toBe(3000)
    expect(b.log.getSnapshot().todaySeconds).toBe(1500)

    a.crash()
    await settle(b)
    expect(b.log.getSnapshot().tab).toBe('in_charge')
    expect(b.log.getSnapshot().todaySeconds).toBe(3000)
  })

  it("if the tab in charge doesn't answer within about 3 seconds, says to close it; once it closes, the other tab takes over", async () => {
    const a = tabNamed('A')
    await settle(a)
    a.timer.act('start')
    await settle(a)
    const b = tabNamed('B')
    await settle(a, b)
    channels.freeze('A')

    b.log.askForTimer()
    await settle(a, b)
    timeouts.advance(3000)
    expect(b.log.getSnapshot().tab).toBe('no_answer')
    expect(phaseOf(b)).toBe('elsewhere')
    expect(a.log.getSnapshot().tab).toBe('in_charge')

    // Once A closes, B has the lock; it waits about 3 seconds for a hand-over message that may be on its way (D-89).
    a.crash()
    await settle(b)
    expect(locks.holder(TIMER_LOCK)).toBe('B')
    expect(b.timer.getSnapshot().loaded).toBe(false)
    timeouts.advance(MESSAGE_WAIT_MS)
    await settle(b)
    expect(b.log.getSnapshot().tab).toBe('in_charge')
    expect(b.timer.getSnapshot().view).toMatchObject({ mode: 'focus', status: 'running' })
  })

  it('when the tab in charge closes or crashes, a waiting tab takes over by itself with the last saved timer', async () => {
    const a = tabNamed('A')
    await settle(a)
    a.timer.act('start')
    await settle(a)
    const running = a.timer.getSnapshot().state
    const b = tabNamed('B')
    const c = tabNamed('C')
    await settle(a, b, c)

    a.crash()
    clock.now += 10 * MINUTE
    await settle(b, c)

    expect(b.log.getSnapshot().tab).toBe('in_charge')
    expect(b.timer.getSnapshot().state).toEqual(running)
    expect(b.timer.getSnapshot().view).toMatchObject({ status: 'running', remainingSeconds: 15 * 60 })
    expect(c.log.getSnapshot().tab).toBe('waiting')
    expect(phaseOf(c)).toBe('elsewhere')
  })

  it('Use here while the tab in charge is still reading the saved timer: nothing is overwritten, and the asking tab gets the saved timer', async () => {
    const saved = toSavedTimer(createTimerState(ONLY_POMODORO), clock.now)
    const startClock = { now: clock.now }
    const started = openTab({ clock: startClock })
    await started.log.settled()
    started.timer.act('start')
    await started.log.settled()
    const record = await savedTimerRecord()
    expect(record).not.toEqual(saved)

    let finishOpening: () => void = () => undefined
    const opened = new Promise<void>((resolve) => {
      finishOpening = resolve
    })
    const a = tabNamed('A', {
      open: async (events) => {
        await opened
        return openLogbook(events)
      },
    })
    await settle()
    expect(a.log.getSnapshot().tab).toBe('in_charge')
    const b = tabNamed('B')
    await settle(b)

    b.log.askForTimer()
    await settle(b)
    expect(b.log.getSnapshot().tab).toBe('in_charge')
    expect(b.timer.getSnapshot().view).toMatchObject({ mode: 'focus', status: 'running' })

    finishOpening()
    await settle(a, b)
    expect(a.log.getSnapshot().tab).toBe('waiting')
    expect(a.timer.getSnapshot().loaded).toBe(false)
    expect(await savedTimerRecord()).toEqual(record)
  })
})

describe("Use here from a tab that can't save (D-89)", () => {
  it('a tab in charge that stepped aside, paused after that: the other tab shows it paused at the same remaining time, and saves the timer record', async () => {
    const handle = storageHandle()
    const c = tabNamed('C', { open: handle.open })
    await settle(c)
    c.timer.act('start')
    await settle(c)
    const running = await savedTimerRecord()
    const a = tabNamed('A')
    await settle(a, c)

    handle.stepAside()
    clock.now += 10 * MINUTE
    c.timer.tick()
    c.timer.act('pause')
    await settle(a, c)
    expect(c.log.getSnapshot().status).toBe('stepped_aside')
    expect(c.timer.getSnapshot().view).toMatchObject({ mode: 'focus', status: 'paused', remainingSeconds: 15 * 60 })
    // C couldn't save the pause: the stored record still says running.
    expect(await savedTimerRecord()).toEqual(running)

    clock.now += 2 * MINUTE
    a.log.askForTimer()
    await settle(a, c)

    expect(a.log.getSnapshot()).toMatchObject({ tab: 'in_charge', restoreFailed: false })
    expect(a.timer.getSnapshot().view).toMatchObject({ mode: 'focus', status: 'paused', remainingSeconds: 15 * 60 })
    expect(await savedTimerRecord()).toEqual(toSavedTimer(a.timer.getSnapshot().state, clock.now))
    // Out of date, C doesn't wait for the timer again: it asks for a reload (D-95).
    expect(c.log.getSnapshot().tab).toBe('out_of_date')
    expect(phaseOf(c)).toBe('out_of_date')
  })

  it("the same, stopped early at 20 minutes: the session is saved once, the other tab offers the break, and Today's total follows in every tab", async () => {
    const handle = storageHandle()
    const c = tabNamed('C', { open: handle.open })
    await settle(c)
    c.timer.act('start')
    await settle(c)
    const b = tabNamed('B')
    const a = tabNamed('A')
    await settle(a, b, c)

    handle.stepAside()
    clock.now += 20 * MINUTE
    c.timer.tick()
    c.timer.act('stop')
    await settle(a, b, c)
    const [session] = c.timer.getSnapshot().records
    expect(session).toMatchObject({ outcome: 'stopped_early', focusedSeconds: 20 * 60 })
    expect(c.log.getSnapshot()).toMatchObject({ status: 'stepped_aside', unsaved: 'stopped' })
    expect(await savedSessions()).toEqual([])

    a.log.askForTimer()
    await settle(a, b, c)

    expect(await savedSessions()).toEqual([session])
    expect(a.timer.getSnapshot().view).toMatchObject({ mode: 'short_break', status: 'idle', dots: 1 })
    expect(a.log.getSnapshot()).toMatchObject({ tab: 'in_charge', todaySeconds: 20 * 60, unsaved: null })
    expect(b.log.getSnapshot()).toMatchObject({ tab: 'waiting', todaySeconds: 20 * 60 })
    // C no longer holds the session, still can't read the total, and doesn't wait for the timer again (D-95).
    expect(c.log.getSnapshot()).toMatchObject({ tab: 'out_of_date', unsaved: null, todaySeconds: null })

    // Saved once: later steps in A don't save it again.
    const writes = vi.spyOn(IDBObjectStore.prototype, 'put')
    a.timer.act('start')
    await settle(a, b, c)
    expect(writes.mock.contexts.filter((store) => (store as IDBObjectStore).name === 'sessions')).toEqual([])
    expect(await savedSessions()).toEqual([session])
  })

  it('a handed-over timer that fails a check: a fresh focus timer and the notice; the console names the check, never the timer', async () => {
    const good = toSavedTimer(createTimerState(ONLY_POMODORO), clock.now)
    const lengthOutsideSpec = {
      ...good,
      state: { ...good.state, tagId: MARKER, timer: { mode: 'focus', countdown: { status: 'idle', plannedMinutes: 300 }, timeZone: null } },
    }
    await scriptedTabInCharge('X', { timer: lengthOutsideSpec, sessions: [] })
    const a = tabNamed('A')
    await settle(a)
    expect(a.log.getSnapshot().tab).toBe('waiting')
    const logged = watchConsole()

    a.log.askForTimer()
    await settle(a)

    expect(a.log.getSnapshot()).toMatchObject({ tab: 'in_charge', restoreFailed: true })
    expect(phaseOf(a)).toBe('ready')
    expect(a.timer.getSnapshot().state).toEqual(freshTimerOf(a))
    expect(await savedTimerRecord()).toEqual(toSavedTimer(createTimerState(ONLY_POMODORO), clock.now))
    const calls = logged.flatMap((spy) => spy.mock.calls)
    expect(calls).toEqual([[`Couldn't restore the timer handed over by another tab: it failed the "lengths" check.`]])
    expect(JSON.stringify(calls)).not.toContain(MARKER)
  })

  it("a handed-over session that fails a check isn't saved; the console names the check and prints nothing of it", async () => {
    const good = sessionOn(crypto.randomUUID(), '2026-12-10', 25 * 60)
    const tooShort = { ...sessionOn(crypto.randomUUID(), '2026-12-10', 10 * 60), tagId: MARKER }
    await scriptedTabInCharge('X', { timer: toSavedTimer(createTimerState(ONLY_POMODORO), clock.now), sessions: [tooShort, good] })
    const a = tabNamed('A')
    await settle(a)
    const logged = watchConsole()

    a.log.askForTimer()
    await settle(a)

    expect(await savedSessions()).toEqual([good])
    expect(a.log.getSnapshot()).toMatchObject({ tab: 'in_charge', restoreFailed: false, todaySeconds: 25 * 60 })
    const calls = logged.flatMap((spy) => spy.mock.calls)
    expect(calls).toEqual([[`A session handed over by another tab wasn't saved: it failed the "focused_time" check.`]])
    expect(JSON.stringify(calls)).not.toContain(MARKER)
    expect(JSON.stringify(calls)).not.toContain(tooShort.id)
  })

  it('the lock is granted before the hand-over message arrives: the message state is used, not the stored record', async () => {
    const handle = storageHandle()
    const c = tabNamed('C', { open: handle.open })
    await settle(c)
    c.timer.act('start')
    await settle(c)
    const a = tabNamed('A')
    await settle(a, c)
    handle.stepAside()
    clock.now += 10 * MINUTE
    c.timer.act('pause')
    await settle(a, c)
    channels.hold('C')

    a.log.askForTimer()
    await settle(a, c)
    // A has the lock, and has read nothing yet.
    expect(locks.holder(TIMER_LOCK)).toBe('A')
    expect(a.timer.getSnapshot().loaded).toBe(false)
    expect(phaseOf(a)).toBe('elsewhere')

    channels.release('C')
    await settle(a, c)
    expect(a.log.getSnapshot().tab).toBe('in_charge')
    expect(a.timer.getSnapshot().view).toMatchObject({ mode: 'focus', status: 'paused', remainingSeconds: 15 * 60 })
  })

  it('the tab in charge crashes during a hand-over, before sending anything: the asking tab takes over with the stored record, not stuck', async () => {
    const handle = storageHandle()
    const c = tabNamed('C', { open: handle.open })
    await settle(c)
    c.timer.act('start')
    clock.now += 10 * MINUTE
    c.timer.act('pause')
    await settle(c)
    const paused = await savedTimerRecord()
    const a = tabNamed('A')
    await settle(a, c)
    handle.stallSaves()

    a.log.askForTimer()
    await settle(a) // C's work is stalled from here on, so only A settles.
    expect(c.log.getSnapshot().tab).toBe('handing_over')
    c.crash()
    await settle(a)
    expect(locks.holder(TIMER_LOCK)).toBe('A')
    expect(a.timer.getSnapshot().loaded).toBe(false)

    timeouts.advance(MESSAGE_WAIT_MS)
    await settle(a)
    expect(handovers()).toEqual([])
    expect(a.log.getSnapshot().tab).toBe('in_charge')
    expect(a.timer.getSnapshot().view).toMatchObject({ mode: 'focus', status: 'paused', remainingSeconds: 15 * 60 })
    expect(await savedTimerRecord()).toEqual(paused)
  })

  it('a hand-over whose save worked: no state in the message, and the stored record is used', async () => {
    const c = tabNamed('C')
    await settle(c)
    c.timer.act('start')
    clock.now += 10 * MINUTE
    c.timer.act('pause')
    await settle(c)
    const a = tabNamed('A')
    await settle(a, c)
    const stateInC = c.timer.getSnapshot().state

    a.log.askForTimer()
    await settle(a, c)

    expect(handovers()).toMatchObject([{ tab: 'C', message: { type: 'handover', state: null } }])
    expect(a.timer.getSnapshot().state).toEqual(stateInC)
    expect(await savedTimerRecord()).toEqual(toSavedTimer(stateInC, clock.now))
  })

  it("three tabs, the tab in charge can't save: its timer reaches the tab that pressed Use here, and no other tab uses it", async () => {
    const handle = storageHandle()
    const c = tabNamed('C', { open: handle.open })
    await settle(c)
    c.timer.act('start')
    await settle(c)
    const b = tabNamed('B')
    await settle(b, c)
    const a = tabNamed('A')
    await settle(a, b, c)
    expect(locks.queued(TIMER_LOCK)).toEqual(['B', 'A'])
    handle.stepAside()
    clock.now += 10 * MINUTE
    c.timer.act('pause')
    await settle(a, b, c)

    a.log.askForTimer()
    await settle(a, b, c)

    expect(a.timer.getSnapshot().view).toMatchObject({ mode: 'focus', status: 'paused', remainingSeconds: 15 * 60 })
    expect(b.log.getSnapshot().tab).toBe('waiting')
    expect(b.timer.getSnapshot().loaded).toBe(false)

    // B kept nothing from the message: once A resumes and closes, B takes the timer A saved. C, out of date, doesn't queue again (D-95).
    expect(c.log.getSnapshot().tab).toBe('out_of_date')
    expect(locks.queued(TIMER_LOCK)).toEqual(['B'])
    a.timer.act('resume')
    await settle(a, b, c)
    a.crash()
    await settle(b)
    expect(b.log.getSnapshot().tab).toBe('in_charge')
    expect(b.timer.getSnapshot().view).toMatchObject({ mode: 'focus', status: 'running', remainingSeconds: 15 * 60 })
  })
})

/**
 * Opens the database at the next version, as slice 9's code will (D-95):
 * every tab on this code steps aside, and none can open it again.
 */
async function openAsNewerVersion(): Promise<void> {
  ;(await openDB(DB_NAME, DB_VERSION + 1)).close()
}

/** The saved timer record, read at whatever version the database has. */
async function timerRecordAtAnyVersion(): Promise<unknown> {
  const db = await openDB(DB_NAME)
  try {
    return await db.get('timer', TIMER_KEY)
  } finally {
    db.close()
  }
}

/** Messages of a type posted so far, with the tab that sent each. */
const postedOfType = (type: string) => channels.posted.filter(({ message }) => (message as { readonly type?: unknown }).type === type)

/** Slice 8b's database version: what an 8b tab opens and sends with Use here (D-95). */
const VERSION_8B = 3

/** A tab's locks, channel and timeouts, sending `version` with Use here. */
function deviceFor(name: string, version: number) {
  return { locks: locks.forTab(name), openChannel: channels.forTab(name), after: timeouts.after, databaseVersion: version }
}

/**
 * Opens the database at version 3, as an 8b tab does: it upgrades no
 * further, and has no tags store to read. The rest runs on this code, which
 * is all the tabs need of it.
 */
async function openAtVersion3(events: OpenEvents): Promise<LogbookStorage> {
  const real = await openLogbook({ ...events, version: VERSION_8B, now: () => clock.now })
  return { ...real, readTags: async () => [] }
}

/** The database's version, read without upgrading it. */
async function storedVersion(): Promise<number> {
  const db = await openDB(DB_NAME)
  const { version } = db
  db.close()
  return version
}

describe('out-of-date tabs (D-95)', () => {
  it('a newer version upgrades the database: the waiting tab steps back and never takes the timer, even when the tab running it closes; that tab kept it', async () => {
    const a = tabNamed('A')
    await settle(a)
    a.timer.act('start')
    await settle(a)
    const running = await savedTimerRecord()
    const b = tabNamed('B')
    await settle(a, b)

    await openAsNewerVersion()
    await settle(a, b)

    expect(b.log.getSnapshot()).toMatchObject({ status: 'stepped_aside', tab: 'out_of_date', todaySeconds: null })
    expect(phaseOf(b)).toBe('out_of_date')
    expect(locks.queued(TIMER_LOCK)).toEqual([])
    // A runs the timer, so it keeps it (D-85) and carries on, not saving.
    expect(a.log.getSnapshot()).toMatchObject({ status: 'stepped_aside', tab: 'in_charge' })
    expect(phaseOf(a)).toBe('ready')
    // Both are out of date, so neither may have the pop-out open (D-119, D-120), though A still runs the timer.
    expect(popOutTabOf(a.log.getSnapshot(), a.timer.getSnapshot().loaded)).toEqual({ runsTimer: true, outOfDate: true })
    expect(popOutTabOf(b.log.getSnapshot(), b.timer.getSnapshot().loaded)).toEqual({ runsTimer: false, outOfDate: true })
    clock.now += 5 * MINUTE
    a.timer.tick()
    expect(a.timer.getSnapshot().view).toMatchObject({ status: 'running', remainingSeconds: 20 * 60 })

    // The tab running the timer closes or reloads: B doesn't take the timer, so nothing fresh can overwrite the running session.
    a.crash()
    await settle(b)
    expect(locks.holder(TIMER_LOCK)).toBeUndefined()
    expect(b.timer.getSnapshot().loaded).toBe(false)
    expect(phaseOf(b)).toBe('out_of_date')
    expect(await timerRecordAtAnyVersion()).toEqual(running)
  })

  it('a tab running the timer keeps it when it steps aside; at Use here it hands it over, then asks for a reload instead of waiting', async () => {
    const handle = storageHandle()
    const c = tabNamed('C', { open: handle.open })
    await settle(c)
    c.timer.act('start')
    await settle(c)
    const a = tabNamed('A')
    await settle(a, c)
    expect(popOutTabOf(c.log.getSnapshot(), true)).toEqual({ runsTimer: true, outOfDate: false })

    handle.stepAside()
    await settle(a, c)
    expect(popOutTabOf(c.log.getSnapshot(), c.timer.getSnapshot().loaded)).toEqual({ runsTimer: true, outOfDate: true })
    expect(c.log.getSnapshot()).toMatchObject({ status: 'stepped_aside', tab: 'in_charge' })
    expect(c.timer.getSnapshot()).toMatchObject({ loaded: true, view: { status: 'running' } })
    expect(locks.holder(TIMER_LOCK)).toBe('C')
    expect(phaseOf(c)).toBe('ready')

    clock.now += 10 * MINUTE
    a.log.askForTimer()
    await settle(a, c)
    expect(a.timer.getSnapshot().view).toMatchObject({ status: 'running', remainingSeconds: 15 * 60 })
    expect(c.log.getSnapshot().tab).toBe('out_of_date')
    expect(phaseOf(c)).toBe('out_of_date')
    expect(locks.queued(TIMER_LOCK)).toEqual([])
    expect(popOutTabOf(c.log.getSnapshot(), c.timer.getSnapshot().loaded)).toEqual({ runsTimer: false, outOfDate: true })
  })

  it('a fresh tab whose database is newer than it can open shows the reload message, not "can\'t be opened", and never takes the timer', async () => {
    await withDatabase(async () => undefined)
    await openAsNewerVersion()

    const c = tabNamed('C')
    await settle(c)

    expect(c.log.getSnapshot()).toMatchObject({ status: 'stepped_aside', tab: 'out_of_date', todaySeconds: null, unsaved: null })
    expect(phaseOf(c)).toBe('out_of_date')
    expect(c.timer.getSnapshot().loaded).toBe(false)
    expect(locks.holder(TIMER_LOCK)).toBeUndefined()
    c.timer.act('start')
    expect(c.timer.getSnapshot().loaded).toBe(false)
  })

  it('without Web Locks, a tab whose database is newer runs a fresh timer, not saving, as before (D-88)', async () => {
    await openAsNewerVersion()
    const a = tabNamed('A', { tabs: { locks: undefined, openChannel: channels.forTab('A'), databaseVersion: DB_VERSION } })
    await settle(a)
    expect(a.log.getSnapshot()).toMatchObject({ status: 'stepped_aside', tab: 'uncoordinated' })
    expect(phaseOf(a)).toBe('ready')
    // Nor can it read the notes, which its timer knows (D-178).
    expect(a.timer.getSnapshot().state).toEqual({ ...freshTimerOf(a), notesUnread: true })
  })

  it("a Use here from an 8b tab (version 3) is turned away: the tab in charge keeps its running timer, hands nothing over and writes nothing; the 8b tab lets go of the handover lock and steps back", async () => {
    const a = tabNamed('A')
    await settle(a)
    a.timer.act('start')
    await settle(a)
    const record = await savedTimerRecord()
    // An 8b tab whose database couldn't open, so it never found out about the upgrade and still offers Use here.
    const old = tabNamed('8b', {
      open: async () => {
        throw new Error("The database couldn't be opened.")
      },
      tabs: deviceFor('8b', VERSION_8B),
    })
    await settle(a, old)
    expect(old.log.getSnapshot().tab).toBe('waiting')

    old.log.askForTimer()
    await settle(a, old)

    expect(postedOfType('use_here')).toMatchObject([{ tab: '8b', message: { version: VERSION_8B } }])
    expect(postedOfType('reload')).toMatchObject([{ tab: 'A', message: { type: 'reload' } }])
    expect(handovers()).toEqual([])
    expect(a.log.getSnapshot().tab).toBe('in_charge')
    expect(a.timer.getSnapshot()).toMatchObject({ loaded: true, view: { status: 'running' } })
    expect(locks.holder(TIMER_LOCK)).toBe('A')
    expect(await savedTimerRecord()).toEqual(record)
    expect(old.log.getSnapshot().tab).toBe('out_of_date')
    expect(phaseOf(old)).toBe('out_of_date')
    expect(locks.holder(HANDOVER_LOCK)).toBeUndefined()
    expect(locks.queued(TIMER_LOCK)).toEqual([])
  })

  it('a Use here with no version, from an 8a tab, counts as version 3 and is turned away the same way', async () => {
    const a = tabNamed('A')
    await settle(a)
    a.timer.act('start')
    await settle(a)
    const record = await savedTimerRecord()

    // An 8a tab's Use here, as its code does it: it waits for the timer lock, holds the handover lock, and sends no version.
    const never = () => new Promise<void>(() => undefined)
    void locks.forTab('8a').request(TIMER_LOCK, {}, never)
    await new Promise<void>((granted) => {
      void locks.forTab('8a').request(HANDOVER_LOCK, {}, () => {
        granted()
        return never()
      })
    })
    channels.forTab('8a')().postMessage({ type: 'use_here', request: 'from-8a' })
    await settle(a)

    expect(postedOfType('reload')).toEqual([{ tab: 'A', message: { type: 'reload', request: 'from-8a' } }])
    expect(handovers()).toEqual([])
    expect(locks.holder(TIMER_LOCK)).toBe('A')
    expect(a.log.getSnapshot().tab).toBe('in_charge')
    expect(a.timer.getSnapshot()).toMatchObject({ loaded: true, view: { status: 'running' } })
    expect(await savedTimerRecord()).toEqual(record)
  })

  it("an 8b tab in charge that couldn't save hands over a version 2 timer and a session: this version reads both, carries on and saves them, the timer as version 5", async () => {
    // The 8b tab's running session, with a tag in its focus run as version 2 keeps it.
    const scratch = timerOn(clock)
    scratch.load(null, ONLY_POMODORO)
    scratch.setTagsInUse([AZ_104])
    scratch.setTag(AZ_104.id)
    scratch.act('start')
    clock.now += 10 * MINUTE
    const stateIn8b = scratch.getSnapshot().state
    const session = sessionOn(crypto.randomUUID(), '2026-12-10', 25 * 60)
    await withDatabase(async (db) => {
      await db.put('tags', AZ_104)
    })
    await scriptedTabInCharge('8b', { timer: asVersion2(toSavedTimer(stateIn8b, clock.now)), sessions: [session], presets: [] })
    const a = tabNamed('A')
    await settle(a)
    expect(a.log.getSnapshot().tab).toBe('waiting')

    a.log.askForTimer()
    await settle(a)

    expect(a.log.getSnapshot()).toMatchObject({ tab: 'in_charge', restoreFailed: false, todaySeconds: 25 * 60 })
    expect(a.timer.getSnapshot().view).toMatchObject({ mode: 'focus', status: 'running', remainingSeconds: 15 * 60, tagId: AZ_104.id })
    expect(a.timer.getSnapshot().state).toEqual(stateIn8b)
    expect(await savedSessions()).toEqual([session])
    expect(await savedTimerRecord()).toEqual(toSavedTimer(stateIn8b, clock.now))
    expect(await savedTimerRecord()).toMatchObject({ version: 5, state: { tagId: AZ_104.id } })
  })

  it('an 8b tab running the timer when this version upgrades the database: it keeps the timer, hands it over at Use here, and never takes it back, even when the new tab reloads', async () => {
    const old = tabNamed('old', { open: openAtVersion3, tabs: deviceFor('old', VERSION_8B) })
    await settle(old)
    old.timer.act('start')
    await settle(old)
    expect(await storedVersion()).toBe(VERSION_8B)

    const b = tabNamed('B')
    await settle(old, b)
    expect(await storedVersion()).toBe(DB_VERSION)
    expect(old.log.getSnapshot()).toMatchObject({ status: 'stepped_aside', tab: 'in_charge' })
    expect(phaseOf(old)).toBe('ready')
    expect(b.log.getSnapshot()).toMatchObject({ status: 'ready', tab: 'waiting' })

    // An 8b tab opened after the upgrade can't open the database: it never queues for the timer.
    const late = tabNamed('late', { open: openAtVersion3, tabs: deviceFor('late', VERSION_8B) })
    await settle(old, b, late)
    expect(late.log.getSnapshot()).toMatchObject({ status: 'stepped_aside', tab: 'out_of_date' })
    expect(locks.queued(TIMER_LOCK)).toEqual(['B'])

    clock.now += 10 * MINUTE
    b.log.askForTimer()
    await settle(old, b, late)
    expect(b.log.getSnapshot().tab).toBe('in_charge')
    expect(b.timer.getSnapshot().view).toMatchObject({ mode: 'focus', status: 'running', remainingSeconds: 15 * 60 })
    expect(old.log.getSnapshot().tab).toBe('out_of_date')
    expect(phaseOf(old)).toBe('out_of_date')
    expect(await savedTimerRecord()).toMatchObject({ version: 5, state: { tagId: null } })

    // B reloads: its locks are let go, and neither 8b tab takes the timer.
    b.crash()
    await settle(old, late)
    expect(locks.holder(TIMER_LOCK)).toBeUndefined()
    expect(old.timer.getSnapshot().loaded).toBe(false)
    const reloaded = tabNamed('B again')
    await settle(old, late, reloaded)
    expect(locks.holder(TIMER_LOCK)).toBe('B again')
    expect(reloaded.timer.getSnapshot().view).toMatchObject({ mode: 'focus', status: 'running', remainingSeconds: 15 * 60 })
    expect(old.log.getSnapshot().tab).toBe('out_of_date')
    expect(late.log.getSnapshot().tab).toBe('out_of_date')
  })

  it('turned away by a newer tab: the asking tab asks for a reload and lets go of the handover lock; the newer tab keeps the timer', async () => {
    const newer = tabNamed('N', { tabs: { locks: locks.forTab('N'), openChannel: channels.forTab('N'), after: timeouts.after, databaseVersion: DB_VERSION + 1 } })
    await settle(newer)
    newer.timer.act('start')
    await settle(newer)
    const b = tabNamed('B')
    await settle(newer, b)

    b.log.askForTimer()
    await settle(newer, b)

    expect(b.log.getSnapshot().tab).toBe('out_of_date')
    expect(phaseOf(b)).toBe('out_of_date')
    expect(locks.holder(HANDOVER_LOCK)).toBeUndefined()
    expect(locks.queued(TIMER_LOCK)).toEqual([])
    expect(newer.log.getSnapshot().tab).toBe('in_charge')
    expect(newer.timer.getSnapshot().view.status).toBe('running')
    timeouts.advance(ANSWER_TIMEOUT_MS)
    expect(b.log.getSnapshot().tab).toBe('out_of_date')
  })
})

/** Slice 9c's database version (D-104): the old tabs at the version 5 upgrade (D-114). */
const VERSION_9C = 4

/** Adds the first tag to a database from before there were living notes, as the tabs of that time did: in a transaction without them. */
async function firstTagAtAnyVersion(decide: Parameters<LogbookStorage['changeTags']>[0]): Promise<void> {
  const { tag } = decide([])
  const db = await openDB(DB_NAME)
  await db.put('tags', tag)
  db.close()
}

/**
 * Opens the database at version 4, as a 9c tab does: it upgrades no further,
 * has no settings store (9c never reads one) and no living notes. The rest
 * runs on this code, which is all the tabs need of it.
 */
async function openAtVersion4(events: OpenEvents): Promise<LogbookStorage> {
  const real = await openLogbook({ ...events, version: VERSION_9C, now: () => clock.now })
  return { ...real, readSettings: async () => [], readNotes: async () => [], changeTags: firstTagAtAnyVersion }
}

describe('the version 5 upgrade: 9c tabs are the out-of-date ones (D-95, D-114)', () => {
  it('a Use here from a 9c tab (version 4) gets the reload reply: the tab in charge keeps its running timer, hands nothing over and writes nothing', async () => {
    const a = tabNamed('A')
    await settle(a)
    a.timer.act('start')
    await settle(a)
    const record = await savedTimerRecord()
    // A 9c tab whose database couldn't open, so it never found out about the upgrade and still offers Use here.
    const old = tabNamed('9c', {
      open: async () => {
        throw new Error("The database couldn't be opened.")
      },
      tabs: deviceFor('9c', VERSION_9C),
    })
    await settle(a, old)
    expect(old.log.getSnapshot().tab).toBe('waiting')

    old.log.askForTimer()
    await settle(a, old)

    expect(postedOfType('use_here')).toMatchObject([{ tab: '9c', message: { version: VERSION_9C } }])
    expect(postedOfType('reload')).toMatchObject([{ tab: 'A', message: { type: 'reload' } }])
    expect(handovers()).toEqual([])
    expect(a.log.getSnapshot().tab).toBe('in_charge')
    expect(a.timer.getSnapshot()).toMatchObject({ loaded: true, view: { status: 'running' } })
    expect(await savedTimerRecord()).toEqual(record)
    expect(old.log.getSnapshot().tab).toBe('out_of_date')
    expect(locks.holder(HANDOVER_LOCK)).toBeUndefined()
  })

  it('a 9c tab running a tagged session when this version upgrades the database: it keeps the timer, hands it over at Use here as before, and the session carries on with its tag', async () => {
    const old = tabNamed('old', { open: openAtVersion4, tabs: deviceFor('old', VERSION_9C) })
    await settle(old)
    const added = await old.log.addTag('AZ-104 study')
    if (added.type !== 'applied') {
      throw new Error('The tag was not added.')
    }
    expect(old.timer.setTag(added.tag.id)).toBeNull()
    old.timer.act('start')
    await settle(old)
    expect(await storedVersion()).toBe(VERSION_9C)
    expect(await timerRecordAtAnyVersion()).toMatchObject({ version: 5, state: { tagId: added.tag.id } })

    const b = tabNamed('B')
    await settle(old, b)
    expect(await storedVersion()).toBe(DB_VERSION)
    expect(old.log.getSnapshot()).toMatchObject({ status: 'stepped_aside', tab: 'in_charge' })
    expect(b.log.getSnapshot()).toMatchObject({ status: 'ready', tab: 'waiting' })

    clock.now += 10 * MINUTE
    b.log.askForTimer()
    await settle(old, b)
    expect(b.log.getSnapshot().tab).toBe('in_charge')
    expect(b.timer.getSnapshot().view).toMatchObject({ mode: 'focus', status: 'running', remainingSeconds: 15 * 60, tagId: added.tag.id })
    expect(old.log.getSnapshot().tab).toBe('out_of_date')
    expect(await savedTimerRecord()).toMatchObject({ version: 5, state: { tagId: added.tag.id } })
    expect(await withDatabase((db) => db.getAll('settings'))).toEqual([])
  })
})

/** Slice 16's database version: the old tabs at the version 6 upgrade (U3, D-147). */
const VERSION_16 = 5

/**
 * Opens the database at version 5, as a slice 16 tab does: it upgrades no
 * further, saves its timer in format 3 and has no living notes. The rest runs
 * on this code, which is all the tabs need of it.
 */
async function openAtVersion5(events: OpenEvents): Promise<LogbookStorage> {
  const real = await openLogbook({ ...events, version: VERSION_16, now: () => clock.now })
  return { ...real, readNotes: async () => [], saveStep: (step) => real.saveStep({ ...step, timer: asVersion3(step.timer) as SavedTimer }) }
}

describe('the version 6 upgrade: slice 16 tabs are the out-of-date ones (U3, D-95, D-147)', () => {
  it('a Use here from a version 5 tab gets the reload reply: the tab in charge keeps its running timer, hands nothing over and writes nothing', async () => {
    const a = tabNamed('A')
    await settle(a)
    a.timer.act('start')
    await settle(a)
    const record = await savedTimerRecord()
    const old = tabNamed('16', { open: () => Promise.reject(new Error("The database couldn't be opened.")), tabs: deviceFor('16', VERSION_16) })
    await settle(a, old)
    expect(old.log.getSnapshot().tab).toBe('waiting')

    old.log.askForTimer()
    await settle(a, old)

    expect(postedOfType('use_here')).toMatchObject([{ tab: '16', message: { version: VERSION_16 } }])
    expect(postedOfType('reload')).toMatchObject([{ tab: 'A', message: { type: 'reload' } }])
    expect(handovers()).toEqual([])
    expect(a.log.getSnapshot().tab).toBe('in_charge')
    expect(a.timer.getSnapshot()).toMatchObject({ loaded: true, view: { status: 'running' } })
    expect(await savedTimerRecord()).toEqual(record)
    expect(old.log.getSnapshot().tab).toBe('out_of_date')
  })

  it('a version 5 tab running a session when this version upgrades the database keeps it, and the session carries on here at Use here, saved in format 5 at the next step', async () => {
    const old = tabNamed('old', { open: openAtVersion5, tabs: deviceFor('old', VERSION_16) })
    await settle(old)
    old.timer.act('start')
    await settle(old)
    expect(await storedVersion()).toBe(VERSION_16)
    expect(await timerRecordAtAnyVersion()).toMatchObject({ version: 3 })

    const b = tabNamed('B')
    await settle(old, b)
    expect(await storedVersion()).toBe(DB_VERSION)
    expect(old.log.getSnapshot()).toMatchObject({ status: 'stepped_aside', tab: 'in_charge' })
    expect(phaseOf(old)).toBe('ready')
    // The upgrade leaves the timer record as it is.
    expect(await timerRecordAtAnyVersion()).toMatchObject({ version: 3 })

    clock.now += 10 * MINUTE
    b.log.askForTimer()
    await settle(old, b)
    expect(b.log.getSnapshot().tab).toBe('in_charge')
    expect(b.timer.getSnapshot()).toMatchObject({ state: { taskName: '' }, view: { mode: 'focus', status: 'running', remainingSeconds: 15 * 60 } })
    expect(phaseOf(old)).toBe('out_of_date')
    b.timer.act('pause')
    await settle(old, b)
    expect(await savedTimerRecord()).toMatchObject({ version: 5, state: { taskName: '', timer: { countdown: { status: 'paused' } } } })
  })
})

describe('without Web Locks (D-88)', () => {
  it('each tab runs its timer, uncoordinated', async () => {
    await writeTimerRecord(toSavedTimer(createTimerState(ONLY_POMODORO), clock.now))
    const a = tabNamed('A', { tabs: { locks: undefined, openChannel: channels.forTab('A'), databaseVersion: DB_VERSION } })
    const b = tabNamed('B', { tabs: { locks: undefined, openChannel: channels.forTab('B'), databaseVersion: DB_VERSION } })
    await settle(a, b)

    expect(a.log.getSnapshot().tab).toBe('uncoordinated')
    expect(b.log.getSnapshot().tab).toBe('uncoordinated')
    expect(phaseOf(a)).toBe('ready')
    expect(phaseOf(b)).toBe('ready')
    a.timer.act('start')
    b.timer.act('start')
    expect(a.timer.getSnapshot().view.status).toBe('running')
    expect(b.timer.getSnapshot().view.status).toBe('running')
    expect(locks.requests).toEqual([])
  })
})
