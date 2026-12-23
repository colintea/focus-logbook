import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { type IDBPDatabase, openDB } from 'idb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FakeChannels, FakeLocks, FakeTimeouts } from '../testing/fakeTabs.ts'
import { type Clock, MINUTE, openedTab, openTab, type Tab, type TabOptions, toronto } from '../testing/logHarness.ts'
import { ADDED_AT, asVersion2, ONLY_POMODORO } from '../testing/presets.ts'
import { AZ_104, tagId, tagRecord, WRITING } from '../testing/tags.ts'
import { type SavedTimer, toSavedTimer } from '../timer/savedTimer.ts'
import type { SessionRecord } from '../timer/session.ts'
import { MAX_TAGS, type Tag, TAG_WORDS } from '../timer/tags.ts'
import { createTimerState, setTag, startTimer } from '../timer/timer.ts'
import { DB_NAME, DB_VERSION, type LogbookStorage, openLogbook, TIMER_KEY } from './db.ts'
import type { OpenEvents, TagChangeResult } from './sessionLog.ts'

const AT_9 = toronto('2026-12-10', '09:00')

/** Something only a broken tag holds, so a test can check it never reaches the console. */
const MARKER = 'marker-7a91'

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

/** Every tag record exactly as stored, deleted ones included. */
function storedTags(): Promise<unknown[]> {
  return withDatabase((db) => db.getAll('tags'))
}

/** Stores tag records, as an earlier visit, another tab or someone in the Console would. */
function writeTags(records: readonly unknown[]): Promise<void> {
  return withDatabase(async (db) => {
    for (const record of records) {
      await db.put('tags', record)
    }
  })
}

/** The saved timer record exactly as stored, or undefined. */
function savedTimerRecord(): Promise<unknown> {
  return withDatabase((db) => db.get('timer', TIMER_KEY))
}

function writeTimerRecord(record: unknown): Promise<void> {
  return withDatabase(async (db) => {
    await db.put('timer', record, TIMER_KEY)
  })
}

function savedSessions(): Promise<SessionRecord[]> {
  return withDatabase(async (db) => (await db.getAll('sessions')) as SessionRecord[])
}

/** A focus session started at 09:00 with `tag` chosen, saved then. */
function runningWithTag(tag: Tag): SavedTimer {
  const context = { now: AT_9, timeZone: 'America/Toronto', newId: () => crypto.randomUUID() }
  const tagged = setTag(createTimerState(ONLY_POMODORO), tag.id, [tag], context).state
  return toSavedTimer(startTimer(tagged, context).state, AT_9)
}

function watchConsole() {
  return (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) => vi.spyOn(console, method).mockImplementation(() => undefined))
}

/** Every console call so far, across the watched methods. */
const consoleCalls = (logged: ReturnType<typeof watchConsole>) => logged.flatMap((spy) => spy.mock.calls)

/** The stores of each readwrite transaction opened from now on, each list sorted. */
function watchWriteTransactions(): string[][] {
  const seen: string[][] = []
  const transaction = IDBDatabase.prototype.transaction
  vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(function (this: IDBDatabase, ...args: Parameters<IDBDatabase['transaction']>) {
    const [names, mode] = args
    if (mode === 'readwrite') {
      seen.push((typeof names === 'string' ? [names] : [...names]).sort())
    }
    return transaction.apply(this, args)
  })
  return seen
}

/** While `failing`, a timer write fails as the transaction commits, as a full disk would: the browser aborts the whole transaction. */
function watchTimerWrites() {
  const control = { failing: false }
  const put = IDBObjectStore.prototype.put
  vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore['put']>) {
    const request = put.apply(this, args)
    if (this.name === 'timer' && control.failing) {
      this.transaction.abort()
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

/** The tags notices posted so far, with the tab that sent each. */
const tagNotices = () => channels.posted.filter(({ message }) => (message as { readonly type?: unknown }).type === 'tags_changed')

/** The tag an applied change returns; fails the test for any other result. */
function appliedTag(result: TagChangeResult): Tag {
  if (result.type !== 'applied') {
    throw new Error(`The change was not applied: ${result.type}.`)
  }
  return result.tag
}

/** A tab with no other tabs, its timer loaded, with `name` added as a tag and chosen. */
async function tabWithChosenTag(name: string): Promise<{ readonly tab: Tab; readonly tag: Tag }> {
  const tab = await openedTab({ clock })
  const tag = appliedTag(await tab.log.addTag(name))
  expect(tab.timer.setTag(tag.id)).toBeNull()
  await tab.log.settled()
  return { tab, tag }
}

describe('tags in the database, in every tab (D-81, D-102, D-103)', () => {
  it('a fresh device has no tags; a tag added in a tab that does not run the timer is saved, and every tab reads it', async () => {
    const a = tabNamed('A')
    await settle(a)
    const b = tabNamed('B')
    await settle(a, b)
    expect(a.log.getSnapshot().tags).toEqual([])
    expect(b.log.getSnapshot()).toMatchObject({ tab: 'waiting', tags: [] })
    expect(await storedTags()).toEqual([])

    const tag = appliedTag(await b.log.addTag('  AZ-104 study '))
    await settle(a, b)

    expect(tag).toEqual({ id: tag.id, name: 'AZ-104 study', deleted: false, updatedAt: '2026-12-10T14:00:00.000Z' })
    expect(await storedTags()).toEqual([tag])
    expect(b.log.getSnapshot().tags).toEqual([tag])
    expect(a.log.getSnapshot().tags).toEqual([tag])
    // The notice carries nothing but its type.
    expect(tagNotices()).toEqual([{ tab: 'B', message: { type: 'tags_changed' } }])
    // The tab running the timer can choose it.
    expect(a.timer.setTag(tag.id)).toBeNull()
  })

  it('renaming keeps the ID; deleting leaves a tombstone that is hidden but stays stored; both reach the other tab', async () => {
    const a = tabNamed('A')
    await settle(a)
    const b = tabNamed('B')
    await settle(a, b)
    const tag = appliedTag(await a.log.addTag('Writing'))
    clock.now += MINUTE

    const renamed = appliedTag(await a.log.renameTag(tag.id, 'Writing drafts'))
    await settle(a, b)
    expect(renamed).toEqual({ ...tag, name: 'Writing drafts', updatedAt: '2026-12-10T14:01:00.000Z' })
    expect(b.log.getSnapshot().tags).toEqual([renamed])

    clock.now += MINUTE
    const deleted = appliedTag(await b.log.deleteTag(tag.id))
    await settle(a, b)
    expect(deleted).toEqual({ ...renamed, deleted: true, updatedAt: '2026-12-10T14:02:00.000Z' })
    expect(await storedTags()).toEqual([deleted])
    expect(a.log.getSnapshot().tags).toEqual([])
    expect(b.log.getSnapshot().tags).toEqual([])
    expect(tagNotices().map(({ tab }) => tab)).toEqual(['A', 'A', 'B'])
  })

  // Your next change ends Undo, and adding a tag clears the message (spec 3.8): the shell reads these counts.
  it('counts the changes made in this tab, and which of them added a tag; not another tab’s, nor one that changed nothing or was refused', async () => {
    const a = tabNamed('A')
    await settle(a)
    const b = tabNamed('B')
    await settle(a, b)
    const counts = () => [a.log.getSnapshot().tagChanges, b.log.getSnapshot().tagChanges]
    expect(counts()).toEqual([{ made: 0, added: 0 }, { made: 0, added: 0 }])

    const tag = appliedTag(await a.log.addTag('Writing'))
    await settle(a, b)
    expect(counts()).toEqual([{ made: 1, added: 1 }, { made: 0, added: 0 }])

    await a.log.renameTag(tag.id, 'Writing')
    await a.log.addTag('writing')
    await settle(a, b)
    expect(counts()).toEqual([{ made: 1, added: 1 }, { made: 0, added: 0 }])

    await a.log.renameTag(tag.id, 'Drafts')
    await a.log.deleteTag(tag.id)
    await settle(a, b)
    expect(counts()).toEqual([{ made: 3, added: 1 }, { made: 0, added: 0 }])
  })

  it('a rename to the exact name it has changes nothing: nothing is written and no other tab is told', async () => {
    const tab = tabNamed('A')
    await settle(tab)
    const tag = appliedTag(await tab.log.addTag('Writing'))
    const writes = watchWriteTransactions()
    expect(tagNotices()).toHaveLength(1)

    expect(await tab.log.renameTag(tag.id, ' Writing ')).toEqual({ type: 'applied', tag })
    expect(await storedTags()).toEqual([tag])
    expect(tagNotices()).toHaveLength(1)
    // The change ran in its transaction, which put nothing.
    expect(writes).toEqual([['notes', 'presets', 'sessions', 'tags', 'timer']])
  })

  it.each<[string, (tab: Tab) => Promise<TagChangeResult>, string]>([
    ['an empty name', (tab) => tab.log.addTag('   '), TAG_WORDS.enterName],
    ['a 25-character name', (tab) => tab.log.addTag('A'.repeat(25)), TAG_WORDS.nameTooLong],
    ['a name in use, in other letters', (tab) => tab.log.addTag('az-104 STUDY'), TAG_WORDS.nameTaken],
    ['a rename to a name in use', (tab) => tab.log.renameTag(WRITING.id, 'AZ-104 study'), TAG_WORDS.nameTaken],
    ['a rename of a tag that does not exist', (tab) => tab.log.renameTag(tagId(99), 'Other'), TAG_WORDS.unknownTag],
    ['a delete of a tag that does not exist', (tab) => tab.log.deleteTag(tagId(99)), TAG_WORDS.unknownTag],
  ])('%s is refused in the words the page shows; nothing is saved and no tab is told', async (_name, change, message) => {
    await writeTags([AZ_104, WRITING])
    const tab = tabNamed('A')
    await settle(tab)

    expect(await change(tab)).toEqual({ type: 'refused', message })
    expect(await storedTags()).toEqual([AZ_104, WRITING])
    expect(tagNotices()).toEqual([])
  })

  it('a 31st tag is refused; deleted tags do not count, and a deleted name is free again', async () => {
    const thirty = Array.from({ length: MAX_TAGS }, (_unused, n) => tagRecord(n + 1, `Tag ${n + 1}`))
    await writeTags(thirty)
    const tab = await openedTab({ clock })

    expect(await tab.log.addTag('One more')).toEqual({ type: 'refused', message: TAG_WORDS.tooMany })
    appliedTag(await tab.log.deleteTag(thirty[0].id))
    const again = appliedTag(await tab.log.addTag('tag 1'))
    expect(again.id).not.toBe(thirty[0].id)
    expect(tab.log.getSnapshot().tags).toHaveLength(MAX_TAGS)
    expect(await storedTags()).toHaveLength(MAX_TAGS + 1)
  })

  it('in a tab that stopped saving, a change fails and saves nothing', async () => {
    let events: OpenEvents | undefined
    let storage: LogbookStorage | undefined
    const open = async (opened: OpenEvents) => {
      events = opened
      storage = await openLogbook({ ...opened, now: () => clock.now })
      return storage
    }
    const tab = await openedTab({ clock, open })
    storage?.close()
    events?.onClosed('newer_version')

    expect(await tab.log.addTag('Writing')).toEqual({ type: 'failed' })
    expect(tab.log.getSnapshot().tags).toBeNull()
  })
})

describe('two tabs change tags at once (D-103)', () => {
  /** Two tabs, both with their tags read, then each adding a tag in the same moment. */
  async function race(nameInA: string, nameInB: string) {
    const a = tabNamed('A')
    await settle(a)
    const b = tabNamed('B')
    await settle(a, b)
    const results = await Promise.all([a.log.addTag(nameInA), b.log.addTag(nameInB)])
    await settle(a, b)
    return { a, b, results }
  }

  const outcome = (result: TagChangeResult) => (result.type === 'applied' ? `added ${result.tag.name}` : result.type === 'refused' ? result.message : 'failed')

  it('the same name, in other letters: exactly one is saved, and the other tab is told the name is taken', async () => {
    const { a, b, results } = await race('Writing', 'writing')

    expect(results.map(outcome)).toEqual(['added Writing', TAG_WORDS.nameTaken])
    const stored = (await storedTags()) as Tag[]
    expect(stored.map((tag) => tag.name)).toEqual(['Writing'])
    expect(a.log.getSnapshot().tags).toEqual(stored)
    expect(b.log.getSnapshot().tags).toEqual(stored)
  })

  it('29 tags stored, each tab adds one: one becomes the 30th, the other would be the 31st and is told about the limit', async () => {
    await writeTags(Array.from({ length: MAX_TAGS - 1 }, (_unused, n) => tagRecord(n + 1, `Tag ${n + 1}`)))

    const { b, results } = await race('Thirtieth', 'Also thirtieth')

    expect(results.map(outcome)).toEqual(['added Thirtieth', TAG_WORDS.tooMany])
    expect(await storedTags()).toHaveLength(MAX_TAGS)
    expect(b.log.getSnapshot().tags).toHaveLength(MAX_TAGS)
  })
})

describe('deleting the chosen tag (D-100, D-103)', () => {
  it('in the tab running the timer: dropped mid-session, saved with the tag in one transaction; the session runs on', async () => {
    const { tab, tag } = await tabWithChosenTag('AZ-104 study')
    tab.timer.act('start')
    clock.now += 10 * MINUTE
    await tab.log.settled()
    const writes = watchWriteTransactions()

    appliedTag(await tab.log.deleteTag(tag.id))
    await tab.log.settled()

    expect(writes).toEqual([['notes', 'presets', 'sessions', 'tags', 'timer']])
    expect(tab.timer.getSnapshot().view).toMatchObject({ mode: 'focus', status: 'running', remainingSeconds: 15 * 60, tagId: null })
    expect(await storedTags()).toEqual([{ ...tag, deleted: true, updatedAt: '2026-12-10T14:10:00.000Z' }])
    expect(await savedTimerRecord()).toEqual(toSavedTimer(tab.timer.getSnapshot().state, clock.now))
    expect(await savedTimerRecord()).toMatchObject({ version: 5, state: { tagId: null } })
  })

  it('one transaction: if the timer record write fails, the tag is not deleted either, and stays chosen', async () => {
    const { tab, tag } = await tabWithChosenTag('AZ-104 study')
    tab.timer.act('start')
    await tab.log.settled()
    const before = await savedTimerRecord()
    const timerWrites = watchTimerWrites()

    timerWrites.failing = true
    expect(await tab.log.deleteTag(tag.id)).toEqual({ type: 'failed' })
    await tab.log.settled()

    expect(await storedTags()).toEqual([tag])
    expect(await savedTimerRecord()).toEqual(before)
    expect(tab.timer.getSnapshot().view).toMatchObject({ status: 'running', tagId: tag.id })
    expect(tab.log.getSnapshot().tags).toEqual([tag])
  })

  it('in another tab: the tab running the timer reads the tags again on the notice, drops the tag, and saves that step', async () => {
    const a = tabNamed('A')
    await settle(a)
    const b = tabNamed('B')
    await settle(a, b)
    const tag = appliedTag(await b.log.addTag('AZ-104 study'))
    await settle(a, b)
    expect(a.timer.setTag(tag.id)).toBeNull()
    a.timer.act('start')
    await settle(a, b)
    expect(await savedTimerRecord()).toMatchObject({ state: { tagId: tag.id } })
    clock.now += 10 * MINUTE

    appliedTag(await b.log.deleteTag(tag.id))
    await settle(a, b)

    expect(a.timer.getSnapshot().view).toMatchObject({ status: 'running', remainingSeconds: 15 * 60, tagId: null })
    expect(await savedTimerRecord()).toMatchObject({ version: 5, state: { tagId: null } })
    expect(await savedTimerRecord()).toEqual(toSavedTimer(a.timer.getSnapshot().state, clock.now))
  })

  it('a notice is only a cue: tag data in it is never used, and the tags come from the database', async () => {
    const a = tabNamed('A')
    await settle(a)
    const tag = appliedTag(await a.log.addTag('AZ-104 study'))
    a.timer.setTag(tag.id)
    a.timer.act('start')
    await settle(a)

    // Something else on the channel claims the tags are gone, or are others.
    const stranger = channels.forTab('stranger')()
    stranger.postMessage({ type: 'tags_changed', tags: [] })
    stranger.postMessage({ type: 'tags_changed', tags: [{ id: tagId(50), name: 'Planted', deleted: false, updatedAt: '2026-12-10T14:00:00.000Z' }] })
    await settle(a)

    expect(a.log.getSnapshot().tags).toEqual([tag])
    expect(a.timer.getSnapshot().view.tagId).toBe(tag.id)
    expect(a.timer.setTag(tagId(50))).toBe(TAG_WORDS.unknownTag)
    expect(await savedTimerRecord()).toMatchObject({ state: { tagId: tag.id } })
  })

  it('a session saved with a tag keeps its tag ID when the tag is deleted; it reads as no tag', async () => {
    const { tab, tag } = await tabWithChosenTag('Writing')
    tab.timer.act('start')
    clock.now += 25 * MINUTE
    tab.timer.tick()
    await tab.log.settled()
    const [session] = await savedSessions()
    expect(session.tagId).toBe(tag.id)

    appliedTag(await tab.log.deleteTag(tag.id))
    await tab.log.settled()
    expect(await savedSessions()).toEqual([session])
    expect(tab.log.getSnapshot().todaySeconds).toBe(25 * 60)
  })
})

describe('the chosen tag carries on (D-100)', () => {
  it('after a counted session, its break and Stop, and after a reload', async () => {
    const { tab, tag } = await tabWithChosenTag('Writing')
    tab.timer.act('start')
    clock.now += 25 * MINUTE
    tab.timer.tick()
    tab.timer.act('skip')
    expect(tab.timer.getSnapshot().view).toMatchObject({ mode: 'focus', status: 'idle', tagId: tag.id })
    tab.timer.act('start')
    clock.now += 5 * MINUTE
    tab.timer.act('stop')
    expect(tab.timer.getSnapshot().view).toMatchObject({ mode: 'focus', status: 'idle', tagId: tag.id })
    await tab.log.settled()

    const reloaded = await openedTab({ clock })
    expect(reloaded.timer.getSnapshot().view.tagId).toBe(tag.id)
  })

  it('after Use here: the other tab carries on with the tag chosen', async () => {
    const a = tabNamed('A')
    await settle(a)
    const b = tabNamed('B')
    await settle(a, b)
    const tag = appliedTag(await a.log.addTag('Writing'))
    a.timer.setTag(tag.id)
    a.timer.act('start')
    await settle(a, b)

    b.log.askForTimer()
    await settle(a, b)
    expect(b.log.getSnapshot().tab).toBe('in_charge')
    expect(b.timer.getSnapshot().view).toMatchObject({ status: 'running', tagId: tag.id })
  })

  it('a stored version 2 record restores with the tag from its focus run, and is saved as version 5 at the next step', async () => {
    await writeTags([AZ_104])
    await writeTimerRecord(asVersion2(runningWithTag(AZ_104)))
    clock.now = AT_9 + 5 * MINUTE

    const tab = await openedTab({ clock })
    expect(tab.timer.getSnapshot().view).toMatchObject({ status: 'running', remainingSeconds: 20 * 60, tagId: AZ_104.id })
    expect(await savedTimerRecord()).toMatchObject({ version: 2 })

    tab.timer.act('pause')
    await tab.log.settled()
    expect(await savedTimerRecord()).toEqual(toSavedTimer(tab.timer.getSnapshot().state, clock.now))
    expect(await savedTimerRecord()).toMatchObject({ version: 5, state: { tagId: AZ_104.id, timer: { mode: 'focus' } } })
    expect(await savedTimerRecord()).not.toHaveProperty('state.timer.tagId')
  })

  it('a restored tag that is no longer in use is dropped once the tags are read, and that is saved', async () => {
    await writeTags([{ ...AZ_104, deleted: true }])
    await writeTimerRecord(runningWithTag(AZ_104))

    const tab = await openedTab({ clock })
    expect(tab.timer.getSnapshot().view).toMatchObject({ status: 'running', tagId: null })
    expect(await savedTimerRecord()).toMatchObject({ version: 5, state: { tagId: null } })
  })
})

describe("tags that can't be read, or fail a check (spec 9, D-102, D-103)", () => {
  it("unreadable: the restored tag is kept, only No tag can be chosen, and the console says so once", async () => {
    await writeTags([AZ_104])
    await writeTimerRecord(runningWithTag(AZ_104))
    const logged = watchConsole()
    const open = async (events: OpenEvents): Promise<LogbookStorage> => ({
      ...(await openLogbook({ ...events, now: () => clock.now })),
      readTags: async () => {
        throw new DOMException('The tags could not be read.', 'UnknownError')
      },
    })

    const tab = await openedTab({ clock, open })
    expect(tab.log.getSnapshot().tags).toBeNull()
    expect(tab.timer.getSnapshot().view).toMatchObject({ status: 'running', tagId: AZ_104.id })
    expect(tab.timer.setTag(WRITING.id)).toBe(TAG_WORDS.unknownTag)
    expect(tab.timer.setTag(AZ_104.id)).toBe(TAG_WORDS.unknownTag)
    expect(consoleCalls(logged)).toEqual([["Couldn't read the saved tags."]])

    // A step is saved with the tag still chosen.
    tab.timer.act('pause')
    await tab.log.settled()
    expect(await savedTimerRecord()).toMatchObject({ state: { tagId: AZ_104.id } })
    expect(tab.timer.setTag(null)).toBeNull()
  })

  it('a stored tag that fails a check is left out; the console names the check, never the tag; it stays stored, and a change leaves it alone', async () => {
    const broken = { ...tagRecord(7, 'x'), name: `${MARKER} is a name over 24 characters` }
    const clash = tagRecord(8, 'writing', 9)
    await writeTags([WRITING, broken, clash])
    const logged = watchConsole()

    const tab = await openedTab({ clock })
    expect(tab.log.getSnapshot().tags).toEqual([WRITING])
    const calls = consoleCalls(logged)
    expect(calls).toEqual([
      ['A saved tag was left out: it failed the "name" check.'],
      ['A saved tag was left out: it failed the "name_taken" check.'],
    ])
    expect(JSON.stringify(calls)).not.toContain(MARKER)
    expect(JSON.stringify(calls)).not.toContain(broken.id)

    appliedTag(await tab.log.addTag('Coding'))
    expect(await storedTags()).toEqual(expect.arrayContaining([broken, clash, WRITING]))
    expect(await storedTags()).toHaveLength(4)
  })
})
