import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { type IDBPDatabase, openDB } from 'idb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type HandedOver, TIMER_LOCK } from '../tabs/tabCoordinator.ts'
import { FakeChannels, FakeLocks, FakeTimeouts } from '../testing/fakeTabs.ts'
import { type Clock, completeFocus, HOUR, iso, MINUTE, openTab, SECOND, sessionOn, type Tab, type TabOptions, timerOn, toronto } from '../testing/logHarness.ts'
import { ADDED_AT, asVersion3, DEEP_WORK, DEEP_WORK_LENGTHS, ONLY_POMODORO, POMODORO_PRESET, presetRecord, withoutOrder } from '../testing/presets.ts'
import { asVersion5Session } from '../testing/sessions.ts'
import { AZ_104 } from '../testing/tags.ts'
import { POMODORO, POMODORO_ID } from '../timer/defaults.ts'
import type { Preset } from '../timer/presets.ts'
import { type SavedTimer, toSavedTimer } from '../timer/savedTimer.ts'
import type { SessionRecord } from '../timer/session.ts'
import { createTimerState } from '../timer/timer.ts'
import { type ClosedReason, DB_NAME, DB_VERSION, type LogbookStorage, openLogbook, type StepToSave, TIMER_KEY } from './db.ts'
import { type OpenEvents, timerPagePhase } from './sessionLog.ts'

// Spec 3.2 and 14, "Hand-over" and "A tab that never read the saved timer"
// (D-89, D-172, D-173): what a tab sends at Use here, and what the next one
// makes of it. The numbers (H1 to H12) are slice R1's checks.

const AT_9 = toronto('2026-12-10', '09:00')
/** Pomodoro changed to 50 minutes, as it is saved on this device. */
const POMODORO_50: Preset = { ...POMODORO_PRESET, focusMinutes: 50, updatedAt: '2026-12-02T12:00:00.000Z' }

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

/** Every saved session, oldest first. */
const savedSessions = (): Promise<SessionRecord[]> =>
  withDatabase(async (db) => ((await db.getAll('sessions')) as SessionRecord[]).toSorted((a, b) => a.startedAt.localeCompare(b.startedAt)))
const savedTimerRecord = (): Promise<SavedTimer> => withDatabase(async (db) => (await db.get('timer', TIMER_KEY)) as SavedTimer)
const savedPresets = (): Promise<Preset[]> =>
  withDatabase(async (db) => ((await db.getAll('presets')) as Preset[]).toSorted((a, b) => a.order - b.order))

/** Stores records as an earlier visit left them. */
function preload({ timer, presets = [], sessions = [] }: { readonly timer?: unknown; readonly presets?: readonly unknown[]; readonly sessions?: readonly unknown[] }): Promise<void> {
  return withDatabase(async (db) => {
    if (timer !== undefined) {
      await db.put('timer', timer, TIMER_KEY)
    }
    await db.put('tags', AZ_104)
    for (const preset of presets) {
      await db.put('presets', preset)
    }
    for (const session of sessions) {
      await db.put('sessions', session)
    }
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
  clock = { now: AT_9 }
})

afterEach(() => {
  vi.restoreAllMocks()
  expect(locks.requests.filter((request) => request.options.steal === true)).toEqual([])
})

/** A Logbook tab on this device: its own timer and session log, the shared database, lock and channel. */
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

/** Opens a tab and lets it, and the tabs already open, come to rest. */
async function opened(name: string, options: TabOptions = {}, ...others: Tab[]): Promise<Tab> {
  const tab = tabNamed(name, options)
  await settle(tab, ...others)
  return tab
}

/** The database can't be opened in this tab: D-172's tab without a database, if nothing is handed to it. */
const NO_DATABASE: TabOptions = { open: () => Promise.reject(new Error("The database couldn't be opened.")) }

/** Opens the real database and keeps hold of it, so a test can close it under the tab, or make its reads and saves fail. */
function storageHandle() {
  let events: OpenEvents | undefined
  let storage: LogbookStorage | undefined
  const control = { savesFail: false, timerReadFails: false }
  const saved: StepToSave[] = []
  return {
    control,
    /** Every step saved through this tab, in order: one transaction each. */
    saved,
    open: async (opening: OpenEvents): Promise<LogbookStorage> => {
      events = opening
      const real = await openLogbook({ ...opening, now: () => clock.now })
      storage = real
      return {
        ...real,
        readTimer: () => (control.timerReadFails ? Promise.reject(new Error("Couldn't read.")) : real.readTimer()),
        saveStep: async (step) => {
          if (control.savesFail) {
            throw new DOMException('No room.', 'QuotaExceededError')
          }
          await real.saveStep(step)
          saved.push(step)
        },
      }
    },
    /** The connection closes under the tab, as db.ts closes it. */
    close: (reason: ClosedReason) => {
      storage?.close()
      events?.onClosed(reason)
    },
  }
}

/** A tab in charge running other code: it holds the timer lock and answers Use here with `state`. */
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

function watchConsole() {
  return (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) => vi.spyOn(console, method).mockImplementation(() => undefined))
}

/** What each hand-over message so far carried, in order. */
const handedOver = (): (HandedOver | null)[] =>
  channels.posted
    .map(({ message }) => message as { readonly type?: unknown; readonly state: HandedOver | null })
    .filter(({ type }) => type === 'handover')
    .map(({ state }) => state)

/** Use here in `to`, with every tab at rest again. */
async function pressUseHere(to: Tab, ...others: Tab[]): Promise<void> {
  to.log.askForTimer()
  await settle(to, ...others)
  expect(to.log.getSnapshot().tab).toBe('in_charge')
}

const viewOf = (tab: Tab) => tab.timer.getSnapshot().view
const phaseOf = (tab: Tab) => timerPagePhase(tab.log.getSnapshot(), tab.timer.getSnapshot().loaded)

/**
 * A timer as a tab saved it: `act` runs on a fresh timer with AZ-104 chosen,
 * on a clock of its own that starts at 9:00.
 */
function savedBy(act: (tab: { readonly timer: Tab['timer']; readonly clock: Clock }) => void, presets: readonly Preset[] = ONLY_POMODORO): SavedTimer {
  const own: Clock = { now: AT_9 }
  const timer = timerOn(own)
  timer.load(null, presets)
  timer.setTagsInUse([AZ_104])
  timer.setTag(AZ_104.id)
  act({ timer, clock: own })
  return toSavedTimer({ ...timer.getSnapshot().state, taskName: 'Saved task', noteName: 'Saved task' }, own.now)
}

/** Started at 9:00 and running. */
const RUNNING = () => savedBy(({ timer }) => timer.act('start'))

describe('only what is unsaved is handed over (H1 to H4)', () => {
  /** A tab in charge on `handle`, with a session started at 9:00 and saved, and a waiting tab. */
  async function running(handle: ReturnType<typeof storageHandle>): Promise<readonly [Tab, Tab]> {
    const c = await opened('C', { open: handle.open })
    c.timer.act('start')
    await settle(c)
    return [c, await opened('A', {}, c)]
  }

  it('H1: a tab that stepped aside with nothing changed sends nothing, and the other tab reads the saved timer', async () => {
    const handle = storageHandle()
    const [c, a] = await running(handle)
    const record = await savedTimerRecord()
    handle.close('newer_version')
    clock.now += 10 * MINUTE
    c.timer.tick()

    await pressUseHere(a, c)

    expect(handedOver()).toEqual([null])
    expect(viewOf(a)).toMatchObject({ mode: 'focus', status: 'running', remainingSeconds: 15 * 60 })
    expect(await savedTimerRecord()).toEqual(record)
    expect(phaseOf(c)).toBe('out_of_date')
  })

  it('H1: a tab nobody touched, with no timer saved yet, sends nothing either', async () => {
    const handle = storageHandle()
    const c = await opened('C', { open: handle.open })
    const a = await opened('A', {}, c)
    handle.close('newer_version')
    await pressUseHere(a, c)
    expect(handedOver()).toEqual([null])
    expect(viewOf(a)).toMatchObject({ mode: 'focus', status: 'idle' })
  })

  it('H1: a save that fails at Use here, with everything saved before it, sends nothing', async () => {
    const handle = storageHandle()
    const [c, a] = await running(handle)
    const record = await savedTimerRecord()
    handle.control.savesFail = true
    clock.now += 5 * MINUTE

    await pressUseHere(a, c)

    expect(handedOver()).toEqual([null])
    expect(viewOf(a)).toMatchObject({ status: 'running', remainingSeconds: 20 * 60 })
    expect(await savedTimerRecord()).toEqual(record)
  })

  it.each<[string, (tab: Tab) => void]>([
    ['before a session', () => undefined],
    ['before a break', (tab) => completeFocus(tab)],
  ])('H2: a one-off length set %s is not unsaved: nothing is sent, and it is gone, as after a reload', async (_when, prepare) => {
    const handle = storageHandle()
    const c = await opened('C', { open: handle.open })
    prepare(c)
    await settle(c)
    const planned = viewOf(c).plannedMinutes
    const a = await opened('A', {}, c)
    handle.close('newer_version')
    c.timer.editLength(20)
    expect(viewOf(c).plannedMinutes).toBe(20)

    await pressUseHere(a, c)

    expect(handedOver()).toEqual([null])
    expect(viewOf(a)).toMatchObject({ mode: viewOf(a).mode, status: 'idle', plannedMinutes: planned })
  })

  it('H2: a one-off length set and saved, then nothing else, is not unsaved', async () => {
    const handle = storageHandle()
    const c = await opened('C', { open: handle.open })
    c.timer.editLength(40)
    const a = await opened('A', {}, c)
    handle.close('newer_version')
    await pressUseHere(a, c)
    expect(handedOver()).toEqual([null])
  })

  it.each<[string, (tab: Tab) => void, object]>([
    ['a pause', (tab) => tab.timer.act('pause'), { timer: { state: { timer: { countdown: { status: 'paused' } } } }, sessions: [], presets: [] }],
    [
      'a finished session, reported by a tick',
      (tab) => {
        clock.now += 15 * MINUTE
        tab.timer.tick()
      },
      { timer: { state: { timer: { mode: 'short_break' } } }, sessions: [{ outcome: 'completed' }], presets: [] },
    ],
    ['a session stopped before 15 minutes', (tab) => tab.timer.act('stop'), { timer: { state: { timer: { countdown: { status: 'idle' } } } }, sessions: [], presets: [] }],
  ])('H2: %s after stepping aside is unsaved, so the timer is sent', async (_what, change, sent) => {
    const handle = storageHandle()
    const [c, a] = await running(handle)
    handle.close('newer_version')
    clock.now += 10 * MINUTE
    change(c)
    const { state } = c.timer.getSnapshot()

    await pressUseHere(a, c)

    expect(handedOver()).toMatchObject([sent])
    // It takes the saved timer's place: no moment comes with it.
    expect(handedOver()[0]).not.toHaveProperty('firstStartedAt')
    expect(a.timer.getSnapshot().state).toEqual(state)
    expect(await savedTimerRecord()).toEqual(toSavedTimer(state, clock.now))
  })

  it('H2: a changed preset is unsaved, and only that one is sent, with the timer', async () => {
    await preload({ presets: [DEEP_WORK] })
    const handle = storageHandle()
    const c = await opened('C', { open: handle.open })
    const a = await opened('A', {}, c)
    handle.close('newer_version')
    expect(c.timer.editPreset(DEEP_WORK.id, { name: 'Deeper work', ...DEEP_WORK_LENGTHS })).toBeNull()

    await pressUseHere(a, c)

    const changed = { ...DEEP_WORK, name: 'Deeper work', updatedAt: iso(AT_9) }
    expect(handedOver()).toEqual([{ timer: expect.anything(), sessions: [], presets: [changed] }])
    expect(await savedPresets()).toEqual([POMODORO_PRESET, changed])
  })

  it('H3: once the browser has closed the database, the timer is sent even with no change', async () => {
    const handle = storageHandle()
    const [c, a] = await running(handle)
    const { state } = c.timer.getSnapshot()
    handle.close('closed_by_browser')

    await pressUseHere(a, c)

    expect(handedOver()).toEqual([{ timer: toSavedTimer(state, clock.now), sessions: [], presets: [] }])
    expect(a.timer.getSnapshot().state).toEqual(state)
  })

  it('H3: once the database is deleted, the running session carries on in the other tab', async () => {
    const c = await opened('C')
    c.timer.act('start')
    await settle(c)
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase(DB_NAME)
      request.onsuccess = () => resolve()
      request.onerror = () => reject(request.error)
    })
    await settle(c)
    expect(c.log.getSnapshot().status).toBe('closed_by_browser')
    const a = await opened('A', {}, c)
    clock.now += 10 * MINUTE

    await pressUseHere(a, c)

    expect(viewOf(a)).toMatchObject({ mode: 'focus', status: 'running', remainingSeconds: 15 * 60 })
    expect(await savedTimerRecord()).toMatchObject({ state: { timer: { countdown: { status: 'running', startedAt: iso(AT_9) } } } })
  })

  it('H4: a tab that can save saves its timer again at Use here, though nothing changed (D-86)', async () => {
    const [c, a] = await running(storageHandle())
    expect(await savedTimerRecord()).toMatchObject({ savedAt: iso(AT_9) })
    clock.now += 5 * MINUTE
    await pressUseHere(a, c)
    expect(handedOver()).toEqual([null])
    expect(await savedTimerRecord()).toMatchObject({ savedAt: iso(AT_9 + 5 * MINUTE) })
  })

  it("H4: a tab that couldn't read the saved timer, with no step since, saves nothing and sends nothing", async () => {
    await preload({ timer: RUNNING() })
    const record = await savedTimerRecord()
    const handle = storageHandle()
    handle.control.timerReadFails = true
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const c = await opened('C', { open: handle.open })
    expect(c.log.getSnapshot()).toMatchObject({ status: 'ready', restoreFailed: true })
    const a = await opened('A', {}, c)
    clock.now += 10 * MINUTE

    await pressUseHere(a, c)

    expect(handle.saved).toEqual([])
    expect(handedOver()).toEqual([null])
    expect(await savedTimerRecord()).toEqual(record)
    expect(viewOf(a)).toMatchObject({ status: 'running', remainingSeconds: 15 * 60 })
  })

  it('H4: the same tab, once a Start has saved a step, saves again at Use here', async () => {
    await preload({ timer: RUNNING() })
    const handle = storageHandle()
    handle.control.timerReadFails = true
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const c = await opened('C', { open: handle.open })
    // A tag is no longer enough: nothing is saved over a timer that couldn't be read before the first Start (D-176).
    c.timer.setTag(AZ_104.id)
    await settle(c)
    expect(handle.saved).toHaveLength(0)
    c.timer.act('start')
    await settle(c)
    expect(handle.saved).toHaveLength(1)
    const a = await opened('A', {}, c)
    clock.now += MINUTE
    await pressUseHere(a, c)
    expect(handle.saved).toHaveLength(2)
    expect(handedOver()).toEqual([null])
  })

  it("H4, H6: the same tab with a session started that couldn't be saved is like one without a database: the saved timer is ended, not lost", async () => {
    await preload({ timer: RUNNING() })
    const handle = storageHandle()
    handle.control.timerReadFails = true
    handle.control.savesFail = true
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    clock.now += 20 * MINUTE
    const c = await opened('C', { open: handle.open })
    c.timer.act('start')
    const a = await opened('A', {}, c)
    clock.now += MINUTE

    await pressUseHere(a, c)

    expect(handedOver()).toMatchObject([{ firstStartedAt: iso(AT_9 + 20 * MINUTE), sessions: [] }])
    expect(await savedSessions()).toMatchObject([{ taskName: 'Saved task', focusedSeconds: 20 * 60, outcome: 'stopped_early' }])
    expect(viewOf(a)).toMatchObject({ status: 'running', remainingSeconds: 24 * 60 })
  })
})

describe('a tab without a database, with no session started there (H5, H7)', () => {
  it('H5, H7: Use here in another tab brings back the running session and the changed Pomodoro', async () => {
    await preload({ timer: RUNNING(), presets: [POMODORO_50] })
    const record = await savedTimerRecord()
    const n = await opened('N', NO_DATABASE)
    n.timer.editLength(40)
    const a = await opened('A', {}, n)
    clock.now += 10 * MINUTE

    await pressUseHere(a, n)

    expect(handedOver()).toEqual([null])
    expect(await savedPresets()).toEqual([POMODORO_50])
    expect(await savedTimerRecord()).toMatchObject({ state: { timer: record.state.timer } })
    expect(a.timer.getSnapshot()).toMatchObject({
      state: { taskName: 'Saved task', tagId: AZ_104.id, preset: { focusMinutes: 50 } },
      view: { mode: 'focus', status: 'running', plannedMinutes: 25, remainingSeconds: 15 * 60 },
    })
    expect(a.log.getSnapshot().restoreFailed).toBe(false)
    expect(await savedSessions()).toEqual([])
  })

  it.each<[string, (tab: Tab) => void]>([
    ['changed', (tab) => tab.timer.editPreset(POMODORO_ID, { name: 'Mine', ...POMODORO, focusMinutes: 30 })],
    [
      'deleted, with another added',
      (tab) => {
        tab.timer.addPreset({ name: 'Mine', ...DEEP_WORK_LENGTHS })
        tab.timer.deletePreset(POMODORO_ID)
      },
    ],
  ])('H7: the stand-in Pomodoro is never sent, even %s there', async (_how, change) => {
    await preload({ timer: RUNNING(), presets: [POMODORO_50] })
    const n = await opened('N', NO_DATABASE)
    change(n)
    const a = await opened('A', {}, n)
    await pressUseHere(a, n)
    expect(handedOver().flatMap((state) => state?.presets ?? [])).not.toContainEqual(expect.objectContaining({ id: POMODORO_ID }))
    expect(await savedPresets()).toContainEqual(POMODORO_50)
    expect(viewOf(a).status).toBe('running')
  })

  it('H7: presets added there are sent on their own and saved, and the saved timer carries on', async () => {
    await preload({ timer: RUNNING(), presets: [POMODORO_50] })
    clock.now += 5 * MINUTE
    const n = await opened('N', NO_DATABASE)
    expect(n.timer.addPreset({ name: 'Reading', ...DEEP_WORK_LENGTHS })).toBeNull()
    const [, reading] = n.timer.getSnapshot().state.presets
    const a = await opened('A', {}, n)

    await pressUseHere(a, n)

    expect(handedOver()).toEqual([{ timer: null, sessions: [], presets: [reading] }])
    expect(await savedPresets()).toEqual([POMODORO_50, reading])
    expect(a.log.getSnapshot().restoreFailed).toBe(false)
    expect(a.timer.getSnapshot()).toMatchObject({ state: { taskName: 'Saved task', presetId: POMODORO_ID }, view: { status: 'running', remainingSeconds: 20 * 60 } })
  })

  it('H7: a preset sent from there gets the usual checks: one with a name already taken is left out, and the console names the check only', async () => {
    await preload({ timer: RUNNING(), presets: [DEEP_WORK] })
    const n = await opened('N', NO_DATABASE)
    n.timer.addPreset({ name: ' deep WORK', ...DEEP_WORK_LENGTHS })
    const a = await opened('A', {}, n)
    const logged = watchConsole()
    await pressUseHere(a, n)
    expect(await savedPresets()).toEqual([POMODORO_PRESET, DEEP_WORK])
    expect(logged.flatMap((spy) => spy.mock.calls)).toEqual([['A preset handed over by another tab was left out: it failed the "name_taken" check.']])
    expect(viewOf(a).status).toBe('running')
  })

  it("sent on their own to a tab that can't read the saved timer either way, presets never cost the saved timer", async () => {
    await preload({ timer: RUNNING() })
    const record = await savedTimerRecord()
    const n = await opened('N', NO_DATABASE)
    n.timer.addPreset({ name: 'Reading', ...DEEP_WORK_LENGTHS })
    const handle = storageHandle()
    handle.control.timerReadFails = true
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const a = await opened('A', { open: handle.open }, n)
    await pressUseHere(a, n)
    expect(a.log.getSnapshot().restoreFailed).toBe(true)
    expect(await savedTimerRecord()).toEqual(record)

    // And they aren't lost: they go on with the next Use here.
    const b = await opened('B', {}, a, n)
    await pressUseHere(b, a, n)
    expect(viewOf(b).status).toBe('running')
    expect((await savedPresets()).map((preset) => preset.name)).toEqual(['Pomodoro', 'Reading'])
  })
})

describe('a tab without a database, with a session started there (H6, H8)', () => {
  const at = (minutes: number, seconds = 0): number => AT_9 + minutes * MINUTE + seconds * SECOND

  it.each<[string, () => SavedTimer | undefined, number, object | null]>([
    ['running, at 15:00 focused: saved as stopped early', RUNNING, at(15), { outcome: 'stopped_early', focusedSeconds: 900, endedAt: iso(at(15)) }],
    ['running, at 14:59: not saved', RUNNING, at(14, 59), null],
    ['running, but it had reached zero before: saved at its real end', RUNNING, at(90), { outcome: 'completed', focusedSeconds: 1500, endedAt: iso(at(25)) }],
    [
      'paused with 16 minutes, for ten minutes: saved as stopped early at that moment',
      () =>
        savedBy(({ timer, clock: own }) => {
          timer.act('start')
          own.now += 16 * MINUTE
          timer.act('pause')
        }),
      at(26),
      { outcome: 'stopped_early', focusedSeconds: 960, endedAt: iso(at(26)) },
    ],
    [
      'paused with 16 minutes, for over an hour: it had auto-ended at 60 minutes',
      () =>
        savedBy(({ timer, clock: own }) => {
          timer.act('start')
          own.now += 16 * MINUTE
          timer.act('pause')
        }),
      at(100),
      { outcome: 'auto_ended', focusedSeconds: 960, endedAt: iso(at(76)) },
    ],
    [
      'a running break: it just ends',
      () =>
        savedBy((tab) => {
          completeFocus(tab)
          tab.timer.act('start')
        }),
      at(27),
      null,
    ],
    ['a timer that had not started', () => savedBy(() => undefined), at(5), null],
    ['no saved timer at all', () => undefined, at(5), null],
  ])('H6: the saved timer was %s', async (_what, record, moment, ended) => {
    await preload({ timer: record() })
    clock.now = moment
    const n = await opened('N', NO_DATABASE)
    n.timer.act('start')
    const { state } = n.timer.getSnapshot()
    clock.now += 5 * MINUTE
    const handle = storageHandle()
    const a = await opened('A', { open: handle.open }, n)

    await pressUseHere(a, n)

    expect(handedOver()).toEqual([{ timer: toSavedTimer(state, clock.now), sessions: [], presets: [], firstStartedAt: iso(moment) }])
    expect(await savedSessions()).toEqual(
      ended === null ? [] : [expect.objectContaining({ taskName: 'Saved task', note: '', tagId: AZ_104.id, startedAt: iso(AT_9), ...ended })],
    )
    // The session started there carries on, on its own, in the saved timer's place.
    // In that tab the notes couldn't be read either; here they can.
    expect(a.timer.getSnapshot().state).toEqual({ ...state, notesUnread: undefined, presets: a.timer.getSnapshot().state.presets })
    expect(viewOf(a)).toMatchObject({ mode: 'focus', status: 'running', remainingSeconds: 20 * 60, dots: 0 })
    expect(a.log.getSnapshot()).toMatchObject({ restoreFailed: false, unsaved: null })
    // One transaction, and nothing for the alerter to report: no chime, no notification (D-111).
    expect(handle.saved).toHaveLength(1)
    expect(a.timer.getSnapshot()).toMatchObject({ endCount: 0, lastEnd: null, records: [] })
    expect(await savedTimerRecord()).toEqual(toSavedTimer(state, clock.now))
  })

  it('H6: it carries on exactly as it was there: its dots, its preset and no tag, not the saved ones (D-173)', async () => {
    // Saved: two dots, on Deep work, AZ-104 chosen, a session under way.
    const saved = savedBy(
      (tab) => {
        completeFocus(tab)
        completeFocus(tab)
        tab.timer.act('skip')
        tab.timer.switchPreset(DEEP_WORK.id)
        tab.timer.act('start')
      },
      [POMODORO_50, DEEP_WORK].map((preset) => ({ ...preset, longBreakAfter: 4 })),
    )
    await preload({ timer: saved, presets: [POMODORO_50, DEEP_WORK] })
    clock.now = Date.parse(saved.savedAt) + 20 * MINUTE
    const n = await opened('N', NO_DATABASE)
    completeFocus(n)
    n.timer.act('skip')
    n.timer.act('start')
    clock.now += MINUTE
    const { state } = n.timer.getSnapshot()
    const a = await opened('A', {}, n)

    await pressUseHere(a, n)

    const now = a.timer.getSnapshot()
    expect(now.view).toMatchObject({ status: 'running', dots: 1, focusSession: 2, plannedMinutes: 25, remainingSeconds: 24 * 60, tagId: null })
    expect(now.state).toMatchObject({ presetId: POMODORO_ID, cycle: state.cycle, taskName: '', timer: state.timer })
    // The runs after it use Pomodoro as it is saved, which wasn't replaced by the stand-in (H7).
    expect(now.state.preset.focusMinutes).toBe(50)
    expect(await savedPresets()).toEqual([POMODORO_50, DEEP_WORK])
  })

  it('H6, H8: every session finished there is saved once, after the saved one, which ends when the first was started, even one stopped since', async () => {
    await preload({ timer: RUNNING(), sessions: [sessionOn('3f2c9a4e-0000-4000-8000-000000000001', '2026-12-09')] })
    clock.now = at(20)
    const n = await opened('N', NO_DATABASE)
    n.timer.act('start')
    clock.now += 2 * MINUTE
    n.timer.act('stop') // Under 15 minutes: discarded, but the first one started there.
    clock.now += 3 * MINUTE
    completeFocus(n)
    n.timer.act('skip')
    n.timer.act('start')
    clock.now += 17 * MINUTE
    n.timer.act('stop')
    await settle(n)
    // H8: nothing is listed or counted there; the page says the sessions wait (D-176).
    expect(n.log.getSnapshot()).toMatchObject({ status: 'unavailable', unsaved: 'retrying', sessions: null, todaySeconds: null, restoreFailed: false })
    const handle = storageHandle()
    const a = await opened('A', { open: handle.open }, n)

    await pressUseHere(a, n)

    expect(handedOver()).toMatchObject([{ firstStartedAt: iso(at(20)), sessions: [{ outcome: 'completed' }, { outcome: 'stopped_early' }] }])
    const sessions = await savedSessions()
    expect(sessions).toMatchObject([
      { localDate: '2026-12-09' },
      { taskName: 'Saved task', startedAt: iso(at(0)), endedAt: iso(at(20)), focusedSeconds: 1200 },
      { taskName: '', startedAt: iso(at(25)), focusedSeconds: 1500 },
      { taskName: '', startedAt: iso(at(50)), focusedSeconds: 17 * 60 },
    ])
    expect(handle.saved.map((step) => step.sessions.length)).toEqual([3])
    expect(viewOf(a)).toMatchObject({ mode: 'short_break', status: 'idle', dots: 2 })
    expect(a.log.getSnapshot()).toMatchObject({ todaySeconds: 1200 + 1500 + 17 * 60, sessions: { length: 4 } })
    expect(n.log.getSnapshot().unsaved).toBeNull()

    // Later steps, a reload and another Use here save none of them again.
    a.timer.act('skip')
    await settle(a, n)
    const b = await opened('B', {}, a, n)
    await pressUseHere(b, a, n)
    expect(await savedSessions()).toEqual(sessions)
  })

  it('H6: a session that reached zero on the way is saved too, with the ended one, in the same transaction', async () => {
    await preload({ timer: RUNNING() })
    clock.now = at(16)
    const n = await opened('N', NO_DATABASE)
    n.timer.act('start')
    clock.now += 30 * MINUTE // No tick in N: it was asleep.
    const handle = storageHandle()
    const a = await opened('A', { open: handle.open }, n)
    await pressUseHere(a, n)
    expect(handle.saved.map((step) => step.sessions.map((session) => session.outcome))).toEqual([['stopped_early', 'completed']])
    expect(viewOf(a)).toMatchObject({ mode: 'short_break', dots: 1 })
  })

  it('H6, H7: a preset added there goes with the timer that runs on it', async () => {
    await preload({ timer: RUNNING(), presets: [POMODORO_50] })
    clock.now = at(16)
    const n = await opened('N', NO_DATABASE)
    n.timer.addPreset({ name: 'Reading', ...DEEP_WORK_LENGTHS })
    n.timer.act('start')
    const { state } = n.timer.getSnapshot()
    const a = await opened('A', {}, n)
    await pressUseHere(a, n)
    expect(a.timer.getSnapshot().state).toMatchObject({ presetId: state.presetId, preset: DEEP_WORK_LENGTHS, timer: state.timer })
    expect((await savedPresets()).map((preset) => [preset.name, preset.focusMinutes])).toEqual([
      ['Pomodoro', 50],
      ['Reading', 50],
    ])
    expect(await savedSessions()).toMatchObject([{ focusedSeconds: 16 * 60 }])
  })

  it("a waiting tab whose database the browser closed before it ever had the timer hasn't read the saved one either: it is ended or kept, never replaced", async () => {
    const first = await opened('first')
    first.timer.act('start')
    await settle(first)
    const handle = storageHandle()
    const n = await opened('N', { open: handle.open }, first)
    handle.close('closed_by_browser')
    locks.closeTab('first')
    channels.closeTab('first')
    clock.now += 5 * MINUTE
    await settle(n)
    expect(n.log.getSnapshot()).toMatchObject({ status: 'closed_by_browser', tab: 'in_charge' })
    expect(viewOf(n).status).toBe('idle')
    const a = await opened('A', {}, n)
    await pressUseHere(a, n)
    expect(handedOver()).toEqual([null])
    expect(viewOf(a)).toMatchObject({ status: 'running', remainingSeconds: 20 * 60 })
  })
})

describe('a hand-over passed on (H9, H10)', () => {
  it('H9: from a tab that stepped aside, through one without a database, to a third: the timer, the finished session and the changed presets all arrive', async () => {
    await preload({ presets: [DEEP_WORK] })
    const handle = storageHandle()
    const s = await opened('S', { open: handle.open })
    s.timer.act('start')
    await settle(s)
    const n = await opened('N', NO_DATABASE, s)
    handle.close('newer_version')
    clock.now += 25 * MINUTE
    s.timer.tick()
    s.timer.act('skip')
    expect(s.timer.deletePreset(POMODORO_ID)).toBeNull() // Deep work is selected now.
    const { state, records } = s.timer.getSnapshot()

    await pressUseHere(n, s)
    // The session it was handed waits there too (D-176).
    expect(n.log.getSnapshot()).toMatchObject({ status: 'unavailable', unsaved: 'retrying', restoreFailed: false })
    expect(viewOf(n)).toMatchObject({ status: 'idle', dots: 1 })
    const t = await opened('T', {}, n)
    await pressUseHere(t, n)

    const [first, second] = handedOver()
    expect(first).toMatchObject({ timer: { state: { presetId: DEEP_WORK.id } }, sessions: records, presets: [{ id: POMODORO_ID, deleted: true }] })
    // N doesn't know Deep work's lengths, only that it is selected: T takes them from the store.
    expect(second).toMatchObject({ timer: { state: { presetId: DEEP_WORK.id, cycle: state.cycle } }, sessions: records, presets: first?.presets })
    expect(await savedSessions()).toEqual(records)
    expect((await savedPresets()).map((preset) => [preset.name, preset.deleted])).toEqual([
      ['Pomodoro', true],
      ['Deep work', false],
    ])
    expect(t.timer.getSnapshot().state).toEqual(state)
    expect(viewOf(t)).toMatchObject({ plannedMinutes: 50, dots: 1 })
  })

  it('H9: the timer is passed on with nothing done to it on the way, and with what was done to it', async () => {
    const handle = storageHandle()
    const s = await opened('S', { open: handle.open })
    s.timer.act('start')
    await settle(s)
    const n = await opened('N', NO_DATABASE, s)
    handle.close('newer_version')
    clock.now += 5 * MINUTE
    s.timer.act('pause')
    const paused = s.timer.getSnapshot().state
    await pressUseHere(n, s)
    const t = await opened('T', NO_DATABASE, n)
    await pressUseHere(t, n)
    expect(t.timer.getSnapshot().state.timer).toEqual(paused.timer)

    t.timer.act('resume')
    clock.now += 5 * MINUTE
    const a = await opened('A', {}, n, t)
    await pressUseHere(a, n, t)
    expect(viewOf(a)).toMatchObject({ status: 'running', remainingSeconds: 15 * 60 })
    expect(handedOver().every((state) => state !== null && !('firstStartedAt' in state))).toBe(true)
    expect(await savedSessions()).toEqual([])
  })

  it('H9: the moment is passed on too: the saved timer ends when the first session was started, two tabs back', async () => {
    await preload({ timer: RUNNING() })
    clock.now = AT_9 + 16 * MINUTE
    const n = await opened('N', NO_DATABASE)
    n.timer.act('start')
    clock.now += MINUTE
    const m = await opened('M', NO_DATABASE, n)
    await pressUseHere(m, n)
    m.timer.act('stop')
    m.timer.act('start')
    clock.now += MINUTE
    const a = await opened('A', {}, n, m)
    await pressUseHere(a, n, m)
    expect(handedOver().map((state) => state?.firstStartedAt)).toEqual([iso(AT_9 + 16 * MINUTE), iso(AT_9 + 16 * MINUTE)])
    expect(await savedSessions()).toMatchObject([{ focusedSeconds: 16 * 60, outcome: 'stopped_early' }])
    expect(viewOf(a)).toMatchObject({ status: 'running', remainingSeconds: 24 * 60 })
  })

  it('H9: a preset only the database knows stays selected through a tab without one, unless another is chosen there', async () => {
    const reading = presetRecord('f0000000-0000-4000-8000-000000000001', 'Reading', { ...POMODORO, focusMinutes: 45 }, 2)
    for (const chosen of [false, true]) {
      globalThis.indexedDB = new IDBFactory()
      locks = new FakeLocks()
      channels = new FakeChannels()
      await preload({ presets: [DEEP_WORK, reading] })
      const handle = storageHandle()
      const s = await opened('S', { open: handle.open })
      s.timer.switchPreset(DEEP_WORK.id)
      await settle(s)
      const n = await opened('N', NO_DATABASE, s)
      handle.close('newer_version')
      s.timer.act('start')
      clock.now += 50 * MINUTE
      s.timer.tick()
      s.timer.act('skip') // Ready for the next session, on Deep work.
      s.timer.editPreset(reading.id, { name: 'Reading', ...POMODORO, focusMinutes: 40 })
      await pressUseHere(n, s)
      // N knows only the preset it was sent, so it runs on that one.
      expect(n.timer.getSnapshot().state.presetId).toBe(reading.id)
      if (chosen) {
        n.timer.addPreset({ name: 'New', ...DEEP_WORK_LENGTHS })
        n.timer.switchPreset(reading.id)
      }
      const t = await opened('T', {}, n)
      await pressUseHere(t, n)
      expect(t.timer.getSnapshot().state.presetId).toBe(chosen ? reading.id : DEEP_WORK.id)
      expect(viewOf(t).plannedMinutes).toBe(chosen ? 40 : 50)
    }
  })

  /** A tab whose database takes as long to open as the test wants. */
  function slowDatabase() {
    let finish: () => void = () => undefined
    const waiting = new Promise<void>((resolve) => {
      finish = resolve
    })
    const outcome: { error: unknown } = { error: null }
    return {
      finish: (error: unknown = null) => {
        outcome.error = error
        finish()
      },
      open: async (events: OpenEvents): Promise<LogbookStorage> => {
        await waiting
        if (outcome.error !== null) {
          throw outcome.error
        }
        return openLogbook(events)
      },
    }
  }

  it('H10: Use here before a handed-over timer has loaded passes the whole hand-over on, unchanged, and leaves nothing behind', async () => {
    await preload({ timer: RUNNING() })
    clock.now = AT_9 + 16 * MINUTE
    const n = await opened('N', NO_DATABASE)
    completeFocus(n)
    n.timer.act('skip')
    n.timer.addPreset({ name: 'Reading', ...DEEP_WORK_LENGTHS })
    n.timer.act('start')
    const slow = slowDatabase()
    const b = tabNamed('B', { open: slow.open })
    await settle(n)
    b.log.askForTimer()
    await settle(n)
    expect(b.log.getSnapshot().tab).toBe('in_charge')
    expect(b.timer.getSnapshot().loaded).toBe(false)
    const a = await opened('A', {}, n)

    a.log.askForTimer()
    await settle(a, n)

    const [first, second] = handedOver()
    expect(first).toMatchObject({ firstStartedAt: iso(AT_9 + 16 * MINUTE), sessions: [{}], presets: [{ name: 'Reading' }] })
    expect(second).toEqual(first)
    expect(viewOf(a)).toMatchObject({ status: 'running', plannedMinutes: 50 })
    expect(await savedSessions()).toMatchObject([{ taskName: 'Saved task' }, { focusedSeconds: 1500 }])

    slow.finish()
    await settle(a, b, n)
    expect(b.timer.getSnapshot().loaded).toBe(false)
    expect(b.log.getSnapshot().tab).toBe('waiting')
    expect(await savedSessions()).toHaveLength(2)
  })

  it('H10: the same while the tab is reading the saved timer', async () => {
    await preload({ timer: RUNNING() })
    clock.now = AT_9 + 16 * MINUTE
    const n = await opened('N', NO_DATABASE)
    completeFocus(n)
    let answer: () => void = () => undefined
    const answered = new Promise<void>((resolve) => {
      answer = resolve
    })
    const b = await opened(
      'B',
      {
        open: async (events) => {
          const real = await openLogbook(events)
          return {
            ...real,
            readTimer: async () => {
              const record = await real.readTimer()
              await answered
              return record
            },
          }
        },
      },
      n,
    )
    b.log.askForTimer()
    await settle(n)
    const a = await opened('A', {}, n)
    a.log.askForTimer()
    await settle(a, n)
    const [first, second] = handedOver()
    expect(second).toEqual(first)
    const sessions = await savedSessions()
    expect(sessions).toHaveLength(2)

    answer()
    await settle(a, b, n)
    expect(b.log.getSnapshot()).toMatchObject({ tab: 'waiting', unsaved: null })
    // B holds none of it: when it gets the timer back, it has nothing to add.
    await pressUseHere(b, a, n)
    expect(viewOf(b)).toMatchObject({ mode: 'short_break', status: 'idle' })
    expect(await savedSessions()).toEqual(sessions)
  })

  it('H9: a tab just handed a timer keeps it even if its database turns out to be too new to open, and passes it on', async () => {
    const handle = storageHandle()
    const s = await opened('S', { open: handle.open })
    s.timer.act('start')
    await settle(s)
    handle.close('newer_version')
    clock.now += 5 * MINUTE
    s.timer.act('pause')
    const slow = slowDatabase()
    const b = tabNamed('B', { open: slow.open })
    await settle(s)
    b.log.askForTimer()
    await settle(s)
    slow.finish(new DOMException('Too new.', 'VersionError'))
    await settle(b, s)
    expect(b.log.getSnapshot()).toMatchObject({ status: 'stepped_aside', tab: 'in_charge' })
    expect(viewOf(b)).toMatchObject({ status: 'paused', remainingSeconds: 20 * 60 })
    const a = await opened('A', {}, b, s)
    await pressUseHere(a, b, s)
    expect(viewOf(a)).toMatchObject({ status: 'paused', remainingSeconds: 20 * 60 })
    expect(b.log.getSnapshot().tab).toBe('out_of_date')
  })
})

describe('what is handed over is checked (H11, H12)', () => {
  const MARKER = 'marker-5b1e'
  const MOMENT = iso(AT_9 + 16 * MINUTE)

  /** A session started at 9:16 in a tab without a database, as it hands it over at 9:20. */
  function sent(): SavedTimer {
    const own: Clock = { now: AT_9 + 16 * MINUTE }
    const timer = timerOn(own)
    timer.load(null, ONLY_POMODORO)
    timer.act('start')
    return toSavedTimer({ ...timer.getSnapshot().state, taskName: MARKER }, AT_9 + 20 * MINUTE)
  }

  const failing = (timer: SavedTimer) => ({ ...timer, state: { ...timer.state, cycle: MARKER } })

  /** Use here in A, from a tab that hands over `state` with this saved timer stored; and what the console said. */
  async function take(state: object, stored: unknown = RUNNING()): Promise<{ readonly a: Tab; readonly said: unknown[][] }> {
    await preload({ timer: stored })
    clock.now = AT_9 + 20 * MINUTE
    await scriptedTabInCharge('X', state)
    const a = await opened('A')
    const logged = watchConsole()
    await pressUseHere(a)
    const said = logged.flatMap((spy) => spy.mock.calls)
    expect(JSON.stringify(said)).not.toContain(MARKER)
    return { a, said }
  }

  it.each([
    ['fields', 1_765_000_000],
    ['fields', null],
    ['timestamps', MARKER],
    ['timestamps', '2026-12-10T14:16:00.500Z'],
    ['future', iso(AT_9 + HOUR)],
  ])('H11: a moment that fails the "%s" check (%j): the saved timer is used, with the notice; sessions and presets sent with it still count', async (check, firstStartedAt) => {
    const session = sessionOn('3f2c9a4e-0000-4000-8000-000000000002', '2026-12-10')
    const { a, said } = await take({ timer: sent(), sessions: [session], presets: [DEEP_WORK], firstStartedAt })
    expect(said).toEqual([[`Couldn't restore the timer handed over by another tab: the start of its first session failed the "${check}" check.`]])
    expect(a.log.getSnapshot().restoreFailed).toBe(true)
    expect(a.timer.getSnapshot()).toMatchObject({ state: { taskName: 'Saved task' }, view: { status: 'running', remainingSeconds: 5 * 60 } })
    expect(await savedSessions()).toEqual([session])
    expect(await savedPresets()).toEqual([POMODORO_PRESET, DEEP_WORK])
  })

  it('H11: the timer sent with a moment fails: the saved timer is used, not ended, with the notice', async () => {
    const { a, said } = await take({ timer: failing(sent()), sessions: [], presets: [], firstStartedAt: MOMENT })
    expect(said).toEqual([[`Couldn't restore the timer handed over by another tab: it failed the "fields" check.`]])
    expect(a.log.getSnapshot().restoreFailed).toBe(true)
    expect(a.timer.getSnapshot()).toMatchObject({ state: { taskName: 'Saved task' }, view: { status: 'running', remainingSeconds: 5 * 60 } })
    expect(await savedSessions()).toEqual([])
  })

  it('H11: only the saved timer fails: the one that was sent carries on, and the notice shows too', async () => {
    const { a, said } = await take({ timer: sent(), sessions: [], presets: [], firstStartedAt: MOMENT }, failing(RUNNING()))
    expect(said).toEqual([[`Couldn't restore the last timer: its saved record failed the "fields" check.`]])
    expect(a.log.getSnapshot().restoreFailed).toBe(true)
    expect(viewOf(a)).toMatchObject({ status: 'running', remainingSeconds: 21 * 60 })
    expect(await savedSessions()).toEqual([])
    expect(await savedTimerRecord()).toMatchObject({ version: 5, state: { taskName: MARKER } })
  })

  it('H11: both fail: a fresh timer and the notice, and the saved record is deleted', async () => {
    const { a } = await take({ timer: failing(sent()), sessions: [], presets: [], firstStartedAt: MOMENT }, failing(RUNNING()))
    expect(a.log.getSnapshot().restoreFailed).toBe(true)
    expect(viewOf(a)).toMatchObject({ mode: 'focus', status: 'idle' })
    expect(await savedTimerRecord()).toBeUndefined()
  })

  it('H11: without a moment, a timer that fails gives a fresh one and the notice, as before (D-89)', async () => {
    const { a } = await take({ timer: failing(sent()), sessions: [], presets: [] })
    expect(a.log.getSnapshot().restoreFailed).toBe(true)
    expect(viewOf(a)).toMatchObject({ mode: 'focus', status: 'idle' })
    expect(await savedTimerRecord()).toEqual(toSavedTimer(createTimerState(ONLY_POMODORO), clock.now))
  })

  it('H11: in a tab without a database, a timer that fails with its moment leaves the saved one to the next tab', async () => {
    await preload({ timer: RUNNING() })
    clock.now = AT_9 + 20 * MINUTE
    const session = sessionOn('3f2c9a4e-0000-4000-8000-000000000003', '2026-12-10')
    await scriptedTabInCharge('X', { timer: failing(sent()), sessions: [session], presets: [], firstStartedAt: MOMENT })
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const n = await opened('N', NO_DATABASE)
    await pressUseHere(n)
    expect(n.log.getSnapshot().restoreFailed).toBe(true)
    const a = await opened('A', {}, n)
    await pressUseHere(a, n)
    expect(handedOver().at(-1)).toEqual({ timer: null, sessions: [session], presets: [] })
    expect(viewOf(a)).toMatchObject({ status: 'running', remainingSeconds: 5 * 60 })
    expect(await savedSessions()).toEqual([session])
  })

  it('H12: a version 5 tab hands over a format 3 timer, a preset it added with no order, and a session without the new fields: read as before, and the saved timer is not ended', async () => {
    const reading = presetRecord('f0000000-0000-4000-8000-000000000001', 'Reading', { ...POMODORO, focusMinutes: 45 }, 3)
    const timer = savedBy((tab) => {
      tab.timer.switchPreset(reading.id)
      tab.timer.act('start')
    }, [POMODORO_PRESET, reading])
    const session = sessionOn('3f2c9a4e-0000-4000-8000-000000000004', '2026-12-10')
    const { a, said } = await take({ timer: asVersion3(timer), sessions: [asVersion5Session(session)], presets: [withoutOrder(reading)] })

    expect(said).toEqual([])
    expect(a.log.getSnapshot().restoreFailed).toBe(false)
    expect(a.timer.getSnapshot()).toMatchObject({
      state: { presetId: reading.id, taskName: '', tagId: AZ_104.id },
      view: { status: 'running', plannedMinutes: 45, remainingSeconds: 25 * 60 },
    })
    expect(await savedPresets()).toEqual([POMODORO_PRESET, reading])
    expect(await savedSessions()).toEqual([session])
    expect(await savedTimerRecord()).toMatchObject({ version: 5, state: { taskName: '' } })
  })
})
