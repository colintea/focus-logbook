import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { type IDBPDatabase, openDB } from 'idb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FakeChannels, FakeLocks, FakeTimeouts } from '../testing/fakeTabs.ts'
import { type Clock, completeFocus, focusThenStop, HOUR, iso, MINUTE, openTab, SECOND, sessionOn, type Tab, type TabOptions, timerOn, toronto } from '../testing/logHarness.ts'
import { ADDED_AT, DEEP_WORK, DEEP_WORK_LENGTHS, ONLY_POMODORO, POMODORO_PRESET } from '../testing/presets.ts'
import { AZ_104, WRITING } from '../testing/tags.ts'
import { type TroubledStorage, troubledStorage } from '../testing/troubledStorage.ts'
import { POMODORO_ID } from '../timer/defaults.ts'
import type { Preset } from '../timer/presets.ts'
import { type SavedTimer, toSavedTimer } from '../timer/savedTimer.ts'
import type { SessionRecord } from '../timer/session.ts'
import { NOTHING_SLOW, troubleLine } from '../shell/troubleLine.ts'
import type { HandedOver } from '../tabs/tabCoordinator.ts'
import { DB_NAME, DB_VERSION, openLogbook, TIMER_KEY } from './db.ts'
import { savingTrouble, STORAGE_WORDS, timerPagePhase, TRY_SHOWN_MS } from './sessionLog.ts'

// Spec 6.10 and 14, "Try again", "The saved timer can't be read" and "The tab
// running the timer goes out of date" (D-170, D-172, D-176). The numbers (W4
// to W8, A1 to A10, U1 to U4, O1 and O2) are slice R4's checks. Which line
// each state shows is in src/shell/troubleLine.test.ts.

const AT_9 = toronto('2026-12-10', '09:00')
const POMODORO_50: Preset = { ...POMODORO_PRESET, focusMinutes: 50, updatedAt: '2026-12-02T12:00:00.000Z' }

let clock: Clock
let locks: FakeLocks
let channels: FakeChannels

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory()
  clock = { now: AT_9 }
  locks = new FakeLocks()
  channels = new FakeChannels()
  // The warnings are checked where they matter (L1, U4); a test that fails still prints what it expected.
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})

afterEach(() => {
  vi.restoreAllMocks()
})

/** Runs `action` on the database, opened directly around the code under test; creates it first if needed. */
async function withDatabase<T>(action: (db: IDBPDatabase) => Promise<T>): Promise<T> {
  ;(await openLogbook({ now: () => ADDED_AT })).close()
  const db = await openDB(DB_NAME)
  try {
    return await action(db)
  } finally {
    db.close()
  }
}

const savedSessions = (): Promise<SessionRecord[]> =>
  withDatabase(async (db) => ((await db.getAll('sessions')) as SessionRecord[]).toSorted((a, b) => a.startedAt.localeCompare(b.startedAt)))
const savedTimer = (): Promise<SavedTimer | undefined> => withDatabase(async (db) => (await db.get('timer', TIMER_KEY)) as SavedTimer | undefined)
const savedPresets = (): Promise<Preset[]> =>
  withDatabase(async (db) => ((await db.getAll('presets')) as Preset[]).toSorted((a, b) => a.order - b.order))

/** What an earlier visit left in the database: the tags AZ-104 and Writing, and these. */
function preload({ timer, presets = [], sessions = [] }: { readonly timer?: unknown; readonly presets?: readonly Preset[]; readonly sessions?: readonly SessionRecord[] } = {}): Promise<void> {
  return withDatabase(async (db) => {
    if (timer !== undefined) {
      await db.put('timer', timer, TIMER_KEY)
    }
    for (const tag of [AZ_104, WRITING]) {
      await db.put('tags', tag)
    }
    for (const preset of presets) {
      await db.put('presets', preset)
    }
    for (const session of sessions) {
      await db.put('sessions', session)
    }
  })
}

/** A timer as a tab saved it, started at 9:00 with AZ-104 and the name "Saved task", after `act`. */
function savedBy(act: (tab: { readonly timer: Tab['timer']; readonly clock: Clock }) => void = () => undefined, presets: readonly Preset[] = ONLY_POMODORO): SavedTimer {
  const own: Clock = { now: AT_9 }
  const timer = timerOn(own)
  timer.load(null, presets)
  timer.setTagsInUse([AZ_104, WRITING])
  timer.setTag(AZ_104.id)
  timer.setTaskName('Saved task')
  // Typed and finished: one that isn't would be looked up as the timer loads, and saved (D-178).
  timer.finishName({ sessions: [], tags: [] })
  timer.act('start')
  act({ timer, clock: own })
  return toSavedTimer(timer.getSnapshot().state, own.now)
}

/** Lets every tab's storage work, lock grants and channel messages run until things are quiet. */
async function settle(...tabs: Tab[]): Promise<void> {
  for (let round = 0; round < 5; round++) {
    await new Promise((resolve) => setTimeout(resolve, 0))
    await Promise.all(tabs.map((tab) => tab.log.settled()))
  }
}

/** A tab on its own, without other tabs. */
async function alone(storage: TroubledStorage, options: TabOptions = {}): Promise<Tab> {
  const tab = openTab({ clock, open: storage.open, ...options })
  await tab.log.settled()
  return tab
}

/** A tab among others: with locks and a channel. */
async function among(name: string, storage: TroubledStorage, ...others: Tab[]): Promise<Tab> {
  const tab = openTab({
    clock,
    open: storage.open,
    tabs: { locks: locks.forTab(name), openChannel: channels.forTab(name), after: new FakeTimeouts().after, databaseVersion: DB_VERSION },
  })
  await settle(tab, ...others)
  return tab
}

async function tryAgain(tab: Tab, ...others: Tab[]): Promise<void> {
  await tab.log.tryAgain()
  await settle(tab, ...others)
}

const stateOf = (tab: Tab) => tab.timer.getSnapshot().state
const viewOf = (tab: Tab) => tab.timer.getSnapshot().view
const troubleOf = (tab: Tab) => savingTrouble(tab.log.getSnapshot())
/** The words of the line on Today, or null for none. */
const lineOf = (tab: Tab): string | null => {
  const log = tab.log.getSnapshot()
  return troubleLine(log, 'today', timerPagePhase(log, tab.timer.getSnapshot().loaded), NOTHING_SLOW)?.text ?? null
}
/** What each hand-over message so far carried, in order. */
const handedOver = (): (HandedOver | null)[] =>
  channels.posted
    .map(({ message }) => message as { readonly type?: unknown; readonly state: HandedOver | null })
    .filter(({ type }) => type === 'handover')
    .map(({ state }) => state)

describe('what the tab with the timer says about saving (W4, W5, W7, W8)', () => {
  it.each<[string, (tab: Tab) => void]>([
    ['a start', () => undefined],
    ['a pause', (tab) => tab.timer.act('pause')],
  ])('W5: %s that couldn’t be saved counts, with no session waiting', async (_what, then) => {
    const storage = troubledStorage(clock)
    const tab = await alone(storage)
    expect(troubleOf(tab)).toBeNull()
    storage.trouble.savesFail = true
    tab.timer.act('start')
    then(tab)
    await tab.log.settled()
    expect(tab.log.getSnapshot()).toMatchObject({ status: 'ready', saveFailed: true, unsaved: null })
    expect(troubleOf(tab)).toBe('timer')
  })

  it('W4: it stays while the next step tries again, and goes once that has worked', async () => {
    const storage = troubledStorage(clock)
    const tab = await alone(storage)
    storage.trouble.savesFail = true
    tab.timer.act('start')
    await tab.log.settled()

    const said: unknown[] = []
    tab.log.subscribe(() => said.push(troubleOf(tab)))
    const release = storage.hold('save')
    tab.timer.act('pause')
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(storage.tries.saves).toBe(2)
    expect(troubleOf(tab)).toBe('timer')
    release() // That one fails too.
    await tab.log.settled()
    expect(troubleOf(tab)).toBe('timer')
    expect(said).not.toContain(null)

    storage.trouble.savesFail = false
    tab.timer.act('resume')
    expect(troubleOf(tab)).toBe('timer')
    await tab.log.settled()
    expect(troubleOf(tab)).toBeNull()
  })

  it('W4: a session that waits is said until it is saved, and one being saved for the first time isn’t', async () => {
    const storage = troubledStorage(clock)
    const tab = await alone(storage)
    completeFocus(tab)
    expect(troubleOf(tab)).toBeNull()
    await tab.log.settled()

    storage.trouble.savesFail = true
    completeFocus(tab)
    await tab.log.settled()
    expect(troubleOf(tab)).toBe('session')
    // It isn't in the list or in any number until it is saved.
    expect(tab.log.getSnapshot().sessions).toHaveLength(1)
    expect(tab.log.getSnapshot().todaySeconds).toBe(25 * 60)

    storage.trouble.savesFail = false
    tab.timer.act('skip')
    expect(troubleOf(tab)).toBe('session')
    await tab.log.settled()
    expect(troubleOf(tab)).toBeNull()
    expect(tab.log.getSnapshot()).toMatchObject({ todaySeconds: 50 * 60, unsaved: null })
  })

  /** Focused for `minutes`, then left on pause for an hour. */
  function leaveOnPause({ timer }: Tab, minutes: number): void {
    timer.act('start')
    clock.now += minutes * MINUTE
    timer.act('pause')
    clock.now += HOUR
    timer.tick()
  }

  it.each([
    [18, { focusedSeconds: 18 * 60, saved: true }],
    [5, { focusedSeconds: 5 * 60, saved: false }],
  ])('W7: a session of %i minutes that ended after an hour on pause, live', async (minutes, pauseEnd) => {
    const tab = await alone(troubledStorage(clock))
    leaveOnPause(tab, minutes)
    await tab.log.settled()
    expect(tab.log.getSnapshot().pauseEnd).toEqual(pauseEnd)
    // W8: a letter in the task name leaves it, the next Start doesn't.
    tab.timer.setTaskName('N')
    await tab.log.settled()
    expect(tab.log.getSnapshot().pauseEnd).toEqual(pauseEnd)
    tab.timer.act('start')
    expect(tab.log.getSnapshot().pauseEnd).toBeNull()
  })

  it.each([
    [18, { focusedSeconds: 18 * 60, saved: true }],
    [5, { focusedSeconds: 5 * 60, saved: false }],
  ])('W7, W8: the same, found on opening the app with %i minutes, and not again after a reload', async (minutes, pauseEnd) => {
    const first = await alone(troubledStorage(clock))
    first.timer.act('start')
    clock.now += minutes * MINUTE
    first.timer.act('pause')
    await first.log.settled()
    clock.now += 2 * HOUR
    const tab = await alone(troubledStorage(clock))
    expect(tab.log.getSnapshot().pauseEnd).toEqual(pauseEnd)
    const reloaded = await alone(troubledStorage(clock))
    expect(reloaded.log.getSnapshot().pauseEnd).toBeNull()
  })

  it('W7, W8: found on taking the timer, and gone in a tab that hands it over', async () => {
    const a = await among('A', troubledStorage(clock))
    a.timer.act('start')
    clock.now += 18 * MINUTE
    a.timer.act('pause')
    await settle(a)
    const b = await among('B', troubledStorage(clock), a)
    // A crashed; B finds the end when it gets the timer.
    clock.now += 2 * HOUR
    locks.closeTab('A')
    channels.closeTab('A')
    await settle(b)
    expect(b.log.getSnapshot().pauseEnd).toEqual({ focusedSeconds: 18 * 60, saved: true })

    const c = await among('C', troubledStorage(clock), b)
    c.log.askForTimer()
    await settle(b, c)
    expect(b.log.getSnapshot().pauseEnd).toBeNull()
    expect(c.log.getSnapshot().pauseEnd).toBeNull()
  })

  it('W7: it says "saved" only once the session is', async () => {
    const storage = troubledStorage(clock)
    const tab = await alone(storage)
    storage.trouble.savesFail = true
    leaveOnPause(tab, 18)
    await tab.log.settled()
    expect(tab.log.getSnapshot()).toMatchObject({ pauseEnd: null, unsaved: 'retrying' })
    storage.trouble.savesFail = false
    await tryAgain(tab)
    expect(tab.log.getSnapshot()).toMatchObject({ pauseEnd: { focusedSeconds: 18 * 60, saved: true }, unsaved: null })
  })

  it.each<[string, (tab: Tab) => void]>([
    ['a session stopped by you', (tab) => focusThenStop(tab, 18 * 60)],
    ['one stopped before 15 minutes', (tab) => focusThenStop(tab, 5 * 60)],
    ['one that reached zero', (tab) => completeFocus(tab)],
    [
      'a break that ended after an hour on pause',
      (tab) => {
        completeFocus(tab)
        tab.timer.act('start')
        clock.now += MINUTE
        tab.timer.act('pause')
        clock.now += HOUR
        tab.timer.tick()
        expect(viewOf(tab)).toMatchObject({ mode: 'focus', status: 'idle' })
      },
    ],
  ])('W7: %s never says it', async (_what, act) => {
    const tab = await alone(troubledStorage(clock))
    act(tab)
    await tab.log.settled()
    expect(tab.log.getSnapshot().pauseEnd).toBeNull()
  })

  it('W8: that the timer couldn’t be restored goes at the next Start, not at a letter, and not into another tab', async () => {
    await preload({ timer: savedBy() })
    for (const way of ['start', 'hand_over'] as const) {
      const storage = troubledStorage(clock)
      storage.trouble.timerReadsFail = true
      const tab = await among(`A ${way}`, storage)
      expect(tab.log.getSnapshot().restoreFailed).toBe(true)
      tab.timer.setTaskName('New')
      await settle(tab)
      expect(tab.log.getSnapshot().restoreFailed).toBe(true)
      if (way === 'start') {
        tab.timer.act('start')
      } else {
        const other = await among(`B ${way}`, troubledStorage(clock), tab)
        other.log.askForTimer()
        await settle(tab, other)
        expect(other.log.getSnapshot()).toMatchObject({ tab: 'in_charge', restoreFailed: false })
      }
      expect(tab.log.getSnapshot().restoreFailed).toBe(false)
      locks = new FakeLocks()
      channels = new FakeChannels()
    }
  })
})

describe('Try again (A1 to A3, A5 to A8)', () => {
  it('A1: with no database, it opens it, saves everything that waited in one transaction, and reads the rest', async () => {
    await preload()
    const storage = troubledStorage(clock)
    storage.trouble.open = 'fails'
    const tab = await alone(storage)
    tab.timer.setTaskName('Written here')
    completeFocus(tab)
    completeFocus(tab)
    expect(tab.timer.getSnapshot().state.timer.mode).toBe('short_break')
    tab.timer.act('skip')
    tab.timer.addPreset({ name: 'Reading', ...DEEP_WORK_LENGTHS })
    tab.timer.act('start')
    const { state, records } = tab.timer.getSnapshot()
    expect(troubleOf(tab)).toBe('session')

    storage.trouble.open = 'works'
    await tryAgain(tab)

    expect(storage.tries.opens).toBe(2)
    expect(storage.saved.map((step) => [step.sessions.length, step.presets.map((preset) => preset.name)])).toEqual([[2, ['Reading']]])
    expect(await savedSessions()).toEqual(records)
    expect((await savedPresets()).map((preset) => preset.name)).toEqual(['Pomodoro', 'Reading'])
    expect(await savedTimer()).toEqual(toSavedTimer(state, clock.now))
    expect(tab.log.getSnapshot()).toMatchObject({
      status: 'ready',
      trying: null,
      unsaved: null,
      saveFailed: false,
      sessionsPending: false,
      todaySeconds: 50 * 60,
      sessions: { length: 2 },
      tags: [AZ_104, WRITING],
      settings: tab.log.getSnapshot().lastReadSettings,
      notificationsAsked: false,
    })
    expect(tab.log.getSnapshot().settings).not.toBeNull()
  })

  it('A1: with the database open, it saves what failed and reads the rest', async () => {
    const storage = troubledStorage(clock)
    const tab = await alone(storage)
    storage.trouble.savesFail = true
    completeFocus(tab)
    await tab.log.settled()
    storage.trouble.savesFail = false
    await tryAgain(tab)
    expect(storage.tries.opens).toBe(1)
    expect(storage.saved).toHaveLength(1)
    expect(await savedSessions()).toEqual(tab.timer.getSnapshot().records)
    expect(tab.log.getSnapshot()).toMatchObject({ unsaved: null, saveFailed: false, todaySeconds: 25 * 60 })
  })

  it('A1: when only the sessions couldn’t be read, it reads them again, and saves nothing', async () => {
    await preload({ sessions: [sessionOn('3f2c9a4e-0000-4000-8000-000000000001', '2026-12-10')] })
    const storage = troubledStorage(clock)
    storage.trouble.readsFail = true
    const tab = await alone(storage)
    expect(tab.log.getSnapshot()).toMatchObject({ status: 'ready', sessions: null, sessionsPending: false, tags: null, settings: null })
    storage.trouble.readsFail = false
    await tryAgain(tab)
    expect(tab.log.getSnapshot()).toMatchObject({ sessions: { length: 1 }, tags: [AZ_104, WRITING] })
    expect(tab.log.getSnapshot().settings).not.toBeNull()
    expect(storage.tries.saves).toBe(0)
  })

  it('A1: in a tab without the timer it only opens and reads', async () => {
    const other = await among('A', troubledStorage(clock))
    completeFocus(other)
    await settle(other)
    const storage = troubledStorage(clock)
    storage.trouble.open = 'fails'
    const tab = await among('B', storage, other)
    expect(tab.log.getSnapshot()).toMatchObject({ status: 'unavailable', tab: 'waiting', sessions: null })

    storage.trouble.open = 'works'
    const trying = tab.log.tryAgain()
    expect(tab.log.getSnapshot().trying).toBe('loading')
    await trying
    await settle(tab, other)

    expect(tab.log.getSnapshot()).toMatchObject({ status: 'ready', tab: 'waiting', todaySeconds: 25 * 60 })
    expect(tab.log.getSnapshot().tags).not.toBeNull()
    expect(storage.tries).toMatchObject({ saves: 0, timerReads: 0 })
    expect(tab.timer.getSnapshot().loaded).toBe(false)
  })

  it('A2: it opens the database again after the browser closed it', async () => {
    const storage = troubledStorage(clock)
    const tab = await alone(storage)
    tab.timer.act('start')
    await tab.log.settled()
    storage.close('closed_by_browser')
    expect(troubleOf(tab)).toBe('timer')
    clock.now += 25 * MINUTE
    tab.timer.tick()
    expect(troubleOf(tab)).toBe('session')
    await tryAgain(tab)
    expect(storage.tries.opens).toBe(2)
    expect(tab.log.getSnapshot()).toMatchObject({ status: 'ready', unsaved: null, saveFailed: false, todaySeconds: 25 * 60 })
    expect(await savedSessions()).toEqual(tab.timer.getSnapshot().records)
    // Later steps save as usual.
    tab.timer.act('start')
    await tab.log.settled()
    expect(await savedTimer()).toEqual(toSavedTimer(stateOf(tab), clock.now))
  })

  it.each<[string, (storage: TroubledStorage) => void, (storage: TroubledStorage) => void]>([
    ['there was no database', (storage) => (storage.trouble.open = 'fails'), () => undefined],
    ['the browser closed it', () => undefined, (storage) => storage.close('closed_by_browser')],
    ['saving failed', () => undefined, (storage) => (storage.trouble.savesFail = true)],
  ])('A3: when %s, the card stays as it is: a length set for just this once, the name, and Undo', async (_why, before, then) => {
    await preload({ presets: [POMODORO_50, DEEP_WORK] })
    const storage = troubledStorage(clock)
    before(storage)
    const tab = await alone(storage)
    then(storage)
    tab.timer.setTaskName('Typed here')
    tab.timer.act('start')
    clock.now += 10 * MINUTE
    tab.timer.stopWithUndo()
    tab.timer.editLength(40)
    await tab.log.settled()
    const card = viewOf(tab)
    expect(card).toMatchObject({ status: 'idle', plannedMinutes: 40 })

    Object.assign(storage.trouble, { open: 'works', savesFail: false })
    await tryAgain(tab)

    expect(troubleOf(tab)).toBeNull()
    expect(viewOf(tab)).toEqual(card)
    expect(stateOf(tab).taskName).toBe('Typed here')
    expect(await savedTimer()).toEqual(toSavedTimer(stateOf(tab), clock.now))
    // Undo still brings the session back, on the presets as they are stored.
    expect(tab.timer.undoStop()).toBe(true)
    expect(viewOf(tab)).toMatchObject({ status: 'paused', elapsedSeconds: 600 })
    expect(stateOf(tab).presets.map((preset) => [preset.name, preset.focusMinutes])).toEqual([
      ['Pomodoro', 50],
      ['Deep work', 50],
    ])
  })

  it('A3: with only the sessions unreadable, the card stays too', async () => {
    const storage = troubledStorage(clock)
    const tab = await alone(storage)
    tab.timer.act('start')
    clock.now += 2 * MINUTE
    tab.timer.stopWithUndo()
    tab.timer.editLength(40)
    storage.trouble.readsFail = true
    channels.forTab('X')
    await tryAgain(tab)
    expect(tab.log.getSnapshot().sessions).toBeNull()
    storage.trouble.readsFail = false
    await tryAgain(tab)
    expect(viewOf(tab)).toMatchObject({ status: 'idle', plannedMinutes: 40 })
    expect(tab.timer.undoStop()).toBe(true)
  })

  it('A5: a pause and a letter while the database opens are saved too', async () => {
    const storage = troubledStorage(clock)
    storage.trouble.open = 'fails'
    const tab = await alone(storage)
    tab.timer.act('start')
    storage.trouble.open = 'works'
    const release = storage.hold('open')
    const trying = tab.log.tryAgain()
    clock.now += 5 * MINUTE
    tab.timer.act('pause')
    tab.timer.setTaskName('L')
    release()
    await trying
    await settle(tab)
    expect(await savedTimer()).toMatchObject({ state: { taskName: 'L', timer: { countdown: { status: 'paused', pausedAt: iso(AT_9 + 5 * MINUTE) } } } })
    expect(storage.saved).toHaveLength(1)
  })

  it('A5: the same after the browser closed it, with a session that was running', async () => {
    const storage = troubledStorage(clock)
    const tab = await alone(storage)
    tab.timer.act('start')
    await tab.log.settled()
    storage.close('closed_by_browser')
    const release = storage.hold('open')
    const trying = tab.log.tryAgain()
    clock.now += 5 * MINUTE
    tab.timer.act('pause')
    tab.timer.setTaskName('L')
    release()
    await trying
    await settle(tab)
    expect(await savedTimer()).toMatchObject({ state: { taskName: 'L', timer: { countdown: { status: 'paused', pausedAt: iso(AT_9 + 5 * MINUTE) } } } })
    expect(troubleOf(tab)).toBeNull()
  })

  it('A5: a step made while it saves is saved right after', async () => {
    const storage = troubledStorage(clock)
    const tab = await alone(storage)
    storage.trouble.savesFail = true
    tab.timer.act('start')
    await tab.log.settled()
    storage.trouble.savesFail = false
    const release = storage.hold('save')
    const trying = tab.log.tryAgain()
    await new Promise((resolve) => setTimeout(resolve, 0))
    clock.now += 5 * MINUTE
    tab.timer.act('pause')
    release()
    await trying
    await settle(tab)
    expect(await savedTimer()).toEqual(toSavedTimer(stateOf(tab), clock.now))
    expect(viewOf(tab).status).toBe('paused')
  })

  it('A6: after the browser cleared the database, the timer, every preset and the tag on the card are written again', async () => {
    await preload({ presets: [POMODORO_50, DEEP_WORK] })
    const storage = troubledStorage(clock)
    const tab = await alone(storage)
    tab.timer.addPreset({ name: 'Reading', ...DEEP_WORK_LENGTHS })
    tab.timer.deletePreset(POMODORO_ID)
    tab.timer.setTag(AZ_104.id)
    tab.timer.act('start')
    await tab.log.settled()
    const before = await savedPresets()
    expect(before).toHaveLength(3)

    await storage.clear()
    await tryAgain(tab)

    expect(await savedPresets()).toEqual(before)
    expect(await savedTimer()).toEqual(toSavedTimer(stateOf(tab), clock.now))
    expect(stateOf(tab)).toMatchObject({ tagId: AZ_104.id })
    expect(tab.log.getSnapshot()).toMatchObject({ status: 'ready', tags: [AZ_104], sessions: [], saveFailed: false })
    // One transaction, not one for each.
    expect(storage.saved.slice(-1)).toMatchObject([{ presets: [{}, {}, {}], tag: AZ_104 }])
    // After a reload everything is there.
    const reloaded = await alone(troubledStorage(clock))
    expect(stateOf(reloaded)).toEqual(stateOf(tab))
  })

  it('A6: a tag deleted meanwhile isn’t brought back when the browser only closed the database', async () => {
    await preload()
    const storage = troubledStorage(clock)
    const tab = await alone(storage)
    tab.timer.setTag(AZ_104.id)
    await tab.log.settled()
    storage.close('closed_by_browser')
    await withDatabase((db) => db.put('tags', { ...AZ_104, deleted: true }))
    await tryAgain(tab)
    expect(stateOf(tab).tagId).toBeNull()
    expect(tab.log.getSnapshot().tags).toEqual([WRITING])
    expect(await savedTimer()).toMatchObject({ state: { tagId: null } })
  })

  it.each<[string, (storage: TroubledStorage) => void]>([
    ['the database still can’t be opened', () => undefined],
    ['it opens, but the save fails', (storage) => Object.assign(storage.trouble, { open: 'works', savesFail: true })],
  ])('A7: when %s, the same is said again, and nothing is forgotten', async (_why, then) => {
    const storage = troubledStorage(clock)
    storage.trouble.open = 'fails'
    const tab = await alone(storage)
    completeFocus(tab)
    then(storage)
    const said: unknown[] = []
    tab.log.subscribe(() => said.push(troubleOf(tab)))
    for (let press = 0; press < 3; press++) {
      await tryAgain(tab)
      expect(tab.log.getSnapshot()).toMatchObject({ trying: null, unsaved: 'retrying' })
    }
    expect(new Set(said)).toEqual(new Set(['session']))

    Object.assign(storage.trouble, { open: 'works', savesFail: false })
    await tryAgain(tab)
    expect(await savedSessions()).toEqual(tab.timer.getSnapshot().records)
    expect(storage.saved).toHaveLength(1)
    expect(troubleOf(tab)).toBeNull()
  })

  it('A7: the same after the browser closed it, with a pause and a session made there', async () => {
    const storage = troubledStorage(clock)
    const tab = await alone(storage)
    storage.close('closed_by_browser')
    storage.trouble.open = 'fails'
    completeFocus(tab)
    await tryAgain(tab)
    expect(tab.log.getSnapshot()).toMatchObject({ status: 'closed_by_browser', unsaved: 'stopped' })
    storage.trouble.open = 'works'
    await tryAgain(tab)
    expect(await savedSessions()).toEqual(tab.timer.getSnapshot().records)
  })

  it('A8: pressed twice, it tries once, and every session is saved once', async () => {
    const storage = troubledStorage(clock)
    storage.trouble.open = 'fails'
    const tab = await alone(storage)
    completeFocus(tab)
    completeFocus(tab)
    storage.trouble.open = 'works'
    await Promise.all([tab.log.tryAgain(), tab.log.tryAgain()])
    await tab.log.tryAgain()
    await settle(tab)
    expect(storage.tries.opens).toBe(2)
    expect(storage.saved.flatMap((step) => step.sessions)).toEqual(tab.timer.getSnapshot().records)
    expect(await savedSessions()).toHaveLength(2)
  })

  it.each(['open', 'save', 'timer_read'] as const)('A8: with Use here pressed in another tab while it waits for the %s, everything arrives there, once', async (what) => {
    await preload({ timer: savedBy() })
    clock.now += 20 * MINUTE
    const storage = troubledStorage(clock)
    storage.trouble.open = 'fails'
    const tab = await among('N', storage)
    completeFocus(tab)
    tab.timer.act('skip')
    tab.timer.act('start')
    const other = await among('A', troubledStorage(clock), tab)

    storage.trouble.open = 'works'
    const release = storage.hold(what)
    const trying = tab.log.tryAgain()
    await new Promise((resolve) => setTimeout(resolve, 5))
    other.log.askForTimer()
    await new Promise((resolve) => setTimeout(resolve, 5))
    release()
    await trying
    await settle(tab, other)

    expect(other.log.getSnapshot()).toMatchObject({ tab: 'in_charge', status: 'ready', sessions: { length: 2 } })
    expect(await savedSessions()).toMatchObject([
      { taskName: 'Saved task', focusedSeconds: 20 * 60, outcome: 'stopped_early' },
      { taskName: '', focusedSeconds: 25 * 60, outcome: 'completed' },
    ])
    expect(viewOf(other)).toMatchObject({ mode: 'focus', status: 'running', remainingSeconds: 25 * 60 })
    expect(tab.log.getSnapshot()).toMatchObject({ status: 'ready', tab: 'waiting', trying: null, unsaved: null, sessions: { length: 2 } })
  })

  it('says that it tries for at least half a second, also when it fails at once (S5)', async () => {
    const storage = troubledStorage(clock)
    storage.trouble.open = 'fails'
    const timeouts = new FakeTimeouts()
    const tab = await alone(storage, { after: timeouts.after })
    const trying = tab.log.tryAgain()
    expect(tab.log.getSnapshot().trying).toBe('saving')
    await settle(tab)
    expect(storage.tries.opens).toBe(2)
    timeouts.advance(TRY_SHOWN_MS - 1)
    await settle(tab)
    expect(tab.log.getSnapshot().trying).toBe('saving')
    timeouts.advance(1)
    await trying
    expect(tab.log.getSnapshot()).toMatchObject({ trying: null, status: 'unavailable' })
    expect(TRY_SHOWN_MS).toBe(500)
  })

  it('does nothing in an out-of-date tab, or while the database opens for the first time', async () => {
    const storage = troubledStorage(clock)
    const release = storage.hold('open')
    const tab = openTab({ clock, open: storage.open })
    await new Promise((resolve) => setTimeout(resolve, 0))
    await tab.log.tryAgain()
    expect(tab.log.getSnapshot().trying).toBeNull()
    release()
    await tab.log.settled()
    storage.close('newer_version')
    await tab.log.tryAgain()
    expect(storage.tries.opens).toBe(1)
  })
})

describe('Try again in a tab that never read the saved timer (A4)', () => {
  /** A tab without a database, on which `act` runs; then the database opens after all. */
  async function withoutDatabase(act: (tab: Tab) => void = () => undefined): Promise<{ readonly tab: Tab; readonly storage: TroubledStorage }> {
    const storage = troubledStorage(clock)
    storage.trouble.open = 'fails'
    const tab = await alone(storage)
    act(tab)
    storage.trouble.open = 'works'
    return { tab, storage }
  }

  it('with no session started there, the saved timer comes onto the card, a running one included', async () => {
    await preload({ timer: savedBy(), presets: [POMODORO_50] })
    clock.now += 10 * MINUTE
    const { tab } = await withoutDatabase((there) => {
      there.timer.setTaskName('Typed there')
      there.timer.editLength(40)
    })
    await tryAgain(tab)
    expect(stateOf(tab)).toMatchObject({ taskName: 'Saved task', tagId: AZ_104.id, preset: { focusMinutes: 50 } })
    expect(viewOf(tab)).toMatchObject({ status: 'running', plannedMinutes: 25, remainingSeconds: 15 * 60 })
    expect(tab.log.getSnapshot()).toMatchObject({ status: 'ready', restoreFailed: false, saveFailed: false, pauseEnd: null })
    expect(await savedSessions()).toEqual([])
    // It is the saved timer from now on: the next step saves it, and it ends once.
    clock.now += 15 * MINUTE
    tab.timer.tick()
    await tab.log.settled()
    expect(await savedSessions()).toMatchObject([{ taskName: 'Saved task', startedAt: iso(AT_9), focusedSeconds: 1500 }])
  })

  it('one that ended by itself after an hour on pause meanwhile is saved, and says so', async () => {
    const paused = savedBy(({ timer, clock: own }) => {
      own.now += 18 * MINUTE
      timer.act('pause')
    })
    await preload({ timer: paused })
    clock.now += 3 * HOUR
    const { tab } = await withoutDatabase()
    await tryAgain(tab)
    expect(await savedSessions()).toMatchObject([{ outcome: 'auto_ended', focusedSeconds: 18 * 60, endedAt: iso(AT_9 + 78 * MINUTE) }])
    expect(tab.log.getSnapshot()).toMatchObject({ todaySeconds: 18 * 60, pauseEnd: { focusedSeconds: 18 * 60, saved: true } })
    expect(viewOf(tab)).toMatchObject({ mode: 'focus', status: 'idle' })
  })

  it.each([
    [15, 0, [{ taskName: 'Saved task', focusedSeconds: 900, outcome: 'stopped_early' }]],
    [14, 59, []],
  ])('with one started there at %i:%i, that one carries on and the saved one ends then', async (minutes, seconds, ended) => {
    await preload({ timer: savedBy(), presets: [POMODORO_50, DEEP_WORK] })
    clock.now += minutes * MINUTE + seconds * SECOND
    const { tab, storage } = await withoutDatabase((there) => {
      there.timer.setTaskName('Started there')
      there.timer.act('start')
      clock.now += 5 * MINUTE
    })
    const { timer } = stateOf(tab)
    await tryAgain(tab)
    expect(await savedSessions()).toMatchObject(ended)
    expect(await savedSessions()).toHaveLength(ended.length)
    expect(stateOf(tab)).toMatchObject({ taskName: 'Started there', timer })
    expect(viewOf(tab)).toMatchObject({ status: 'running', remainingSeconds: 20 * 60 })
    // The runs after it use the presets as they are stored, and the made-up Pomodoro never replaces the saved one.
    expect(stateOf(tab).preset.focusMinutes).toBe(50)
    expect(await savedPresets()).toEqual([POMODORO_50, DEEP_WORK])
    expect(storage.saved).toHaveLength(1)
    expect(await savedTimer()).toEqual(toSavedTimer(stateOf(tab), clock.now))
  })

  it.each<[string, (tab: Tab) => void]>([
    ['a letter in the name', (there) => there.timer.setTaskName('N')],
    ['a length for just this once', (there) => there.timer.editLength(40)],
  ])('W4: after %s, the line about saving goes with the card that was there: nothing is left to save', async (_what, change) => {
    await preload({ timer: savedBy() })
    const record = await savedTimer()
    clock.now += 10 * MINUTE
    const { tab, storage } = await withoutDatabase(change)
    expect(lineOf(tab)).toBe(STORAGE_WORDS.notSaving)
    for (let press = 0; press < 2; press++) {
      await tryAgain(tab)
      expect(lineOf(tab)).toBeNull()
      expect(tab.log.getSnapshot()).toMatchObject({ status: 'ready', saveFailed: false, unsaved: null })
    }
    expect(viewOf(tab)).toMatchObject({ status: 'running', remainingSeconds: 15 * 60 })
    expect(storage.tries.saves).toBe(0)
    expect(await savedTimer()).toEqual(record)
  })

  it('W4: the same in a tab that waited while the browser closed the database, and then took the timer', async () => {
    await preload({ presets: [POMODORO_50] })
    const other = await among('A', troubledStorage(clock))
    other.timer.setTaskName('Task')
    other.timer.act('start')
    await settle(other)
    const storage = troubledStorage(clock)
    const tab = await among('B', storage, other)
    storage.close('closed_by_browser')
    clock.now += 10 * MINUTE
    tab.log.askForTimer()
    await settle(tab, other)
    // The other tab saved it all, so nothing came with the message, and it can't be read here.
    expect(handedOver()).toEqual([null])
    expect(tab.log.getSnapshot()).toMatchObject({ tab: 'in_charge', status: 'closed_by_browser' })
    expect(lineOf(tab)).toBe(STORAGE_WORDS.notSaving)

    await tryAgain(tab, other)
    expect(stateOf(tab).taskName).toBe('Task')
    expect(viewOf(tab)).toMatchObject({ status: 'running', remainingSeconds: 40 * 60 })
    expect(lineOf(tab)).toBeNull()
    expect(tab.log.getSnapshot()).toMatchObject({ status: 'ready', saveFailed: false, unsaved: null })
    expect(await savedPresets()).toEqual([POMODORO_50])
  })

  it.each<[string, (tab: Tab) => void, 'works' | 'held_up']>([
    ['with nothing done there', () => undefined, 'works'],
    ['after a letter', (there) => there.timer.setTaskName('N'), 'works'],
    ['with nothing done there, and an older tab in the way first', () => undefined, 'held_up'],
    ['after a letter, and an older tab in the way first', (there) => there.timer.setTaskName('N'), 'held_up'],
  ])('W4: %s, a line stays the whole time while the session that ended meanwhile can’t be saved, and goes once it is', async (_what, change, open) => {
    await preload({ timer: savedBy() })
    clock.now += 90 * MINUTE
    const { tab, storage } = await withoutDatabase(change)
    Object.assign(storage.trouble, { open, savesFail: true })
    const said: (string | null)[] = [lineOf(tab)]
    tab.log.subscribe(() => said.push(lineOf(tab)))
    await tryAgain(tab)
    if (open === 'held_up') {
      expect(lineOf(tab)).toBe(STORAGE_WORDS.notSaving)
      storage.letOpen()
      await settle(tab)
    }
    expect(viewOf(tab)).toMatchObject({ mode: 'short_break', status: 'idle' })
    expect(lineOf(tab)).toBe(STORAGE_WORDS.saveFailed)
    await tryAgain(tab)
    expect(lineOf(tab)).toBe(STORAGE_WORDS.saveFailed)
    expect(said).not.toContain(null)

    storage.trouble.savesFail = false
    await tryAgain(tab)
    expect(lineOf(tab)).toBeNull()
    expect(await savedSessions()).toMatchObject([{ taskName: 'Saved task', focusedSeconds: 1500, outcome: 'completed' }])
  })

  it('with nothing saved there, the card stays and is saved, on the real presets', async () => {
    await preload({ presets: [POMODORO_50] })
    const { tab } = await withoutDatabase((there) => there.timer.setTaskName('Typed there'))
    await tryAgain(tab)
    expect(stateOf(tab)).toMatchObject({ taskName: 'Typed there', preset: { focusMinutes: 50 } })
    // Nobody had touched its length, so it takes the preset's real one.
    expect(viewOf(tab)).toMatchObject({ status: 'idle', plannedMinutes: 50 })
    expect(tab.log.getSnapshot().restoreFailed).toBe(false)
    expect(await savedTimer()).toMatchObject({ state: { taskName: 'Typed there' } })
  })

  it('with a saved record that fails a check, the card stays, takes its place, and the page says so', async () => {
    await preload({ timer: { ...savedBy(), version: 99 } })
    const { tab } = await withoutDatabase((there) => there.timer.setTaskName('Typed there'))
    await tryAgain(tab)
    expect(tab.log.getSnapshot().restoreFailed).toBe(true)
    expect(await savedTimer()).toMatchObject({ version: 5, state: { taskName: 'Typed there' } })
  })

  it('presets added there are kept beside the stored ones', async () => {
    await preload({ timer: savedBy(), presets: [POMODORO_50, DEEP_WORK] })
    const { tab } = await withoutDatabase((there) => there.timer.addPreset({ name: 'Reading', ...DEEP_WORK_LENGTHS }))
    await tryAgain(tab)
    expect((await savedPresets()).map((preset) => [preset.name, preset.focusMinutes])).toEqual([
      ['Pomodoro', 50],
      ['Deep work', 50],
      ['Reading', 50],
    ])
    expect(stateOf(tab)).toMatchObject({ taskName: 'Saved task', presetId: POMODORO_ID })
  })

  it('the presets come back too when only they and the sessions couldn’t be read', async () => {
    await preload({ timer: savedBy(), presets: [POMODORO_50, DEEP_WORK] })
    const storage = troubledStorage(clock)
    Object.assign(storage.trouble, { readsFail: true, presetReadsFail: true })
    const tab = await alone(storage)
    expect(stateOf(tab).presets.map((preset) => preset.name)).toEqual(['Pomodoro'])
    const { timer } = stateOf(tab)
    Object.assign(storage.trouble, { readsFail: false, presetReadsFail: false })
    await tryAgain(tab)
    expect(stateOf(tab).presets).toEqual([POMODORO_50, DEEP_WORK])
    expect(stateOf(tab).timer).toEqual(timer)
    expect(await savedPresets()).toEqual([POMODORO_50, DEEP_WORK])
  })
})

describe('Try again and presets that can’t be read (D-172)', () => {
  it('after the browser closed the database, the Pomodoro made up here still never replaces the stored one', async () => {
    await preload({ presets: [POMODORO_50] })
    const storage = troubledStorage(clock)
    storage.trouble.presetReadsFail = true
    const tab = await alone(storage)
    storage.close('closed_by_browser')
    await tryAgain(tab)
    expect(tab.log.getSnapshot().status).toBe('ready')
    tab.timer.act('start')
    await tab.log.settled()
    // It runs on the one made up here, and only the timer is saved.
    expect(viewOf(tab)).toMatchObject({ status: 'running', plannedMinutes: 25 })
    expect(await savedTimer()).toEqual(toSavedTimer(stateOf(tab), clock.now))
    expect(storage.saved.flatMap((step) => step.presets)).toEqual([])
    expect(await savedPresets()).toEqual([POMODORO_50])
  })
})

describe('Try again and a newer or a held-up database (A9, A10)', () => {
  it.each<[string, (tab: Tab, storage: TroubledStorage) => void, boolean]>([
    ['never opened, with nothing done there', () => undefined, false],
    ['never opened, with a session started there', (tab) => tab.timer.act('start'), true],
    ['closed by the browser, with nothing done since', (_tab, storage) => storage.close('closed_by_browser'), true],
  ])('A9: the database, %s, turns out to be newer: the tab is out of date', async (what, act, unsavedHere) => {
    const storage = troubledStorage(clock)
    storage.trouble.open = what.startsWith('never') ? 'fails' : 'works'
    const tab = await among('A', storage)
    act(tab, storage)
    storage.trouble.open = 'newer'
    await tryAgain(tab)
    // It keeps the timer until Use here.
    expect(tab.log.getSnapshot()).toMatchObject({ status: 'stepped_aside', tab: 'in_charge', trying: null, unsavedHere })
    expect(tab.timer.getSnapshot().loaded).toBe(true)
  })

  it.each<[string, (storage: TroubledStorage) => void | Promise<void>]>([
    ['closed', (storage) => storage.close('closed_by_browser')],
    ['cleared', (storage) => storage.clear()],
  ])('A9: after the browser %s it, a letter typed and taken back leaves the timer unsaved, and Use here still gets it', async (_what, lose) => {
    const storage = troubledStorage(clock)
    const tab = await among('A', storage)
    tab.timer.setTaskName('Task')
    await settle(tab)
    await lose(storage)
    storage.trouble.open = 'newer'
    await tryAgain(tab)
    expect(tab.log.getSnapshot()).toMatchObject({ status: 'stepped_aside', tab: 'in_charge', unsavedHere: true })
    for (const name of ['Task 2', 'Task']) {
      tab.timer.setTaskName(name)
      expect(tab.log.getSnapshot().unsavedHere).toBe(true)
    }

    const other = await among('B', troubledStorage(clock), tab)
    other.log.askForTimer()
    await settle(tab, other)
    expect(handedOver()).toMatchObject([{ timer: { state: { taskName: 'Task' } } }])
    expect(other.log.getSnapshot()).toMatchObject({ tab: 'in_charge', restoreFailed: false })
    expect(stateOf(other).taskName).toBe('Task')
    expect(await savedTimer()).toMatchObject({ state: { taskName: 'Task' } })
  })

  it('A9: in a tab without the timer, it stops waiting for it', async () => {
    const other = await among('A', troubledStorage(clock))
    const storage = troubledStorage(clock)
    storage.trouble.open = 'fails'
    const tab = await among('B', storage, other)
    storage.trouble.open = 'newer'
    await tryAgain(tab, other)
    expect(tab.log.getSnapshot()).toMatchObject({ status: 'stepped_aside', tab: 'out_of_date', unsavedHere: false, finishedHere: null })
  })

  it('A10: held up by an older tab, the try fails and the card stays; once it opens after all, everything is saved, once', async () => {
    const storage = troubledStorage(clock)
    storage.trouble.open = 'fails'
    const tab = await alone(storage)
    completeFocus(tab)
    tab.timer.act('skip')
    tab.timer.editLength(40)
    storage.trouble.open = 'held_up'
    for (let press = 0; press < 2; press++) {
      await tryAgain(tab)
      expect(tab.log.getSnapshot()).toMatchObject({ status: 'unavailable', unsaved: 'retrying', trying: null })
      expect(viewOf(tab)).toMatchObject({ status: 'idle', plannedMinutes: 40 })
    }
    expect(storage.tries.opens).toBe(2) // The second press waits for the same opening.

    storage.letOpen()
    await settle(tab)
    expect(tab.log.getSnapshot()).toMatchObject({ status: 'ready', unsaved: null, saveFailed: false, todaySeconds: 25 * 60 })
    expect(await savedSessions()).toEqual(tab.timer.getSnapshot().records)
    expect(storage.saved).toHaveLength(1)
    expect(viewOf(tab)).toMatchObject({ status: 'idle', plannedMinutes: 40 })
  })
})

describe('a saved timer that can’t be read, while saving works (U1 to U4)', () => {
  /** A tab whose read of the saved timer fails. */
  async function unread(record: SavedTimer = savedBy(), minutesLater = 0, secondsLater = 0) {
    await preload({ timer: record, presets: [DEEP_WORK] })
    clock.now += minutesLater * MINUTE + secondsLater * SECOND
    const storage = troubledStorage(clock)
    storage.trouble.timerReadsFail = true
    const tab = await among('A', storage)
    expect(tab.log.getSnapshot()).toMatchObject({ status: 'ready', restoreFailed: true })
    return { tab, storage, record: await savedTimer() }
  }

  it.each<[string, (tab: Tab) => unknown]>([
    ['a letter', (tab) => tab.timer.setTaskName('N')],
    ['a tag', (tab) => tab.timer.setTag(WRITING.id)],
    ['another preset', (tab) => tab.timer.switchPreset(DEEP_WORK.id)],
    ['a new preset', (tab) => tab.timer.addPreset({ name: 'Reading', ...DEEP_WORK_LENGTHS })],
    ['a length for just this once', (tab) => tab.timer.editLength(40)],
  ])('U1: %s before the first Start saves nothing over it, and nothing is said to be failing; a reload finds it', async (_what, change) => {
    const { tab, storage, record } = await unread()
    change(tab)
    await settle(tab)
    expect(storage.saved).toEqual([])
    expect(await savedTimer()).toEqual(record)
    expect(troubleOf(tab)).toBeNull()
    clock.now += 10 * MINUTE
    const reloaded = await alone(troubledStorage(clock))
    expect(viewOf(reloaded)).toMatchObject({ status: 'running', remainingSeconds: 15 * 60 })
  })

  it('U1: deleting the tag on the card deletes the tag and leaves the timer', async () => {
    const { tab, storage, record } = await unread()
    tab.timer.setTag(WRITING.id)
    expect(await tab.log.deleteTag(WRITING.id)).toMatchObject({ type: 'applied' })
    await settle(tab)
    expect(stateOf(tab).tagId).toBeNull()
    expect(await withDatabase((db) => db.get('tags', WRITING.id))).toMatchObject({ deleted: true })
    expect(storage.saved).toEqual([])
    expect(await savedTimer()).toEqual(record)
  })

  it.each([
    [15, 0, [{ taskName: 'Saved task', tagId: AZ_104.id, focusedSeconds: 900, outcome: 'stopped_early', endedAt: iso(AT_9 + 15 * MINUTE) }]],
    [14, 59, []],
  ])('U2: the first Start, at %i:%i, reads it once more and ends its session, saved with the new timer in one transaction', async (minutes, seconds, ended) => {
    const { tab, storage } = await unread(savedBy(), minutes, seconds)
    tab.timer.setTaskName('New task')
    storage.trouble.timerReadsFail = false
    tab.timer.act('start')
    const { state } = tab.timer.getSnapshot()
    await settle(tab)
    expect(await savedSessions()).toMatchObject(ended)
    expect(await savedSessions()).toHaveLength(ended.length)
    expect(await savedTimer()).toEqual(toSavedTimer(state, clock.now))
    expect(storage.saved.map((step) => step.sessions.length)).toEqual([ended.length])
    expect(tab.log.getSnapshot()).toMatchObject({ restoreFailed: false, unsaved: null, sessions: { length: ended.length } })
    // Later steps, and a reload, don't end it again.
    clock.now += MINUTE
    tab.timer.act('pause')
    await settle(tab)
    await alone(troubledStorage(clock))
    expect(await savedSessions()).toHaveLength(ended.length)
  })

  it('U2: one that had already ended by itself is saved at its real end', async () => {
    const { tab, storage } = await unread(savedBy(), 90)
    storage.trouble.timerReadsFail = false
    tab.timer.act('start')
    await settle(tab)
    expect(await savedSessions()).toMatchObject([{ outcome: 'completed', focusedSeconds: 1500, endedAt: iso(AT_9 + 25 * MINUTE) }])
  })

  it('U3: when that save fails, the next one doesn’t end it a second time', async () => {
    const { tab, storage } = await unread(savedBy(), 20)
    Object.assign(storage.trouble, { timerReadsFail: false, savesFail: true })
    tab.timer.act('start')
    await settle(tab)
    // Its session waits, and is said to.
    expect(troubleOf(tab)).toBe('session')
    clock.now += MINUTE
    tab.timer.act('pause')
    await settle(tab)
    storage.trouble.savesFail = false
    await tryAgain(tab)
    tab.timer.act('resume')
    await settle(tab)
    expect(await savedSessions()).toMatchObject([{ focusedSeconds: 20 * 60, endedAt: iso(AT_9 + 20 * MINUTE) }])
    expect(storage.saved.flatMap((step) => step.sessions)).toHaveLength(1)
  })

  it('U3: and Use here then hands it over ended, not to be ended again', async () => {
    const { tab, storage } = await unread(savedBy(), 20)
    Object.assign(storage.trouble, { timerReadsFail: false, savesFail: true })
    tab.timer.act('start')
    await settle(tab)
    const other = await among('B', troubledStorage(clock), tab)
    other.log.askForTimer()
    await settle(tab, other)
    expect(handedOver()).toMatchObject([{ sessions: [{ focusedSeconds: 20 * 60 }] }])
    expect(handedOver()[0]).not.toHaveProperty('firstStartedAt')
    expect(await savedSessions()).toHaveLength(1)
    expect(viewOf(other)).toMatchObject({ status: 'running' })
  })

  it('U4: when it still can’t be read, the new timer is saved over it', async () => {
    const { tab, storage } = await unread(savedBy(), 20)
    tab.timer.act('start')
    await settle(tab)
    expect(storage.tries.timerReads).toBe(2)
    expect(await savedTimer()).toEqual(toSavedTimer(stateOf(tab), clock.now))
    expect(await savedSessions()).toEqual([])
    expect(troubleOf(tab)).toBeNull()
  })

  it('U4: when it fails its checks, too', async () => {
    const { tab, storage } = await unread({ ...savedBy(), version: 99 } as unknown as SavedTimer, 20)
    storage.trouble.timerReadsFail = false
    tab.timer.act('start')
    await settle(tab)
    expect(await savedTimer()).toEqual(toSavedTimer(stateOf(tab), clock.now))
    expect(await savedSessions()).toEqual([])
    expect(vi.mocked(console.warn).mock.calls.flat()).toContain('Couldn\'t restore the last timer: its saved record failed the "version" check.')
  })

  it('U1 to U3: deleting the tag on the card after a Start that couldn’t be saved ends the saved timer first', async () => {
    const { tab, storage } = await unread(savedBy(), 20)
    Object.assign(storage.trouble, { savesFail: true })
    tab.timer.setTag(WRITING.id)
    tab.timer.act('start')
    await settle(tab)
    Object.assign(storage.trouble, { timerReadsFail: false, savesFail: false })
    await tab.log.deleteTag(WRITING.id)
    await settle(tab)
    expect(await savedSessions()).toMatchObject([{ taskName: 'Saved task', focusedSeconds: 20 * 60 }])
    expect(await savedTimer()).toEqual(toSavedTimer(stateOf(tab), clock.now))
  })

  it('a reload before the first Start finds the saved timer, and one after it finds the new one', async () => {
    const { tab, storage } = await unread(savedBy(), 16)
    tab.timer.setTaskName('New task')
    await settle(tab)
    const before = await alone(troubledStorage(clock))
    expect(stateOf(before)).toMatchObject({ taskName: 'Saved task' })
    storage.trouble.timerReadsFail = false
    tab.timer.act('start')
    await settle(tab)
    const after = await alone(troubledStorage(clock))
    expect(stateOf(after)).toMatchObject({ taskName: 'New task' })
    expect(viewOf(after).status).toBe('running')
  })

  it('a session handed to such a tab is saved on its own, without the timer', async () => {
    await preload({ timer: savedBy() })
    const record = await savedTimer()
    // The timer that came with it fails its check, so the saved one is the one to use, and it can't be read here.
    const session = { ...sessionOn('3f2c9a4e-0000-4000-8000-000000000001', '2026-12-10'), endedAt: iso(toronto('2026-12-10', '08:25')) }
    const storage = troubledStorage(clock)
    storage.trouble.timerReadsFail = true
    const channel = channels.forTab('old')()
    await new Promise<void>((granted) => {
      void locks.forTab('old').request('logbook.timer', {}, () =>
        new Promise<void>((letGo) => {
          channel.onmessage = (event) => {
            const { type, request } = event.data as { readonly type?: unknown; readonly request?: unknown }
            if (type === 'use_here') {
              channel.postMessage({ type: 'handover', request, state: { timer: { version: 99 }, sessions: [session], presets: [], firstStartedAt: iso(AT_9) } })
              letGo()
            }
          }
          granted()
        }),
      )
    })
    const tab = await among('A', storage)
    tab.log.askForTimer()
    await settle(tab)
    expect(tab.log.getSnapshot()).toMatchObject({ tab: 'in_charge', restoreFailed: true, unsaved: null, sessions: { length: 1 } })
    expect(storage.sessionsAlone).toHaveLength(1)
    expect(await savedTimer()).toEqual(record)
  })
})

describe('the tab with the timer goes out of date (O1, O2)', () => {
  /** A tab with a saved session under way since 9:00, that has just stepped aside. */
  async function steppedAside(): Promise<{ readonly tab: Tab; readonly storage: TroubledStorage }> {
    await preload({ presets: [DEEP_WORK] })
    const storage = troubledStorage(clock)
    const tab = await among('A', storage)
    tab.timer.setTaskName('Task')
    tab.timer.setTag(AZ_104.id)
    tab.timer.act('start')
    await settle(tab)
    storage.close('newer_version')
    expect(tab.log.getSnapshot()).toMatchObject({ status: 'stepped_aside', tab: 'in_charge', unsavedHere: false, finishedHere: [] })
    return { tab, storage }
  }

  it.each<[string, (tab: Tab) => void]>([
    ['a pause', (tab) => tab.timer.act('pause')],
    [
      'a session that finishes',
      (tab) => {
        clock.now += 25 * MINUTE
        tab.timer.tick()
      },
    ],
    [
      'a stop before 15 minutes',
      (tab) => {
        clock.now += 5 * MINUTE
        tab.timer.act('stop')
      },
    ],
    ['a letter in the name', (tab) => tab.timer.setTaskName('Task 2')],
    ['the tag taken off', (tab) => tab.timer.setTag(null)],
  ])('O1: %s counts as unsaved', async (_what, change) => {
    const { tab } = await steppedAside()
    change(tab)
    expect(tab.log.getSnapshot().unsavedHere).toBe(true)
  })

  it.each<[string, (tab: Tab) => void, boolean]>([
    ['a start', (tab) => tab.timer.act('start'), true],
    ['a preset changed', (tab) => tab.timer.editPreset(DEEP_WORK.id, { name: 'Deeper work', ...DEEP_WORK_LENGTHS }), true],
    ['a preset added', (tab) => tab.timer.addPreset({ name: 'Reading', ...DEEP_WORK_LENGTHS }), true],
    ['a preset moved', (tab) => tab.timer.movePreset(DEEP_WORK.id, 0), true],
    ['another preset selected', (tab) => tab.timer.switchPreset(DEEP_WORK.id), true],
    ['a length for just this once', (tab) => tab.timer.editLength(40), false],
    ['nothing but time passing', (tab) => tab.timer.tick(), false],
    [
      'a letter typed and taken back',
      (tab) => {
        tab.timer.setTaskName('Task 2')
        expect(tab.log.getSnapshot().unsavedHere).toBe(true)
        tab.timer.setTaskName('Task')
      },
      false,
    ],
  ])('O1: on a timer that hasn’t started, %s: %s', async (_what, change, unsavedHere) => {
    await preload({ presets: [DEEP_WORK] })
    const storage = troubledStorage(clock)
    const tab = await among('A', storage)
    tab.timer.setTaskName('Task')
    await settle(tab)
    storage.close('newer_version')
    change(tab)
    clock.now += MINUTE
    tab.timer.tick()
    expect(tab.log.getSnapshot().unsavedHere).toBe(unsavedHere)
    // It is exactly what Use here would hand over.
    const other = await among('B', troubledStorage(clock), tab)
    other.log.askForTimer()
    await settle(tab, other)
    expect(handedOver().map((state) => state !== null)).toEqual([unsavedHere])
    expect(tab.log.getSnapshot()).toMatchObject({ tab: 'out_of_date', unsavedHere: false, finishedHere: null })
  })

  it('O1: a skip, and a break that runs out by itself, count', async () => {
    for (const change of [
      (tab: Tab) => tab.timer.act('skip'),
      (tab: Tab) => {
        clock.now += 5 * MINUTE
        tab.timer.tick()
      },
    ]) {
      const storage = troubledStorage(clock)
      const tab = await alone(storage)
      completeFocus(tab)
      tab.timer.act('start')
      await tab.log.settled()
      storage.close('newer_version')
      expect(tab.log.getSnapshot().unsavedHere).toBe(false)
      change(tab)
      expect(tab.log.getSnapshot()).toMatchObject({ unsavedHere: true, finishedHere: [] })
    }
  })

  it('O1: a step whose save failed before counts from the start', async () => {
    const storage = troubledStorage(clock)
    const tab = await alone(storage)
    storage.trouble.savesFail = true
    tab.timer.act('start')
    await tab.log.settled()
    storage.close('newer_version')
    expect(tab.log.getSnapshot().unsavedHere).toBe(true)
  })

  it.each([false, true])('O1: a save already under way when the tab steps aside still counts as saved, unless it then fails (%s)', async (fails) => {
    const storage = troubledStorage(clock)
    const tab = await alone(storage)
    tab.timer.act('start')
    await tab.log.settled()
    const release = storage.hold('save')
    clock.now += 25 * MINUTE
    tab.timer.tick()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(storage.tries.saves).toBe(2)
    storage.trouble.savesFail = fails
    storage.closeDuringSave('newer_version')
    expect(tab.log.getSnapshot()).toMatchObject({ status: 'stepped_aside', unsavedHere: false, finishedHere: [] })
    // A step made after it isn't in it.
    const { state } = tab.timer.getSnapshot()
    tab.timer.act('start')
    expect(tab.log.getSnapshot()).toMatchObject({ unsavedHere: true, finishedHere: [] })
    expect(state.timer.mode).toBe('short_break')
    release()
    await tab.log.settled()
    expect(tab.log.getSnapshot().unsavedHere).toBe(true)
    expect(tab.log.getSnapshot().finishedHere).toHaveLength(fails ? 1 : 0)
  })

  it('O1: with nothing done since, that save leaves nothing unsaved', async () => {
    const storage = troubledStorage(clock)
    const tab = await alone(storage)
    const release = storage.hold('save')
    tab.timer.act('start')
    await new Promise((resolve) => setTimeout(resolve, 0))
    storage.closeDuringSave('newer_version')
    expect(tab.log.getSnapshot().unsavedHere).toBe(false)
    release()
    await tab.log.settled()
    expect(tab.log.getSnapshot().unsavedHere).toBe(false)
  })

  it('O1: nor does deleting the tag on the card, saved with the timer', async () => {
    await preload()
    const storage = troubledStorage(clock)
    const tab = await alone(storage)
    tab.timer.setTag(AZ_104.id)
    tab.timer.act('start')
    await tab.log.settled()
    const release = storage.hold('save')
    const deleting = tab.log.deleteTag(AZ_104.id)
    await new Promise((resolve) => setTimeout(resolve, 0))
    storage.closeDuringSave('newer_version')
    release()
    expect(await deleting).toMatchObject({ type: 'applied' })
    await tab.log.settled()
    expect(stateOf(tab).tagId).toBeNull()
    expect(tab.log.getSnapshot()).toMatchObject({ status: 'stepped_aside', unsavedHere: false, tags: null })
  })

  it('O2: it lists only the sessions finished there and not saved, as the same list until one finishes', async () => {
    const storage = troubledStorage(clock)
    const tab = await alone(storage)
    completeFocus(tab)
    await tab.log.settled()
    expect(tab.log.getSnapshot().sessions).toHaveLength(1)
    storage.trouble.savesFail = true
    completeFocus(tab)
    await tab.log.settled()
    storage.close('newer_version')
    const [, waiting] = tab.timer.getSnapshot().records
    const before = tab.log.getSnapshot()
    expect(before).toMatchObject({ sessions: null, todaySeconds: null, finishedHere: [waiting] })
    tab.timer.act('skip')
    tab.timer.act('start')
    expect(tab.log.getSnapshot().finishedHere).toBe(before.finishedHere)
    clock.now += 16 * MINUTE
    tab.timer.act('stop')
    expect(tab.log.getSnapshot().finishedHere).toEqual(tab.timer.getSnapshot().records.slice(1))
  })

  it('a tab without the timer lists none and has nothing unsaved', async () => {
    const other = await among('A', troubledStorage(clock))
    const storage = troubledStorage(clock)
    const tab = await among('B', storage, other)
    storage.close('newer_version')
    expect(tab.log.getSnapshot()).toMatchObject({ tab: 'out_of_date', unsavedHere: false, finishedHere: null })
  })
})
