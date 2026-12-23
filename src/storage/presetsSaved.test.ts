import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { type IDBPDatabase, openDB } from 'idb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FakeChannels, FakeLocks, FakeTimeouts } from '../testing/fakeTabs.ts'
import { type Clock, MINUTE, openedTab, openTab, type Tab, type TabOptions, toronto } from '../testing/logHarness.ts'
import { ADDED_AT, DEEP_WORK, POMODORO_PRESET, presetRecord } from '../testing/presets.ts'
import { type TroubledStorage, troubledStorage } from '../testing/troubledStorage.ts'
import { type Preset, type PresetDraft, presetsInUse } from '../timer/presets.ts'
import { type SavedTimer, toSavedTimer } from '../timer/savedTimer.ts'
import { createTimerState } from '../timer/timer.ts'
import { DB_NAME, DB_VERSION, openLogbook, TIMER_KEY } from './db.ts'
import { savingTrouble } from './sessionLog.ts'

// Slice R5: what is stored of a preset, and what isn't (spec 6.1, 6.10; D-93,
// D-152, D-172, D-176, D-177), on the real (in-memory) database and across a
// reload, Use here and an out-of-date tab. Rules N2 to N4, N6, O6, D3 and U2
// and U3. The rules without a database are in src/timer/presetUse.test.ts.

const AT_9 = toronto('2026-12-10', '09:00')
const SHORT = presetRecord('11111111-1111-4111-8111-111111111111', 'Short', { focusMinutes: 15, shortBreakMinutes: 3, longBreakMinutes: 10, longBreakAfter: 4 }, 2)
const THREE: readonly Preset[] = [POMODORO_PRESET, DEEP_WORK, SHORT]

let clock: Clock
let locks: FakeLocks
let channels: FakeChannels
let timeouts: FakeTimeouts

/** Deep work is in use, as an earlier visit left it. */
beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory()
  clock = { now: AT_9 }
  locks = new FakeLocks()
  channels = new FakeChannels()
  timeouts = new FakeTimeouts()
  await withDatabase(async (db) => {
    for (const preset of THREE) {
      await db.put('presets', preset)
    }
    await db.put('timer', toSavedTimer(createTimerState(THREE, DEEP_WORK.id), AT_9), TIMER_KEY)
  })
})

afterEach(() => {
  vi.restoreAllMocks()
})

async function withDatabase<T>(action: (db: IDBPDatabase) => Promise<T>): Promise<T> {
  ;(await openLogbook({ now: () => ADDED_AT })).close()
  const db = await openDB(DB_NAME)
  try {
    return await action(db)
  } finally {
    db.close()
  }
}

/** The presets as stored, by their place in the list, and the ID the saved timer names. */
async function stored(): Promise<{ readonly presets: readonly Preset[]; readonly presetId: string | undefined; readonly timer: SavedTimer | undefined }> {
  return withDatabase(async (db) => {
    const presets = (await db.getAll('presets')) as Preset[]
    const timer = (await db.get('timer', TIMER_KEY)) as SavedTimer | undefined
    return { presets: presets.toSorted((a, b) => a.order - b.order), presetId: timer?.state.presetId, timer }
  })
}

interface TroubledTab extends Tab {
  readonly storage: TroubledStorage
}

/** A tab of its own, whose database can be given trouble. */
async function aTab(prepare: (storage: TroubledStorage) => void = () => undefined, options: TabOptions = {}): Promise<TroubledTab> {
  const storage = troubledStorage(clock)
  prepare(storage)
  return { ...(await openedTab({ clock, open: storage.open, ...options })), storage }
}

/** One of several tabs on this device. */
function tabNamed(name: string): TroubledTab {
  const storage = troubledStorage(clock)
  const tabs = { locks: locks.forTab(name), openChannel: channels.forTab(name), after: timeouts.after, databaseVersion: DB_VERSION }
  return { ...openTab({ clock, open: storage.open, tabs }), storage }
}

async function settle(...tabs: Tab[]): Promise<void> {
  for (let round = 0; round < 5; round += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0))
    await Promise.all(tabs.map((tab) => tab.log.settled()))
  }
}

/** The page is reloaded: a new tab reads what is stored. The old one runs no more code. */
async function reloaded(tab: Tab): Promise<TroubledTab> {
  await tab.log.settled()
  return aTab()
}

const stateOf = (tab: Tab) => tab.timer.getSnapshot().state
const names = (tab: Tab): readonly string[] => presetsInUse(stateOf(tab).presets).map(({ name }) => name)
const inUse = (tab: Tab): string | undefined => stateOf(tab).presets.find(({ id }) => id === stateOf(tab).presetId)?.name

function change(tab: Tab, changed: Partial<PresetDraft>): void {
  const { name, focusMinutes, shortBreakMinutes, longBreakMinutes, longBreakAfter } = stateOf(tab).presets.find(({ id }) => id === stateOf(tab).presetId) ?? DEEP_WORK
  expect(tab.timer.editPreset(stateOf(tab).presetId, { name, focusMinutes, shortBreakMinutes, longBreakMinutes, longBreakAfter, ...changed })).toBeNull()
}

const OLD_THREE = ['Pomodoro', 'Deep work', 'Short']

describe('a new preset nobody touched is in no write (N3), and is gone after it (N2)', () => {
  it('1. a step that saves: a letter in the task name', async () => {
    const tab = await aTab()
    tab.timer.newPreset()
    tab.timer.setTaskName('R')
    await tab.log.settled()
    expect(tab.storage.saved.at(-1)).toMatchObject({ timer: { state: { presetId: DEEP_WORK.id, taskName: 'R' } }, presets: [] })
    expect(await stored()).toMatchObject({ presets: THREE, presetId: DEEP_WORK.id })
    // It is still on the card here.
    expect(inUse(tab)).toBe('New preset')

    const next = await reloaded(tab)
    expect([names(next), inUse(next), next.timer.getSnapshot().view.plannedMinutes]).toEqual([OLD_THREE, 'Deep work', 50])
  })

  it('2. the presets counted as changed: none after plus, and only the other one changed while it is there', async () => {
    const tab = await aTab()
    tab.timer.newPreset()
    await tab.log.settled()
    expect(tab.storage.saved.flatMap(({ presets }) => presets)).toEqual([])
    expect(await stored()).toMatchObject({ presets: THREE, presetId: DEEP_WORK.id })
    tab.timer.editPreset(SHORT.id, { ...SHORT, name: 'Shorter' })
    await tab.log.settled()
    expect(tab.storage.saved.at(-1)?.presets.map(({ name }) => name)).toEqual(['Shorter'])
    expect((await stored()).presets.map(({ name }) => name)).toEqual(['Pomodoro', 'Deep work', 'Shorter'])
    // And nothing of it is waiting either.
    expect(tab.log.getSnapshot()).toMatchObject({ unsaved: null, saveFailed: false })
    expect(names(await reloaded(tab))).toEqual(['Pomodoro', 'Deep work', 'Shorter'])
  })

  it('3. what an out-of-date tab counts as unsaved: it doesn’t, and a changed one does', async () => {
    const tab = await aTab()
    tab.timer.newPreset()
    tab.storage.close('newer_version')
    expect(tab.log.getSnapshot()).toMatchObject({ status: 'stepped_aside', unsavedHere: false })
    // Nor does a one-off length (O6).
    tab.timer.editLength(40)
    expect(tab.log.getSnapshot().unsavedHere).toBe(false)
    change(tab, { focusMinutes: 60 })
    expect(tab.log.getSnapshot().unsavedHere).toBe(true)
    expect(names(await reloaded(tab))).toEqual(OLD_THREE)
  })

  it('4. deleting the tag on the card, which saves the timer with it', async () => {
    const tab = await aTab()
    const added = await tab.log.addTag('Writing')
    const tagId = added.type === 'applied' ? added.tag.id : ''
    expect(tab.timer.setTag(tagId)).toBeNull()
    tab.timer.newPreset()
    await tab.log.settled()
    expect((await tab.log.deleteTag(tagId)).type).toBe('applied')
    await tab.log.settled()
    expect(tab.storage.saved.at(-1)).toMatchObject({ timer: { state: { presetId: DEEP_WORK.id, tagId: null } }, presets: [] })
    expect(await stored()).toMatchObject({ presets: THREE, presetId: DEEP_WORK.id })
    expect(inUse(await reloaded(tab))).toBe('Deep work')
  })

  it('5. the hand-over: Use here in another tab', async () => {
    const a = tabNamed('a')
    await settle(a)
    const b = tabNamed('b')
    await settle(a, b)
    a.timer.newPreset()
    // With something else unsaved too, so the message has presets and a timer in it.
    a.storage.trouble.savesFail = true
    a.timer.editPreset(SHORT.id, { ...SHORT, name: 'Shorter' })
    await settle(a)
    b.log.askForTimer()
    await settle(a, b)
    expect(b.log.getSnapshot().tab).toBe('in_charge')
    expect([names(b), inUse(b)]).toEqual([['Pomodoro', 'Deep work', 'Shorter'], 'Deep work'])
    expect(await stored()).toMatchObject({ presetId: DEEP_WORK.id, presets: [{ name: 'Pomodoro' }, { name: 'Deep work' }, { name: 'Shorter' }] })
  })

  it('a pick, and the panel or the page closing, leave nothing of it either (N2)', async () => {
    for (const leave of [(tab: Tab) => void tab.timer.switchPreset(SHORT.id), (tab: Tab) => tab.timer.dropUntouched()]) {
      const tab = await aTab()
      const before = inUse(tab)
      tab.timer.newPreset()
      leave(tab)
      await tab.log.settled()
      expect((await stored()).presets).toEqual(THREE)
      const next = await reloaded(tab)
      expect([names(next), inUse(next)]).toEqual([OLD_THREE, inUse(tab)])
      expect([before, 'Short']).toContain(inUse(tab))
    }
  })
})

describe('the first change saves it, and so does Start (N4)', () => {
  it.each<[string, (tab: Tab) => void, Partial<Preset>]>([
    ['a number', (tab) => change(tab, { focusMinutes: 30 }), { name: 'New preset', focusMinutes: 30 }],
    ['its name', (tab) => change(tab, { name: 'Read' }), { name: 'Read', focusMinutes: 25 }],
    ['Start, which changes nothing in it', (tab) => tab.timer.act('start'), { name: 'New preset', focusMinutes: 25 }],
  ])('%s: with that very step', async (_what, touch, expected) => {
    const tab = await aTab()
    tab.timer.newPreset()
    const { presetId } = stateOf(tab)
    touch(tab)
    await tab.log.settled()
    expect(tab.storage.saved).toHaveLength(1)
    expect(tab.storage.saved[0].presets).toMatchObject([{ id: presetId, ...expected }])
    expect(await stored()).toMatchObject({ presetId, presets: [{}, {}, {}, { id: presetId, deleted: false, ...expected }] })
    const next = await reloaded(tab)
    expect([names(next).length, stateOf(next).presetId]).toEqual([4, presetId])
  })
})

describe('deleting and Undo (N6, D3)', () => {
  it('one nobody touched: nothing is saved of it, not even that it was deleted, also after Undo', async () => {
    const tab = await aTab()
    tab.timer.newPreset()
    tab.timer.deletePreset(stateOf(tab).presetId)
    await tab.log.settled()
    expect((await stored()).presets).toEqual(THREE)
    tab.timer.undoDelete()
    tab.timer.setTaskName('R')
    await tab.log.settled()
    expect((await stored()).presets).toEqual(THREE)
    expect(names(await reloaded(tab))).toEqual(OLD_THREE)
  })

  it('any other: the deletion is saved, and so is Undo, which leaves its place in the list', async () => {
    const tab = await aTab()
    clock.now += MINUTE
    tab.timer.deletePreset(DEEP_WORK.id)
    await tab.log.settled()
    expect(await stored()).toMatchObject({ presetId: POMODORO_PRESET.id, presets: [{}, { name: 'Deep work', deleted: true }, {}] })
    expect(names(await reloaded(tab))).toEqual(['Pomodoro', 'Short'])
    clock.now += MINUTE
    tab.timer.undoDelete()
    await tab.log.settled()
    expect(await stored()).toMatchObject({ presetId: DEEP_WORK.id, presets: [{}, { ...DEEP_WORK, updatedAt: '2026-12-10T14:02:00.000Z' }, {}] })
    expect(names(await reloaded(tab))).toEqual(OLD_THREE)
  })

  it('Undo during a session is saved with it, and the session goes on', async () => {
    const tab = await aTab()
    tab.timer.deletePreset(SHORT.id)
    tab.timer.act('start')
    clock.now += 5 * MINUTE
    expect(tab.timer.undoDelete()).toBe(true)
    const next = await reloaded(tab)
    expect([names(next), inUse(next)]).toEqual([OLD_THREE, 'Deep work'])
    expect(next.timer.getSnapshot().view).toMatchObject({ status: 'running', plannedMinutes: 50, elapsedSeconds: 300 })
  })
})

describe('presets that can’t be read, while saving works (U2)', () => {
  const cantRead = (storage: TroubledStorage): void => {
    storage.trouble.presetReadsFail = true
  }

  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
  })

  it('a letter saves the timer with the preset that was in use, which is back after a reload', async () => {
    const tab = await aTab(cantRead)
    expect(tab.log.getSnapshot().presetsUnread).toBe(true)
    expect(inUse(tab)).toBe('Pomodoro')
    tab.timer.setTaskName('R')
    await tab.log.settled()
    expect(await stored()).toMatchObject({ presets: THREE, presetId: DEEP_WORK.id, timer: { state: { taskName: 'R' } } })
    const next = await reloaded(tab)
    expect(inUse(next)).toBe('Deep work')
    expect(next.timer.getSnapshot().view.plannedMinutes).toBe(50)
    expect(next.log.getSnapshot().presetsUnread).toBe(false)
  })

  it('so does a whole session, and one deleted tag', async () => {
    const tab = await aTab(cantRead)
    const added = await tab.log.addTag('Writing')
    const tagId = added.type === 'applied' ? added.tag.id : ''
    tab.timer.setTag(tagId)
    tab.timer.act('start')
    clock.now += 25 * MINUTE
    tab.timer.tick()
    await tab.log.settled()
    expect((await stored()).presetId).toBe(DEEP_WORK.id)
    await tab.log.deleteTag(tagId)
    await tab.log.settled()
    expect(await stored()).toMatchObject({ presets: THREE, presetId: DEEP_WORK.id, timer: { state: { tagId: null } } })
  })

  it('changing the stand-in never saves it over the real Pomodoro', async () => {
    const tab = await aTab(cantRead)
    // The panel offers no way to, but nothing that did may reach the database.
    change(tab, { name: 'Not mine', focusMinutes: 90 })
    tab.timer.setTaskName('R')
    await tab.log.settled()
    expect((await stored()).presets).toEqual(THREE)
    expect(tab.storage.saved.flatMap(({ presets }) => presets)).toEqual([])
    const next = await reloaded(tab)
    expect([names(next), inUse(next)]).toEqual([OLD_THREE, 'Deep work'])
  })

  it('Try again reads them, and the preset that was in use is back, with a length for just this once kept', async () => {
    const tab = await aTab((storage) => {
      cantRead(storage)
      storage.trouble.savesFail = true
    })
    tab.timer.setTaskName('R')
    tab.timer.editLength(40)
    await tab.log.settled()
    expect(savingTrouble(tab.log.getSnapshot())).not.toBeNull()
    Object.assign(tab.storage.trouble, { savesFail: false, presetReadsFail: false })
    await tab.log.tryAgain()
    await tab.log.settled()
    expect(tab.log.getSnapshot()).toMatchObject({ presetsUnread: false, unsaved: null })
    expect([names(tab), inUse(tab), tab.timer.getSnapshot().view.plannedMinutes]).toEqual([OLD_THREE, 'Deep work', 40])
    expect(await stored()).toMatchObject({ presets: THREE, presetId: DEEP_WORK.id })
  })

  it('with nothing changed, a later read by Try again is all it takes', async () => {
    const tab = await aTab(cantRead)
    tab.storage.trouble.savesFail = true
    tab.timer.setTaskName('R')
    await tab.log.settled()
    Object.assign(tab.storage.trouble, { savesFail: false })
    // Saving works again, reading doesn't: the timer is saved, and still names Deep work.
    await tab.log.tryAgain()
    await tab.log.settled()
    expect(await stored()).toMatchObject({ presets: THREE, presetId: DEEP_WORK.id })
    expect(tab.log.getSnapshot().presetsUnread).toBe(true)
  })
})

describe('a preset change that can’t be saved (U3)', () => {
  it('stays, and the next step saves it, once', async () => {
    const tab = await aTab()
    tab.storage.trouble.savesFail = true
    change(tab, { focusMinutes: 60 })
    await tab.log.settled()
    expect(stateOf(tab).preset.focusMinutes).toBe(60)
    expect(savingTrouble(tab.log.getSnapshot())).toBe('timer')
    expect((await stored()).presets).toEqual(THREE)

    tab.storage.trouble.savesFail = false
    tab.timer.setTaskName('R')
    await tab.log.settled()
    expect(savingTrouble(tab.log.getSnapshot())).toBeNull()
    tab.timer.setTaskName('Re')
    await tab.log.settled()
    expect(tab.storage.saved.map(({ presets }) => presets.map(({ name }) => name))).toEqual([['Deep work'], []])
    expect(stateOf(await reloaded(tab)).preset.focusMinutes).toBe(60)
  })

  it('or Try again does, once', async () => {
    const tab = await aTab()
    tab.storage.trouble.savesFail = true
    change(tab, { name: 'Deeper' })
    tab.timer.deletePreset(SHORT.id)
    await tab.log.settled()
    tab.storage.trouble.savesFail = false
    await tab.log.tryAgain()
    await tab.log.settled()
    expect(tab.storage.saved.map(({ presets }) => presets.map(({ name, deleted }) => [name, deleted]))).toEqual([
      [
        ['Deeper', false],
        ['Short', true],
      ],
    ])
    expect(names(await reloaded(tab))).toEqual(['Pomodoro', 'Deeper'])
  })
})

describe('Use here (O6, N2)', () => {
  it('brings a changed preset, and drops a one-off length and what was open on it', async () => {
    const a = tabNamed('a')
    await settle(a)
    const b = tabNamed('b')
    await settle(a, b)
    change(a, { focusMinutes: 60 })
    a.timer.editLength(40)
    a.timer.holdField(() => change(a, { name: 'Deeper' }))
    b.log.askForTimer()
    await settle(a, b)
    // The field that was open in the other tab was finished first.
    expect([names(b), inUse(b), b.timer.getSnapshot().view.plannedMinutes, stateOf(b).justOnce]).toEqual([['Pomodoro', 'Deeper', 'Short'], 'Deeper', 60, undefined])
    expect((await stored()).presets[1]).toMatchObject({ name: 'Deeper', focusMinutes: 60 })
  })
})
