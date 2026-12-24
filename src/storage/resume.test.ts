import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { type IDBPDatabase, openDB } from 'idb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  completeFocus,
  freshTimerOf,
  DAY,
  HOUR,
  iso,
  MINUTE,
  openedTab,
  openTab,
  SECOND,
  sessionOn,
  type Tab,
  timerOn,
  toronto,
} from '../testing/logHarness.ts'
import { ADDED_AT, ONLY_POMODORO } from '../testing/presets.ts'
import { type SavedTimer, type SavedTimerCheck, toSavedTimer } from '../timer/savedTimer.ts'
import type { SessionRecord } from '../timer/session.ts'
import { createTimerState, type TimerState } from '../timer/timer.ts'
import { DB_NAME, type LogbookStorage, openLogbook, TIMER_KEY } from './db.ts'
import { type OpenEvents, timerPagePhase } from './sessionLog.ts'

// A fresh, empty in-memory IndexedDB for every test.
beforeEach(() => {
  globalThis.indexedDB = new IDBFactory()
})

afterEach(() => {
  vi.restoreAllMocks()
})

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

/** Saves sessions into the database before the app opens, as an earlier visit would have. */
function preload(...sessions: SessionRecord[]): Promise<void> {
  return withDatabase(async (db) => {
    for (const session of sessions) {
      await db.put('sessions', session)
    }
  })
}

const AT_9 = toronto('2026-12-10', '09:00')

/**
 * The page is reloaded at the current time, or at `at`: a new tab reads what
 * the old one saved. The old page runs no more code (a reload runs no cleanup).
 */
async function reload(tab: Tab, at = tab.clock.now): Promise<Tab> {
  await tab.log.settled()
  return openedTab({ at })
}

/**
 * Counts writes to the timer store, below the storage module. While
 * `failing`, a timer write fails as the transaction commits, as a full disk
 * would: the browser aborts the whole transaction.
 */
function watchTimerWrites() {
  const control = { writes: 0, failing: false }
  const put = IDBObjectStore.prototype.put
  vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore['put']>) {
    const request = put.apply(this, args)
    if (this.name === 'timer') {
      control.writes += 1
      if (control.failing) {
        this.transaction.abort()
      }
    }
    return request
  })
  return control
}

/** The storage half of the session log's snapshot. */
function storageOf(tab: Pick<Tab, 'log'>) {
  const { status, todaySeconds, unsaved } = tab.log.getSnapshot()
  return { status, todaySeconds, unsaved }
}

describe('a reload restores the timer exactly (D-86)', () => {
  /** Puts a freshly opened tab's timer in a state, moving its clock on; nothing is saved by the clock moving. */
  const STATES: readonly [string, (tab: Tab) => void][] = [
    ['mid-focus', (t) => {
      t.timer.act('start')
      t.clock.now += 10 * MINUTE + 30 * SECOND
    }],
    ['mid-pause', (t) => {
      t.timer.act('start')
      t.clock.now += 5 * MINUTE
      t.timer.act('pause')
      t.clock.now += 20 * MINUTE
    }],
    ['mid-break', (t) => {
      completeFocus(t)
      t.clock.now += MINUTE
      t.timer.act('start')
      t.clock.now += 2 * MINUTE
    }],
    ['with a break offered', (t) => {
      completeFocus(t)
      t.clock.now += 3 * MINUTE
    }],
    ['with three dots filled and the long break next', (t) => {
      completeFocus(t)
      completeFocus(t)
      completeFocus(t)
      t.timer.act('skip')
      t.clock.now += MINUTE
    }],
  ]

  it.each(STATES)('%s', async (_name, putInState) => {
    const tab = await openedTab()
    putInState(tab)
    tab.timer.tick()
    await tab.log.settled()
    const before = tab.timer.getSnapshot()
    const recordBefore = await savedTimerRecord()

    const reloaded = await reload(tab)

    expect(reloaded.timer.getSnapshot()).toMatchObject({ loaded: true, records: [], announcement: '' })
    expect(reloaded.timer.getSnapshot().state).toEqual(before.state)
    expect(reloaded.timer.getSnapshot().view).toEqual(before.view)
    expect(reloaded.log.getSnapshot().restoreFailed).toBe(false)
    // Nothing changed, so nothing is written on load.
    expect(await savedTimerRecord()).toEqual(recordBefore)
  })

  it("on the app's clock, which has milliseconds: every step and the reload fall mid-second", async () => {
    const tab = await openedTab({ at: AT_9 + 123 })
    tab.timer.act('start')
    tab.clock.now += 10 * MINUTE + 456
    tab.timer.act('pause')
    tab.clock.now += 2 * MINUTE + 789
    tab.timer.tick()
    await tab.log.settled()
    const before = tab.timer.getSnapshot()

    const reloaded = await reload(tab, tab.clock.now + 321)

    expect(reloaded.log.getSnapshot().restoreFailed).toBe(false)
    expect(reloaded.timer.getSnapshot().state).toEqual(before.state)
    expect(reloaded.timer.getSnapshot().view).toMatchObject({ status: 'paused', elapsedSeconds: 10 * 60 })
  })

  it('shows the dots filled before the reload', async () => {
    const tab = await openedTab()
    completeFocus(tab)
    completeFocus(tab)
    completeFocus(tab)
    tab.timer.act('skip')
    const reloaded = await reload(tab)
    expect(reloaded.timer.getSnapshot().view).toMatchObject({ mode: 'focus', status: 'idle', dots: 3, focusSession: 4 })
  })
})

describe('a run that ended while the app was closed is recorded at the real moment (D-64, D-86)', () => {
  it('reopened the same day: the session is saved at its real end, and the break is offered', async () => {
    const tab = await openedTab({ at: AT_9 })
    tab.timer.act('start')

    const reloaded = await reload(tab, toronto('2026-12-10', '12:00'))

    const [saved] = await savedSessions()
    expect(saved).toMatchObject({
      startedAt: iso(AT_9),
      endedAt: iso(AT_9 + 25 * MINUTE),
      localDate: '2026-12-10',
      outcome: 'completed',
      focusedSeconds: 1500,
    })
    expect(reloaded.timer.getSnapshot().records).toEqual([saved])
    expect(reloaded.timer.getSnapshot().view).toMatchObject({ mode: 'short_break', status: 'idle', dots: 1 })
    expect(reloaded.timer.getSnapshot().announcement).toBe('Focus session complete. Short break ready to start.')
    expect(storageOf(reloaded)).toEqual({ status: 'ready', todaySeconds: 1500, unsaved: null })
    // The timer record moved on with it, in the same transaction.
    expect(await savedTimerRecord()).toEqual(toSavedTimer(reloaded.timer.getSnapshot().state, reloaded.clock.now))
  })

  it("reopened days later: saved with its start day's local date, then a fresh focus timer with empty dots", async () => {
    const tab = await openedTab({ at: AT_9 })
    tab.timer.act('start')

    const reloaded = await reload(tab, AT_9 + 3 * DAY + HOUR)

    expect(await savedSessions()).toMatchObject([{ localDate: '2026-12-10', endedAt: iso(AT_9 + 25 * MINUTE), outcome: 'completed' }])
    expect(reloaded.timer.getSnapshot().view).toMatchObject({ mode: 'focus', status: 'idle', dots: 0, today: '2026-12-13' })
    expect(reloaded.timer.getSnapshot().state.timer).toEqual(createTimerState(ONLY_POMODORO).timer)
    // Today is the new day, so the session isn't in its total.
    expect(storageOf(reloaded)).toEqual({ status: 'ready', todaySeconds: 0, unsaved: null })
  })

  it('a paused session reopened after more than 60 minutes is auto-ended when the pause ran out (D-65)', async () => {
    const tab = await openedTab({ at: AT_9 })
    tab.timer.act('start')
    tab.clock.now += 20 * MINUTE
    tab.timer.act('pause')

    const reloaded = await reload(tab, toronto('2026-12-10', '11:00'))

    expect(await savedSessions()).toMatchObject([
      { outcome: 'auto_ended', endedAt: iso(toronto('2026-12-10', '10:20')), focusedSeconds: 20 * 60 },
    ])
    expect(reloaded.timer.getSnapshot().view).toMatchObject({ mode: 'focus', status: 'idle', dots: 1 })
  })

  it("drops an offered break that wasn't started once the local date has changed; keeps it the same night", async () => {
    const tab = await openedTab({ at: toronto('2026-12-10', '23:00') })
    completeFocus(tab)
    await tab.log.settled()
    expect(tab.timer.getSnapshot().view).toMatchObject({ mode: 'short_break', status: 'idle' })

    const sameNight = await reload(tab, toronto('2026-12-10', '23:50'))
    expect(sameNight.timer.getSnapshot().view).toMatchObject({ mode: 'short_break', status: 'idle', dots: 1 })

    const nextMorning = await reload(sameNight, toronto('2026-12-11', '00:10'))
    expect(nextMorning.timer.getSnapshot().view).toMatchObject({ mode: 'focus', status: 'idle', dots: 0 })
    expect(nextMorning.timer.getSnapshot().state.timer).toEqual(createTimerState(ONLY_POMODORO).timer)
    expect(nextMorning.timer.getSnapshot().records).toEqual([])
    // The dropped break is saved as dropped, and the session stays saved once.
    expect(await savedTimerRecord()).toEqual(toSavedTimer(nextMorning.timer.getSnapshot().state, nextMorning.clock.now))
    expect(await savedSessions()).toHaveLength(1)
  })

  it('does not restore a one-off length set before Start', async () => {
    const tab = await openedTab()
    tab.timer.editLength(50)
    expect(tab.timer.getSnapshot().view.plannedMinutes).toBe(50)

    const reloaded = await reload(tab)
    expect(reloaded.timer.getSnapshot().view).toMatchObject({ mode: 'focus', status: 'idle', plannedMinutes: 25 })
  })

  it('keeps a one-off length once its run has started', async () => {
    const tab = await openedTab()
    tab.timer.editLength(50)
    tab.timer.act('start')
    tab.clock.now += 30 * MINUTE

    const reloaded = await reload(tab)
    expect(reloaded.timer.getSnapshot().view).toMatchObject({ status: 'running', plannedMinutes: 50, remainingSeconds: 20 * 60 })
  })
})

describe('one transaction, written at steps only (D-86)', () => {
  it('when the timer record fails to save, the session is not saved either; both are saved at the next step', async () => {
    const writes = watchTimerWrites()
    const tab = await openedTab({ at: AT_9 })
    tab.timer.act('start')
    await tab.log.settled()
    const running = await savedTimerRecord()

    writes.failing = true
    tab.clock.now += 25 * MINUTE
    tab.timer.tick()
    await tab.log.settled()

    expect(tab.timer.getSnapshot().records).toHaveLength(1)
    expect(await savedSessions()).toEqual([])
    expect(await savedTimerRecord()).toEqual(running)
    expect(storageOf(tab)).toEqual({ status: 'ready', todaySeconds: 0, unsaved: 'retrying' })

    writes.failing = false
    tab.clock.now += MINUTE
    tab.timer.act('start')
    await tab.log.settled()

    expect(await savedSessions()).toEqual([tab.timer.getSnapshot().records[0]])
    expect(await savedTimerRecord()).toEqual(toSavedTimer(tab.timer.getSnapshot().state, tab.clock.now))
    expect(storageOf(tab)).toEqual({ status: 'ready', todaySeconds: 1500, unsaved: null })
  })

  it('writes the timer record at each step, never on ticks: a running minute of ticks writes nothing', async () => {
    const writes = watchTimerWrites()
    const tab = await openedTab()
    expect(writes.writes).toBe(0)

    tab.timer.act('start')
    await tab.log.settled()
    expect(writes.writes).toBe(1)

    // Each tick a second apart, as the app ticks, each given time to write.
    for (let second = 0; second < 60; second++) {
      tab.clock.now += SECOND
      tab.timer.tick()
      await tab.log.settled()
    }
    expect(tab.timer.getSnapshot().view.remainingSeconds).toBe(24 * 60)
    expect(writes.writes).toBe(1)

    const steps: readonly (() => void)[] = [
      () => tab.timer.act('pause'),
      () => tab.timer.act('resume'),
      () => {
        tab.clock.now += 24 * MINUTE
        tab.timer.tick() // The run ends: a step.
      },
      () => tab.timer.act('skip'),
      () => tab.timer.editLength(50), // A saved edit of the next run's length.
    ]
    for (const step of steps) {
      tab.clock.now += SECOND
      step()
      await tab.log.settled()
    }
    expect(writes.writes).toBe(6)
  })

  it('saves steps that come faster than a write together, in the latest state', async () => {
    const writes = watchTimerWrites()
    const tab = await openedTab()
    tab.timer.act('start')
    tab.timer.act('pause')
    tab.timer.act('resume')
    await tab.log.settled()

    expect(writes.writes).toBe(1)
    expect(await savedTimerRecord()).toEqual(toSavedTimer(tab.timer.getSnapshot().state, tab.clock.now))
  })
})

/**
 * Something only the stored record holds, so a test can check it never
 * reaches the console: its chosen tag. A UUID, since a tag must be one (D-104).
 */
const MARKER = '7f3a0000-7a90-4000-8000-0000000c0de5'

/** A paused focus session saved at 09:20 (15 minutes focused), with the marker as its tag. */
function goodRecord(): SavedTimer {
  const clock = { now: AT_9 }
  const timer = timerOn(clock)
  timer.load(null, ONLY_POMODORO)
  timer.act('start')
  clock.now += 10 * MINUTE
  timer.act('pause')
  clock.now += 5 * MINUTE
  timer.act('resume')
  clock.now += 5 * MINUTE
  timer.act('pause')
  const saved = toSavedTimer(timer.getSnapshot().state, clock.now)
  return { ...saved, state: { ...saved.state, tagId: MARKER } }
}

const READ_AT = toronto('2026-12-10', '09:30')

/** A change to a stored record: a dotted path into it (list positions are numbers), and the value to put there. */
type Change = readonly [path: string, value: unknown]

/** One bad record per D-87 check: the good record with one thing broken. */
const BAD_RECORDS: readonly [SavedTimerCheck, readonly Change[]][] = [
  ['version', [['version', 99]]],
  ['fields', [['state.timer.mode', 'nap']]],
  ['timestamps', [['savedAt', '2026-02-30T14:20:00.000Z']]],
  ['lengths', [['state.timer.countdown.plannedMinutes', 181]]],
  ['time_zone', [['state.timer.timeZone', 'Mars/Olympus_Mons']]],
  ['tag_id', [['state.tagId', 'tag-reading']]],
  ['future', [['savedAt', iso(READ_AT + 6 * MINUTE)]]],
  ['stretch_overlap', [['state.timer.countdown.stretches.1.start', iso(AT_9 + 9 * MINUTE)]]],
  ['stretch_outside', [['state.timer.countdown.stretches.0.start', iso(AT_9 - MINUTE)]]],
  ['focused_time', [
    ['state.timer.countdown.plannedMinutes', 15],
    ['state.timer.countdown.stretches.1.end', iso(AT_9 + 21 * MINUTE)],
    ['state.timer.countdown.pausedAt', iso(AT_9 + 21 * MINUTE)],
  ]],
]

/** A copy of `record` with the changes made. */
function broken(record: SavedTimer, changes: readonly Change[]): unknown {
  const copy: unknown = structuredClone(record)
  for (const [path, value] of changes) {
    const keys = path.split('.')
    const last = keys.pop() ?? ''
    let target = copy as Record<string, unknown>
    for (const key of keys) {
      target = target[key] as Record<string, unknown>
    }
    target[last] = value
  }
  return copy
}

/** Every call to the console's logging methods, from now on. */
function watchConsole() {
  return (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) => vi.spyOn(console, method).mockImplementation(() => undefined))
}

describe("a saved timer that fails a check isn't restored (D-87)", () => {
  it('the good record the bad ones are made from is restored, with nothing logged', async () => {
    await writeTimerRecord(goodRecord())
    // The tag is in use, so it is kept (D-103).
    await withDatabase(async (db) => {
      await db.put('tags', { id: MARKER, name: 'Marked', deleted: false, updatedAt: '2026-12-01T12:00:00.000Z' })
    })
    const logged = watchConsole()
    const tab = await openedTab({ at: READ_AT })

    expect(tab.timer.getSnapshot().view).toMatchObject({ mode: 'focus', status: 'paused', elapsedSeconds: 15 * 60, tagId: MARKER })
    expect(tab.timer.getSnapshot().state.tagId).toBe(MARKER)
    expect(tab.log.getSnapshot().restoreFailed).toBe(false)
    expect(logged.flatMap((spy) => spy.mock.calls)).toEqual([])
  })

  it.each(BAD_RECORDS)('"%s": deleted; a fresh focus timer, the notice until the next Start, sessions untouched, the record never logged', async (check, changes) => {
    const kept = sessionOn(crypto.randomUUID(), '2026-12-10')
    await preload(kept)
    await writeTimerRecord(broken(goodRecord(), changes))
    const logged = watchConsole()

    const tab = await openedTab({ at: READ_AT })

    expect(tab.timer.getSnapshot()).toMatchObject({ loaded: true, records: [] })
    expect(tab.timer.getSnapshot().state).toEqual(freshTimerOf(tab))
    expect(tab.log.getSnapshot()).toMatchObject({ status: 'ready', restoreFailed: true, todaySeconds: 1500, unsaved: null })
    expect(await savedTimerRecord()).toBeUndefined()
    expect(await savedSessions()).toEqual([kept])

    // The console names the check, and only that: no record, nothing from it.
    const calls = logged.flatMap((spy) => spy.mock.calls)
    expect(calls).toEqual([[`Couldn't restore the last timer: its saved record failed the "${check}" check.`]])
    expect(JSON.stringify(calls)).not.toContain(MARKER)

    // The notice stays until the next Start (spec 3.2), however many ticks pass.
    tab.clock.now += MINUTE
    tab.timer.tick()
    expect(tab.log.getSnapshot().restoreFailed).toBe(true)
    tab.timer.act('start')
    expect(tab.log.getSnapshot().restoreFailed).toBe(false)
    await tab.log.settled()
    expect(await savedTimerRecord()).toEqual(toSavedTimer(tab.timer.getSnapshot().state, tab.clock.now))
  })

  it('the notice stays through every other step, a letter in the task name included, until Start (T1)', async () => {
    await writeTimerRecord(broken(goodRecord(), BAD_RECORDS[0][1]))
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const tab = await openedTab({ at: READ_AT })
    const steps: readonly (() => unknown)[] = [
      () => tab.timer.setTaskName('W'),
      () => tab.timer.editLength(40),
      () => tab.timer.addPreset({ name: 'Short', focusMinutes: 15, shortBreakMinutes: 5, longBreakMinutes: 15, longBreakAfter: 4 }),
    ]
    for (const step of steps) {
      const before = tab.timer.getSnapshot().state
      step()
      expect(tab.timer.getSnapshot().state).not.toBe(before)
      await tab.log.settled()
      expect(tab.log.getSnapshot().restoreFailed).toBe(true)
    }
    tab.timer.act('start')
    expect(tab.log.getSnapshot().restoreFailed).toBe(false)
  })

  it('treats a record that cannot be read like a bad one: a fresh timer and the notice', async () => {
    await writeTimerRecord(goodRecord())
    const logged = watchConsole()
    const open = async (events: OpenEvents): Promise<LogbookStorage> => ({
      ...(await openLogbook(events)),
      readTimer: async () => {
        throw new DOMException('The record could not be read.', 'UnknownError')
      },
    })

    const tab = await openedTab({ at: READ_AT, open })

    expect(tab.timer.getSnapshot().state).toEqual(freshTimerOf(tab))
    expect(tab.log.getSnapshot().restoreFailed).toBe(true)
    expect(logged.flatMap((spy) => spy.mock.calls)).toEqual([["Couldn't restore the last timer: it couldn't be read."]])
  })
})

describe('start-up order (D-88)', () => {
  /** A focus session started at 09:00, saved then, as an earlier visit left it. */
  function runningFrom9(): { state: TimerState; record: SavedTimer } {
    const clock = { now: AT_9 }
    const timer = timerOn(clock)
    timer.load(null, ONLY_POMODORO)
    timer.act('start')
    const { state } = timer.getSnapshot()
    return { state, record: toSavedTimer(state, AT_9) }
  }

  it('shows no timer and takes no input until the saved timer has been read; then shows the saved one', async () => {
    const { state, record } = runningFrom9()
    await writeTimerRecord(record)
    let finishOpening: () => void = () => undefined
    const opened = new Promise<void>((resolve) => {
      finishOpening = resolve
    })
    const tab = openTab({
      at: AT_9 + 10 * MINUTE,
      open: async (events) => {
        await opened
        return openLogbook(events)
      },
    })

    const before = tab.timer.getSnapshot()
    expect(before.loaded).toBe(false)
    expect(timerPagePhase(tab.log.getSnapshot(), before.loaded)).toBe('loading')

    // Presses, an edit, the shortcuts' actions and ticks while it reads: nothing happens.
    tab.timer.act('start')
    tab.timer.act('stop')
    tab.timer.act('skip')
    tab.timer.editLength(50)
    tab.timer.tick()
    expect(tab.timer.getSnapshot()).toBe(before)

    finishOpening()
    await tab.log.settled()
    expect(tab.timer.getSnapshot().loaded).toBe(true)
    expect(timerPagePhase(tab.log.getSnapshot(), true)).toBe('ready')
    expect(tab.timer.getSnapshot().state).toEqual(state)
    expect(tab.timer.getSnapshot().view).toMatchObject({ status: 'running', remainingSeconds: 15 * 60 })
    // Nothing overwrote the saved timer meanwhile.
    expect(await savedTimerRecord()).toEqual(record)
  })

  it('when the upgrade is blocked by an older tab, says to close it, then carries on by itself', async () => {
    // Version 1 with a session, and a tab whose connection doesn't close for a newer version (frozen).
    ;(await openLogbook({ version: 1 })).close()
    const stuck = await openDB(DB_NAME, 1)
    await stuck.put('sessions', sessionOn(crypto.randomUUID(), '2026-12-10'))

    const tab = openTab()
    await vi.waitFor(() => expect(tab.log.getSnapshot().status).toBe('upgrade_blocked'))
    expect(timerPagePhase(tab.log.getSnapshot(), tab.timer.getSnapshot().loaded)).toBe('upgrading')
    expect(tab.timer.getSnapshot().loaded).toBe(false)

    stuck.close()
    await tab.log.settled()
    expect(storageOf(tab)).toEqual({ status: 'ready', todaySeconds: 1500, unsaved: null })
    expect(tab.timer.getSnapshot().loaded).toBe(true)
    expect(timerPagePhase(tab.log.getSnapshot(), true)).toBe('ready')
  })

  it('when the database cannot be opened, runs a fresh timer and says "Not saving"', async () => {
    await writeTimerRecord(runningFrom9().record)
    const tab = await openedTab({
      open: async () => {
        throw new DOMException('IndexedDB is not available.', 'InvalidStateError')
      },
    })
    expect(tab.log.getSnapshot()).toMatchObject({ status: 'unavailable', restoreFailed: false })
    expect(tab.timer.getSnapshot()).toMatchObject({ loaded: true })
    // Nor could the notes be read, which the timer knows (D-178).
    expect(tab.timer.getSnapshot().state).toEqual({ ...freshTimerOf(tab), notesUnread: true })
  })
})
