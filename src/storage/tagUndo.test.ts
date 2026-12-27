import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { type IDBPDatabase, openDB } from 'idb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { canUndoNow, followMessages, type Messages } from '../testing/messages.ts'
import { MINUTE, SECOND, sessionOn, toronto } from '../testing/logHarness.ts'
import { ADDED_AT } from '../testing/presets.ts'
import { allWorks, type RowTab, RowTabs } from '../testing/rowTabs.ts'
import { tagId, tagRecord } from '../testing/tags.ts'
import type { SessionRecord } from '../timer/session.ts'
import { MAX_TAGS, type Tag } from '../timer/tags.ts'
import { toUtcSecond } from '../timer/validation.ts'
import { DB_NAME, openLogbook, TIMER_KEY } from './db.ts'

// What matters most in slice R8a: a deleted tag comes back whole with Undo, its
// name, its sessions and its place on the card, whichever tab deletes it, brings
// it back or has the timer (spec 3.6, 3.8; D-186). The codes are the slice's
// checks: U1 to U5 and C1 to C4.

const READING = tagRecord(1, 'Reading')
const PIANO = tagRecord(2, 'Piano')
const TODAY = '2026-12-10'
/** Something only a tag's name holds, so a test can say that it never reaches the console. */
const MARKER = 'marker-7a91'

async function withDatabase<T>(action: (db: IDBPDatabase) => Promise<T>): Promise<T> {
  ;(await openLogbook({ now: () => ADDED_AT })).close()
  const db = await openDB(DB_NAME)
  try {
    return await action(db)
  } finally {
    db.close()
  }
}

const storedTags = (): Promise<Tag[]> => withDatabase((db) => db.getAll('tags') as Promise<Tag[]>)
const storedTag = async (id: string): Promise<Tag | undefined> => (await storedTags()).find((tag) => tag.id === id)
const storedSessions = (): Promise<SessionRecord[]> => withDatabase((db) => db.getAll('sessions') as Promise<SessionRecord[]>)
/** The tag in the saved timer: what a reload would bring back. */
const savedCardTag = (): Promise<string | null> => withDatabase(async (db) => ((await db.get('timer', TIMER_KEY)) as { readonly state: { readonly tagId: string | null } }).state.tagId)

const seed = (tags: readonly Tag[], sessions: readonly SessionRecord[] = []): Promise<void> =>
  withDatabase(async (db) => {
    for (const tag of tags) {
      await db.put('tags', tag)
    }
    for (const session of sessions) {
      await db.put('sessions', session)
    }
  })

let tabs: RowTabs
let logged: ReturnType<typeof vi.spyOn>[]

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory()
  tabs = new RowTabs({ now: toronto(TODAY, '13:00') })
  // On Windows a timer of 0 ms waits 15. Everything still takes its turn.
  vi.stubGlobal('setTimeout', (act: () => void) => setImmediate(act))
  logged = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) => vi.spyOn(console, method).mockImplementation(() => undefined))
})

afterEach(() => {
  expect(JSON.stringify(logged.flatMap((spy) => spy.mock.calls))).not.toContain(MARKER)
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** Two tabs: `card` has the timer, `other` doesn't. */
async function twoTabs(): Promise<{ readonly card: RowTab; readonly other: RowTab }> {
  const card = await tabs.open()
  const other = await tabs.open()
  expect([card, other].map(({ tab }) => tab.timer.getSnapshot().loaded)).toEqual([true, false])
  return { card, other }
}

const onCard = ({ tab }: RowTab): string | null => tab.timer.getSnapshot().state.tagId
const names = ({ tab }: RowTab): string[] => (tab.log.getSnapshot().tags ?? []).map(({ name }) => name)

async function remove(tab: RowTab, tag: Tag): Promise<boolean> {
  const gone = await tab.tags.remove(tag.id)
  await tabs.settle()
  return gone
}

async function undo(tab: RowTab): Promise<string | null> {
  const back = await tab.tags.undoDelete()
  await tabs.settle()
  return back
}

describe('Undo of a deleted tag (U1 to U4)', () => {
  it('clears the flag and nothing else: the ID stays, so its sessions have it again, and it changed now (U1)', async () => {
    const session = { ...sessionOn(crypto.randomUUID(), TODAY), tagId: READING.id }
    await seed([READING, PIANO], [session])
    const tab = await tabs.open()

    expect(await remove(tab, READING)).toBe(true)
    expect(await storedTag(READING.id)).toMatchObject({ deleted: true })
    expect(names(tab)).toEqual(['Piano'])

    tabs.passes(90 * SECOND)
    expect(await undo(tab)).toBe(READING.id)
    expect(await storedTags()).toEqual([{ ...READING, updatedAt: toUtcSecond(tabs.clock.now) }, PIANO])
    expect(names(tab)).toEqual(['Piano', 'Reading'])
    // The session was never written.
    expect(await storedSessions()).toEqual([session])
  })

  it('in one transaction, and every other tab hears of it (U1)', async () => {
    await seed([READING])
    const { card, other } = await twoTabs()
    await remove(other, READING)
    const told = tabs.posted('tags_changed')
    const transactions = vi.spyOn(IDBDatabase.prototype, 'transaction')
    await undo(other)
    expect(transactions.mock.calls.filter(([, mode]) => mode === 'readwrite')).toHaveLength(1)
    expect(tabs.posted('tags_changed')).toBe(told + 1)
    expect([names(card), names(other)]).toEqual([['Reading'], ['Reading']])
  })

  it('comes back once: a second Undo, at once or later, does nothing', async () => {
    await seed([READING])
    const tab = await tabs.open()
    await remove(tab, READING)
    expect(await Promise.all([tab.tags.undoDelete(), tab.tags.undoDelete()])).toEqual([READING.id, null])
    expect(await undo(tab)).toBeNull()
    expect(await storedTags()).toHaveLength(1)
  })

  it('with a number when its name was taken meanwhile, here or in another tab (U2)', async () => {
    await seed([READING])
    const { card, other } = await twoTabs()
    await remove(card, READING)
    await other.tags.add('reading')
    await tabs.settle()
    await undo(card)
    expect((await storedTag(READING.id))?.name).toBe('Reading 2')
    expect(names(other)).toEqual(['reading', 'Reading 2'])
  })

  it('with 30 others in use it stays deleted, and the message is the limit, with nothing left to undo (U3)', async () => {
    await seed([READING, ...Array.from({ length: MAX_TAGS - 1 }, (_, n) => tagRecord(n + 10, `Tag ${n}`))])
    const { card, other } = await twoTabs()
    card.tab.timer.setTag(READING.id)
    await remove(card, READING)
    await other.tags.add('One more')
    await tabs.settle()
    const before = await storedTags()
    const messages = followMessages(card)
    expect(await undo(card)).toBeNull()
    expect(messages.text()).toBe('You can have up to 30 tags.')
    expect(canUndoNow(messages)).toBe(false)
    expect(await storedTags()).toEqual(before)
    expect(onCard(card)).toBeNull()
  })

  it('that can’t be saved says so, and can be tried again until it works (U4)', async () => {
    await seed([READING])
    const tab = await tabs.open()
    const messages = followMessages(tab)
    await remove(tab, READING)
    expect(messages.text()).toBe('Deleted Reading. Its sessions stay in History.')
    tab.storage.trouble.savesFail = true
    for (let tries = 0; tries < 2; tries++) {
      expect(await undo(tab)).toBeNull()
      expect(messages.text()).toBe("Couldn't save that. Try again.")
      expect(canUndoNow(messages)).toBe(true)
    }
    expect(await storedTag(READING.id)).toMatchObject({ deleted: true })
    allWorks(tab)
    expect(await undo(tab)).toBe(READING.id)
    expect(names(tab)).toEqual(['Reading'])
  })

  it('of the last delete only: two tags deleted, and Undo brings back the second', async () => {
    await seed([READING, PIANO])
    const tab = await tabs.open()
    await remove(tab, READING)
    await remove(tab, PIANO)
    expect(await undo(tab)).toBe(PIANO.id)
    expect(names(tab)).toEqual(['Piano'])
    expect(await undo(tab)).toBeNull()
  })
})

describe('the timer step that comes with a delete isn’t your next change (U5)', () => {
  /** The message has gone by itself. */
  const goes = (messages: Messages): void => messages.pass(60_000)

  it('Ctrl+Z still works after the message has gone, with the tag on the card', async () => {
    await seed([READING])
    const tab = await tabs.open()
    tab.tab.timer.setTag(READING.id)
    await tabs.settle()
    const messages = followMessages(tab)
    await remove(tab, READING)
    expect(onCard(tab)).toBeNull()
    goes(messages)
    expect(messages.text()).toBe('')
    expect(canUndoNow(messages)).toBe(true)
  })

  it('a tag deleted and brought back in another tab, on the card here, leaves an Undo of this tab alone', async () => {
    await seed([READING, PIANO])
    const { card, other } = await twoTabs()
    card.tab.timer.setTag(READING.id)
    await tabs.settle()
    const messages = followMessages(card)
    await remove(card, PIANO)
    await remove(other, READING)
    expect(onCard(card)).toBeNull()
    await undo(other)
    expect(onCard(card)).toBe(READING.id)
    goes(messages)
    expect(canUndoNow(messages)).toBe(true)
    // A pick is a change of yours.
    card.tab.timer.setTag(null)
    expect(canUndoNow(messages)).toBe(false)
  })
})

describe.each(['here', 'in the other tab'] as const)('the tag on the card, deleted and brought back %s (C1, C2)', (where) => {
  it.each(['before a session', 'during a session', 'on pause', 'with a break on offer', 'on a break'] as const)('%s: it is back, and saved', async (when) => {
    await seed([READING, PIANO])
    const { card, other } = await twoTabs()
    const { timer } = card.tab
    timer.setTag(READING.id)
    if (when !== 'before a session') {
      timer.act('start')
      tabs.passes(5 * MINUTE)
    }
    if (when === 'on pause') {
      timer.act('pause')
    }
    if (when === 'with a break on offer' || when === 'on a break') {
      tabs.passes(20 * MINUTE)
    }
    if (when === 'on a break') {
      timer.act('start')
    }
    await tabs.settle()
    const { mode, status } = timer.getSnapshot().view
    const doer = where === 'here' ? card : other

    await remove(doer, READING)
    expect(onCard(card)).toBeNull()
    expect(await savedCardTag()).toBeNull()

    await undo(doer)
    expect(onCard(card)).toBe(READING.id)
    expect(await savedCardTag()).toBe(READING.id)
    expect(timer.getSnapshot().view).toMatchObject({ mode, status })
  })
})

describe('the tag stays off the card once something was picked since (C3)', () => {
  const READ: SessionRecord = { ...sessionOn(crypto.randomUUID(), TODAY), taskName: 'Practice scales', tagId: PIANO.id }
  const UNTAGGED: SessionRecord = { ...sessionOn(crypto.randomUUID(), TODAY), taskName: 'Call Sam', tagId: null }
  const NO_TAG = ['"No tag"', 'Work on this again, of a session without a tag']

  const picks: Readonly<Record<string, (tab: RowTab) => void | Promise<unknown>>> = {
    'another tag': ({ tab }) => void tab.timer.setTag(PIANO.id),
    '"No tag"': ({ tab }) => void tab.timer.setTag(null),
    'Start a session': ({ tab }) => void tab.timer.startWithTag(PIANO.id),
    'Work on this again': ({ rows, session }) => rows.workOnAgain(session('Practice scales').id),
    'Work on this again, of a session without a tag': ({ rows, session }) => rows.workOnAgain(session('Call Sam').id),
    'a task name that brought its tag back': (tab) => tab.enter('Practice scales'),
  }

  it.each(Object.keys(picks))('%s', async (pick) => {
    await seed([READING, PIANO], [READ, UNTAGGED])
    const { card, other } = await twoTabs()
    card.tab.timer.setTag(READING.id)
    await tabs.settle()
    await remove(other, READING)
    await picks[pick](card)
    await tabs.settle()
    const picked = onCard(card)
    expect(picked).toBe(NO_TAG.includes(pick) ? null : PIANO.id)
    await undo(other)
    expect(names(card)).toEqual(['Piano', 'Reading'])
    expect(onCard(card)).toBe(picked)
    // Nor later, when the card has none again.
    card.tab.timer.setTag(null)
    await other.tags.add('Another')
    await tabs.settle()
    expect(onCard(card)).toBeNull()
  })

  it('but typing a name that brings no tag back, a letter in the note, or a session that starts, is no pick', async () => {
    await seed([READING, PIANO])
    const { card, other } = await twoTabs()
    card.tab.timer.setTag(READING.id)
    await tabs.settle()
    await remove(other, READING)
    card.enter('Something new')
    card.write('And a note')
    card.tab.timer.act('start')
    await tabs.settle()
    await undo(other)
    expect(onCard(card)).toBe(READING.id)
  })

  it('Use here ends it', async () => {
    await seed([READING])
    const { card, other } = await twoTabs()
    card.tab.timer.setTag(READING.id)
    await tabs.settle()
    await remove(card, READING)
    await tabs.useHere(other)
    expect(other.tab.timer.getSnapshot().loaded).toBe(true)
    await undo(card)
    expect([onCard(card), onCard(other)]).toEqual([null, null])
    // Also when the timer comes back to the tab that lost the tag.
    await tabs.useHere(card)
    expect(onCard(card)).toBeNull()
  })

  it('a reload ends it', async () => {
    await seed([READING])
    const { card, other } = await twoTabs()
    card.tab.timer.setTag(READING.id)
    await tabs.settle()
    await remove(other, READING)
    tabs.close(card)
    const again = await tabs.open()
    await tabs.useHere(again)
    await undo(other)
    expect(names(again)).toEqual(['Reading'])
    expect(onCard(again)).toBeNull()
  })

  it('a second tag that was on the card comes back, not the first one', async () => {
    await seed([READING, PIANO])
    const tab = await tabs.open()
    tab.tab.timer.setTag(READING.id)
    await remove(tab, READING)
    tab.tab.timer.setTag(PIANO.id)
    await remove(tab, PIANO)
    await undo(tab)
    expect(onCard(tab)).toBe(PIANO.id)
  })
})

describe('a session that ended between the delete and its Undo (C4)', () => {
  it('keeps no tag, and the card has it back for the next one', async () => {
    await seed([READING])
    const { card, other } = await twoTabs()
    card.tab.timer.setTag(READING.id)
    card.tab.timer.act('start')
    tabs.passes(10 * MINUTE)
    await tabs.settle()
    await remove(other, READING)
    tabs.passes(15 * MINUTE)
    await tabs.settle()
    await undo(other)
    expect((await storedSessions()).map(({ tagId }) => tagId)).toEqual([null])
    expect(onCard(card)).toBe(READING.id)
    await tabs.finish(card)
    expect((await storedSessions()).map(({ tagId }) => tagId).toSorted()).toEqual([READING.id, null])
  })
})

describe('adding and renaming (B4, B6, B7, P2, P3)', () => {
  it('adds a name once, without the spaces at its ends, and finds one you already have', async () => {
    await seed([READING])
    const tab = await tabs.open()
    expect(await tab.tags.add('   ')).toEqual({ type: 'nothing' })
    expect(await tab.tags.add('reading ')).toEqual({ type: 'tag', tagId: READING.id })
    const added = await tab.tags.add(' Piano ')
    await tabs.settle()
    expect(names(tab)).toEqual(['Piano', 'Reading'])
    expect(added).toEqual({ type: 'tag', tagId: tab.tab.log.getSnapshot().tags?.[0].id })
  })

  it('the same name added in two tabs at once is one tag, which both go to', async () => {
    const { card, other } = await twoTabs()
    const [first, second] = await Promise.all([card.tags.add('Piano'), other.tags.add('piano')])
    await tabs.settle()
    expect(await storedTags()).toHaveLength(1)
    expect(first).toEqual({ type: 'tag', tagId: (await storedTags())[0].id })
    expect(second).toEqual(first)
  })

  it('that can’t be saved, or is one too many, says so and can be tried again', async () => {
    await seed(Array.from({ length: MAX_TAGS - 1 }, (_, n) => tagRecord(n + 10, `Tag ${n}`)))
    const { card, other } = await twoTabs()
    const messages = followMessages(card)
    card.storage.trouble.savesFail = true
    expect(await card.tags.add('Piano')).toEqual({ type: 'failed' })
    expect(messages.text()).toBe("Couldn't save that. Try again.")
    expect(canUndoNow(messages)).toBe(false)
    allWorks(card)
    // Both at the same moment: this tab hears of the other's 30th only as it is refused.
    const [, late] = await Promise.all([other.tags.add('The 30th'), card.tags.add('Piano')])
    await tabs.settle()
    expect(late).toEqual({ type: 'failed' })
    expect(messages.text()).toBe('You can have up to 30 tags.')
    expect((await storedTags()).filter(({ deleted }) => !deleted)).toHaveLength(MAX_TAGS)
  })

  it('a new name keeps the ID; capitals alone may change', async () => {
    await seed([READING])
    const tab = await tabs.open()
    for (const [typed, name] of [['Books ', 'Books'], ['BOOKS', 'BOOKS']]) {
      expect(await tab.tags.rename(READING.id, typed)).toBe('done')
      expect(await storedTag(READING.id)).toMatchObject({ id: READING.id, name })
    }
  })

  it('an emptied and an unchanged name change nothing and say nothing; a taken one names the other tag as it is written', async () => {
    await seed([READING, PIANO])
    const tab = await tabs.open()
    const before = await storedTags()
    const messages = followMessages(tab)
    for (const typed of ['', '   ', 'Piano', ' Piano ']) {
      expect(await tab.tags.rename(PIANO.id, typed)).toBe('done')
    }
    expect(messages.text()).toBe('')
    expect(await tab.tags.rename(PIANO.id, 'READING')).toBe('done')
    expect(messages.text()).toBe('You already have a tag called Reading.')
    expect(canUndoNow(messages)).toBe(false)
    expect(await storedTags()).toEqual(before)
  })

  it('a name another tab took a moment ago is refused as well, by name', async () => {
    await seed([READING, PIANO])
    const { card, other } = await twoTabs()
    const messages = followMessages(card)
    await Promise.all([other.tags.rename(READING.id, 'Books'), card.tags.rename(PIANO.id, 'books')])
    await tabs.settle()
    expect(names(card)).toEqual(['Books', 'Piano'])
    expect(messages.text()).toBe('You already have a tag called Books.')
  })

  it('a name that can’t be saved can be tried again; of a tag that is gone nothing is said', async () => {
    await seed([READING, PIANO])
    const { card, other } = await twoTabs()
    const messages = followMessages(card)
    card.storage.trouble.savesFail = true
    expect(await card.tags.rename(PIANO.id, 'Scales')).toBe('failed')
    expect(messages.text()).toBe("Couldn't save that. Try again.")
    allWorks(card)
    expect(await card.tags.rename(PIANO.id, 'Scales')).toBe('done')
    messages.pass(60_000)
    await remove(other, PIANO)
    expect(await card.tags.rename(PIANO.id, 'Chords')).toBe('done')
    expect(messages.text()).toBe('')
    expect(await storedTag(PIANO.id)).toMatchObject({ name: 'Scales', deleted: true })
  })

  it('a delete that can’t be saved says so and leaves the tag; one that another tab was first with is just gone', async () => {
    await seed([READING, PIANO])
    const { card, other } = await twoTabs()
    const messages = followMessages(card)
    card.storage.trouble.savesFail = true
    expect(await remove(card, READING)).toBe(false)
    expect(messages.text()).toBe("Couldn't save that. Try again.")
    expect(names(card)).toEqual(['Piano', 'Reading'])
    allWorks(card)
    messages.pass(60_000)
    const [first, second] = await Promise.all([other.tags.remove(READING.id), card.tags.remove(READING.id)])
    await tabs.settle()
    expect([first, second]).toEqual([true, true])
    expect(messages.text()).toBe('')
    expect(await undo(card)).toBeNull()
  })

  it('adding a tag clears the message, so nothing is left to undo; a new name ends it once the message has gone', async () => {
    await seed([READING, PIANO])
    const tab = await tabs.open()
    const messages = followMessages(tab)
    await remove(tab, READING)
    await tab.tags.rename(PIANO.id, 'Scales')
    expect(messages.text()).toBe('Deleted Reading. Its sessions stay in History.')
    expect(canUndoNow(messages)).toBe(true)
    messages.pass(60_000)
    expect(canUndoNow(messages)).toBe(false)
    await remove(tab, PIANO)
    await tab.tags.add('Garden')
    expect(messages.text()).toBe('')
    expect(canUndoNow(messages)).toBe(false)
  })

  it('a tag’s name never reaches the console, whatever fails', async () => {
    const secret = { ...tagRecord(5, MARKER), id: tagId(5) }
    await seed([secret])
    const tab = await tabs.open()
    for (const savesFail of [true, false]) {
      tab.storage.trouble.savesFail = savesFail
      await tab.tags.add(`${MARKER} two`)
      await tab.tags.rename(secret.id, `${MARKER} three`)
      await remove(tab, secret)
      await undo(tab)
    }
    // afterEach looks at every console call.
    expect(names(tab)).toEqual([`${MARKER} three`, `${MARKER} two`])
  })
})
