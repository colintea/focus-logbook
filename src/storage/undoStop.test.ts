import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { openDB } from 'idb'
import { beforeEach, describe, expect, it } from 'vitest'
import { FakeChannels, FakeLocks, FakeTimeouts } from '../testing/fakeTabs.ts'
import { type Clock, freshTimerOf, MINUTE, openedTab, openTab, type Tab, toronto } from '../testing/logHarness.ts'
import { type SavedTimer, toSavedTimer } from '../timer/savedTimer.ts'
import type { SessionRecord } from '../timer/session.ts'
import { DB_NAME, DB_VERSION, TIMER_KEY } from './db.ts'

// Undo after an early stop (D-149, D-174) and what is saved: the saved timer
// follows (U6), and a reload or Use here ends the chance (U4). The rules
// themselves are in src/timer/undoStop.test.ts.

let clock: Clock

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory()
  clock = { now: toronto('2026-12-10', '09:00') }
})

async function stored(): Promise<{ readonly timer: SavedTimer; readonly sessions: readonly SessionRecord[] }> {
  const db = await openDB(DB_NAME)
  try {
    return { timer: (await db.get('timer', TIMER_KEY)) as SavedTimer, sessions: (await db.getAll('sessions')) as SessionRecord[] }
  } finally {
    db.close()
  }
}

/** Ten minutes of focus, then Stop with Undo on offer. */
function stopAtTen({ timer }: Pick<Tab, 'timer'>): void {
  timer.act('start')
  clock.now += 10 * MINUTE
  timer.stopWithUndo()
}

describe('the saved timer follows Stop and Undo (U6)', () => {
  it('after the stop it hasn’t started, after Undo it is the paused one, and neither saves a session', async () => {
    const tab = await openedTab({ clock })
    stopAtTen(tab)
    await tab.log.settled()
    expect(await stored()).toEqual({ timer: toSavedTimer(freshTimerOf(tab), clock.now), sessions: [] })

    clock.now += MINUTE
    expect(tab.timer.undoStop()).toBe(true)
    await tab.log.settled()
    expect(await stored()).toEqual({ timer: toSavedTimer(tab.timer.getSnapshot().state, clock.now), sessions: [] })
    expect((await stored()).timer.state.timer.countdown).toMatchObject({ status: 'paused', startedAt: '2026-12-10T14:00:00.000Z', pausedAt: '2026-12-10T14:10:00.000Z' })
  })

  it('a reload after Undo keeps the session, which can then be finished and saved', async () => {
    const tab = await openedTab({ clock })
    stopAtTen(tab)
    tab.timer.undoStop()
    await tab.log.settled()

    const reloaded = await openedTab({ clock })
    expect(reloaded.timer.getSnapshot().view).toMatchObject({ mode: 'focus', status: 'paused', elapsedSeconds: 600 })
    reloaded.timer.act('resume')
    clock.now += 15 * MINUTE
    reloaded.timer.tick()
    await reloaded.log.settled()
    expect((await stored()).sessions).toMatchObject([{ outcome: 'completed', focusedSeconds: 1500, startedAt: '2026-12-10T14:00:00.000Z' }])
  })
})

describe('what ends the chance (U4)', () => {
  it('a reload', async () => {
    const tab = await openedTab({ clock })
    stopAtTen(tab)
    await tab.log.settled()
    const reloaded = await openedTab({ clock })
    const before = reloaded.timer.getSnapshot()
    expect(reloaded.timer.undoStop()).toBe(false)
    expect(reloaded.timer.getSnapshot()).toBe(before)
    expect(before.view).toMatchObject({ mode: 'focus', status: 'idle' })
  })

  it('Use here in another tab, in both of them, and when the timer comes back', async () => {
    const locks = new FakeLocks()
    const channels = new FakeChannels()
    const timeouts = new FakeTimeouts()
    const tabNamed = (name: string): Tab =>
      openTab({ clock, tabs: { locks: locks.forTab(name), openChannel: channels.forTab(name), after: timeouts.after, databaseVersion: DB_VERSION } })
    const settle = async (...tabs: Tab[]): Promise<void> => {
      for (let round = 0; round < 5; round++) {
        await new Promise((resolve) => setTimeout(resolve, 0))
        await Promise.all(tabs.map((tab) => tab.log.settled()))
      }
    }
    const a = tabNamed('A')
    await settle(a)
    const b = tabNamed('B')
    await settle(a, b)
    stopAtTen(a)
    b.log.askForTimer()
    await settle(a, b)
    expect([a, b].map((tab) => tab.timer.getSnapshot().loaded)).toEqual([false, true])
    expect(a.timer.undoStop()).toBe(false)
    expect(b.timer.undoStop()).toBe(false)

    a.log.askForTimer()
    await settle(a, b)
    expect(a.timer.getSnapshot()).toMatchObject({ loaded: true, view: { status: 'idle' } })
    expect(a.timer.undoStop()).toBe(false)
  })
})
