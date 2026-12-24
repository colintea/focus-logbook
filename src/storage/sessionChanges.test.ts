import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { type IDBPDatabase, openDB } from 'idb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FakeChannels, FakeLocks, FakeTimeouts } from '../testing/fakeTabs.ts'
import { type Clock, completeFocus, MINUTE, openedTab, openTab, sessionOn, type Tab, type TabOptions, toronto } from '../testing/logHarness.ts'
import { ADDED_AT } from '../testing/presets.ts'
import { asVersion5Session } from '../testing/sessions.ts'
import { AZ_104, WRITING } from '../testing/tags.ts'
import type { SessionRecord } from '../timer/session.ts'
import type { SessionChange } from '../timer/sessionChange.ts'
import { DB_NAME, DB_VERSION, type LogbookStorage, openLogbook } from './db.ts'
import type { OpenEvents } from './sessionLog.ts'

// Spec 3.5 and 14, "Changing finished sessions" (D-148): a session's name,
// tag, note and deleted flag can change, in one transaction, and every tab
// follows; nothing else about it can.

const AT_9 = toronto('2026-12-10', '09:00')
const TODAY = '2026-12-10'
const ID = (n: number): string => `3f2c9a4e-0000-4000-8000-00000000000${n}`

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

/** Stores session records as they are. */
function preload(...records: readonly unknown[]): Promise<void> {
  return withDatabase(async (db) => {
    for (const record of records) {
      await db.put('sessions', record)
    }
  })
}

const savedSessions = (): Promise<unknown[]> => withDatabase((db) => db.getAll('sessions'))

let locks: FakeLocks
let channels: FakeChannels
let timeouts: FakeTimeouts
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

/** Every message posted so far, with the tab that sent each. */
const messages = () => channels.posted.map(({ tab, message }) => ({ tab, message }))

describe('changeSession (S6)', () => {
  it('writes the four fields it is given and the time of the change, and settles with the session as it is now', async () => {
    const session = sessionOn(ID(1), TODAY)
    const other = sessionOn(ID(2), TODAY)
    await preload(session, other)
    const tab = await openedTab({ clock })
    clock.now += 90 * MINUTE + 250

    const change = { taskName: 'Plan the week', tagId: WRITING.id, note: ' - one\n', deleted: false }
    const result = await tab.log.changeSession(ID(1), change)

    const changed = { ...session, ...change, changedAt: '2026-12-10T15:30:00.000Z' }
    expect(result).toEqual({ type: 'applied', session: changed })
    expect(await savedSessions()).toEqual([changed, other])
    expect(tab.log.getSnapshot().sessions).toEqual([changed, other])
  })

  it('writes nothing else, even if the caller passes more: a changed start stays out', async () => {
    const session = sessionOn(ID(1), TODAY)
    await preload(session)
    const tab = await openedTab({ clock })
    const more = { note: 'Ask Sam', startedAt: '2026-01-01T09:00:00.000Z', outcome: 'stopped_early', focusedSeconds: 60 } as SessionChange
    expect(await tab.log.changeSession(ID(1), more)).toMatchObject({ type: 'applied' })
    expect(await savedSessions()).toEqual([{ ...session, note: 'Ask Sam', changedAt: '2026-12-10T14:00:00.000Z' }])
  })

  it('reads the stored record again: a change another tab made meanwhile is kept', async () => {
    const session = sessionOn(ID(1), TODAY)
    await preload(session)
    const tab = await openedTab({ clock })
    // Not told about it: written around the app.
    await preload({ ...session, taskName: 'Renamed elsewhere' })
    await tab.log.changeSession(ID(1), { note: 'Mine' })
    expect(await savedSessions()).toMatchObject([{ taskName: 'Renamed elsewhere', note: 'Mine' }])
  })

  it.each<[string, string, SessionChange, string]>([
    ['an unknown ID', ID(9), { note: 'x' }, 'unknown'],
    ['a stored record that fails its checks', ID(2), { note: 'x' }, 'stretch_sum'],
    ['a name over 120 characters', ID(1), { taskName: 'a'.repeat(121) }, 'task_name'],
    ['a note over 100,000 characters', ID(1), { note: 'a'.repeat(100_001) }, 'note'],
    ['a tag that is not an ID', ID(1), { tagId: 'Writing' }, 'tag_id'],
  ])('%s: nothing is written, no tab is told, and the caller hears why', async (_what, id, change, reason) => {
    const records = [sessionOn(ID(1), TODAY), { ...sessionOn(ID(2), TODAY), focusedSeconds: 1200 }]
    await preload(...records)
    const tab = tabNamed('A')
    await settle(tab)
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const sent = messages().length

    expect(await tab.log.changeSession(id, change)).toEqual({ type: 'refused', reason })

    expect(await savedSessions()).toEqual(records)
    expect(messages()).toHaveLength(sent)
  })

  it('a change that changes nothing writes nothing and sends nothing', async () => {
    const session = { ...sessionOn(ID(1), TODAY), taskName: 'Reply to emails', tagId: AZ_104.id }
    await preload(session, asVersion5Session(sessionOn(ID(2), TODAY)))
    const before = await savedSessions()
    const tab = tabNamed('A')
    await settle(tab)
    const sent = messages().length

    expect(await tab.log.changeSession(ID(1), { taskName: 'Reply to emails', tagId: AZ_104.id, note: '', deleted: false })).toEqual({ type: 'unchanged' })
    expect(await tab.log.changeSession(ID(2), { taskName: '', note: '', deleted: false })).toEqual({ type: 'unchanged' })
    expect(await tab.log.changeSession(ID(1), {})).toEqual({ type: 'unchanged' })

    expect(await savedSessions()).toEqual(before)
    expect(messages()).toHaveLength(sent)
  })

  it('a save that fails, and a tab with no database, change nothing and say so', async () => {
    const session = sessionOn(ID(1), TODAY)
    await preload(session)
    const failing = tabNamed('A', {
      open: async (events: OpenEvents): Promise<LogbookStorage> => {
        const real = await openLogbook(events)
        return {
          ...real,
          changeSession: async (id, decide) =>
            real.changeSession(id, (stored) => {
              decide(stored)
              throw new DOMException('No room.', 'QuotaExceededError')
            }),
        }
      },
    })
    await settle(failing)
    const sent = messages().length
    expect(await failing.log.changeSession(ID(1), { deleted: true })).toEqual({ type: 'failed' })
    expect(messages()).toHaveLength(sent)
    expect(failing.log.getSnapshot().sessions).toEqual([session])

    const without = await openedTab({ clock, open: () => Promise.reject(new Error('No database.')) })
    expect(await without.log.changeSession(ID(1), { deleted: true })).toEqual({ type: 'failed' })
    expect(await savedSessions()).toEqual([session])
  })

  it('deleting the only session of a day hides it from every number and breaks the streak; Undo restores both (S5)', async () => {
    const days = ['2026-12-08', '2026-12-09', TODAY]
    await preload(...days.map((day, index) => sessionOn(ID(index + 1), day)))
    const tab = await openedTab({ clock })
    const numbers = () => {
      const { todaySeconds, todaySessions, weekSeconds, streak, sessions } = tab.log.getSnapshot()
      return { todaySeconds, todaySessions, weekSeconds, streak, listed: sessions?.length }
    }
    const before = numbers()
    expect(before).toEqual({ todaySeconds: 1500, todaySessions: 1, weekSeconds: 4500, streak: { days: 3, state: 'going' }, listed: 3 })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)

    await tab.log.changeSession(ID(2), { deleted: true })
    expect(numbers()).toEqual({ todaySeconds: 1500, todaySessions: 1, weekSeconds: 3000, streak: { days: 1, state: 'going' }, listed: 2 })
    await tab.log.changeSession(ID(3), { deleted: true })
    expect(numbers()).toMatchObject({ todaySeconds: 0, todaySessions: 0, weekSeconds: 1500, listed: 1 })
    // Kept, with the flag set, and nothing is wrong with them.
    expect(await savedSessions()).toHaveLength(3)
    expect(warn).not.toHaveBeenCalled()

    await tab.log.changeSession(ID(2), { deleted: false })
    await tab.log.changeSession(ID(3), { deleted: false })
    expect(numbers()).toEqual(before)
  })
})

describe('every tab follows a change (S7, D-148)', () => {
  it('the tab that changed it sends the data-free session_saved message, and both read the sessions again', async () => {
    const session = sessionOn(ID(1), TODAY)
    await preload(session)
    const a = tabNamed('A')
    await settle(a)
    const b = tabNamed('B')
    await settle(a, b)
    expect([a, b].map((tab) => tab.log.getSnapshot().todaySeconds)).toEqual([1500, 1500])
    const sent = messages().length

    // From the tab that doesn't run the timer.
    expect(b.log.getSnapshot().tab).toBe('waiting')
    await b.log.changeSession(ID(1), { taskName: 'marker-7d21', deleted: true })
    await settle(a, b)

    expect(messages().slice(sent)).toEqual([{ tab: 'B', message: { type: 'session_saved' } }])
    for (const tab of [a, b]) {
      expect(tab.log.getSnapshot()).toMatchObject({ sessions: [], todaySeconds: 0, todaySessions: 0 })
    }

    await a.log.changeSession(ID(1), { deleted: false })
    await settle(a, b)
    expect(messages().slice(sent)).toEqual([
      { tab: 'B', message: { type: 'session_saved' } },
      { tab: 'A', message: { type: 'session_saved' } },
    ])
    for (const tab of [a, b]) {
      expect(tab.log.getSnapshot()).toMatchObject({ sessions: [{ id: ID(1), taskName: 'marker-7d21' }], todaySeconds: 1500 })
    }
  })

  it('the timer and its dots stay as they are when a session is deleted', async () => {
    const tab = await openedTab({ clock })
    completeFocus(tab)
    await tab.log.settled()
    const { state, view } = tab.timer.getSnapshot()
    expect(view.dots).toBe(1)
    const [session] = (await savedSessions()) as SessionRecord[]
    await tab.log.changeSession(session.id, { deleted: true })
    expect(tab.timer.getSnapshot().state).toBe(state)
    expect(tab.timer.getSnapshot().view.dots).toBe(1)
  })
})
