import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { type IDBPDatabase, openDB } from 'idb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { sessionsWithTag } from '../stats/tagPage.ts'
import { MINUTE, SECOND, sessionOn, toronto } from '../testing/logHarness.ts'
import { canUndoNow, followMessages } from '../testing/messages.ts'
import { ADDED_AT } from '../testing/presets.ts'
import { type RowTab, RowTabs } from '../testing/rowTabs.ts'
import { AZ_104, READING_DELETED, tagRecord, WRITING } from '../testing/tags.ts'
import { type LivingNote, livingNote } from '../timer/notes.ts'
import type { SessionRecord } from '../timer/session.ts'
import type { Tag } from '../timer/tags.ts'
import { toUtcSecond } from '../timer/validation.ts'
import { DB_NAME, openLogbook } from './db.ts'
import { addForList } from './tagEdits.ts'

// Slice R8b's rules for a finished session's tag, through storage and between
// tabs (spec 3.6, 3.8 and 14; D-186). The numbers are the slice's checks. What
// the list shows is in timer/tagPicker.test.ts, and random runs with picks in
// notesRandom.test.ts.

const READING = tagRecord(4, 'Reading')
const PIANO = tagRecord(5, 'Piano')
const TODAY = '2026-12-10'

async function withDatabase<T>(action: (db: IDBPDatabase) => Promise<T>): Promise<T> {
  ;(await openLogbook({ now: () => ADDED_AT })).close()
  const db = await openDB(DB_NAME)
  try {
    return await action(db)
  } finally {
    db.close()
  }
}

const storedSession = (id: string): Promise<SessionRecord> => withDatabase(async (db) => (await db.get('sessions', id)) as SessionRecord)
const storedTags = (): Promise<Tag[]> => withDatabase(async (db) => (await db.getAll('tags')) as Tag[])
/** All but the sessions, to say that nothing in it changed. */
const theRest = (): Promise<unknown> => withDatabase(async (db) => ({ notes: await db.getAll('notes'), timer: await db.getAll('timer'), tags: await db.getAll('tags'), presets: await db.getAll('presets') }))

const seed = (sessions: readonly SessionRecord[], notes: readonly LivingNote[] = [], tags: readonly Tag[] = [AZ_104, WRITING, READING_DELETED, READING, PIANO]): Promise<void> =>
  withDatabase(async (db) => {
    for (const tag of tags) {
      await db.put('tags', tag)
    }
    for (const session of sessions) {
      await db.put('sessions', session)
    }
    for (const note of notes) {
      await db.put('notes', note)
    }
  })

const session = (taskName: string, change: Partial<SessionRecord> = {}): SessionRecord => ({ ...sessionOn(crypto.randomUUID(), TODAY), taskName, ...change })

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
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** A pick in the open row, as its list does it: the row is held while the list is open. `page` is the tag whose page it is on, if any. */
async function pick(one: RowTab, { id }: SessionRecord, tag: Tag | null, page: Tag | null = null): Promise<void> {
  one.rows.hold(id)
  void one.rows.setTag(id, tag?.id ?? null, page?.id ?? null)
  one.rows.hold(null)
  await tabs.settle()
}

const said = ({ rows }: RowTab): string => rows.getSnapshot().said.text
const undo = async ({ rows }: RowTab): Promise<string | null> => {
  const back = await rows.undoDelete()
  await tabs.settle()
  return back
}
/** The names of the tasks on a tag's page in this tab. */
const onPageOf = ({ tab }: RowTab, tag: Tag): string[] => sessionsWithTag(tab.log.getSnapshot().sessions ?? [], tag.id).map(({ taskName }) => taskName)

/** "Write", tagged Writing, with a living note, and "Read", tagged Reading. */
function two() {
  const write = session('Write', { note: 'Slides', tagId: WRITING.id })
  const read = session('Read', { tagId: READING.id, startedAt: '2026-12-10T15:00:00.000Z', endedAt: '2026-12-10T15:25:00.000Z', stretches: [{ start: '2026-12-10T15:00:00.000Z', end: '2026-12-10T15:25:00.000Z' }] })
  return { write, read, sessions: [write, read], notes: [livingNote('Write', 'Slides', ADDED_AT, write.id)] }
}

describe('a pick in a finished session (S1 to S3)', () => {
  it.each([
    ['another tag', PIANO],
    ['no tag', null],
  ])('%s: only the tag and the time of the change are written, once, and nothing else in the database (S1)', async (_what, tag) => {
    const { write, read, sessions, notes } = two()
    await seed(sessions, notes)
    const one = await tabs.open()
    const before = await theRest()
    tabs.clock.now += 90 * SECOND
    await pick(one, write, tag)
    expect(await storedSession(write.id)).toEqual({ ...write, tagId: tag?.id ?? null, changedAt: toUtcSecond(tabs.clock.now) })
    expect(await storedSession(read.id)).toEqual(read)
    expect(await theRest()).toEqual(before)
    expect(one.storage.tries.sessionChanges).toBe(1)
  })

  it('a session without a tag gets one, and so does one whose tag was deleted', async () => {
    const [none, gone] = [session('Plan'), session('Draw', { tagId: READING_DELETED.id })]
    await seed([none, gone])
    const one = await tabs.open()
    await pick(one, none, PIANO)
    await pick(one, gone, READING)
    expect([one.rows.tagOf(none.id), one.rows.tagOf(gone.id)]).toEqual([PIANO.id, READING.id])
  })

  it('today’s times, the tag’s page and the lists follow, in every tab (S1)', async () => {
    const { write, sessions } = two()
    await seed(sessions)
    const [one, other] = [await tabs.open(), await tabs.open()]
    await pick(other, write, READING)
    for (const tab of [one, other]) {
      const { tagSecondsToday, todaySeconds } = tab.tab.log.getSnapshot()
      expect([tagSecondsToday?.get(WRITING.id), tagSecondsToday?.get(READING.id), todaySeconds]).toEqual([undefined, 50 * 60, 50 * 60])
      expect(onPageOf(tab, WRITING)).toEqual([])
      expect(onPageOf(tab, READING).toSorted()).toEqual(['Read', 'Write'])
      expect(tab.rows.tagOf(write.id)).toBe(READING.id)
    }
  })

  it.each([
    ['before a session', () => undefined],
    ['during one', ({ tab }: RowTab) => tab.timer.act('start')],
    [
      'on a break',
      ({ tab }: RowTab) => {
        tab.timer.act('start')
        tabs.passes(25 * MINUTE)
        tab.timer.act('start')
      },
    ],
  ])('%s, the card, its note and the timer stay as they are, whichever tag is picked', async (_when, begin) => {
    const { write, sessions, notes } = two()
    await seed(sessions, notes)
    const one = await tabs.open()
    one.enter('Write')
    one.tab.timer.setTag(AZ_104.id)
    begin(one)
    await tabs.settle()
    const { state, view, announcement } = one.tab.timer.getSnapshot()
    for (const tag of [PIANO, AZ_104, null]) {
      await pick(one, write, tag)
      await pick(one, write, tag, WRITING)
    }
    expect(one.tab.timer.getSnapshot()).toMatchObject({ state, view, announcement })
    expect(one.tab.timer.getSnapshot().state.tagId).toBe(AZ_104.id)
    expect(one.note()).toBe('Slides')
  })

  it('is your next change: once the message of a deleted session has gone, its Undo goes too (S2)', async () => {
    const { write, read, sessions } = two()
    await seed(sessions)
    const one = await tabs.open()
    const messages = followMessages(one)
    await one.rows.remove(read.id)
    messages.pass(7000)
    expect(canUndoNow(messages)).toBe(true)
    await pick(one, write, PIANO)
    expect(canUndoNow(messages)).toBe(false)
  })

  it('while that message shows, its Undo still brings back what it says (S2)', async () => {
    const { write, read, sessions } = two()
    await seed(sessions)
    const one = await tabs.open()
    const messages = followMessages(one)
    await one.rows.remove(read.id)
    await pick(one, write, PIANO)
    expect(messages.text()).toBe('Deleted Read.')
    expect(await undo(one)).toBe(read.id)
    expect((await storedSession(read.id)).deleted).toBe(false)
    expect((await storedSession(write.id)).tagId).toBe(PIANO.id)
  })

  it('Work on this again right after it puts the new tag on the card, also while the pick is being saved (S2)', async () => {
    const { write, sessions } = two()
    await seed(sessions)
    const one = await tabs.open()
    const letGo = one.storage.hold('save')
    void one.rows.setTag(write.id, PIANO.id, null)
    const again = one.rows.workOnAgain(write.id)
    letGo()
    expect(await again).toEqual({ tagSaid: true })
    expect(one.tab.timer.getSnapshot().state).toMatchObject({ taskName: 'Write', tagId: PIANO.id })
  })

  it('waits for the name and the letters typed just before it, and loses none of them', async () => {
    const { write, sessions, notes } = two()
    await seed(sessions, notes)
    const one = await tabs.open()
    one.writeInRow(write.id, ' done')
    one.rows.typeName(write.id, 'Report')
    one.rows.finishName(write.id)
    void one.rows.setTag(write.id, PIANO.id, WRITING.id)
    one.rows.leaveNote(write.id)
    await tabs.settle()
    expect(await storedSession(write.id)).toMatchObject({ taskName: 'Report', note: 'Slides done', tagId: PIANO.id })
  })

  it.each([
    ['on Today and in History', null],
    ['on a tag’s page', WRITING],
  ])('that can’t be saved leaves the tag as it was, and says so; the next one is saved, %s (S3)', async (_where, page) => {
    const { write, sessions } = two()
    await seed(sessions)
    const one = await tabs.open()
    const messages = followMessages(one)
    one.storage.trouble.savesFail = true
    one.rows.hold(write.id)
    void one.rows.setTag(write.id, PIANO.id, page?.id ?? null)
    await tabs.settle()
    expect(messages.text()).toBe("Couldn't save that. Try again.")
    expect(canUndoNow(messages)).toBe(false)
    // In the row too, which is still held here.
    expect(one.rows.tagOf(write.id)).toBe(WRITING.id)
    expect(one.rows.getSnapshot().held?.tagId).toBe(WRITING.id)
    expect(await storedSession(write.id)).toEqual(write)
    expect(said(one)).toBe('')

    one.storage.trouble.savesFail = false
    await pick(one, write, PIANO, page)
    expect(one.rows.tagOf(write.id)).toBe(PIANO.id)
    expect((await storedSession(write.id)).tagId).toBe(PIANO.id)
  })
})

describe('what is said after a pick (S4, S6, L9)', () => {
  it.each([
    ['another tag', PIANO, 'Moved to Piano.'],
    ['no tag', null, 'Tag removed.'],
  ])('on a tag’s page, %s: the message has Undo, and nothing else is read out (S4)', async (_what, tag, text) => {
    const { write, sessions } = two()
    await seed(sessions)
    const one = await tabs.open()
    const messages = followMessages(one)
    await pick(one, write, tag, WRITING)
    expect(messages.text()).toBe(text)
    expect(canUndoNow(messages)).toBe(true)
    expect(one.rows.getSnapshot().said).toEqual({ text: '', count: 0 })
    expect(onPageOf(one, WRITING)).toEqual([])
  })

  it('on Today and in History there is no message, and each pick is read out, the same words twice too (S4)', async () => {
    const { write, read, sessions } = two()
    await seed(sessions)
    const one = await tabs.open()
    const messages = followMessages(one)
    await pick(one, write, READING)
    expect(one.rows.getSnapshot().said).toEqual({ text: 'Reading chosen', count: 1 })
    await pick(one, read, null)
    expect(one.rows.getSnapshot().said).toEqual({ text: 'No tag chosen', count: 2 })
    await pick(one, write, null)
    expect(one.rows.getSnapshot().said).toEqual({ text: 'No tag chosen', count: 3 })
    expect(messages.now().kind).toBeNull()
  })

  it.each([
    ['on Today and in History', null],
    ['on a tag’s page', WRITING],
  ])('the tag it has: nothing is saved, no Undo ends, and it is read out, %s (L9)', async (_where, page) => {
    const { write, read, sessions } = two()
    await seed(sessions)
    const one = await tabs.open()
    const messages = followMessages(one)
    await one.rows.remove(read.id)
    messages.pass(7000)
    const told = tabs.posted('session_saved')
    await pick(one, write, WRITING, page)
    expect(said(one)).toBe('Writing chosen')
    expect(tabs.posted('session_saved')).toBe(told)
    expect(await storedSession(write.id)).toEqual(write)
    // With nothing to save, nothing can go wrong either.
    one.storage.trouble.savesFail = true
    await pick(one, write, WRITING, page)
    expect(one.rows.getSnapshot().said.count).toBe(2)
    expect(canUndoNow(messages)).toBe(true)
    expect(messages.text()).toBe('')
  })

  it('the page’s own tag, in a session that another tab has just moved away: it stays, so the pick is read out', async () => {
    const { write, sessions } = two()
    await seed(sessions)
    const [one, other] = [await tabs.open(), await tabs.open()]
    const messages = followMessages(one)
    one.rows.hold(write.id)
    await pick(other, write, PIANO)
    expect(one.rows.tagOf(write.id)).toBe(PIANO.id)
    await pick(one, write, WRITING, WRITING)
    expect([said(one), messages.now().kind]).toEqual(['Writing chosen', null])
    expect(onPageOf(one, WRITING)).toEqual(['Write'])
  })

  it('a session deleted in another tab while its list is open: the pick is saved, with no message (S6)', async () => {
    const { write, sessions } = two()
    await seed(sessions)
    const [one, other] = [await tabs.open(), await tabs.open()]
    const messages = followMessages(one)
    one.rows.hold(write.id)
    await other.rows.remove(write.id)
    await tabs.settle()
    expect(one.rows.tagOf(write.id)).toBe(WRITING.id)
    void one.rows.setTag(write.id, PIANO.id, WRITING.id)
    one.rows.hold(null)
    await tabs.settle()
    expect(await storedSession(write.id)).toMatchObject({ deleted: true, tagId: PIANO.id })
    expect(messages.now().kind).toBeNull()
    expect(await undo(one)).toBeNull()
    // Undo there brings it back, with the tag picked here.
    expect(await undo(other)).toBe(write.id)
    expect(onPageOf(one, PIANO)).toEqual(['Write'])
  })

  it('a pick is saved while the sessions can’t be read, and after midnight (R7)', async () => {
    const { write, sessions } = two()
    await seed(sessions)
    const one = await tabs.open()
    one.rows.hold(write.id)
    one.storage.trouble.readsFail = true
    tabs.sayChanged()
    await tabs.settle()
    expect(one.tab.log.getSnapshot().sessions).toBeNull()
    tabs.passes(12 * 60 * MINUTE)
    void one.rows.setTag(write.id, PIANO.id, null)
    one.rows.hold(null)
    await tabs.settle()
    expect(await storedSession(write.id)).toMatchObject({ tagId: PIANO.id, localDate: TODAY })
  })
})

describe('Undo of a move (S5)', () => {
  it.each([
    ['another tag', PIANO],
    ['no tag', null],
  ])('after %s it has the tag it had, and changed again', async (_what, tag) => {
    const { write, sessions } = two()
    await seed(sessions)
    const [one, other] = [await tabs.open(), await tabs.open()]
    await pick(one, write, tag, WRITING)
    tabs.clock.now += 9 * SECOND
    expect(await undo(one)).toBe(write.id)
    expect(await storedSession(write.id)).toEqual({ ...write, changedAt: toUtcSecond(tabs.clock.now) })
    expect([onPageOf(one, WRITING), onPageOf(other, WRITING)]).toEqual([['Write'], ['Write']])
    // Once.
    expect(await undo(one)).toBeNull()
  })

  it('a tag added with the move stays', async () => {
    const { write, sessions } = two()
    await seed(sessions)
    const one = await tabs.open()
    const messages = followMessages(one)
    const added = await addForList(one.tags, one.tab.log, 'Spanish')
    const tag = added.type === 'applied' ? added.tag : null
    expect(tag?.name).toBe('Spanish')
    void one.rows.setTag(write.id, tag?.id ?? null, WRITING.id)
    await tabs.settle()
    expect(messages.text()).toBe('Moved to Spanish.')
    await undo(one)
    expect((await storedSession(write.id)).tagId).toBe(WRITING.id)
    expect((await storedTags()).find(({ id }) => id === tag?.id)).toMatchObject({ name: 'Spanish', deleted: false })
    expect(one.tab.log.getSnapshot().tags?.map(({ name }) => name)).toContain('Spanish')
  })

  it('that can’t be saved: the message keeps its Undo, and the next try works', async () => {
    const { write, sessions } = two()
    await seed(sessions)
    const one = await tabs.open()
    const messages = followMessages(one)
    await pick(one, write, PIANO, WRITING)
    one.storage.trouble.savesFail = true
    expect(await undo(one)).toBeNull()
    expect(messages.now()).toMatchObject({ kind: 'undo_failed', shown: true })
    expect(messages.text()).toBe("Couldn't save that. Try again.")
    expect(canUndoNow(messages)).toBe(true)
    expect(one.rows.tagOf(write.id)).toBe(PIANO.id)
    one.storage.trouble.savesFail = false
    expect(await undo(one)).toBe(write.id)
    expect((await storedSession(write.id)).tagId).toBe(WRITING.id)
  })

  it('there is one Undo for a delete and a move: the last one’s', async () => {
    const { write, read, sessions } = two()
    await seed(sessions)
    const one = await tabs.open()
    await one.rows.remove(read.id)
    await pick(one, write, PIANO, WRITING)
    expect(await undo(one)).toBe(write.id)
    expect(await undo(one)).toBeNull()
    expect(await storedSession(read.id)).toMatchObject({ deleted: true, tagId: READING.id })
    expect((await storedSession(write.id)).tagId).toBe(WRITING.id)

    await pick(one, write, PIANO, WRITING)
    await one.rows.remove(write.id)
    expect(await undo(one)).toBe(write.id)
    expect(await storedSession(write.id)).toMatchObject({ deleted: false, tagId: PIANO.id })
  })

  it('to a tag that was deleted meanwhile: the session has it again once the tag is back', async () => {
    const { write, sessions } = two()
    await seed(sessions)
    const one = await tabs.open()
    await pick(one, write, PIANO, WRITING)
    await one.tags.remove(WRITING.id)
    expect(await undo(one)).toBe(write.id)
    expect(one.rows.tagOf(write.id)).toBe(WRITING.id)
    await one.tags.undoDelete()
    await tabs.settle()
    expect(onPageOf(one, WRITING)).toEqual(['Write'])
  })
})

describe('in two tabs: a pick and its Undo in one, other changes to that session in the other', () => {
  const OTHER = {
    'a rename': (tab: RowTab, id: string) => tab.rename(id, 'Report'),
    'a note': (tab: RowTab, id: string) => {
      tab.writeInRow(id, ' done')
      tab.rows.leaveNote(id)
    },
    'a delete': (tab: RowTab, id: string) => void tab.rows.remove(id),
  } as const
  const DONE = { 'a rename': { taskName: 'Report' }, 'a note': { note: 'Slides done' }, 'a delete': { deleted: true } } as const
  const KINDS = Object.keys(OTHER) as (keyof typeof OTHER)[]

  it.each(KINDS.flatMap((what) => (['before', 'with', 'after'] as const).map((when) => ({ what, when }))))('$what $when the pick: all of it is kept', async ({ what, when }) => {
    const { write, sessions, notes } = two()
    await seed(sessions, notes)
    const [one, other] = [await tabs.open(), await tabs.open()]
    one.rows.hold(write.id)
    if (when === 'before') {
      OTHER[what](other, write.id)
      await tabs.settle()
    }
    void one.rows.setTag(write.id, PIANO.id, WRITING.id)
    if (when === 'with') {
      OTHER[what](other, write.id)
    }
    await tabs.settle()
    if (when === 'after') {
      OTHER[what](other, write.id)
      await tabs.settle()
    }
    expect(await storedSession(write.id)).toMatchObject({ taskName: 'Write', note: 'Slides', deleted: false, ...DONE[what], tagId: PIANO.id })
  })

  it.each(KINDS)('%s between the pick and its Undo: only the tag goes back', async (what) => {
    const { write, sessions, notes } = two()
    await seed(sessions, notes)
    const [one, other] = [await tabs.open(), await tabs.open()]
    await pick(one, write, PIANO, WRITING)
    OTHER[what](other, write.id)
    await tabs.settle()
    expect(await undo(one)).toBe(write.id)
    expect(await storedSession(write.id)).toMatchObject({ taskName: 'Write', note: 'Slides', deleted: false, ...DONE[what], tagId: WRITING.id })
  })

  it('a pick right after an Undo, or after another pick: the last one counts, also in a tab that hasn’t heard of the one before', async () => {
    const { write, sessions } = two()
    await seed(sessions)
    const [one, other] = [await tabs.open(), await tabs.open()]
    await pick(one, write, PIANO, WRITING)
    void one.rows.undoDelete()
    void one.rows.setTag(write.id, PIANO.id, null)
    await tabs.settle()
    expect((await storedSession(write.id)).tagId).toBe(PIANO.id)

    void one.rows.setTag(write.id, READING.id, null)
    void one.rows.setTag(write.id, null, null)
    await tabs.settle()
    expect((await storedSession(write.id)).tagId).toBeNull()

    await one.rows.setTag(write.id, READING.id, null)
    expect(other.rows.tagOf(write.id)).toBeNull()
    void other.rows.setTag(write.id, null, null)
    await tabs.settle()
    expect((await storedSession(write.id)).tagId).toBeNull()
  })

  it('two picks at once: every tab shows the one that was saved last', async () => {
    const { write, sessions } = two()
    await seed(sessions)
    const [one, other] = [await tabs.open(), await tabs.open()]
    void one.rows.setTag(write.id, PIANO.id, null)
    void other.rows.setTag(write.id, READING.id, null)
    await tabs.settle()
    const { tagId } = await storedSession(write.id)
    expect([PIANO.id, READING.id]).toContain(tagId)
    expect([one.rows.tagOf(write.id), other.rows.tagOf(write.id)]).toEqual([tagId, tagId])
  })
})

describe('a note written in the break (S7)', () => {
  it('still goes to its session after a pick and an Undo in that break', async () => {
    await seed([])
    const one = await tabs.open()
    one.enter('Write')
    one.write('Slides')
    one.tab.timer.setTag(WRITING.id)
    await tabs.finish(one)
    one.tab.timer.act('start')
    const { id } = one.session('Write')
    expect(one.tab.timer.getSnapshot().view).toMatchObject({ mode: 'short_break', status: 'running' })
    await pick(one, one.session('Write'), PIANO, WRITING)
    one.write(' and rooms')
    await tabs.settle()
    expect(await storedSession(id)).toMatchObject({ note: 'Slides and rooms', tagId: PIANO.id })
    await undo(one)
    one.write(', all of them')
    await tabs.settle()
    expect(await storedSession(id)).toMatchObject({ note: 'Slides and rooms, all of them', tagId: WRITING.id })
  })
})

describe('a tag’s name is your own', () => {
  it('is named as it was typed, and never reaches the console, also when saving fails', async () => {
    const marker = '<b>zebra</b>'
    const { write, sessions } = two()
    await seed(sessions, [], [WRITING, tagRecord(6, marker)])
    const one = await tabs.open()
    const messages = followMessages(one)
    await pick(one, write, tagRecord(6, marker), WRITING)
    expect(messages.text()).toBe(`Moved to ${marker}.`)
    await undo(one)
    await pick(one, write, tagRecord(6, marker))
    expect(said(one)).toBe(`${marker} chosen`)
    one.storage.trouble.savesFail = true
    await pick(one, write, WRITING, tagRecord(6, marker))
    await addForList(one.tags, one.tab.log, `${marker}2`)
    await undo(one)
    expect(JSON.stringify(logged.flatMap((spy) => spy.mock.calls))).not.toContain('zebra')
  })
})
