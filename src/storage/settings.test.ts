import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { type IDBPDatabase, openDB } from 'idb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FakeChannels, FakeLocks, FakeTimeouts } from '../testing/fakeTabs.ts'
import { type Clock, MINUTE, openedTab, openTab, type Tab, type TabOptions, toronto } from '../testing/logHarness.ts'
import { ADDED_AT } from '../testing/presets.ts'
import { DEFAULT_SETTINGS, settingsInEffect } from '../timer/settings.ts'
import { DB_NAME, DB_VERSION, type LogbookStorage, openLogbook } from './db.ts'
import type { OpenEvents } from './sessionLog.ts'

// Spec 14, "Settings" and "Shortcuts setting" (D-114, D-115): both start on;
// a stored value that isn't true or false is ignored (the default used, the
// record kept and never logged); a change is saved and survives a reload;
// another tab shows it without a reload; a failed save changes nothing; while
// settings can't be read, the last values read (or the defaults) apply. A
// missing record means the default and is never written.

/** 09:00:00.750 in Toronto: a clock with milliseconds, so a stored time must be rounded down (spec 10.1). */
const AT_9 = toronto('2026-12-10', '09:00') + 750

/** Something only a broken record holds, so a test can check it never reaches the console. */
const MARKER = 'marker-5e77'

async function withDatabase<T>(action: (db: IDBPDatabase) => Promise<T>): Promise<T> {
  ;(await openLogbook({ now: () => ADDED_AT })).close()
  const db = await openDB(DB_NAME)
  try {
    return await action(db)
  } finally {
    db.close()
  }
}

/** Every setting record exactly as stored. */
function storedSettings(): Promise<unknown[]> {
  return withDatabase((db) => db.getAll('settings'))
}

/** Stores setting records as they are, as an earlier visit or someone in the Console would. */
function writeSettings(records: readonly unknown[]): Promise<void> {
  return withDatabase(async (db) => {
    for (const record of records) {
      await db.put('settings', record)
    }
  })
}

function watchConsole() {
  return (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) => vi.spyOn(console, method).mockImplementation(() => undefined))
}

const consoleCalls = (logged: ReturnType<typeof watchConsole>) => logged.flatMap((spy) => spy.mock.calls)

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

function tabNamed(name: string, options: TabOptions = {}): Tab {
  return openTab({ clock, tabs: { locks: locks.forTab(name), openChannel: channels.forTab(name), after: timeouts.after, databaseVersion: DB_VERSION }, ...options })
}

async function settle(...tabs: Tab[]): Promise<void> {
  for (let round = 0; round < 5; round++) {
    await new Promise((resolve) => setTimeout(resolve, 0))
    await Promise.all(tabs.map((tab) => tab.log.settled()))
  }
}

const settingsNotices = () => channels.posted.filter(({ message }) => (message as { readonly type?: unknown }).type === 'settings_changed')

/** The real database for one tab, kept hold of, so a test can make that tab step aside, or its setting saves fail. */
function storageHandle() {
  let events: OpenEvents | undefined
  let storage: LogbookStorage | undefined
  const control = { failSaves: false, failReads: false }
  return {
    control,
    open: async (opened: OpenEvents): Promise<LogbookStorage> => {
      events = opened
      const real = await openLogbook({ ...opened, now: () => clock.now })
      storage = real
      return {
        ...real,
        saveSetting: async (record) => {
          if (control.failSaves) {
            throw new DOMException('The disk is full.', 'QuotaExceededError')
          }
          return real.saveSetting(record)
        },
        readSettings: async () => {
          if (control.failReads) {
            throw new DOMException('The read failed.', 'UnknownError')
          }
          return real.readSettings()
        },
      }
    },
    stepAside: () => {
      storage?.close()
      events?.onClosed('newer_version')
    },
  }
}

describe('settings in every tab (D-81, D-114)', () => {
  it('a fresh device: both settings on, and nothing is written, not even after a timer step', async () => {
    const tab = await openedTab({ clock })
    expect(tab.log.getSnapshot()).toMatchObject({ settings: DEFAULT_SETTINGS, lastReadSettings: DEFAULT_SETTINGS, settingsPending: false })
    tab.timer.act('start')
    clock.now += MINUTE
    tab.timer.act('pause')
    await tab.log.settled()
    expect(await storedSettings()).toEqual([])
  })

  it('the settings are read before the timer loads, so the shortcuts setting is known when the timer shows', async () => {
    await writeSettings([{ name: 'keyboardShortcuts', value: false, updatedAt: '2026-12-09T10:00:00.000Z' }])
    const seenAtLoad: unknown[] = []
    const tab = openTab({ clock })
    const unsubscribe = tab.timer.subscribe(() => {
      if (tab.timer.getSnapshot().loaded && seenAtLoad.length === 0) {
        seenAtLoad.push(tab.log.getSnapshot().settings)
      }
    })
    await tab.log.settled()
    unsubscribe()
    expect(seenAtLoad).toEqual([{ chime: true, keyboardShortcuts: false }])
  })

  it('a change is saved as its own record, time rounded down to the second, applies here at once and survives a reload; the other setting stays unwritten', async () => {
    const tab = await openedTab({ clock })
    expect(await tab.log.changeSetting('keyboardShortcuts', false)).toEqual({ type: 'applied' })
    expect(tab.log.getSnapshot().settings).toEqual({ chime: true, keyboardShortcuts: false })
    expect(await storedSettings()).toEqual([{ name: 'keyboardShortcuts', value: false, updatedAt: '2026-12-10T14:00:00.000Z' }])

    // A reload: React's cleanup doesn't run, and a new tab reads what is stored.
    const reloaded = await openedTab({ clock })
    expect(reloaded.log.getSnapshot().settings).toEqual({ chime: true, keyboardShortcuts: false })

    clock.now += MINUTE
    expect(await reloaded.log.changeSetting('keyboardShortcuts', true)).toEqual({ type: 'applied' })
    expect(await storedSettings()).toEqual([{ name: 'keyboardShortcuts', value: true, updatedAt: '2026-12-10T14:01:00.000Z' }])
  })

  it('another tab shows a change without a reload: the tab that made it tells the others, with no data, and every tab reads the settings again', async () => {
    const a = tabNamed('A')
    const b = tabNamed('B')
    await settle(a, b)
    expect(b.log.getSnapshot().tab).toBe('waiting')
    const reads = { a: vi.spyOn(IDBObjectStore.prototype, 'getAll') }

    expect(await b.log.changeSetting('keyboardShortcuts', false)).toEqual({ type: 'applied' })
    await settle(a, b)

    expect(settingsNotices()).toEqual([{ tab: 'B', message: { type: 'settings_changed' } }])
    for (const tab of [a, b]) {
      expect(tab.log.getSnapshot().settings).toEqual({ chime: true, keyboardShortcuts: false })
      expect(settingsInEffect(tab.log.getSnapshot()).keyboardShortcuts).toBe(false)
    }
    // Both read the store again: B after its own save, A on the notice.
    expect(reads.a.mock.contexts.filter((store) => (store as IDBObjectStore).name === 'settings')).toHaveLength(2)

    // And back on, from the tab running the timer.
    expect(await a.log.changeSetting('keyboardShortcuts', true)).toEqual({ type: 'applied' })
    await settle(a, b)
    expect(b.log.getSnapshot().settings).toEqual(DEFAULT_SETTINGS)
  })

  it('a notice is only a cue: data in it is never used; the settings come from the database', async () => {
    const a = tabNamed('A')
    await settle(a)
    channels.forTab('elsewhere')().postMessage({ type: 'settings_changed', settings: { keyboardShortcuts: false }, keyboardShortcuts: false })
    await settle(a)
    expect(a.log.getSnapshot().settings).toEqual(DEFAULT_SETTINGS)
  })

  it('a read that finds nothing new keeps the same snapshot object, so nothing re-renders', async () => {
    const a = tabNamed('A')
    await settle(a)
    const before = a.log.getSnapshot()
    channels.forTab('elsewhere')().postMessage({ type: 'settings_changed' })
    await settle(a)
    expect(a.log.getSnapshot()).toBe(before)
  })
})

describe('stored settings that fail a check (spec 9, D-114)', () => {
  it('a value that is the string "false" is ignored: the default applies, the record stays stored, and the console names the check, never the record', async () => {
    const broken = { name: 'keyboardShortcuts', value: 'false', updatedAt: '2026-12-09T10:00:00.000Z', note: MARKER }
    await writeSettings([broken, { name: 'chime', value: false, updatedAt: '2026-12-09T10:00:00.000Z' }])
    const logged = watchConsole()

    const tab = await openedTab({ clock })

    expect(tab.log.getSnapshot().settings).toEqual({ chime: false, keyboardShortcuts: true })
    expect(logged[2].mock.calls).toEqual([['A saved setting was ignored: it failed the "value" check.']])
    expect(JSON.stringify(consoleCalls(logged))).not.toContain(MARKER)
    expect(JSON.stringify(consoleCalls(logged))).not.toContain("'false'")
    expect(await storedSettings()).toContainEqual(broken)
  })

  it('an unknown name is ignored the same way, and left stored', async () => {
    const unknown = { name: 'volume', value: false, updatedAt: '2026-12-09T10:00:00.000Z', note: MARKER }
    await writeSettings([unknown])
    const logged = watchConsole()
    const tab = await openedTab({ clock })
    expect(tab.log.getSnapshot().settings).toEqual(DEFAULT_SETTINGS)
    expect(logged[2].mock.calls).toEqual([['A saved setting was ignored: it failed the "name" check.']])
    expect(JSON.stringify(consoleCalls(logged))).not.toContain(MARKER)
    expect(await storedSettings()).toEqual([unknown])
  })

  it('a change to that setting replaces the broken record with a good one', async () => {
    await writeSettings([{ name: 'keyboardShortcuts', value: 'false', updatedAt: '2026-12-09T10:00:00.000Z' }])
    watchConsole()
    const tab = await openedTab({ clock })
    expect(await tab.log.changeSetting('keyboardShortcuts', false)).toEqual({ type: 'applied' })
    expect(await storedSettings()).toEqual([{ name: 'keyboardShortcuts', value: false, updatedAt: '2026-12-10T14:00:00.000Z' }])
  })
})

describe('a change that can’t be saved (D-114)', () => {
  it('a failed save settles as failed: nothing is stored, no tab is told, and the settings stay as they were', async () => {
    const handle = storageHandle()
    const a = tabNamed('A', { open: handle.open })
    const b = tabNamed('B')
    await settle(a, b)
    handle.control.failSaves = true

    expect(await a.log.changeSetting('keyboardShortcuts', false)).toEqual({ type: 'failed' })
    await settle(a, b)

    expect(await storedSettings()).toEqual([])
    expect(settingsNotices()).toEqual([])
    expect(a.log.getSnapshot().settings).toEqual(DEFAULT_SETTINGS)

    // A retry that works.
    handle.control.failSaves = false
    expect(await a.log.changeSetting('keyboardShortcuts', false)).toEqual({ type: 'applied' })
    await settle(a, b)
    expect(b.log.getSnapshot().settings).toEqual({ chime: true, keyboardShortcuts: false })
  })
})

describe('while settings can’t be read (D-114)', () => {
  it('a tab that stepped aside keeps the last values read, and a change fails and saves nothing', async () => {
    const handle = storageHandle()
    const tab = tabNamed('A', { open: handle.open })
    await settle(tab)
    expect(await tab.log.changeSetting('keyboardShortcuts', false)).toEqual({ type: 'applied' })

    handle.stepAside()
    await settle(tab)

    expect(tab.log.getSnapshot()).toMatchObject({ settings: null, lastReadSettings: { chime: true, keyboardShortcuts: false } })
    expect(settingsInEffect(tab.log.getSnapshot())).toEqual({ chime: true, keyboardShortcuts: false })
    expect(await tab.log.changeSetting('keyboardShortcuts', true)).toEqual({ type: 'failed' })
    expect(await storedSettings()).toEqual([{ name: 'keyboardShortcuts', value: false, updatedAt: '2026-12-10T14:00:00.000Z' }])
    // A notice from another tab finds nothing to read.
    channels.forTab('elsewhere')().postMessage({ type: 'settings_changed' })
    await settle(tab)
    expect(tab.log.getSnapshot().settings).toBeNull()
  })

  it('with no database at all, the defaults apply and a change fails', async () => {
    const tab = await openedTab({
      clock,
      open: async () => {
        throw new DOMException('IndexedDB is not available.', 'InvalidStateError')
      },
    })
    expect(tab.log.getSnapshot()).toMatchObject({ status: 'unavailable', settings: null, lastReadSettings: null, settingsPending: false })
    expect(settingsInEffect(tab.log.getSnapshot())).toEqual(DEFAULT_SETTINGS)
    expect(await tab.log.changeSetting('chime', false)).toEqual({ type: 'failed' })
  })

  it('a read that fails: null, the console says so once, not at each try; the next read that works brings them back', async () => {
    const handle = storageHandle()
    const tab = tabNamed('A', { open: handle.open })
    await settle(tab)
    const logged = watchConsole()
    handle.control.failReads = true
    channels.forTab('elsewhere')().postMessage({ type: 'settings_changed' })
    channels.forTab('elsewhere')().postMessage({ type: 'settings_changed' })
    await settle(tab)
    expect(tab.log.getSnapshot()).toMatchObject({ settings: null, lastReadSettings: DEFAULT_SETTINGS })
    expect(logged[2].mock.calls).toEqual([["Couldn't read the saved settings."]])

    handle.control.failReads = false
    channels.forTab('elsewhere')().postMessage({ type: 'settings_changed' })
    await settle(tab)
    expect(tab.log.getSnapshot().settings).toEqual(DEFAULT_SETTINGS)
  })
})
