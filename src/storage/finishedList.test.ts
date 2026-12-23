import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { aroundCard } from '../shell/aroundCard.ts'
import { type FinishedList, finishedList } from '../stats/finished.ts'
import { FakeChannels, FakeLocks, FakeTimeouts } from '../testing/fakeTabs.ts'
import { type Clock, completeFocus, focusThenStop, MINUTE, openTab, SECOND, type Tab, type TabOptions, toronto } from '../testing/logHarness.ts'
import { DB_VERSION, type LogbookStorage, openLogbook } from './db.ts'
import { type OpenEvents, timerPagePhase } from './sessionLog.ts'

// Slice R3b (D-175): the Finished list as the Today page works it out from a
// real session log, on an in-memory database. The numbers in the names (L1 to
// M2) are the checks in the slice's plan.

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
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})

afterEach(() => {
  vi.restoreAllMocks()
})

/** The real database, counting the reads of the sessions; while `failing`, no save works. */
function watchedStorage() {
  const control = {
    failing: false,
    reads: 0,
    open: async (events: OpenEvents): Promise<LogbookStorage> => {
      const storage = await openLogbook({ ...events, now: () => clock.now })
      return {
        ...storage,
        readSessions: () => {
          control.reads += 1
          return storage.readSessions()
        },
        saveStep: (step) => (control.failing ? Promise.reject(new DOMException('The disk is full.', 'QuotaExceededError')) : storage.saveStep(step)),
      }
    },
  }
  return control
}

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

/** The Today page open in a tab: it follows every change of the session log and the timer, as the page does. */
function todayPage({ log, timer }: Tab) {
  let list: FinishedList | null = null
  let made = 0
  /** The joined rows of every list there has been, in order. */
  const joins: string[][] = []
  const names = (ids: (id: string) => boolean): string[] => (list?.rows ?? []).filter((row) => ids(row.id)).map((row) => row.name)
  const around = () => {
    const storage = log.getSnapshot()
    return aroundCard(storage, timerPagePhase(storage, timer.getSnapshot().loaded))
  }
  const follow = (): void => {
    const { tags, lastReadTags } = log.getSnapshot()
    const { sessions } = around()
    const last = list
    list = finishedList(last, sessions === null ? null : { sessions, today: timer.getSnapshot().view.today, tags, lastReadTags, locale: 'en-US' })
    if (list !== last) {
      made += 1
      joins.push(names((id) => list?.joined.has(id) ?? false))
    }
  }
  follow()
  log.subscribe(follow)
  timer.subscribe(follow)
  return {
    rows: () => (list === null ? null : names(() => true)),
    joined: () => names((id) => list?.joined.has(id) ?? false),
    line: () => around().line,
    message: () => around().message,
    /** How many lists were worked out. */
    made: () => made,
    joins,
  }
}

/** One 25-minute session named `name`, run to its end. */
function finish(tab: Tab, name: string): void {
  tab.timer.setTaskName(name)
  completeFocus(tab)
}

describe('the Finished list and the session log', () => {
  it('a session is in it once it is saved, not while it runs, and with it the total and the line (L1, E1, E5)', async () => {
    const tab = tabNamed('A')
    const page = todayPage(tab)
    expect(page.rows()).toBeNull()
    await settle(tab)
    expect(page.rows()).toEqual([])
    expect(page.line()).toEqual({ kind: 'first_visit' })

    tab.timer.setTaskName('Write')
    tab.timer.act('start')
    clock.now += 20 * MINUTE
    tab.timer.tick()
    await settle(tab)
    expect(page.rows()).toEqual([])
    expect(page.line()).toEqual({ kind: 'first_visit' })

    clock.now += 5 * MINUTE
    tab.timer.tick()
    // It has ended, and isn't saved yet.
    expect(page.rows()).toEqual([])
    await settle(tab)
    expect(page.rows()).toEqual(['Write'])
    expect(page.joined()).toEqual(['Write'])
    expect(page.line()).toBeNull()
    expect(tab.log.getSnapshot().todaySeconds).toBe(25 * 60)
  })

  it('14:59 doesn’t join it, and 15:00 does', async () => {
    const tab = tabNamed('A')
    const page = todayPage(tab)
    await settle(tab)
    focusThenStop(tab, 15 * 60 - 1)
    await settle(tab)
    expect(page.rows()).toEqual([])
    focusThenStop(tab, 15 * 60)
    await settle(tab)
    expect(page.rows()).toEqual(['Focus'])
  })

  it('a save that fails puts nothing in it; the retry does (L1)', async () => {
    const storage = watchedStorage()
    const tab = tabNamed('A', { open: storage.open })
    const page = todayPage(tab)
    await settle(tab)
    storage.failing = true
    finish(tab, 'Write')
    await settle(tab)
    expect(page.rows()).toEqual([])
    // The message about it wins over the line (E4).
    expect(page.message()).not.toBeNull()
    expect(page.line()).toBeNull()

    storage.failing = false
    tab.timer.act('start')
    await settle(tab)
    expect(page.rows()).toEqual(['Write'])
    expect(page.joined()).toEqual(['Write'])
    expect(page.message()).toBeNull()
  })

  it('at midnight it empties with no new read, in the tab with the timer and in one without; nothing joins (M1, M3)', async () => {
    const a = tabNamed('A')
    await settle(a)
    finish(a, 'Write')
    await settle(a)
    const storage = watchedStorage()
    const b = tabNamed('B', { open: storage.open })
    const [pageA, pageB] = [todayPage(a), todayPage(b)]
    await settle(a, b)
    expect([pageA.rows(), pageB.rows()]).toEqual([['Write'], ['Write']])
    const { reads } = storage

    // The timer store ticks at least once a minute in every tab (TimerProvider).
    clock.now = toronto('2026-12-11', '00:00') + 30 * SECOND
    a.timer.tick()
    b.timer.tick()
    // At once, before any storage work runs.
    expect([pageA.rows(), pageB.rows()]).toEqual([[], []])
    expect([pageA.joined(), pageB.joined()]).toEqual([[], []])
    expect(b.log.getSnapshot().todaySeconds).toBe(0)
    await settle(a, b)
    expect(storage.reads).toBe(reads)
  })

  it('a session from 23:50 that ends at 00:15 isn’t in the new day’s, and leaves the reminder (M2, E5)', async () => {
    clock.now = toronto('2026-12-09', '20:00')
    const tab = tabNamed('A')
    const page = todayPage(tab)
    await settle(tab)
    finish(tab, 'Yesterday')
    await settle(tab)
    clock.now = toronto('2026-12-10', '23:50')
    tab.timer.tick()
    await settle(tab)
    finish(tab, 'Late')
    await settle(tab)

    expect(tab.timer.getSnapshot().view.today).toBe('2026-12-11')
    expect(tab.log.getSnapshot().sessions).toHaveLength(2)
    expect(page.rows()).toEqual([])
    expect(tab.log.getSnapshot().todaySeconds).toBe(0)
    expect(page.line()).toEqual({ kind: 'streak', days: '2 days' })
  })

  it('is worked out at a read and not at a tick (L7)', async () => {
    const tab = tabNamed('A')
    const page = todayPage(tab)
    await settle(tab)
    tab.timer.act('start')
    await settle(tab)
    const made = page.made()
    for (let second = 0; second < 90; second += 1) {
      clock.now += SECOND
      tab.timer.tick()
    }
    await settle(tab)
    expect(page.made()).toBe(made)
  })

  it('a session that ended while the app was closed joins right after the page opens, and the next read leaves it joined (L8, S8)', async () => {
    const first = tabNamed('A')
    await settle(first)
    finish(first, 'Before')
    first.timer.act('skip')
    first.timer.setTaskName('Meanwhile')
    first.timer.act('start')
    await settle(first)
    first.stop()
    await settle(first)

    clock.now += 40 * MINUTE
    const storage = watchedStorage()
    const again = tabNamed('A2', { open: storage.open })
    const page = todayPage(again)
    await settle(again)
    // The open's read, the one after the save, and the one that ends the load.
    expect(storage.reads).toBe(3)
    expect(page.rows()).toEqual(['Meanwhile', 'Before'])
    expect(page.joins.map((names) => names.join())).toEqual(expect.arrayContaining(['Meanwhile']))
    // Once joined, no later list lets go of it.
    expect(page.joins.slice(page.joins.findIndex((names) => names.length > 0)).every((names) => names.join() === 'Meanwhile')).toBe(true)
    expect(page.joined()).toEqual(['Meanwhile'])
  })

  it('a later read that fails hides it, with the total; the next one that works brings it back, and nothing drops in (R4: L1)', async () => {
    const failing = { reads: false }
    const tab = tabNamed('A', {
      open: async (events) => {
        const storage = await openLogbook({ ...events, now: () => clock.now })
        return { ...storage, readSessions: () => (failing.reads ? Promise.reject(new DOMException('Can’t read.', 'UnknownError')) : storage.readSessions()) }
      },
    })
    const page = todayPage(tab)
    await settle(tab)
    finish(tab, 'Write')
    await settle(tab)
    expect(page.rows()).toEqual(['Write'])

    failing.reads = true
    finish(tab, 'Read')
    await settle(tab)
    expect(page.rows()).toBeNull()
    expect(page.line()).toBeNull()
    expect(tab.log.getSnapshot().todaySeconds).toBeNull()
    failing.reads = false
    finish(tab, 'Plan')
    await settle(tab)
    expect(page.rows()).toEqual(['Plan', 'Read', 'Write'])
    expect(page.joined()).toEqual([])
    expect(tab.log.getSnapshot().todaySeconds).toBe(3 * 25 * 60)
  })

  it('out of date with the timer, it has only what finished there and isn’t saved, and the next one drops in (R4: O2)', async () => {
    const control: { events?: OpenEvents } = {}
    const tab = tabNamed('A', {
      open: (events) => {
        control.events = events
        return openLogbook({ ...events, now: () => clock.now })
      },
    })
    const page = todayPage(tab)
    await settle(tab)
    finish(tab, 'Saved')
    await settle(tab)
    expect(page.rows()).toEqual(['Saved'])
    tab.timer.act('skip')
    tab.timer.setTaskName('Unsaved')
    tab.timer.act('start')
    await settle(tab)

    control.events?.onClosed('newer_version')
    await settle(tab)
    expect(page.rows()).toEqual([])
    clock.now += 25 * MINUTE
    tab.timer.tick()
    await settle(tab)
    expect(page.rows()).toEqual(['Unsaved'])
    expect(page.joined()).toEqual(['Unsaved'])
    expect(page.line()).toBeNull()
  })

  it('one finished in another tab joins here too', async () => {
    const a = tabNamed('A')
    await settle(a)
    const b = tabNamed('B')
    const page = todayPage(b)
    await settle(a, b)
    expect(page.rows()).toEqual([])
    finish(a, 'Over there')
    await settle(a, b)
    expect(page.rows()).toEqual(['Over there'])
    expect(page.joined()).toEqual(['Over there'])
  })
})
