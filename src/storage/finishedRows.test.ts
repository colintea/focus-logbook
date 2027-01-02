import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { type IDBPDatabase, openDB } from 'idb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MINUTE, SECOND, sessionOn, toronto } from '../testing/logHarness.ts'
import { ADDED_AT } from '../testing/presets.ts'
import { allWorks, type RowTab, RowTabs } from '../testing/rowTabs.ts'
import { AZ_104, READING_DELETED, tagRecord } from '../testing/tags.ts'
import { nameKey } from '../timer/names.ts'
import { type LivingNote, livingNote } from '../timer/notes.ts'
import type { SessionRecord } from '../timer/session.ts'
import type { SessionChange } from '../timer/sessionChange.ts'
import { DB_NAME, openLogbook } from './db.ts'

// Slice R6b's rules through storage and between tabs (spec 3.5, 3.8, 6.10 and
// 14; D-148, D-172, D-178, D-179). The numbers are the slice's checks. What a
// change does to a living note without storage is in timer/taskNote.test.ts,
// and random runs of all of it in notesRandom.test.ts.

const READING = tagRecord(4, 'Reading')
const TODAY = '2026-12-10'
const YESTERDAY = '2026-12-09'

async function withDatabase<T>(action: (db: IDBPDatabase) => Promise<T>): Promise<T> {
  ;(await openLogbook({ now: () => ADDED_AT })).close()
  const db = await openDB(DB_NAME)
  try {
    return await action(db)
  } finally {
    db.close()
  }
}

/** Every living note with something in it, as stored: its text under the name's key. */
const storedNotes = (): Promise<Record<string, string>> =>
  withDatabase(async (db) => Object.fromEntries(((await db.getAll('notes')) as LivingNote[]).filter(({ text }) => text !== '').map(({ key, text }) => [key, text])))
const storedNote = (name: string): Promise<LivingNote | undefined> => withDatabase(async (db) => (await db.get('notes', nameKey(name))) as LivingNote | undefined)
const storedSession = (id: string): Promise<SessionRecord> => withDatabase(async (db) => (await db.get('sessions', id)) as SessionRecord)
/** The whole database, to say that nothing in it changed. */
const everything = (): Promise<unknown> => withDatabase(async (db) => ({ sessions: await db.getAll('sessions'), notes: await db.getAll('notes'), timer: await db.getAll('timer') }))

const seed = ({ sessions = [], notes = [] }: { readonly sessions?: readonly SessionRecord[]; readonly notes?: readonly LivingNote[] }): Promise<void> =>
  withDatabase(async (db) => {
    for (const tag of [AZ_104, READING, READING_DELETED]) {
      await db.put('tags', tag)
    }
    for (const session of sessions) {
      await db.put('sessions', session)
    }
    for (const note of notes) {
      await db.put('notes', note)
    }
  })

const session = (taskName: string, change: Partial<SessionRecord> = {}, localDate = TODAY): SessionRecord => ({ ...sessionOn(crypto.randomUUID(), localDate), taskName, ...change })
const note = (name: string, text: string, copiedTo: string | null = null): LivingNote => livingNote(name, text, ADDED_AT, copiedTo)

/** What can never change in a session (C1). */
const HAPPENED = ['id', 'startedAt', 'endedAt', 'localDate', 'timeZone', 'utcOffsetMinutes', 'plannedMinutes', 'focusedSeconds', 'stretches', 'outcome'] as const
const happened = (record: SessionRecord) => Object.fromEntries(HAPPENED.map((field) => [field, record[field]]))

let tabs: RowTabs
let warned: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory()
  tabs = new RowTabs({ now: toronto(TODAY, '13:00') })
  // On Windows a timer of 0 ms waits 15. Everything still takes its turn.
  vi.stubGlobal('setTimeout', (act: () => void) => setImmediate(act))
  warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** The tab whose rows are used, and the one with the card: the same one, or two. */
interface Pair {
  readonly rows: RowTab
  readonly card: RowTab
}

const WHERE: readonly (readonly [string, () => Promise<Pair>])[] = [
  [
    'in the tab with the timer',
    async () => {
      const one = await tabs.open()
      return { rows: one, card: one }
    },
  ],
  [
    'in a tab without the timer',
    async () => {
      const card = await tabs.open()
      const rows = await tabs.open()
      expect(rows.tab.timer.getSnapshot().loaded).toBe(false)
      return { rows, card }
    },
  ],
]

/** What the card shows for a task once its name is entered there (C7). */
async function noteWhenEntered({ card }: Pair, name: string): Promise<string> {
  card.enter(name)
  await tabs.settle()
  return card.note()
}

/** "Write" with one finished session, or with two, whose living note is the newest one's; and "Read" with a note of its own. */
function tasks(count: 'one' | 'several') {
  const older = session('Write', { note: 'Draft' }, YESTERDAY)
  const newest = session('Write', { note: 'Slides' })
  const read = session('Read', { note: 'Pages' }, YESTERDAY)
  return { older, newest, read, sessions: [...(count === 'several' ? [older] : []), newest, read], notes: [note('Write', 'Slides', newest.id), note('Read', 'Pages', read.id)] }
}

const COUNTS = ['one', 'several'] as const
const ON_CARD = [
  ['on the card', true],
  ['not on the card', false],
] as const

const CASES = WHERE.flatMap(([where, open]) => COUNTS.flatMap((count) => ON_CARD.map(([place, onCard]) => ({ where, open, count, place, onCard }))))

describe('a rename and the task’s living note (L1, L2, L7, C2, C3, C7)', () => {
  it.each(CASES)('$count of the task’s sessions, the task $place, $where: the note moves only with the last one, and not from the card', async ({ open, count, onCard }) => {
    const { newest, sessions, notes } = tasks(count)
    await seed({ sessions, notes })
    const pair = await open()
    pair.card.enter(onCard ? 'Write' : 'Plan')
    await tabs.settle()
    const before = await storedSession(newest.id)

    pair.rows.rename(newest.id, 'Report')
    await tabs.settle()

    const after = await storedSession(newest.id)
    expect(after).toMatchObject({ taskName: 'Report', note: 'Slides', tagId: null, deleted: false })
    expect(happened(after)).toEqual(happened(before))
    const moves = count === 'one' && !onCard
    expect(await storedNotes()).toEqual(moves ? { report: 'Slides', read: 'Pages' } : { write: 'Slides', read: 'Pages' })
    if (moves) {
      // Still the text that session has (L7).
      expect(await storedNote('Report')).toMatchObject({ name: 'Report', copiedTo: newest.id })
    }
    expect(pair.card.note()).toBe(onCard ? 'Slides' : '')
    expect(await noteWhenEntered(pair, 'Write')).toBe(moves ? '' : 'Slides')
    // It starts with its session's note where the living one stayed (N5).
    expect(await noteWhenEntered(pair, 'Report')).toBe('Slides')
  })

  it.each(WHERE)('%s: the name its note belongs to counts too, while another one is being typed', async (_where, open) => {
    const { newest, sessions, notes } = tasks('one')
    await seed({ sessions, notes })
    const pair = await open()
    pair.card.enter('Write')
    pair.card.tab.timer.setTaskName('Writ')
    await tabs.settle()
    pair.rows.rename(newest.id, 'Report')
    await tabs.settle()
    expect(await storedNotes()).toEqual({ write: 'Slides', read: 'Pages' })
    expect(pair.card.note()).toBe('Slides')
  })

  it.each(WHERE)('%s: never over the note of a task that has one, but over one that was emptied', async (_where, open) => {
    const { newest, read, sessions, notes } = tasks('one')
    await seed({ sessions, notes: [...notes, note('Empty', '')] })
    const pair = await open()
    pair.rows.rename(newest.id, 'read')
    await tabs.settle()
    expect(await storedNotes()).toEqual({ write: 'Slides', read: 'Pages' })
    expect(await noteWhenEntered(pair, 'Read')).toBe('Pages')
    expect(await noteWhenEntered(pair, 'Write')).toBe('Slides')
    // Typing "Read" would take the note along, since no session has that name now (D-178).
    await pair.card.rows.workOnAgain(read.id)
    await tabs.settle()
    pair.rows.rename(newest.id, 'Write')
    await tabs.settle()
    pair.rows.rename(newest.id, 'Empty')
    await tabs.settle()
    expect(await storedNotes()).toEqual({ empty: 'Slides', read: 'Pages' })
  })

  it.each(CASES)('$count, $place, $where: other capitals keep the note, under the name as typed now (L2)', async ({ open, count, onCard }) => {
    const { newest, sessions, notes } = tasks(count)
    await seed({ sessions, notes })
    const pair = await open()
    pair.card.enter(onCard ? 'Write' : 'Plan')
    await tabs.settle()
    pair.rows.rename(newest.id, 'WRITE')
    await tabs.settle()
    expect((await storedSession(newest.id)).taskName).toBe('WRITE')
    expect(await storedNote('write')).toMatchObject({ name: 'WRITE', text: 'Slides', copiedTo: newest.id })
    expect(await noteWhenEntered(pair, 'write')).toBe('Slides')
  })

  it.each(WHERE)('%s: one without a name gets one, and takes nothing along', async (_where, open) => {
    const nameless = session('', { note: 'Ask Sam' })
    await seed({ sessions: [nameless], notes: [note('', 'Later')] })
    const pair = await open()
    pair.rows.rename(nameless.id, 'Write')
    await tabs.settle()
    expect(await storedSession(nameless.id)).toMatchObject({ taskName: 'Write', note: 'Ask Sam' })
    expect(await storedNotes()).toEqual({ '': 'Later' })
  })
})

describe('writing in a row’s note (L3, L4, L7, C7)', () => {
  it.each(CASES)('$count, the task $place, $where: the newest session’s note and the living one change together', async ({ open, count, onCard }) => {
    const { newest, older, sessions, notes } = tasks(count)
    await seed({ sessions, notes })
    const pair = await open()
    pair.card.enter(onCard ? 'Write' : 'Plan')
    await tabs.settle()
    const before = await storedSession(newest.id)

    pair.rows.writeInRow(newest.id, ' done')
    pair.rows.rows.leaveNote(newest.id)
    await tabs.settle()

    const after = await storedSession(newest.id)
    expect(after).toMatchObject({ taskName: 'Write', note: 'Slides done' })
    expect(happened(after)).toEqual(happened(before))
    expect(await storedNote('Write')).toMatchObject({ text: 'Slides done', copiedTo: newest.id })
    if (count === 'several') {
      expect(await storedSession(older.id)).toEqual(older)
    }
    expect(pair.card.note()).toBe(onCard ? 'Slides done' : '')
    expect(await noteWhenEntered(pair, 'Write')).toBe('Slides done')
    // And the next session gets it like that, without any writing (L7, D-196).
    await tabs.finish(pair.card)
    expect(pair.card.session('Write')).toMatchObject({ note: 'Slides done' })
  })

  it.each(WHERE.flatMap(([where, open]) => ON_CARD.map(([place, onCard]) => ({ where, open, place, onCard }))))(
    'an older session’s changes only itself, the task $place, $where, and the next one gets the task’s note',
    async ({ open, onCard }) => {
      const { newest, older, sessions, notes } = tasks('several')
      await seed({ sessions, notes })
      const pair = await open()
      pair.card.enter(onCard ? 'Write' : 'Plan')
      await tabs.settle()
      const living = await storedNote('Write')
      pair.rows.writeInRow(older.id, ' two')
      pair.rows.rows.leaveNote(older.id)
      await tabs.settle()
      expect(await storedSession(older.id)).toMatchObject({ note: 'Draft two' })
      expect(await storedSession(newest.id)).toEqual(newest)
      expect(await storedNote('Write')).toEqual(living)
      expect(await noteWhenEntered(pair, 'Write')).toBe('Slides')
      await tabs.finish(pair.card)
      expect(pair.card.session('Write')).toMatchObject({ note: 'Slides' })
    },
  )

  it('of a session that got no copy: the living note, which says something else, stays', async () => {
    const { newest, older, notes } = tasks('several')
    await seed({ sessions: [older, { ...newest, note: '' }], notes: [note('Write', 'Draft', older.id), notes[1]] })
    const one = await tabs.open()
    one.writeInRow(newest.id, 'Mine')
    await tabs.settle()
    expect(await storedNotes()).toEqual({ write: 'Draft', read: 'Pages' })
    expect(await storedSession(newest.id)).toMatchObject({ note: 'Mine' })
  })

  it.each(WHERE)('%s: the newest one without a name shares its note with the card while its break is on, and not after it (L4)', async (_where, open) => {
    await seed({})
    const pair = await open()
    pair.card.write('Ask Sam')
    await tabs.finish(pair.card)
    const { id } = pair.rows.session('')
    pair.rows.writeInRow(id, ' now')
    pair.rows.rows.leaveNote(id)
    await tabs.settle()
    expect(await storedSession(id)).toMatchObject({ note: 'Ask Sam now' })
    expect(pair.card.note()).toBe('Ask Sam now')
    pair.card.write('!')
    pair.card.tab.timer.holdNote(false)
    await tabs.settle()
    expect(pair.rows.session('')).toMatchObject({ note: 'Ask Sam now!' })
    expect(pair.rows.rows.noteOf(id)).toBe('Ask Sam now!')

    pair.card.tab.timer.act('skip')
    await tabs.settle()
    expect(pair.card.note()).toBe('')
    pair.rows.writeInRow(id, ' Later')
    pair.rows.rows.leaveNote(id)
    await tabs.settle()
    expect(await storedSession(id)).toMatchObject({ note: 'Ask Sam now! Later' })
    expect(pair.card.note()).toBe('')
    expect(await storedNotes()).toEqual({})
  })

  it('in the break after it, both follow each other, letter by letter, and what is written on the card later still goes to it (L7, T1)', async () => {
    await seed({})
    const one = await tabs.open()
    one.enter('Write')
    one.write('Slides')
    await tabs.finish(one)
    const { id } = one.session('Write')
    one.writeInRow(id, ' a')
    await tabs.settle()
    expect(one.note()).toBe('Slides a')
    one.write(' b')
    await tabs.settle()
    expect(one.rows.noteOf(id)).toBe('Slides a b')
    expect(await storedSession(id)).toMatchObject({ note: 'Slides a b' })
  })

  it.each([true, false])('what is being typed on the card at that moment stays, and no word is lost (C7), the card first: %s', async (cardFirst) => {
    const { newest, sessions, notes } = tasks('one')
    await seed({ sessions, notes })
    const [card, other] = [await tabs.open(), await tabs.open()]
    card.enter('Write')
    await tabs.settle()
    const inRow = (): void => {
      other.writeInRow(newest.id, ' there')
      other.rows.leaveNote(newest.id)
    }
    if (cardFirst) {
      card.write(' here')
      inRow()
    } else {
      inRow()
      await new Promise((resolve) => setTimeout(resolve, 0))
      card.write(' here')
    }
    await tabs.settle()
    expect(card.note().split(/\s+/)).toEqual(expect.arrayContaining(['Slides', 'here']))
    card.tab.timer.holdNote(false)
    await tabs.settle()
    const stored = `${(await storedNote('Write'))?.text} ${(await storedSession(newest.id)).note}`.split(/\s+/)
    expect(stored).toEqual(expect.arrayContaining(['Slides', 'here', 'there']))
  })
})

describe('four sessions with the same note (slice R17, K10; D-196)', () => {
  it.each(WHERE.flatMap(([where, open]) => ON_CARD.map(([place, onCard]) => ({ where, open, place, onCard }))))(
    'an edit of the second changes only that one, and one of the newest the living note too, the task $place, $where; with the fourth deleted, the third is the newest',
    async ({ open, onCard }) => {
      await seed({ sessions: [session('Plan', {}, YESTERDAY)] })
      const pair = await open()
      pair.card.enter('Write')
      pair.card.write('Slides')
      for (let count = 0; count < 4; count++) {
        await tabs.finish(pair.card)
      }
      const ids = (pair.rows.tab.log.getSnapshot().sessions ?? [])
        .filter(({ taskName }) => taskName === 'Write')
        .toSorted((a, b) => a.startedAt.localeCompare(b.startedAt))
        .map(({ id }) => id)
      expect(ids).toHaveLength(4)
      const [, second, third, fourth] = ids
      if (!onCard) {
        pair.card.enter('Plan')
        await tabs.settle()
      }
      /** The four sessions, the living note with the session that has it, and the card. */
      const all = async () => {
        const living = await storedNote('Write')
        return { four: (await Promise.all(ids.map(storedSession))).map((stored) => stored.note), living: living?.text, copiedTo: living?.copiedTo, card: pair.card.note() }
      }
      const edit = async (id: string, text: string): Promise<void> => {
        pair.rows.writeInRow(id, text)
        pair.rows.rows.leaveNote(id)
        pair.rows.rows.hold(null)
        await tabs.settle()
      }
      const card = (text: string): string => (onCard ? text : '')
      expect(await all()).toEqual({ four: ['Slides', 'Slides', 'Slides', 'Slides'], living: 'Slides', copiedTo: fourth, card: card('Slides') })

      await edit(second, ' two')
      expect(await all()).toEqual({ four: ['Slides', 'Slides two', 'Slides', 'Slides'], living: 'Slides', copiedTo: fourth, card: card('Slides') })

      await edit(fourth, ' four')
      expect(await all()).toEqual({ four: ['Slides', 'Slides two', 'Slides', 'Slides four'], living: 'Slides four', copiedTo: fourth, card: card('Slides four') })

      // The third says something else than the living note by now, so that one stays (D-179).
      expect(await pair.rows.rows.remove(fourth)).toBe(true)
      await edit(third, ' three')
      expect(await all()).toEqual({ four: ['Slides', 'Slides two', 'Slides three', 'Slides four'], living: 'Slides four', copiedTo: fourth, card: card('Slides four') })
    },
  )

  it.each(WHERE.flatMap(([where, open]) => ON_CARD.map(([place, onCard]) => ({ where, open, place, onCard }))))(
    'the fourth deleted with its note unchanged, then an edit of the third: the living note follows, the task $place, $where',
    async ({ open, onCard }) => {
      const four = [1, 2, 3, 4].map((day) => session('Write', { note: 'Slides' }, `2026-12-0${day}`))
      const [first, second, third, fourth] = four
      await seed({ sessions: [...four, session('Plan', {}, YESTERDAY)], notes: [note('Write', 'Slides', fourth.id)] })
      const pair = await open()
      pair.card.enter(onCard ? 'Write' : 'Plan')
      await tabs.settle()
      expect(await pair.rows.rows.remove(fourth.id)).toBe(true)
      await tabs.settle()
      expect(await storedNote('Write')).toMatchObject({ text: 'Slides' })

      pair.rows.writeInRow(third.id, ' three')
      pair.rows.rows.leaveNote(third.id)
      await tabs.settle()
      expect([await storedSession(first.id), await storedSession(second.id)]).toEqual([first, second])
      expect(await storedSession(third.id)).toMatchObject({ note: 'Slides three' })
      expect(await storedSession(fourth.id)).toMatchObject({ note: 'Slides', deleted: true })
      expect(await storedNote('Write')).toMatchObject({ text: 'Slides three', copiedTo: third.id })
      expect(pair.card.note()).toBe(onCard ? 'Slides three' : '')
      expect(await noteWhenEntered(pair, 'Write')).toBe('Slides three')
    },
  )
})

describe('a delete, and Undo (L5, L6, L7, M2, C7)', () => {
  it.each(CASES)('$count, the task $place, $where: the note goes with the last session only, and not from the card; Undo brings back both', async ({ open, count, onCard }) => {
    const { newest, sessions, notes } = tasks(count)
    await seed({ sessions, notes })
    const pair = await open()
    pair.card.enter(onCard ? 'Write' : 'Plan')
    await tabs.settle()
    const [before, living] = [await storedSession(newest.id), await storedNote('Write')]

    expect(await pair.rows.rows.remove(newest.id)).toBe(true)
    await tabs.settle()
    const gone = await storedSession(newest.id)
    expect(gone).toMatchObject({ deleted: true, taskName: 'Write', note: 'Slides' })
    expect(happened(gone)).toEqual(happened(before))
    const empties = count === 'one' && !onCard
    expect(await storedNotes()).toEqual(empties ? { read: 'Pages' } : { write: 'Slides', read: 'Pages' })
    // The old note was back on the card there, and one more word saved it again.
    expect(await noteWhenEntered(pair, 'Write')).toBe(empties ? '' : 'Slides')
    pair.card.enter(onCard ? 'Write' : 'Plan')
    await tabs.settle()

    expect(await pair.rows.rows.undoDelete()).toBe(newest.id)
    await tabs.settle()
    expect(await storedSession(newest.id)).toEqual({ ...before, changedAt: gone.changedAt })
    expect(await storedNote('Write')).toMatchObject({ text: 'Slides', copiedTo: living?.copiedTo })
    expect(await noteWhenEntered(pair, 'Write')).toBe('Slides')
    // That session has it, and the next one gets it too (L7, D-196).
    await tabs.finish(pair.card)
    expect(pair.card.session('Write')).toMatchObject({ note: 'Slides' })
  })

  it.each(WHERE)('%s: with another session left, its note stays the task’s also when it never had a living one', async (_where, open) => {
    const { newest, sessions } = tasks('several')
    await seed({ sessions })
    const pair = await open()
    await pair.rows.rows.remove(newest.id)
    await tabs.settle()
    expect(await noteWhenEntered(pair, 'Write')).toBe('Slides')
  })

  it.each(WHERE)('%s: right after typing in its note, Undo brings back the last letters too', async (_where, open) => {
    const { newest, sessions, notes } = tasks('one')
    await seed({ sessions, notes })
    const pair = await open()
    pair.rows.writeInRow(newest.id, ' and more')
    // At once: only the first letter is on its way.
    await pair.rows.rows.remove(newest.id)
    await tabs.settle()
    expect(await storedSession(newest.id)).toMatchObject({ deleted: true, note: 'Slides and more' })
    expect(await storedNotes()).toEqual({ read: 'Pages' })
    await pair.rows.rows.undoDelete()
    await tabs.settle()
    expect(await storedSession(newest.id)).toMatchObject({ deleted: false, note: 'Slides and more' })
    expect(await storedNotes()).toEqual({ write: 'Slides and more', read: 'Pages' })
    expect(pair.rows.rows.noteOf(newest.id)).toBe('Slides and more')
  })

  it.each(WHERE)('%s: a note written for that task since stays when the session comes back (L6)', async (_where, open) => {
    const { newest, sessions, notes } = tasks('one')
    await seed({ sessions, notes })
    const pair = await open()
    await pair.rows.rows.remove(newest.id)
    await tabs.settle()
    pair.card.enter('Write')
    pair.card.write('New')
    await tabs.settle()
    await pair.rows.rows.undoDelete()
    await tabs.settle()
    expect(await storedNotes()).toEqual({ write: 'New', read: 'Pages' })
    expect(pair.card.note()).toBe('New')
  })

  it('the dots on the card don’t change; the total and the streak do, and come back (R2)', async () => {
    await seed({ sessions: [session('Before', {}, YESTERDAY)] })
    const one = await tabs.open()
    one.enter('Write')
    await tabs.finish(one)
    const numbers = () => {
      const { todaySeconds, streak } = one.tab.log.getSnapshot()
      return { todaySeconds, days: streak?.days, dots: one.tab.timer.getSnapshot().view.dots }
    }
    const with2 = numbers()
    expect(with2).toMatchObject({ todaySeconds: 1500, days: 2, dots: 1 })
    await one.rows.remove(one.session('Write').id)
    await tabs.settle()
    expect(numbers()).toMatchObject({ todaySeconds: 0, days: 1, dots: 1 })
    await one.rows.undoDelete()
    await tabs.settle()
    expect(numbers()).toEqual(with2)
  })

  it('without a name: its note on the card goes only with a session that has exactly that one', async () => {
    const nameless = session('', { note: 'Ask Sam' })
    const write = session('Write')
    await seed({ sessions: [nameless, write], notes: [note('', 'Later')] })
    const one = await tabs.open()
    // Not by typing a name, which takes the note along (D-178).
    await one.rows.workOnAgain(write.id)
    await one.rows.remove(nameless.id)
    await tabs.settle()
    expect(await storedNotes()).toEqual({ '': 'Later' })
    expect(one.rows.getSnapshot().news).toMatchObject({ kind: 'session_deleted', name: 'Focus' })
  })
})

describe('by what is stored, not by the list on screen (C2)', () => {
  /** Another tab's change that this one hasn't heard of. */
  const around = (id: string, change: Partial<SessionRecord>): Promise<void> =>
    withDatabase(async (db) => {
      await db.put('sessions', { ...((await db.get('sessions', id)) as SessionRecord), ...change })
    })

  it('a session of the task that another tab saved meanwhile keeps the note there', async () => {
    const { newest, older, sessions, notes } = tasks('one')
    await seed({ sessions, notes })
    const one = await tabs.open()
    await withDatabase((db) => db.put('sessions', older))
    one.rename(newest.id, 'Report')
    await tabs.settle()
    expect(await storedNotes()).toEqual({ write: 'Slides', read: 'Pages' })
  })

  it('one that another tab deleted meanwhile doesn’t', async () => {
    const { newest, older, sessions, notes } = tasks('several')
    await seed({ sessions, notes })
    const one = await tabs.open()
    await around(older.id, { deleted: true })
    await one.rows.remove(newest.id)
    await tabs.settle()
    expect(await storedNotes()).toEqual({ read: 'Pages' })
  })

  it('one of the task’s sessions that still waits to be saved here counts too', async () => {
    const { newest, sessions, notes } = tasks('one')
    await seed({ sessions, notes })
    const one = await tabs.open()
    one.enter('Write')
    one.storage.trouble.savesFail = true
    await tabs.finish(one)
    one.storage.trouble.savesFail = false
    one.tab.timer.act('skip')
    one.enter('Plan')
    one.storage.trouble.savesFail = false
    await one.rows.remove(newest.id)
    await tabs.settle()
    expect((await storedNotes()).write).toBe('Slides')
  })
})

describe('one save, or none (C2)', () => {
  /** The next writes to `store` fail inside the transaction, as when the disk is full. */
  function putsFail(store: string): () => void {
    const real = IDBObjectStore.prototype.put
    const spy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args) {
      if (this.name === store) {
        throw new DOMException('Made up.', 'QuotaExceededError')
      }
      return real.apply(this, args)
    })
    return () => spy.mockRestore()
  }

  const CHANGES: readonly (readonly [string, SessionChange])[] = [
    ['a rename', { taskName: 'Report' }],
    ['a note', { note: 'Other' }],
    ['a delete', { deleted: true }],
  ]

  it.each(CHANGES.flatMap(([what, change]) => ['notes', 'sessions'].map((store) => [what, store, change] as const)))('%s, and %s can’t be written: neither changes, stored or on screen', async (_what, store, change) => {
    const { newest, sessions, notes } = tasks('one')
    await seed({ sessions, notes })
    const one = await tabs.open()
    const [before, listed] = [await everything(), one.tab.log.getSnapshot().sessions]
    const works = putsFail(store)
    expect(await one.tab.log.changeSession(newest.id, change)).toEqual({ type: 'failed' })
    works()
    await tabs.settle()
    expect(await everything()).toEqual(before)
    expect(one.tab.log.getSnapshot().sessions).toEqual(listed)
    expect(await one.tab.log.changeSession(newest.id, change)).toMatchObject({ type: 'applied' })
  })

  it('an Undo whose note can’t be written brings back neither, and the next try both (M3)', async () => {
    const { newest, sessions, notes } = tasks('one')
    await seed({ sessions, notes })
    const one = await tabs.open()
    await one.rows.remove(newest.id)
    await tabs.settle()
    const before = await everything()
    const works = putsFail('notes')
    expect(await one.rows.undoDelete()).toBeNull()
    works()
    expect(await everything()).toEqual(before)
    expect(await one.rows.undoDelete()).toBe(newest.id)
    await tabs.settle()
    expect(await storedNotes()).toEqual({ write: 'Slides', read: 'Pages' })
  })
})

describe('the same session in two tabs (C4)', () => {
  const RENAME = (one: RowTab, id: string) => one.rename(id, 'Report')
  const WRITE = (one: RowTab, id: string) => {
    one.writeInRow(id, ' done')
    one.rows.leaveNote(id)
    one.rows.hold(null)
  }
  const DELETE = (one: RowTab, id: string) => void one.rows.remove(id)
  const ACTS = [
    ['a rename', RENAME],
    ['a note', WRITE],
    ['a delete', DELETE],
  ] as const

  it.each(ACTS.flatMap(([first, a]) => ACTS.flatMap(([second, b]) => [true, false].map((atOnce) => ({ first, a, second, b, how: atOnce ? 'at once' : 'one after the other', atOnce })))))(
    '$first in one and $second in the other, $how: both count, and both tabs show the same',
    async ({ a, b, first, second, atOnce }) => {
      const { newest, sessions, notes } = tasks('one')
      await seed({ sessions, notes })
      const [one, two] = [await tabs.open(), await tabs.open()]
      a(one, newest.id)
      if (!atOnce) {
        await tabs.settle()
      }
      if (atOnce || first !== 'a delete') {
        b(two, newest.id)
      }
      await tabs.settle()
      const did = new Set([first, ...(atOnce || first !== 'a delete' ? [second] : [])])
      const stored = await storedSession(newest.id)
      expect(stored).toMatchObject({ taskName: did.has('a rename') ? 'Report' : 'Write', deleted: did.has('a delete') })
      expect(stored.note.split(' ')).toEqual(expect.arrayContaining(did.has('a note') ? ['Slides', 'done'] : ['Slides']))
      expect(happened(stored)).toEqual(happened(newest))
      const listed = [one, two].map(({ tab }) => tab.log.getSnapshot().sessions?.find(({ id }) => id === newest.id))
      expect(listed).toEqual(stored.deleted ? [undefined, undefined] : [stored, stored])
      // Neither is left with something unsaved.
      expect([one, two].map(({ rows }) => rows.getSnapshot().typed.size)).toEqual([0, 0])
      // And the note is under the name the session has, or gone with it.
      const { write, report } = await storedNotes()
      expect({ write, report }).toEqual(stored.deleted ? { write: undefined, report: undefined } : did.has('a rename') ? { write: undefined, report: stored.note } : { write: stored.note, report: undefined })
    },
  )

  it('a letter in a note makes no tab read all sessions; the others hear of it once you leave the note (C4)', async () => {
    const { newest, sessions, notes } = tasks('several')
    await seed({ sessions, notes })
    const [one, two] = [await tabs.open(), await tabs.open()]
    const reads = [one, two].map(({ storage }) => storage.tries.sessionReads)
    const posted = tabs.posted('session_saved')
    for (const letter of ' done now') {
      two.writeInRow(newest.id, letter)
      await tabs.settle()
    }
    expect([one, two].map(({ storage }) => storage.tries.sessionReads)).toEqual(reads)
    expect(tabs.posted('session_saved')).toBe(posted)
    expect(two.session('Write').note).toBe('Slides done now')
    two.rows.leaveNote(newest.id)
    await tabs.settle()
    expect(tabs.posted('session_saved')).toBe(posted + 1)
    expect(one.session('Write').note).toBe('Slides done now')
    // Leaving it again has nothing new to say.
    two.rows.leaveNote(newest.id)
    await tabs.settle()
    expect(tabs.posted('session_saved')).toBe(posted + 1)
  })

  it('a rename and a delete send the message once each, and every tab follows', async () => {
    const { newest, sessions, notes } = tasks('one')
    await seed({ sessions, notes })
    const [one, two] = [await tabs.open(), await tabs.open()]
    two.rename(newest.id, 'Report')
    await tabs.settle()
    expect(tabs.posted('session_saved')).toBe(1)
    expect(one.session('Report').id).toBe(newest.id)
    await one.rows.remove(newest.id)
    await tabs.settle()
    expect(tabs.posted('session_saved')).toBe(2)
    expect(() => two.session('Report')).toThrow()
  })
})

describe('a session that finished in a tab that can’t save (C5, C6)', () => {
  /** "Write" is on the card with "Slides", its session ended, and nothing can be saved. */
  async function unsaved(seeded: readonly SessionRecord[] = []): Promise<RowTab> {
    await seed({ sessions: seeded })
    const one = await tabs.open()
    one.enter('Write')
    one.write('Slides')
    one.tab.timer.holdNote(false)
    await tabs.settle()
    one.storage.trouble.savesFail = true
    await tabs.finish(one)
    return one
  }

  /**
   * The tab is out of date: it can't read or save anything, and shows what
   * finished there, "Plan" and then "Write", which is on the card.
   */
  async function outOfDate(seeded: readonly SessionRecord[] = []): Promise<RowTab> {
    await seed({ sessions: seeded })
    const one = await tabs.open()
    one.enter('Plan')
    await tabs.settle()
    one.storage.close('newer_version')
    await tabs.finish(one)
    one.enter('Write')
    one.write('Slides')
    one.tab.timer.holdNote(false)
    await tabs.finish(one)
    expect(one.tab.log.getSnapshot()).toMatchObject({ sessions: null, status: 'stepped_aside' })
    return one
  }

  it('is saved as it was changed, once, once saving works', async () => {
    const one = await unsaved()
    const waiting = one.tab.timer.getSnapshot().records.at(-1)
    const id = waiting?.id ?? ''
    expect(await one.tab.log.changeSession(id, { taskName: 'Report' })).toMatchObject({ type: 'applied', session: { taskName: 'Report' } })
    await one.tab.log.writeSessionNote(id, 'Slides', 'Slides done')
    allWorks(one)
    await one.tab.log.tryAgain()
    await tabs.settle()
    const { sessions } = one.tab.log.getSnapshot()
    expect(sessions).toMatchObject([{ id, taskName: 'Report', note: 'Slides done' }])
    expect(happened(await storedSession(id))).toEqual(waiting === undefined ? {} : happened(waiting))
  })

  it('other capitals are its task’s note’s too, at once (L2)', async () => {
    const one = await unsaved()
    await one.tab.log.changeSession(one.tab.timer.getSnapshot().records.at(-1)?.id ?? '', { taskName: 'WRITE' })
    allWorks(one)
    await one.tab.log.tryAgain()
    await tabs.settle()
    expect(await storedNote('Write')).toMatchObject({ name: 'WRITE', text: 'Slides' })
  })

  it('one deleted there is gone from its list at once, and stays deleted after the save', async () => {
    const one = await outOfDate()
    const { id } = one.session('Write')
    expect(await one.rows.remove(id)).toBe(true)
    expect(one.tab.log.getSnapshot().finishedHere).toMatchObject([{ taskName: 'Plan' }])
    expect(await one.rows.undoDelete()).toBe(id)
    expect(one.session('Write').id).toBe(id)
    await one.rows.remove(id)
    const other = await tabs.open()
    await tabs.useHere(other)
    expect(other.tab.timer.getSnapshot().loaded).toBe(true)
    expect(other.tab.log.getSnapshot().sessions).toMatchObject([{ taskName: 'Plan' }])
    expect(await storedSession(id)).toMatchObject({ deleted: true })
  })

  it.each([
    ['no other session has the old name: the note moves', false, 'Plan', { report: 'Slides done' }],
    ['another session has it: the note stays', true, 'Plan', { write: 'Slides done' }],
    ['it is on the card: the note stays', false, 'Write', { write: 'Slides done' }],
  ])('a rename and a note go along with Use here, and the tab that takes the timer runs the note’s rules: %s (C6)', async (_what, hasOther, onCard, expected) => {
    const one = await outOfDate(hasOther ? [session('Write', {}, YESTERDAY)] : [])
    const { id } = one.session('Write')
    if (onCard !== 'Write') {
      await one.rows.workOnAgain(one.session(onCard).id)
    }
    one.writeInRow(id, ' done')
    one.rename(id, 'Report')
    await tabs.settle()
    expect(one.rows.getSnapshot()).toMatchObject({ news: null, typed: new Map() })
    const other = await tabs.open()
    await tabs.useHere(other)
    expect(other.session('Report')).toMatchObject({ id, note: 'Slides done' })
    expect(await storedNotes()).toEqual(expected)
    expect(await noteWhenEntered({ rows: other, card: other }, 'Write')).toBe('write' in expected ? 'Slides done' : '')
    expect(await noteWhenEntered({ rows: other, card: other }, 'Report')).toBe('Slides done')
  })

  it.each([
    ['its task’s last one: the note is emptied', false, 'Plan', {}],
    ['another one is left', true, 'Plan', { write: 'Slides' }],
    ['the task is on the card', false, 'Write', { write: 'Slides' }],
  ])('a delete, by the same rules: %s (C6)', async (_what, hasOther, onCard, expected) => {
    const one = await outOfDate(hasOther ? [session('Write', {}, YESTERDAY)] : [])
    if (onCard !== 'Write') {
      await one.rows.workOnAgain(one.session(onCard).id)
    }
    await one.rows.remove(one.session('Write').id)
    const other = await tabs.open()
    await tabs.useHere(other)
    expect(await storedNotes()).toEqual(expected)
    expect(await noteWhenEntered({ rows: other, card: other }, 'Write')).toBe('write' in expected ? 'Slides' : '')
  })

  it('a task that was on the card at the delete or the rename keeps its note, also when the card has moved on before the save', async () => {
    for (const change of [{ deleted: true }, { taskName: 'Report' }]) {
      globalThis.indexedDB = new IDBFactory()
      tabs = new RowTabs({ now: toronto(TODAY, '13:00') })
      const one = await outOfDate()
      expect(await one.tab.log.changeSession(one.session('Write').id, change)).toMatchObject({ type: 'applied' })
      expect(await one.rows.workOnAgain(one.session('Plan').id)).toBe(true)
      const other = await tabs.open()
      await tabs.useHere(other)
      expect(await storedNotes()).toEqual({ write: 'Slides' })
    }
  })

  it('what is written for a task after its last session was deleted there stays, wherever the card is at the save', async () => {
    const one = await outOfDate()
    await one.rows.workOnAgain(one.session('Plan').id)
    await one.rows.remove(one.session('Write').id)
    tabs.passes(MINUTE)
    one.enter('Write')
    one.write('More')
    one.tab.timer.holdNote(false)
    await one.rows.workOnAgain(one.session('Plan').id)
    const other = await tabs.open()
    await tabs.useHere(other)
    expect((await storedNotes()).write).toContain('More')
  })
})

describe('a name, typed in a row (N1 to N5)', () => {
  async function opened(taskName = 'Write'): Promise<{ readonly one: RowTab; readonly id: string }> {
    const record = session(taskName, { note: 'Slides' })
    await seed({ sessions: [record], notes: taskName === '' ? [] : [note(taskName, 'Slides', record.id)] })
    return { one: await tabs.open(), id: record.id }
  }

  it('is saved when it is finished, not letter by letter', async () => {
    const { one, id } = await opened()
    one.rows.typeName(id, 'Rep')
    one.rows.typeName(id, 'Report')
    await tabs.settle()
    expect(one.storage.tries.sessionChanges).toBe(0)
    expect((await storedSession(id)).taskName).toBe('Write')
    one.rows.finishName(id)
    await tabs.settle()
    expect((await storedSession(id)).taskName).toBe('Report')
    expect(one.rows.getSnapshot().typed.size).toBe(0)
    // Leaving the field after Enter finishes nothing more.
    one.rows.finishName(id)
    await tabs.settle()
    expect(one.storage.tries.sessionChanges).toBe(1)
  })

  it.each([
    ['emptied', ''],
    ['only spaces', '   '],
    ['the same', 'Write'],
    ['the same with spaces around it', '  Write '],
  ])('%s: the old one is back, and nothing is saved', async (_what, typed) => {
    const { one, id } = await opened()
    one.rename(id, typed)
    await tabs.settle()
    expect(one.storage.tries.sessionChanges).toBe(0)
    expect(await storedSession(id)).toMatchObject({ taskName: 'Write', changedAt: null })
    expect(one.rows.getSnapshot()).toMatchObject({ typed: new Map(), changes: 0 })
  })

  it('Esc puts the old one back', async () => {
    const { one, id } = await opened()
    one.rows.typeName(id, 'Rep')
    one.rows.dropName(id)
    one.rows.finishName(id)
    await tabs.settle()
    expect((await storedSession(id)).taskName).toBe('Write')
  })

  it('"Focus" stands for no name: going in and out of the field doesn’t save it, typing another does', async () => {
    const { one, id } = await opened('')
    one.rename(id, 'Focus')
    await tabs.settle()
    expect(await storedSession(id)).toMatchObject({ taskName: '', changedAt: null })
    one.rename(id, 'Focus on slides')
    await tabs.settle()
    expect((await storedSession(id)).taskName).toBe('Focus on slides')
  })

  it('takes 120 characters on one line: a letter in the middle of a full one isn’t taken, and the end stays', async () => {
    const full = `${'a'.repeat(119)}z`
    const { one, id } = await opened(full)
    one.rows.typeName(id, `${'a'.repeat(50)}b${'a'.repeat(69)}z`)
    expect(one.rows.getSnapshot().typed.get(id)?.name).toBe(full)
    one.rows.typeName(id, 'Two\nlines')
    expect(one.rows.getSnapshot().typed.get(id)?.name).toBe('Two lines')
  })

  it('one finished in another page is kept: it needs no field', async () => {
    const { one, id } = await opened()
    one.rows.hold(id)
    one.rows.typeName(id, 'Report')
    // The page is gone, and only then it is finished.
    one.rows.hold(null)
    one.rows.finishName(id)
    await tabs.settle()
    expect((await storedSession(id)).taskName).toBe('Report')
  })
})

describe('a note, typed in a row (T1 to T3)', () => {
  it('never saves two at a time, and always the latest text', async () => {
    const { newest, sessions, notes } = tasks('one')
    await seed({ sessions, notes })
    const one = await tabs.open()
    const letGo = one.storage.hold('save')
    one.writeInRow(newest.id, ' twenty letters more.')
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(one.storage.tries.sessionChanges).toBe(1)
    letGo()
    await tabs.settle()
    // The first letter, and then all the others at once.
    expect(one.storage.tries.sessionChanges).toBe(2)
    expect((await storedSession(newest.id)).note).toBe('Slides twenty letters more.')
    expect(one.rows.getSnapshot().typed.size).toBe(0)
  })

  it('what can’t be saved stays, is said once, and again when you leave it; the next letter and leaving it try again', async () => {
    const { newest, sessions, notes } = tasks('one')
    await seed({ sessions, notes })
    const one = await tabs.open()
    const count = (): number => one.rows.getSnapshot().news?.count ?? 0
    one.storage.trouble.savesFail = true
    one.writeInRow(newest.id, ' a')
    await tabs.settle()
    one.writeInRow(newest.id, 'b')
    await tabs.settle()
    expect(one.rows.getSnapshot().news).toEqual({ count: 1, kind: 'save_failed', name: '' })
    expect(one.storage.tries.sessionChanges).toBeGreaterThan(1)
    one.rows.leaveNote(newest.id)
    await tabs.settle()
    expect(count()).toBe(2)
    expect(one.rows.noteOf(newest.id)).toBe('Slides ab')
    expect((await storedSession(newest.id)).note).toBe('Slides')

    one.storage.trouble.savesFail = false
    one.rows.leaveNote(newest.id)
    await tabs.settle()
    expect((await storedSession(newest.id)).note).toBe('Slides ab')
    expect(await storedNotes()).toMatchObject({ write: 'Slides ab' })
    expect(count()).toBe(2)
    expect(one.rows.getSnapshot().typed.size).toBe(0)
  })

  it('that failed here, and was changed in another tab meanwhile: both are kept', async () => {
    const { newest, sessions, notes } = tasks('one')
    await seed({ sessions, notes })
    const [one, two] = [await tabs.open(), await tabs.open()]
    two.storage.trouble.savesFail = true
    two.writeInRow(newest.id, ' mine')
    await tabs.settle()
    one.writeInRow(newest.id, ' yours')
    one.rows.leaveNote(newest.id)
    await tabs.settle()
    two.storage.trouble.savesFail = false
    two.writeInRow(newest.id, '!')
    await tabs.settle()
    expect((await storedSession(newest.id)).note.split(' ').toSorted()).toEqual(['Slides', 'mine!', 'yours'].toSorted())
    expect(two.rows.noteOf(newest.id)).toBe((await storedSession(newest.id)).note)
  })

  it('takes 5,000 characters, and the end stays', async () => {
    const full = `${'a'.repeat(4999)}z`
    const record = session('Write', { note: full })
    await seed({ sessions: [record] })
    const one = await tabs.open()
    one.rows.writeNote(record.id, `b${full}`)
    expect(one.rows.noteOf(record.id)).toBe(full)
    expect(one.storage.tries.sessionChanges).toBe(0)
  })
})

describe('messages for the bottom of the window (M1 to M5)', () => {
  it('a delete names the task, and an Undo that can’t be saved can be tried again', async () => {
    const { newest, sessions, notes } = tasks('one')
    await seed({ sessions, notes })
    const one = await tabs.open()
    await one.rows.remove(newest.id)
    expect(one.rows.getSnapshot().news).toEqual({ count: 1, kind: 'session_deleted', name: 'Write' })
    one.storage.trouble.savesFail = true
    expect(await one.rows.undoDelete()).toBeNull()
    expect(one.rows.getSnapshot().news).toEqual({ count: 2, kind: 'undo_failed', name: '' })
    expect(await one.rows.undoDelete()).toBeNull()
    expect(one.rows.getSnapshot().news).toMatchObject({ count: 3, kind: 'undo_failed' })
    one.storage.trouble.savesFail = false
    // Pressed twice: the second does nothing.
    const [first, second] = await Promise.all([one.rows.undoDelete(), one.rows.undoDelete()])
    expect([first, second]).toEqual([newest.id, null])
    await tabs.settle()
    expect(one.session('Write').id).toBe(newest.id)
    expect(one.rows.getSnapshot().news).toMatchObject({ count: 3 })
    // There is nothing left to bring back.
    expect(await one.rows.undoDelete()).toBeNull()
  })

  it('Undo brings back the last one only, and keeps what changed since', async () => {
    const { newest, older, sessions, notes } = tasks('several')
    await seed({ sessions, notes })
    const [one, two] = [await tabs.open(), await tabs.open()]
    await one.rows.remove(older.id)
    await one.rows.remove(newest.id)
    await two.tab.log.changeSession(newest.id, { note: 'Changed since' })
    expect(await one.rows.undoDelete()).toBe(newest.id)
    await tabs.settle()
    expect(await storedSession(newest.id)).toMatchObject({ deleted: false, note: 'Changed since' })
    expect(await storedSession(older.id)).toMatchObject({ deleted: true })
  })

  it('a rename and a delete that can’t be saved say so, and change nothing', async () => {
    const { newest, sessions, notes } = tasks('one')
    await seed({ sessions, notes })
    const one = await tabs.open()
    one.storage.trouble.savesFail = true
    one.rename(newest.id, 'Report')
    await tabs.settle()
    expect(one.rows.getSnapshot()).toMatchObject({ news: { count: 1, kind: 'save_failed', name: '' }, changes: 1 })
    expect(one.rows.getSnapshot().typed.get(newest.id)).toEqual({ name: 'Report' })
    expect(await one.rows.remove(newest.id)).toBe(false)
    expect(one.rows.getSnapshot().news).toEqual({ count: 2, kind: 'save_failed', name: '' })
    expect(one.session('Write').id).toBe(newest.id)
    // Finishing it again tries again.
    one.storage.trouble.savesFail = false
    one.rows.finishName(newest.id)
    await tabs.settle()
    expect(one.session('Report').id).toBe(newest.id)
    expect(one.rows.getSnapshot().typed.size).toBe(0)
  })

  it('each new name and each letter counts as your next change', async () => {
    const { newest, sessions, notes } = tasks('one')
    await seed({ sessions, notes })
    const one = await tabs.open()
    one.rename(newest.id, 'Report')
    expect(one.rows.getSnapshot().changes).toBe(1)
    one.writeInRow(newest.id, ' a')
    expect(one.rows.getSnapshot().changes).toBe(3)
    await tabs.settle()
  })
})

describe('the row you are typing in (F4)', () => {
  it.each([
    ['another tab deletes it', (two: RowTab, id: string) => two.rows.remove(id)],
    [
      'the sessions can’t be read',
      async (_two: RowTab, _id: string, one: RowTab) => {
        one.storage.trouble.readsFail = true
        tabs.sayChanged()
        await tabs.settle()
        expect(one.tab.log.getSnapshot().sessions).toBeNull()
      },
    ],
  ])('stays as it was, with what you type in it saved, when %s', async (_what, happens) => {
    const { newest, sessions, notes } = tasks('one')
    await seed({ sessions, notes })
    const [one, two] = [await tabs.open(), await tabs.open()]
    one.writeInRow(newest.id, ' a')
    await tabs.settle()
    await happens(two, newest.id, one)
    await tabs.settle()
    expect(one.rows.getSnapshot().held).toMatchObject({ id: newest.id, note: 'Slides a' })
    for (const letter of ' s n') {
      one.writeInRow(newest.id, letter)
      await tabs.settle()
    }
    expect(one.rows.noteOf(newest.id)).toBe('Slides a s n')
    expect((await storedSession(newest.id)).note).toBe('Slides a s n')
    expect(one.rows.getSnapshot().news).toBeNull()
    one.rows.leaveNote(newest.id)
    one.rows.hold(null)
    expect(one.rows.getSnapshot().held).toBeNull()
  })

  it('goes when you delete it yourself, also straight from one of its fields; not if that can’t be saved', async () => {
    const { newest, sessions, notes } = tasks('one')
    await seed({ sessions, notes })
    const one = await tabs.open()
    one.rows.hold(newest.id)
    one.storage.trouble.savesFail = true
    expect(await one.rows.remove(newest.id)).toBe(false)
    expect(one.rows.getSnapshot().held).toMatchObject({ id: newest.id, deleted: false })
    one.storage.trouble.savesFail = false
    expect(await one.rows.remove(newest.id)).toBe(true)
    expect(one.rows.getSnapshot().held).toBeNull()
  })

  it('goes too when you delete one that another tab had already deleted', async () => {
    const { newest, sessions, notes } = tasks('one')
    await seed({ sessions, notes })
    const [one, two] = [await tabs.open(), await tabs.open()]
    one.rows.hold(newest.id)
    await two.rows.remove(newest.id)
    await tabs.settle()
    expect(one.rows.getSnapshot().held).toMatchObject({ id: newest.id })
    expect(await one.rows.remove(newest.id)).toBe(true)
    expect(one.rows.getSnapshot()).toMatchObject({ held: null, news: null })
  })

  it('follows a name that another tab gives it', async () => {
    const { newest, sessions, notes } = tasks('one')
    await seed({ sessions, notes })
    const [one, two] = [await tabs.open(), await tabs.open()]
    one.rows.hold(newest.id)
    two.rename(newest.id, 'Report')
    await tabs.settle()
    expect(one.rows.getSnapshot().held).toMatchObject({ taskName: 'Report' })
  })

  it('renamed while another tab had deleted it: Undo there brings its note back under the new name', async () => {
    const { newest, sessions, notes } = tasks('one')
    await seed({ sessions, notes })
    const [one, two] = [await tabs.open(), await tabs.open()]
    one.rows.hold(newest.id)
    one.rows.typeName(newest.id, 'Report')
    await two.rows.remove(newest.id)
    await tabs.settle()
    one.rows.finishName(newest.id)
    await tabs.settle()
    await two.rows.undoDelete()
    await tabs.settle()
    expect(await storedNotes()).toEqual({ report: 'Slides', read: 'Pages' })
    expect(await noteWhenEntered({ rows: two, card: one }, 'Report')).toBe('Slides')
  })
})

describe('Work on this again (W1, W2)', () => {
  it('puts the task and that session’s own tag on the card, and the note that was there stays where it was', async () => {
    const tagged = session('Write', { note: 'Slides', tagId: AZ_104.id }, YESTERDAY)
    const last = session('Write', { tagId: READING.id })
    await seed({ sessions: [tagged, last], notes: [note('Write', 'Slides', tagged.id)] })
    const one = await tabs.open()
    // Under a name with no finished sessions: typing another one would take it along.
    one.enter('Plan')
    one.write('Rooms')
    await tabs.settle()
    expect(await one.rows.workOnAgain(tagged.id)).toBe(true)
    await tabs.settle()
    expect(one.tab.timer.getSnapshot().state).toMatchObject({ taskName: 'Write', tagId: AZ_104.id })
    expect(one.note()).toBe('Slides')
    expect(await storedNotes()).toEqual({ write: 'Slides', plan: 'Rooms' })
    expect(await noteWhenEntered({ rows: one, card: one }, 'Plan')).toBe('Rooms')
  })

  it.each([
    ['no tag', null],
    ['a deleted tag', READING_DELETED.id],
  ])('a session with %s leaves none on the card', async (_what, tagId) => {
    const record = session('Write', { tagId })
    await seed({ sessions: [record] })
    const one = await tabs.open()
    one.tab.timer.setTag(READING.id)
    await one.rows.workOnAgain(record.id)
    expect(one.tab.timer.getSnapshot().state).toMatchObject({ taskName: 'Write', tagId: null })
  })

  it('on a break too, and a note without a name stays without one', async () => {
    const record = session('Write', { note: 'Slides', tagId: AZ_104.id }, YESTERDAY)
    await seed({ sessions: [record] })
    const one = await tabs.open()
    one.write('Ask Sam')
    await tabs.finish(one)
    one.tab.timer.act('start')
    expect(one.tab.timer.getSnapshot().view).toMatchObject({ mode: 'short_break', status: 'running' })
    expect(await one.rows.workOnAgain(record.id)).toBe(true)
    await tabs.settle()
    expect(one.tab.timer.getSnapshot()).toMatchObject({ state: { taskName: 'Write', tagId: AZ_104.id }, view: { mode: 'short_break', status: 'running' } })
    expect(one.note()).toBe('Slides')
    expect(one.session('')).toMatchObject({ note: 'Ask Sam' })
    // It was that session's, so nothing starts with it a second time (E1).
    one.tab.timer.act('skip')
    await tabs.settle()
    expect(await noteWhenEntered({ rows: one, card: one }, 'Write')).toBe('Slides')
    expect((await storedNotes())['']).toBeUndefined()
  })

  it('does nothing while a session runs or is paused, or in a tab without the timer (W3)', async () => {
    const record = session('Write', { tagId: AZ_104.id })
    await seed({ sessions: [record] })
    const [one, two] = [await tabs.open(), await tabs.open()]
    expect(await two.rows.workOnAgain(record.id)).toBe(false)
    one.enter('Plan')
    one.tab.timer.act('start')
    expect(await one.rows.workOnAgain(record.id)).toBe(false)
    one.tab.timer.act('pause')
    expect(await one.rows.workOnAgain(record.id)).toBe(false)
    expect(one.tab.timer.getSnapshot().state).toMatchObject({ taskName: 'Plan', tagId: null })
  })

  it('right after a new name and a note typed in that row: the card gets both, and nothing is there twice', async () => {
    const { newest, sessions, notes } = tasks('one')
    await seed({ sessions, notes })
    const one = await tabs.open()
    one.writeInRow(newest.id, ' done')
    one.rows.typeName(newest.id, 'Report')
    expect(await one.rows.workOnAgain(newest.id)).toBe(true)
    await tabs.settle()
    expect(one.tab.timer.getSnapshot().state.taskName).toBe('Report')
    expect(one.note()).toBe('Slides done')
    expect(await storedNotes()).toEqual({ report: 'Slides done', read: 'Pages' })
  })

  it('of a task without a living note starts with its newest session’s', async () => {
    const record = session('Write', { note: 'Slides' })
    await seed({ sessions: [record] })
    const one = await tabs.open()
    await one.rows.workOnAgain(record.id)
    expect(one.note()).toBe('Slides')
  })
})

describe('names and notes are your own', () => {
  const MARKS = ['zebra-name', 'zebra-note', '<b>zebra</b>', '<script>zebra()</script>']

  it('never reach the console, also when a change is refused or fails', async () => {
    const said = [warned, ...(['error', 'info', 'log', 'debug'] as const).map((method) => vi.spyOn(console, method).mockImplementation(() => undefined))]
    const record = session(MARKS[0], { note: MARKS[1] })
    const broken = { ...session(MARKS[0], { note: MARKS[1] }), focusedSeconds: 1 }
    await seed({ sessions: [record, broken], notes: [note(MARKS[0], MARKS[1], record.id)] })
    const one = await tabs.open()
    const change = async (): Promise<void> => {
      one.rename(record.id, `${MARKS[2]} ${one.rows.getSnapshot().changes}`)
      await tabs.settle()
      one.writeInRow(record.id, ` ${MARKS[3]}`)
      one.rows.leaveNote(record.id)
      await tabs.settle()
      await one.rows.remove(record.id)
      await one.rows.undoDelete()
      await tabs.settle()
    }
    await change()
    one.storage.trouble.savesFail = true
    await change()
    expect(await one.tab.log.changeSession(broken.id, { taskName: MARKS[2] })).toMatchObject({ type: 'failed' })
    one.storage.trouble.savesFail = false
    expect(await one.tab.log.changeSession(broken.id, { taskName: MARKS[2] })).toMatchObject({ type: 'refused' })
    expect(await one.tab.log.changeSession(record.id, { taskName: MARKS[2].repeat(20) })).toMatchObject({ type: 'refused' })
    expect(said.flatMap((spy) => spy.mock.calls.flat().map(String)).filter((line) => line.includes('zebra'))).toEqual([])
  })

  it('are stored and named in the message as they were typed', async () => {
    const record = session('Write')
    await seed({ sessions: [record] })
    const one = await tabs.open()
    one.rename(record.id, '<b>Bold</b> & <script>')
    await tabs.settle()
    expect((await storedSession(record.id)).taskName).toBe('<b>Bold</b> & <script>')
    await one.rows.remove(record.id)
    expect(one.rows.getSnapshot().news?.name).toBe('<b>Bold</b> & <script>')
  })
})

describe('the timer goes on', () => {
  it('a letter in a row doesn’t touch a running session, and the next save keeps both', async () => {
    const { newest, sessions, notes } = tasks('one')
    await seed({ sessions, notes })
    const one = await tabs.open()
    one.enter('Plan')
    one.tab.timer.act('start')
    tabs.passes(20 * SECOND)
    one.writeInRow(newest.id, ' done')
    one.tab.timer.act('pause')
    await tabs.settle()
    tabs.passes(MINUTE)
    expect(one.tab.timer.getSnapshot().view).toMatchObject({ mode: 'focus', status: 'paused' })
    expect(await storedNotes()).toMatchObject({ write: 'Slides done' })
  })
})
