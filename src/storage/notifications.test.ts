import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { openDB } from 'idb'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { openedTab, toronto } from '../testing/logHarness.ts'
import { DB_NAME, type LogbookStorage, openLogbook } from './db.ts'
import type { OpenEvents } from './sessionLog.ts'

// Spec 8.1 and 14, "Alerts" (D-113): when Logbook asked for the notification
// permission is kept in the meta store, read before the timer loads so Start
// knows at once, in memory, whether to ask; asking marks it at once.

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory()
})

/** The meta store's notificationsAskedAt, read straight from the database. */
async function storedAskedAt(): Promise<unknown> {
  const db = await openDB(DB_NAME)
  try {
    return await db.get('meta', 'notificationsAskedAt')
  } finally {
    db.close()
  }
}

describe('when notifications were asked for (D-113)', () => {
  it('is unknown until the timer loads, then false on a device that was never asked', async () => {
    const tab = await openedTab()
    expect(tab.timer.getSnapshot().loaded).toBe(true)
    expect(tab.log.getSnapshot().notificationsAsked).toBe(false)
  })

  it('a mark shows at once, in memory, is saved in the meta store, and is read back after a reload', async () => {
    const tab = await openedTab({ at: toronto('2026-12-18', '09:00') })
    tab.log.markNotificationsAsked()
    // At once, before any storage work: a second Start in the same moment doesn't ask.
    expect(tab.log.getSnapshot().notificationsAsked).toBe(true)
    await tab.log.settled()
    expect(await storedAskedAt()).toBe('2026-12-18T14:00:00.000Z')
    tab.stop()
    await tab.log.settled()

    const reloaded = await openedTab()
    expect(reloaded.log.getSnapshot().notificationsAsked).toBe(true)
  })

  it('with no database, stays unknown (Start doesn’t ask), and a mark from Settings is kept in memory only', async () => {
    const tab = await openedTab({
      open: async () => {
        throw new DOMException('IndexedDB is not available.', 'InvalidStateError')
      },
    })
    expect(tab.timer.getSnapshot().loaded).toBe(true)
    expect(tab.log.getSnapshot().notificationsAsked).toBeNull()
    tab.log.markNotificationsAsked()
    await tab.log.settled()
    expect(tab.log.getSnapshot().notificationsAsked).toBe(true)
  })

  it('a meta store that can’t be read leaves it unknown, with a console warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const open = async (events: OpenEvents): Promise<LogbookStorage> => {
      const storage = await openLogbook(events)
      return {
        ...storage,
        notificationsAskedAt: async () => {
          throw new DOMException('Read failed.', 'UnknownError')
        },
      }
    }
    const tab = await openedTab({ open })
    expect(tab.log.getSnapshot().notificationsAsked).toBeNull()
    expect(warn).toHaveBeenCalledWith("Couldn't read when notifications were asked for.")
    warn.mockRestore()
  })

  it('a save that fails keeps the mark in memory for this page, with a console warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const open = async (events: OpenEvents): Promise<LogbookStorage> => {
      const storage = await openLogbook(events)
      return {
        ...storage,
        setNotificationsAskedAt: async () => {
          throw new DOMException('The disk is full.', 'QuotaExceededError')
        },
      }
    }
    const tab = await openedTab({ open })
    tab.log.markNotificationsAsked()
    await tab.log.settled()
    expect(tab.log.getSnapshot().notificationsAsked).toBe(true)
    expect(await storedAskedAt()).toBeUndefined()
    expect(warn).toHaveBeenCalledWith("Couldn't save when notifications were asked for.")
    warn.mockRestore()
  })
})
