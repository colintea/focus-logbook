import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { type IDBPDatabase, openDB } from 'idb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TIMER_LOCK } from '../tabs/tabCoordinator.ts'
import { FakeChannels, FakeLocks, FakeTimeouts } from '../testing/fakeTabs.ts'
import { type Clock, MINUTE, openedTab, openTab, type Tab, type TabOptions, toronto } from '../testing/logHarness.ts'
import { ADDED_AT, asVersion1, DEEP_WORK, DEEP_WORK_LENGTHS, POMODORO_PRESET, presetRecord } from '../testing/presets.ts'
import { POMODORO, POMODORO_ID } from '../timer/defaults.ts'
import { type Preset, type PresetCheck, type PresetDraft, pomodoroPreset } from '../timer/presets.ts'
import { presetStep, runPresetCommand } from '../timer/presetScreen.ts'
import { type SavedTimer, toSavedTimer } from '../timer/savedTimer.ts'
import { createTimerState, startTimer } from '../timer/timer.ts'
import { DB_NAME, DB_VERSION, type LogbookStorage, openLogbook, TIMER_KEY } from './db.ts'
import { type OpenEvents, timerPagePhase } from './sessionLog.ts'

const AT_9 = toronto('2026-12-10', '09:00')

/** What the editor would save for Deep work. */
const DEEP_WORK_DRAFT: PresetDraft = { name: 'Deep work', ...DEEP_WORK_LENGTHS }

/** Something only a broken preset holds, so a test can check it never reaches the console. */
const MARKER = 'marker-3c9d'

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

/** Every preset record exactly as stored, read straight from the database, in the order added. */
async function storedPresets(): Promise<unknown[]> {
  const records = await withDatabase((db) => db.getAll('presets'))
  return records.sort((a: Preset, b: Preset) => a.createdAt.localeCompare(b.createdAt))
}

/** The saved timer record exactly as stored, or undefined. */
function savedTimerRecord(): Promise<unknown> {
  return withDatabase((db) => db.get('timer', TIMER_KEY))
}

/** Replaces the stored presets and timer record, as an earlier visit, another version or someone in the Console would. */
function writeStored({ presets, timer }: { readonly presets?: readonly unknown[]; readonly timer?: unknown }): Promise<void> {
  return withDatabase(async (db) => {
    if (presets !== undefined) {
      await db.clear('presets')
      for (const preset of presets) {
        await db.put('presets', preset)
      }
    }
    if (timer !== undefined) {
      await db.put('timer', timer, TIMER_KEY)
    }
  })
}

/** A focus session on `presets` (the one named selected) started at 09:00, saved then. */
function runningRecord(presets: readonly Preset[], presetId?: string): SavedTimer {
  const context = { now: AT_9, timeZone: 'America/Toronto', newId: () => crypto.randomUUID() }
  return toSavedTimer(startTimer(createTimerState(presets, presetId), context).state, AT_9)
}

/**
 * The page is reloaded at the current time, or at `at`: a new tab reads what
 * the old one saved. The old page runs no more code (a reload runs no cleanup).
 */
async function reload(tab: Tab, at = tab.clock.now): Promise<Tab> {
  await tab.log.settled()
  return openedTab({ at })
}

function watchConsole() {
  return (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) => vi.spyOn(console, method).mockImplementation(() => undefined))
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
  return openTab({ clock, tabs: { locks: locks.forTab(name), openChannel: channels.forTab(name), after: timeouts.after, databaseVersion: DB_VERSION }, ...options })
}

/** Lets every tab's storage work, lock grants and channel messages run until things are quiet. */
async function settle(...tabs: Tab[]): Promise<void> {
  for (let round = 0; round < 5; round++) {
    await new Promise((resolve) => setTimeout(resolve, 0))
    await Promise.all(tabs.map((tab) => tab.log.settled()))
  }
}

/** Opens the real database for one tab and keeps hold of it, so a test can make that tab step aside (D-85). */
function storageHandle() {
  let events: OpenEvents | undefined
  let storage: LogbookStorage | undefined
  return {
    open: async (opened: OpenEvents): Promise<LogbookStorage> => {
      events = opened
      storage = await openLogbook({ ...opened, now: () => clock.now })
      return storage
    },
    stepAside: () => {
      storage?.close()
      events?.onClosed('newer_version')
    },
  }
}

/**
 * A tab in charge running other code (slice 7b, say): it holds the timer
 * lock, answers Use here with `state` in its hand-over message, and lets go.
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

describe('presets in the database (D-91, D-93)', () => {
  it('a fresh device runs Pomodoro 25:00 from the presets store; the first step saves a version 4 timer record naming it', async () => {
    const tab = await openedTab({ at: AT_9 })

    expect(tab.timer.getSnapshot().state).toMatchObject({ presets: [pomodoroPreset(AT_9)], presetId: POMODORO_ID, preset: POMODORO })
    expect(tab.timer.getSnapshot().view).toMatchObject({ mode: 'focus', status: 'idle', remainingSeconds: 25 * 60 })
    expect(await storedPresets()).toEqual([pomodoroPreset(AT_9)])
    expect(await savedTimerRecord()).toBeUndefined()

    tab.timer.act('start')
    await tab.log.settled()
    expect(await savedTimerRecord()).toMatchObject({ version: 4, state: { presetId: POMODORO_ID } })
  })

  it('adding, editing, switching and deleting are each saved with the timer record; a reload keeps the selected preset', async () => {
    const tab = await openedTab({ at: AT_9 })
    expect(tab.timer.addPreset(DEEP_WORK_DRAFT)).toBeNull()
    await tab.log.settled()
    const deepWork = tab.timer.getSnapshot().state.presets[1]
    expect(await storedPresets()).toEqual([pomodoroPreset(AT_9), deepWork])
    expect(await savedTimerRecord()).toMatchObject({ state: { presetId: deepWork.id, preset: DEEP_WORK_LENGTHS } })

    const reloaded = await reload(tab, AT_9 + MINUTE)
    expect(reloaded.timer.getSnapshot().state).toMatchObject({ presetId: deepWork.id, preset: DEEP_WORK_LENGTHS })
    expect(reloaded.timer.getSnapshot().view).toMatchObject({ mode: 'focus', status: 'idle', plannedMinutes: 50 })

    expect(reloaded.timer.editPreset(POMODORO_ID, { name: 'Classic', ...POMODORO, focusMinutes: 30 })).toBeNull()
    expect(reloaded.timer.switchPreset(POMODORO_ID)).toBeNull()
    expect(reloaded.timer.deletePreset(deepWork.id)).toBeNull()
    await reloaded.log.settled()
    expect(await storedPresets()).toEqual([
      { ...pomodoroPreset(AT_9), name: 'Classic', focusMinutes: 30, updatedAt: '2026-12-10T14:01:00.000Z' },
      { ...deepWork, deleted: true, updatedAt: '2026-12-10T14:01:00.000Z' },
    ])
    expect(await savedTimerRecord()).toMatchObject({ state: { presetId: POMODORO_ID, preset: { focusMinutes: 30 } } })

    const again = await reload(reloaded)
    expect(again.timer.getSnapshot().state.presetId).toBe(POMODORO_ID)
    expect(again.timer.getSnapshot().view).toMatchObject({ plannedMinutes: 30 })
  })

  it('a moved preset keeps its new place after a reload; only its own record was written, and the timer carries on as it was (P5, D-151)', async () => {
    // Three presets whose names, IDs and times sort differently from the list.
    const reading = presetRecord('f0000000-0000-4000-8000-000000000001', 'Admin', POMODORO, 2)
    await writeStored({ presets: [reading, DEEP_WORK, POMODORO_PRESET] })
    const tab = await openedTab({ at: AT_9 })
    const names = (from: Tab) => from.timer.getSnapshot().state.presets.map((preset) => preset.name)
    expect(names(tab)).toEqual(['Pomodoro', 'Deep work', 'Admin'])
    const written: unknown[] = []
    const put = IDBObjectStore.prototype.put
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore['put']>) {
      if (this.name === 'presets') {
        written.push(args[0])
      }
      return put.apply(this, args)
    })

    expect(tab.timer.movePreset(reading.id, 1)).toBeNull()
    await tab.log.settled()

    const moved = { ...reading, order: (POMODORO_PRESET.order + DEEP_WORK.order) / 2, updatedAt: '2026-12-10T14:00:00.000Z' }
    expect(written).toEqual([moved])
    expect(names(tab)).toEqual(['Pomodoro', 'Admin', 'Deep work'])
    const reloaded = await reload(tab, AT_9 + MINUTE)
    expect(names(reloaded)).toEqual(['Pomodoro', 'Admin', 'Deep work'])
    expect(reloaded.timer.getSnapshot().state).toMatchObject({ presetId: POMODORO_ID, presets: [POMODORO_PRESET, moved, DEEP_WORK] })

    // Refused while a session is under way, and nothing is written then.
    reloaded.timer.act('start')
    expect(reloaded.timer.movePreset(reading.id, 0)).toBe('Stop or finish the session to change presets.')
    await reloaded.log.settled()
    expect(written).toEqual([moved])
  })

  it('one transaction: if the timer record write fails during a preset change, the preset is not saved either; the next step saves both', async () => {
    const tab = await openedTab({ at: AT_9 })
    tab.timer.act('start')
    tab.clock.now += 25 * MINUTE
    tab.timer.tick()
    tab.timer.act('skip')
    await tab.log.settled()
    const before = await savedTimerRecord()
    const writes = watchTimerWrites()

    writes.failing = true
    expect(tab.timer.addPreset(DEEP_WORK_DRAFT)).toBeNull()
    await tab.log.settled()
    expect(writes.writes).toBe(1)
    expect(await storedPresets()).toEqual([pomodoroPreset(AT_9)])
    expect(await savedTimerRecord()).toEqual(before)
    // The preset is still selected here: the timer goes on.
    const deepWork = tab.timer.getSnapshot().state.presets[1]
    expect(tab.timer.getSnapshot().view).toMatchObject({ mode: 'focus', plannedMinutes: 50, dots: 1 })

    writes.failing = false
    tab.timer.act('start')
    await tab.log.settled()
    expect(writes.writes).toBe(2)
    expect(await storedPresets()).toEqual([pomodoroPreset(AT_9), deepWork])
    expect(await savedTimerRecord()).toEqual(toSavedTimer(tab.timer.getSnapshot().state, tab.clock.now))
    expect(await savedTimerRecord()).toMatchObject({ state: { presetId: deepWork.id } })
  })

  it("if the presets can't be read, Pomodoro is used in memory and the stored presets are never overwritten", async () => {
    await writeStored({ presets: [{ ...POMODORO_PRESET, deleted: true }, DEEP_WORK] })
    const logged = watchConsole()
    const open = async (events: OpenEvents): Promise<LogbookStorage> => ({
      ...(await openLogbook(events)),
      readPresets: async () => {
        throw new DOMException('The presets could not be read.', 'UnknownError')
      },
    })

    const tab = await openedTab({ at: AT_9, open })
    expect(tab.timer.getSnapshot().state).toMatchObject({ presets: [pomodoroPreset(AT_9)], presetId: POMODORO_ID })
    tab.timer.act('start')
    await tab.log.settled()

    expect(await storedPresets()).toEqual([{ ...POMODORO_PRESET, deleted: true }, DEEP_WORK])
    expect(await savedTimerRecord()).toMatchObject({ state: { presetId: POMODORO_ID } })
    expect(logged.flatMap((spy) => spy.mock.calls)).toEqual([["Couldn't read the saved presets."]])
  })
})

describe('a stored preset is checked before use (spec 9, D-91)', () => {
  /** Twelve valid presets after Pomodoro would be 13 in use: the last one added breaks the limit (D-151). */
  const twelveMore = Array.from({ length: 12 }, (_unused, n) =>
    presetRecord(`00000000-0000-4000-8000-0000000000${String(n + 1).padStart(2, '0')}`, n === 11 ? `P12 ${MARKER}` : `P${n + 1}`, POMODORO, n + 1),
  )

  const BROKEN: readonly [PresetCheck, readonly unknown[]][] = [
    ['fields', [POMODORO_PRESET, { ...DEEP_WORK, name: MARKER, focusMinutes: '50' }]],
    ['id', [POMODORO_PRESET, { ...DEEP_WORK, name: MARKER, id: 'deep-work' }]],
    ['name', [POMODORO_PRESET, { ...DEEP_WORK, name: ` ${MARKER}` }]],
    ['lengths', [POMODORO_PRESET, { ...DEEP_WORK, name: MARKER, focusMinutes: 200 }]],
    ['timestamps', [POMODORO_PRESET, { ...DEEP_WORK, name: MARKER, createdAt: '2026-12-01 12:01' }]],
    ['limit', [POMODORO_PRESET, ...twelveMore]],
    ['name_taken', [POMODORO_PRESET, { ...DEEP_WORK, name: 'POMODORO' }]],
  ]

  it.each(BROKEN)('"%s": the record is left out and stays stored; the console names the check, never the record', async (check, records) => {
    await writeStored({ presets: records })
    const logged = watchConsole()

    const tab = await openedTab({ at: AT_9 })

    const inUse = tab.timer.getSnapshot().state.presets
    expect(inUse).toContainEqual(POMODORO_PRESET)
    expect(inUse).toHaveLength(check === 'limit' ? 12 : 1)
    expect(tab.timer.getSnapshot().state.presetId).toBe(POMODORO_ID)
    const calls = logged.flatMap((spy) => spy.mock.calls)
    expect(calls).toEqual([[`A saved preset was left out: it failed the "${check}" check.`]])
    expect(JSON.stringify(calls)).not.toContain(MARKER)
    expect(JSON.stringify(calls)).not.toContain('POMODORO')
    // Left as it was: nothing is deleted or rewritten.
    expect(await storedPresets()).toHaveLength(records.length)
  })

  it('if no preset in use passes, Pomodoro is used and saved again at once', async () => {
    await writeStored({
      presets: [
        { ...POMODORO_PRESET, name: '' },
        { ...DEEP_WORK, name: MARKER, longBreakAfter: 1 },
      ],
    })
    const logged = watchConsole()

    const tab = await openedTab({ at: AT_9 })

    expect(tab.timer.getSnapshot().state).toMatchObject({ presets: [pomodoroPreset(AT_9)], presetId: POMODORO_ID })
    expect(tab.timer.getSnapshot().view).toMatchObject({ plannedMinutes: 25 })
    // Saved in place of the broken Pomodoro, with the timer record; the other broken record stays.
    expect(await storedPresets()).toEqual([pomodoroPreset(AT_9), { ...DEEP_WORK, name: MARKER, longBreakAfter: 1 }].sort((a, b) => a.createdAt.localeCompare(b.createdAt)))
    expect(await savedTimerRecord()).toMatchObject({ version: 4, state: { presetId: POMODORO_ID } })
    const calls = logged.flatMap((spy) => spy.mock.calls)
    // In the order they are stored: by ID.
    expect(calls).toEqual([
      ['A saved preset was left out: it failed the "lengths" check.'],
      ['A saved preset was left out: it failed the "name" check.'],
    ])
    expect(JSON.stringify(calls)).not.toContain(MARKER)
  })

  it('a deleted Pomodoro stays deleted while another preset is in use', async () => {
    await writeStored({ presets: [{ ...POMODORO_PRESET, deleted: true }, DEEP_WORK] })

    const tab = await openedTab({ at: AT_9 })
    expect(tab.timer.getSnapshot().state).toMatchObject({ presetId: DEEP_WORK.id, preset: DEEP_WORK_LENGTHS })
    expect(await storedPresets()).toEqual([{ ...POMODORO_PRESET, deleted: true }, DEEP_WORK])
    expect(await savedTimerRecord()).toBeUndefined()
  })
})

describe('the saved timer and its preset (D-93)', () => {
  it('a version 2 database (slice 7b) with a running version 1 record: opens as the current version, restores it as Pomodoro with the time carried on; the next step saves version 4', async () => {
    // As 7b left it: version 2, mid-session, its timer record in 7b's format.
    ;(await openLogbook({ version: 2 })).close()
    const v1 = asVersion1(runningRecord([POMODORO_PRESET]))
    const v2 = await openDB(DB_NAME, 2)
    await v2.put('timer', v1, TIMER_KEY)
    v2.close()

    const tab = await openedTab({ at: AT_9 + 10 * MINUTE })

    expect(tab.timer.getSnapshot().state).toMatchObject({ presetId: POMODORO_ID, preset: POMODORO })
    expect(tab.timer.getSnapshot().view).toMatchObject({ mode: 'focus', status: 'running', remainingSeconds: 15 * 60 })
    expect(await storedPresets()).toEqual([pomodoroPreset(AT_9 + 10 * MINUTE)])
    // Nothing has changed yet, so nothing is written.
    expect(await savedTimerRecord()).toEqual(v1)

    tab.clock.now += MINUTE
    tab.timer.act('pause')
    await tab.log.settled()
    expect(await savedTimerRecord()).toEqual(toSavedTimer(tab.timer.getSnapshot().state, tab.clock.now))
    expect(await savedTimerRecord()).toMatchObject({ version: 4, state: { presetId: POMODORO_ID } })
  })

  it('a record naming a deleted preset: the running session carries on; once it ends, the first remaining preset is selected and saved', async () => {
    await writeStored({
      presets: [POMODORO_PRESET, { ...DEEP_WORK, deleted: true, updatedAt: '2026-12-10T13:00:00.000Z' }],
      timer: runningRecord([POMODORO_PRESET, DEEP_WORK], DEEP_WORK.id),
    })

    const tab = await openedTab({ at: AT_9 + 10 * MINUTE })
    expect(tab.timer.getSnapshot().state).toMatchObject({ presetId: DEEP_WORK.id, preset: DEEP_WORK_LENGTHS })
    expect(tab.timer.getSnapshot().view).toMatchObject({ status: 'running', plannedMinutes: 50, remainingSeconds: 40 * 60 })

    tab.clock.now = AT_9 + 50 * MINUTE
    tab.timer.tick()
    await tab.log.settled()
    expect(tab.timer.getSnapshot().records).toMatchObject([{ plannedMinutes: 50, focusedSeconds: 50 * 60 }])
    expect(tab.timer.getSnapshot().state).toMatchObject({ presetId: POMODORO_ID, preset: POMODORO })
    expect(tab.timer.getSnapshot().view).toMatchObject({ mode: 'short_break', status: 'idle', plannedMinutes: 5, dots: 1 })
    expect(await savedTimerRecord()).toMatchObject({ state: { presetId: POMODORO_ID } })
  })

  it('a record naming a preset that fails its checks: the same, and the console names the check', async () => {
    await writeStored({
      presets: [POMODORO_PRESET, { ...DEEP_WORK, name: MARKER, focusMinutes: 500 }],
      timer: runningRecord([POMODORO_PRESET, DEEP_WORK], DEEP_WORK.id),
    })
    const logged = watchConsole()

    const tab = await openedTab({ at: AT_9 + 10 * MINUTE })
    expect(tab.timer.getSnapshot().view).toMatchObject({ status: 'running', plannedMinutes: 50 })
    expect(logged.flatMap((spy) => spy.mock.calls)).toEqual([['A saved preset was left out: it failed the "lengths" check.']])

    tab.clock.now = AT_9 + 50 * MINUTE
    tab.timer.tick()
    expect(tab.timer.getSnapshot().state.presetId).toBe(POMODORO_ID)
  })

  it('a record naming a missing preset, with nothing running: the first preset in use is selected at once, and saved', async () => {
    await writeStored({ timer: toSavedTimer(createTimerState([POMODORO_PRESET, DEEP_WORK], DEEP_WORK.id), AT_9) })

    const tab = await openedTab({ at: AT_9 + MINUTE })
    expect(tab.timer.getSnapshot().state).toMatchObject({ presetId: POMODORO_ID, preset: POMODORO })
    expect(tab.timer.getSnapshot().view).toMatchObject({ mode: 'focus', status: 'idle', plannedMinutes: 25 })
    expect(await savedTimerRecord()).toMatchObject({ state: { presetId: POMODORO_ID } })
  })
})

describe('presets and tabs (D-88, D-89, D-93)', () => {
  it('a tab that takes the timer over reads the presets again before showing it', async () => {
    const a = tabNamed('A')
    await settle(a)
    const b = tabNamed('B')
    await settle(a, b)

    b.log.askForTimer()
    await settle(a, b)
    expect(b.log.getSnapshot().tab).toBe('in_charge')
    expect(b.timer.addPreset(DEEP_WORK_DRAFT)).toBeNull()
    await settle(a, b)
    const deepWork = b.timer.getSnapshot().state.presets[1]

    a.log.askForTimer()
    await settle(a, b)
    expect(a.log.getSnapshot().tab).toBe('in_charge')
    expect(a.timer.getSnapshot().state).toMatchObject({ presets: [pomodoroPreset(AT_9), deepWork], presetId: deepWork.id })
    expect(a.timer.getSnapshot().view).toMatchObject({ plannedMinutes: 50 })
  })

  it("a tab that can't save hands over the presets it changed with the timer; the other tab uses and saves them", async () => {
    const handle = storageHandle()
    const c = tabNamed('C', { open: handle.open })
    await settle(c)
    const a = tabNamed('A')
    await settle(a, c)

    handle.stepAside()
    expect(c.timer.addPreset(DEEP_WORK_DRAFT)).toBeNull()
    expect(c.timer.deletePreset(POMODORO_ID)).toBeNull()
    await settle(a, c)
    expect(await storedPresets()).toEqual([pomodoroPreset(AT_9)])
    const changed = c.timer.getSnapshot().state.presets
    const logged = watchConsole()

    a.log.askForTimer()
    await settle(a, c)

    expect(a.log.getSnapshot()).toMatchObject({ tab: 'in_charge', restoreFailed: false })
    expect(a.timer.getSnapshot().state).toMatchObject({ presets: changed, presetId: changed[1].id, preset: DEEP_WORK_LENGTHS })
    expect(await storedPresets()).toEqual(changed)
    expect(await savedTimerRecord()).toMatchObject({ version: 4, state: { presetId: changed[1].id } })
    expect(logged.flatMap((spy) => spy.mock.calls)).toEqual([])
  })

  it('a preset edited in an idle tab that has stepped aside reaches the other tab with Use here, which saves it; the old tab then asks for a reload (D-89, D-95)', async () => {
    const handle = storageHandle()
    const c = tabNamed('C', { open: handle.open })
    await settle(c)
    const a = tabNamed('A')
    await settle(a, c)

    handle.stepAside()
    await settle(a, c)
    expect(c.log.getSnapshot()).toMatchObject({ status: 'stepped_aside', tab: 'in_charge' })
    const longer = { name: 'Pomodoro', focusMinutes: 30, shortBreakMinutes: 5, longBreakMinutes: 15, longBreakAfter: 4 }
    expect(c.timer.editPreset(POMODORO_ID, longer)).toBeNull()
    await settle(a, c)
    expect(await storedPresets()).toEqual([pomodoroPreset(AT_9)])
    const edited = c.timer.getSnapshot().state.presets

    a.log.askForTimer()
    await settle(a, c)

    expect(a.timer.getSnapshot().state).toMatchObject({ presets: edited, presetId: POMODORO_ID })
    expect(a.timer.getSnapshot().view).toMatchObject({ plannedMinutes: 30 })
    expect(await storedPresets()).toEqual(edited)
    expect(c.log.getSnapshot().tab).toBe('out_of_date')
  })

  it('Use here with the preset editor open in the tab in charge: it closes without saving, and nothing typed in it reaches the other tab or storage (D-98)', async () => {
    const a = tabNamed('A')
    await settle(a)
    const b = tabNamed('B')
    await settle(a, b)
    // In A, the editor is open on Pomodoro with 50 typed, not saved yet.
    let editor = presetStep(null, { type: 'open_edit' }, a.timer.getSnapshot().state).editor
    editor = presetStep(editor, { type: 'field', field: 'focusMinutes', text: '50' }, a.timer.getSnapshot().state).editor
    expect(editor).toMatchObject({ editing: POMODORO_ID, form: { focusMinutes: '50' } })

    b.log.askForTimer()
    await settle(a, b)

    // A shows the notice instead of the timer, so the editor is gone with it; a save it would still send is refused.
    expect(timerPagePhase(a.log.getSnapshot(), a.timer.getSnapshot().loaded)).toBe('elsewhere')
    const save = presetStep(editor, { type: 'save' }, a.timer.getSnapshot().state)
    expect(runPresetCommand(a.timer, save.command)).not.toBeNull()
    await settle(a, b)

    expect(b.log.getSnapshot().tab).toBe('in_charge')
    expect(b.timer.getSnapshot().state.presets).toEqual([pomodoroPreset(AT_9)])
    expect(b.timer.getSnapshot().view).toMatchObject({ plannedMinutes: 25 })
    expect(await storedPresets()).toEqual([pomodoroPreset(AT_9)])
  })

  it('a version 1 timer handed over by a 7b tab (no presets in its message) restores as Pomodoro with the time carried on, and is saved as version 4', async () => {
    const v1 = asVersion1(runningRecord([POMODORO_PRESET]))
    await scriptedTabInCharge('X', { timer: v1, sessions: [] })
    const a = tabNamed('A')
    await settle(a)
    expect(a.log.getSnapshot().tab).toBe('waiting')

    clock.now = AT_9 + 10 * MINUTE
    a.log.askForTimer()
    await settle(a)

    expect(a.log.getSnapshot()).toMatchObject({ tab: 'in_charge', restoreFailed: false })
    expect(a.timer.getSnapshot().state).toMatchObject({ presetId: POMODORO_ID, preset: POMODORO })
    expect(a.timer.getSnapshot().view).toMatchObject({ mode: 'focus', status: 'running', remainingSeconds: 15 * 60 })
    expect(await savedTimerRecord()).toEqual(toSavedTimer(a.timer.getSnapshot().state, clock.now))
    expect(await savedTimerRecord()).toMatchObject({ version: 4, state: { presetId: POMODORO_ID } })
  })

  it('a handed-over preset that fails a check is left out; the console names the check, never the preset', async () => {
    const broken = { ...DEEP_WORK, name: MARKER, longBreakAfter: 12 }
    await scriptedTabInCharge('X', { timer: toSavedTimer(createTimerState([POMODORO_PRESET, DEEP_WORK], DEEP_WORK.id), AT_9), sessions: [], presets: [broken] })
    const a = tabNamed('A')
    await settle(a)
    const logged = watchConsole()

    a.log.askForTimer()
    await settle(a)

    expect(a.timer.getSnapshot().state).toMatchObject({ presets: [pomodoroPreset(AT_9)], presetId: POMODORO_ID })
    expect(await storedPresets()).toEqual([pomodoroPreset(AT_9)])
    const calls = logged.flatMap((spy) => spy.mock.calls)
    expect(calls).toEqual([['A preset handed over by another tab was left out: it failed the "lengths" check.']])
    expect(JSON.stringify(calls)).not.toContain(MARKER)
  })
})
