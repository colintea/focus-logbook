import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { openDB } from 'idb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type Clock, MINUTE, openedTab, toronto } from '../testing/logHarness.ts'
import { nameKey } from '../timer/names.ts'
import { type LivingNote, livingNote } from '../timer/notes.ts'
import { DB_NAME, openLogbook } from './db.ts'

// Spec 3.7, 9 and 14 (D-147, D-173): living notes read from and saved in the
// browser. Nothing in the app does either yet (slice R6).

let clock: Clock

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory()
  clock = { now: toronto('2026-12-10', '09:00') }
})

afterEach(() => {
  vi.restoreAllMocks()
})

/** The notes store exactly as it is, read around the code under test. */
async function storedNotes(): Promise<unknown[]> {
  const db = await openDB(DB_NAME)
  try {
    return await db.getAll('notes')
  } finally {
    db.close()
  }
}

const watchConsole = () => (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) => vi.spyOn(console, method).mockImplementation(() => undefined))

describe('living notes through the session log (N2 to N5)', () => {
  it('a new device has none', async () => {
    const tab = await openedTab({ clock })
    expect(await tab.log.readNotes()).toEqual([])
  })

  it('saves and finds one note for a task however its name is typed, and one for sessions without a name', async () => {
    const tab = await openedTab({ clock })
    expect(await tab.log.saveNote('Reply to emails', 'one')).toEqual({ type: 'applied' })
    expect(await tab.log.saveNote('Caf\u00e9 menu', 'soup')).toEqual({ type: 'applied' })
    expect(await tab.log.saveNote('', 'no name yet')).toEqual({ type: 'applied' })
    clock.now += MINUTE
    expect(await tab.log.saveNote(' reply to EMAILS ', ' two\n')).toEqual({ type: 'applied' })

    const notes = (await tab.log.readNotes()) as readonly LivingNote[]
    expect(notes).toHaveLength(3)
    const noteOf = (name: string) => notes.find(({ key }) => key === nameKey(name))
    expect(noteOf('REPLY TO EMAILS')).toEqual({ key: 'reply to emails', name: 'reply to EMAILS', text: ' two\n', updatedAt: '2026-12-10T14:01:00.000Z', copiedTo: null })
    expect(noteOf('CAFE\u0301 MENU')?.text).toBe('soup')
    expect(noteOf('')?.text).toBe('no name yet')

    // And after a reload.
    const reloaded = await openedTab({ clock })
    expect(await reloaded.log.readNotes()).toEqual(notes)
  })

  it('an emptied note stays stored with empty text (N4, D-173)', async () => {
    const tab = await openedTab({ clock })
    await tab.log.saveNote('Plan', 'x')
    await tab.log.saveNote('Plan', '')
    expect(await storedNotes()).toEqual([livingNote('Plan', '', clock.now)])
    expect(await tab.log.readNotes()).toEqual([livingNote('Plan', '', clock.now)])
  })

  it('a note that fails a check stays stored and hidden; the console names only the check', async () => {
    const good = livingNote('Plan', 'x', clock.now)
    const broken = [
      { ...livingNote('marker-9f3a', 'marker-9f3a', clock.now), updatedAt: 'marker-9f3a' },
      { ...livingNote('Other', 'marker-9f3a', clock.now), key: 'marker-9f3a-key' },
    ]
    ;(await openLogbook({ now: () => clock.now })).close()
    const db = await openDB(DB_NAME)
    for (const note of [good, ...broken]) {
      await db.put('notes', note)
    }
    db.close()
    const tab = await openedTab({ clock })
    const logged = watchConsole()

    expect(await tab.log.readNotes()).toEqual([good])

    const calls = logged.flatMap((spy) => spy.mock.calls)
    expect(calls.toSorted()).toEqual([['A saved note was left out: it failed the "key" check.'], ['A saved note was left out: it failed the "timestamps" check.']])
    expect(await storedNotes()).toHaveLength(3)
  })

  it('a name or text over the limit is refused, and nothing is written', async () => {
    const tab = await openedTab({ clock })
    expect(await tab.log.saveNote('a'.repeat(121), 'x')).toEqual({ type: 'refused', check: 'task_name' })
    expect(await tab.log.saveNote('Plan', '📚'.repeat(100_001))).toEqual({ type: 'refused', check: 'note' })
    expect(await storedNotes()).toEqual([])
  })

  it('without a database, or when it fails, nothing is read or saved, and no text reaches the console', async () => {
    const logged = watchConsole()
    const without = await openedTab({ clock, open: () => Promise.reject(new Error('No database.')) })
    expect(await without.log.readNotes()).toBeNull()
    expect(await without.log.saveNote('marker-9f3a', 'marker-9f3a')).toEqual({ type: 'failed' })

    const failing = await openedTab({
      clock,
      open: async (events) => ({
        ...(await openLogbook(events)),
        readNotes: () => Promise.reject(new Error('Unreadable.')),
        saveNote: () => Promise.reject(new Error('No room.')),
      }),
    })
    expect(await failing.log.readNotes()).toBeNull()
    expect(await failing.log.saveNote('marker-9f3a', 'marker-9f3a')).toEqual({ type: 'failed' })
    expect(logged.flatMap((spy) => spy.mock.calls)).toEqual([["Couldn't read the saved notes."]])
  })
})
