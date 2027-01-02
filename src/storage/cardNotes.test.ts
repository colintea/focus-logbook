import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { type IDBPDatabase, openDB } from 'idb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { finishedList } from '../stats/finished.ts'
import { FakeChannels, FakeLocks, FakeTimeouts } from '../testing/fakeTabs.ts'
import { type Clock, DAY, HOUR, MINUTE, openTab, sessionOn, type Tab, toronto } from '../testing/logHarness.ts'
import { ADDED_AT, asVersion4 } from '../testing/presets.ts'
import { AZ_104, tagRecord } from '../testing/tags.ts'
import { type TroubledStorage, troubledStorage } from '../testing/troubledStorage.ts'
import { noteOnCard } from '../timer/cardNote.ts'
import { nameKey } from '../timer/names.ts'
import { type LivingNote, livingNote } from '../timer/notes.ts'
import { movedCaret } from '../timer/noteText.ts'
import type { SavedTimer } from '../timer/savedTimer.ts'
import type { SessionRecord } from '../timer/session.ts'
import type { SessionChange } from '../timer/sessionChange.ts'
import { type NameEdit, type NameEvent, nameStep, runNameStep } from '../timer/taskName.ts'
import { DB_NAME, DB_VERSION, type LogbookStorage, openLogbook, TIMER_KEY } from './db.ts'
import { type OpenEvents, savingTrouble } from './sessionLog.ts'

// Slice R6a's rules through storage, reloads, Use here and failing saves and
// reads (spec 3.5, 3.7, 8.1, 9 and 14; D-147, D-169, D-172, D-178). The
// numbers are the slice's checks. What the rules do without storage is in
// timer/cardNote.test.ts and timer/noteSaving.test.ts, and random runs of all
// of it in notesRandom.test.ts. K1 to K11 are slice R17's checks (D-196).

const READING = tagRecord(4, 'Reading')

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

/** Every living note as stored: its text under the name's key. */
const storedNotes = (): Promise<Record<string, string>> =>
  withDatabase(async (db) => Object.fromEntries(((await db.getAll('notes')) as LivingNote[]).map(({ key, text }) => [key, text])))
const storedNote = (name: string): Promise<LivingNote | undefined> => withDatabase(async (db) => (await db.get('notes', nameKey(name))) as LivingNote | undefined)
/** Every session as stored, in the order they started. */
const storedSessions = (): Promise<SessionRecord[]> =>
  withDatabase(async (db) => ((await db.getAll('sessions')) as SessionRecord[]).sort((a, b) => a.startedAt.localeCompare(b.startedAt)))
const storedTimer = (): Promise<SavedTimer> => withDatabase(async (db) => (await db.get('timer', TIMER_KEY)) as SavedTimer)

interface Seeded {
  readonly sessions?: readonly SessionRecord[]
  readonly notes?: readonly LivingNote[]
}

/** What earlier days left in the database. */
const seed = ({ sessions = [], notes = [] }: Seeded): Promise<void> =>
  withDatabase(async (db) => {
    await db.put('tags', AZ_104)
    await db.put('tags', READING)
    for (const session of sessions) {
      await db.put('sessions', session)
    }
    for (const note of notes) {
      await db.put('notes', note)
    }
  })

const session = (taskName: string, change: Partial<SessionRecord> = {}, localDate = '2026-12-01'): SessionRecord => ({
  ...sessionOn(crypto.randomUUID(), localDate),
  taskName,
  ...change,
})
const note = (name: string, text: string, copiedTo: string | null = null): LivingNote => livingNote(name, text, ADDED_AT, copiedTo)

let locks: FakeLocks
let channels: FakeChannels
let timeouts: FakeTimeouts
let clock: Clock
let tabs: Card[]
let warned: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory()
  locks = new FakeLocks()
  channels = new FakeChannels()
  timeouts = new FakeTimeouts()
  clock = { now: toronto('2026-12-10', '09:00') }
  tabs = []
  // A read that fails is said there; the tests that are about it look.
  warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})

afterEach(() => {
  vi.restoreAllMocks()
})

/** Lets every tab's storage work, lock grants and messages run until things are quiet. */
async function settle(): Promise<void> {
  for (let round = 0; round < 5; round++) {
    await new Promise((resolve) => setTimeout(resolve, 0))
    await Promise.all(tabs.map(({ tab }) => tab.log.settled()))
  }
}

type Troubles = Partial<Pick<TroubledStorage['trouble'], 'savesFail' | 'readsFail' | 'noteReadsFail' | 'timerReadsFail'>>

/** A tab, and what its screen does with the card. */
interface Card {
  readonly called: string
  readonly tab: Tab
  readonly storage: TroubledStorage
  readonly state: () => ReturnType<Tab['timer']['getSnapshot']>['state']
  /** What the note on the card says. */
  readonly note: () => string
  readonly send: (event: NameEvent) => void
  /** Types a name letter by letter, without finishing it. */
  readonly type: (name: string) => void
  readonly enter: (name: string) => void
  /** Types at the end of the note, letter by letter, with the cursor left in it. */
  readonly write: (text: string) => void
  /** The same for one more word, after a space if there is something before it. */
  readonly add: (word: string) => void
  readonly leave: () => void
  readonly press: Tab['timer']['act']
}

let opened = 0

function open(troubles: Troubles = {}, options: { readonly version?: number; readonly open?: (events: OpenEvents) => Promise<LogbookStorage> } = {}): Card {
  const called = `tab ${++opened}`
  const storage = troubledStorage(clock)
  Object.assign(storage.trouble, troubles)
  const tab = openTab({
    clock,
    open: options.open ?? storage.open,
    tabs: { locks: locks.forTab(called), openChannel: channels.forTab(called), after: timeouts.after, databaseVersion: options.version ?? DB_VERSION },
  })
  const { timer } = tab
  let edit: NameEdit | null = null
  const card: Card = {
    called,
    tab,
    storage,
    state: () => timer.getSnapshot().state,
    note: () => noteOnCard(card.state()),
    send: (event) => {
      const { state, view } = timer.getSnapshot()
      const step = nameStep(edit, event, { name: state.taskName, mode: view.mode })
      edit = step.edit
      runNameStep(timer, step, tab.log.earlierTasks())
    },
    type: (name) => {
      card.leave()
      card.send({ type: 'focus' })
      for (let length = 0; length <= name.length; length++) {
        card.send({ type: 'type', text: name.slice(0, length) })
      }
    },
    enter: (name) => {
      card.type(name)
      card.send({ type: 'enter' })
    },
    write: (text) => {
      card.send({ type: 'leave', focusMoved: true })
      timer.holdNote(true)
      for (const letter of text) {
        timer.setNote(card.note() + letter)
      }
    },
    add: (word) => card.write(`${card.note() === '' ? '' : ' '}${word}`),
    leave: () => timer.holdNote(false),
    press: (action) => timer.act(action),
  }
  tabs.push(card)
  return card
}

async function openedCard(troubles: Troubles = {}): Promise<Card> {
  const card = open(troubles)
  await settle()
  return card
}

/** The browser closes the tab: nothing runs, its locks are let go. */
function close(card: Card): void {
  locks.closeTab(card.called)
  channels.closeTab(card.called)
  tabs = tabs.filter((other) => other !== card)
}

/** The page is reloaded. The new one has the same troubles, unless others are given. Another open tab would take the timer first, so the test closes that one before. */
async function reload(card: Card, troubles: Troubles = card.storage.trouble): Promise<Card> {
  await settle()
  close(card)
  return openedCard(troubles)
}

/** Use here in a tab opened for it. The first one stays open, without the timer. */
async function useHere(card: Card, troubles: Troubles = card.storage.trouble): Promise<Card> {
  const other = await openedCard(troubles)
  other.tab.log.askForTimer()
  await settle()
  expect(other.tab.timer.getSnapshot().loaded).toBe(true)
  expect(card.tab.timer.getSnapshot().loaded).toBe(false)
  return other
}

/** What can happen to the page in between: each of these gets the same card. */
const MOVES: readonly (readonly [string, (card: Card, troubles?: Troubles) => Promise<Card>])[] = [
  ['a reload', reload],
  ['Use here', useHere],
  [
    'Use here and a reload',
    async (card, troubles) => {
      const next = await useHere(card, troubles)
      close(card)
      return reload(next, troubles)
    },
  ],
]

/** The same, and staying in the same tab. */
const PLACES = [['nothing', (card: Card) => Promise.resolve(card)] as const, ...MOVES]

function passes(ms: number): void {
  clock.now += ms
  for (const { tab } of tabs) {
    tab.timer.tick()
  }
}

/** A whole session, from Start to zero, and its save. */
async function finish(card: Card): Promise<void> {
  card.press('start')
  passes(25 * MINUTE)
  await settle()
}

/** Everything works again, and Try again is pressed. */
async function tryAgain(card: Card): Promise<void> {
  Object.assign(card.storage.trouble, { savesFail: false, readsFail: false, noteReadsFail: false, timerReadsFail: false })
  await card.tab.log.tryAgain()
  await settle()
}

const posted = (type: string): number => channels.posted.filter(({ message }) => (message as { readonly type?: unknown }).type === type).length

// --- What is stored -----------------------------------------------------------

/** Slices R1 to R5's database version: the tabs that are out of date at this upgrade (V1, D-95). */
const VERSION_R5 = 6

/** Opens the database at version 6, as a tab of slice R5 does: it upgrades no further, and saves its timer in format 4. */
async function openAtVersion6(events: OpenEvents): Promise<LogbookStorage> {
  const real = await openLogbook({ ...events, version: VERSION_R5, now: () => clock.now })
  return { ...real, saveStep: ({ notes: _notes, ...step }) => real.saveStep({ ...step, timer: asVersion4(step.timer) as SavedTimer }) }
}

async function storedVersion(): Promise<number> {
  const db = await openDB(DB_NAME)
  const { version } = db
  db.close()
  return version
}

const timerAsStored = async (): Promise<unknown> => {
  const db = await openDB(DB_NAME)
  try {
    return await db.get('timer', TIMER_KEY)
  } finally {
    db.close()
  }
}

describe('the version 7 upgrade (V1, D-95, D-178)', () => {
  it('in the middle of a session: its format 4 timer carries on with its name and tag, a note can be written for it, and it is saved as format 5 at the next step, not before', async () => {
    const old = open({}, { version: VERSION_R5, open: openAtVersion6 })
    await settle()
    const db = await openDB(DB_NAME)
    await db.put('tags', AZ_104)
    db.close()
    old.tab.timer.setTagsInUse([AZ_104])
    old.tab.timer.setTag(AZ_104.id)
    for (const name of ['W', 'Write']) {
      old.tab.timer.setTaskName(name)
    }
    old.press('start')
    passes(10 * MINUTE)
    await settle()
    close(old)
    expect(await storedVersion()).toBe(VERSION_R5)
    const record = await timerAsStored()
    expect(record).toMatchObject({ version: 4, state: { taskName: 'Write' } })
    expect(record).not.toHaveProperty('state.noteName')

    const card = await openedCard()
    expect(await storedVersion()).toBe(7)
    expect(card.tab.log.getSnapshot()).toMatchObject({ restoreFailed: false, tab: 'in_charge' })
    expect(card.tab.timer.getSnapshot()).toMatchObject({ state: { taskName: 'Write', noteName: 'Write', waiting: null }, view: { status: 'running', remainingSeconds: 15 * 60 } })
    expect(await timerAsStored()).toEqual(record)
    card.write('Slides')
    card.press('pause')
    await settle()
    expect(await storedTimer()).toMatchObject({ version: 5, state: { taskName: 'Write', noteName: 'Write' } })
    expect(await storedNotes()).toEqual({ write: 'Slides' })
  })

  it('a version 6 tab that hands its running timer over: it carries on here, and what is written goes with the session', async () => {
    const old = open({}, { version: VERSION_R5, open: openAtVersion6 })
    await settle()
    old.tab.timer.setTaskName('Write')
    old.press('start')
    await settle()
    const card = await openedCard()
    // The upgrade closed the old tab's database, so its next step is only in that tab.
    passes(10 * MINUTE)
    old.press('pause')
    card.tab.log.askForTimer()
    await settle()
    expect(card.tab.timer.getSnapshot()).toMatchObject({ loaded: true, state: { taskName: 'Write' }, view: { status: 'paused', remainingSeconds: 15 * 60 } })
    card.write('Slides')
    card.press('resume')
    passes(15 * MINUTE)
    await settle()
    expect(await storedSessions()).toMatchObject([{ taskName: 'Write', note: 'Slides', focusedSeconds: 1500 }])
  })

  it('a version 6 tab that asks for the timer gets the reload reply, and nothing is handed over', async () => {
    const card = await openedCard()
    card.enter('Write')
    card.write('Slides')
    card.press('start')
    await settle()
    const old = open({}, { version: VERSION_R5, open: () => Promise.reject(new Error('Made up.')) })
    await settle()
    old.tab.log.askForTimer()
    await settle()
    expect(posted('reload')).toBe(1)
    expect(posted('handover')).toBe(0)
    expect(old.tab.log.getSnapshot().tab).toBe('out_of_date')
    expect(card.tab.timer.getSnapshot()).toMatchObject({ loaded: true, view: { status: 'running' } })
    expect(card.note()).toBe('Slides')
  })
})

describe('one save (V5, V6)', () => {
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

  it.each(['notes', 'sessions', 'timer'])('saves the timer, a finished session, the living notes and what was written in a break together, or none of it: %s can’t be written', async (store) => {
    await seed({})
    const card = await openedCard()
    card.enter('Write')
    card.write('one')
    await finish(card)
    const before = { timer: await storedTimer(), notes: await storedNotes(), sessions: await storedSessions() }
    expect(before).toMatchObject({ notes: { write: 'one' }, sessions: [{ note: 'one' }] })

    const works = putsFail(store)
    card.write(' two')
    card.press('skip')
    await finish(card)
    works()
    expect({ timer: await storedTimer(), notes: await storedNotes(), sessions: await storedSessions() }).toEqual(before)
    expect(savingTrouble(card.tab.log.getSnapshot())).not.toBeNull()

    await tryAgain(card)
    expect(await storedNotes()).toEqual({ write: 'one two' })
    // The second session has the same note, though nothing was written in it (D-196).
    expect(await storedSessions()).toMatchObject([{ note: 'one two' }, { note: 'one two' }])
    expect(savingTrouble(card.tab.log.getSnapshot())).toBeNull()
  })

  it('writes every living note again after the browser cleared the database', async () => {
    await seed({ sessions: [session('Read'), session('Write')], notes: [note('Read', 'Pages'), note('Plan', 'Rooms')] })
    const card = await openedCard()
    card.enter('Write')
    card.write('Slides')
    await settle()
    await card.storage.clear()
    await tryAgain(card)
    expect(await storedNotes()).toEqual({ read: 'Pages', plan: 'Rooms', write: 'Slides' })
  })
})

// --- Whose note is on the card ------------------------------------------------

describe('a finished name, with and without sessions under each name (N1 to N7)', () => {
  /** What finished sessions a task has: none, one from an earlier day, one that just ended here, or one that still waits to be saved. */
  type Has = 'none' | 'stored' | 'just finished' | 'waiting to be saved'
  const HAS: readonly Has[] = ['none', 'stored', 'just finished', 'waiting to be saved']

  async function give(card: Card, name: string, has: Has): Promise<void> {
    if (has === 'just finished' || has === 'waiting to be saved') {
      card.storage.trouble.savesFail = has === 'waiting to be saved'
      card.enter(name)
      await finish(card)
      card.press('skip')
    }
  }

  it.each(HAS.flatMap((old) => HAS.map((next) => [old, next] as const)))('the old task has sessions: %s; the new one: %s', async (old, next) => {
    await seed({ sessions: [...(old === 'stored' ? [session('Write')] : []), ...(next === 'stored' ? [session('Read')] : [])] })
    const card = await openedCard()
    await give(card, 'Read', next)
    card.enter('Read')
    card.write('Pages')
    // Its note stays with it only if it has a session, so it is read again from there.
    const readKeeps = next !== 'none'
    await give(card, 'Write', old)
    card.enter('Write')
    const carried = readKeeps ? '' : 'Pages'
    expect(card.note()).toBe(carried)
    card.write(' Slides')
    const written = `${carried} Slides`
    card.enter('Read')
    const read = readKeeps ? 'Pages' : ''
    const expected = old === 'none' ? (read === '' ? written : `${read}\n\n${written}`) : read
    expect(card.note()).toBe(expected)
    await tryAgain(card)
    const notes = await storedNotes()
    expect(notes.read ?? '').toBe(expected)
    expect(notes.write ?? '').toBe(old === 'none' ? '' : written)
    // Nothing moves at the same name again (N6), nor after a reload.
    card.enter('read ')
    expect(card.note()).toBe(expected)
    expect((await reload(card)).note()).toBe(expected)
  })

  it('no letter of a name brings a note, not when another tab saves a session just then either (N1)', async () => {
    await seed({ sessions: [session('Wri', { tagId: READING.id }), session('Write')], notes: [note('Wri', 'not this one'), note('Write', 'Slides')] })
    const card = await openedCard()
    card.enter('Plan')
    card.write('Rooms')
    card.type('Wri')
    const channel = channels.forTab('X')()
    channel.postMessage({ type: 'session_saved' })
    await settle()
    expect(card.state()).toMatchObject({ taskName: 'Wri', noteName: 'Plan', waiting: null, tagId: null })
    expect(card.note()).toBe('Rooms')
    // Nor while a name waits, and you type another.
    card.storage.trouble.readsFail = true
    channel.postMessage({ type: 'session_saved' })
    await settle()
    card.enter('Read')
    expect(card.state().waiting).toMatchObject({ name: 'Read' })
    card.type('Wri')
    card.storage.trouble.readsFail = false
    channel.postMessage({ type: 'session_saved' })
    await settle()
    expect(card.state()).toMatchObject({ taskName: 'Wri', noteName: 'Plan', waiting: { name: 'Read' }, tagId: null })
    card.enter('Write')
    expect(card.note()).toBe('Slides\n\nRooms')
  })

  it.each(MOVES)('in the middle of a name, %s finishes it: the note and the tag come (N2)', async (_move, move) => {
    await seed({ sessions: [session('Write', { tagId: READING.id })], notes: [note('Write', 'Slides')] })
    const card = await openedCard()
    card.type('Write')
    expect(card.state()).toMatchObject({ noteName: '', tagId: null })
    const next = await move(card)
    expect(next.state()).toMatchObject({ taskName: 'Write', noteName: 'Write', tagId: READING.id })
    expect(next.note()).toBe('Slides')
  })

  it('a task without a living note starts with its newest session’s; one that was emptied is empty, also after a reload (N5)', async () => {
    await seed({ sessions: [session('Write', { note: 'new' }, '2026-12-03'), session('Write', { note: 'old' }), session('Write', { note: 'gone', deleted: true, changedAt: '2026-12-05T10:00:00.000Z' }, '2026-12-05')] })
    const card = await openedCard()
    card.enter('Write')
    expect(card.note()).toBe('new')
    card.tab.timer.setNote('')
    const again = await reload(card)
    again.enter('Read')
    again.enter('Write')
    expect(again.note()).toBe('')
    expect(await storedNotes()).toMatchObject({ write: '' })
  })

  it('two texts are joined once, whatever follows (N7, N8)', async () => {
    await seed({ sessions: [session('Write')], notes: [note('Write', 'Slides')] })
    const card = await openedCard()
    card.write('first')
    card.enter('Write')
    expect(card.note()).toBe('Slides\n\nfirst')
    card.write(' and more')
    await settle()
    card.write(' still')
    let next = card
    for (const [, move] of MOVES) {
      const last = next
      tabs.filter((other) => other !== last).forEach(close)
      next = await move(last)
      next.enter('Read')
      next.enter('Write')
      expect(next.note()).toBe('Slides\n\nfirst and more still')
    }
    expect(await storedNotes()).toMatchObject({ write: 'Slides\n\nfirst and more still' })
  })
})

// --- A name that waits ----------------------------------------------------------

describe('a name that waits (W1 to W6)', () => {
  const WRITE = 'Slides'
  const READ = 'Pages'

  /** "Write" is on the card with its note, and then something can't be read. */
  async function waitingCard(troubles: Troubles): Promise<Card> {
    await seed({ sessions: [session('Write'), session('Read', { tagId: READING.id })], notes: [note('Write', WRITE), note('Read', READ)] })
    const first = await openedCard()
    first.enter('Write')
    first.tab.timer.setTag(AZ_104.id)
    return reload(first, troubles)
  }

  const UNREADABLE: readonly (readonly [string, Troubles, string])[] = [
    ['the sessions', { readsFail: true }, WRITE],
    ['the notes', { noteReadsFail: true }, ''],
    ['both', { readsFail: true, noteReadsFail: true }, ''],
  ]
  const CASES = UNREADABLE.flatMap(([what, troubles, shown]) => PLACES.map(([place, move]) => ({ what, place, troubles, shown, move })))

  it.each(CASES)('$what can’t be read, then $place: the tag and the note stay, what is written goes under the new task’s note, and the old one keeps what it had (W1, W2, W3)', async ({ troubles, shown, move }) => {
    const card = await waitingCard(troubles)
    expect(card.note()).toBe(shown)
    card.enter('Read')
    expect(card.state()).toMatchObject({ taskName: 'Read', noteName: 'Write', tagId: AZ_104.id })
    expect(card.state().waiting).not.toBeNull()
    expect(card.note()).toBe(shown)
    card.add('new')
    const next = await move(card)
    expect(next.note()).toBe(`${shown} new`.trim())
    expect(next.state()).toMatchObject({ taskName: 'Read', noteName: 'Write', tagId: AZ_104.id })
    next.write(' words')
    await tryAgain(next)
    expect(next.state()).toMatchObject({ taskName: 'Read', noteName: 'Read', waiting: null, tagId: READING.id })
    expect(next.note()).toBe(`${READ}\n\nnew words`)
    expect(await storedNotes()).toEqual({ write: WRITE, read: `${READ}\n\nnew words` })
  })

  it.each(CASES)('$what can’t be read, then $place, with nothing written: neither note changes (W3)', async ({ troubles, move }) => {
    const card = await waitingCard(troubles)
    card.enter('Read')
    const next = await move(card)
    await tryAgain(next)
    expect(next.state()).toMatchObject({ noteName: 'Read', waiting: null })
    expect(next.note()).toBe(READ)
    expect(await storedNotes()).toEqual({ write: WRITE, read: READ })
  })

  it.each(CASES)('$what can’t be read, then $place, and back to the first name: all of it is that task’s (W4)', async ({ troubles, shown, move }) => {
    const card = await waitingCard(troubles)
    card.enter('Read')
    card.add('new')
    const next = await move(card)
    next.enter('Write')
    expect(next.note()).toBe(`${shown} new`.trim())
    await tryAgain(next)
    // A tab that couldn't read the notes has only added to the stored one (W6).
    expect((await storedNotes()).write).toBe(shown === '' ? `${WRITE}\n\nnew` : `${WRITE} new`)
    expect((await storedNotes()).read).toBe(READ)
  })

  it.each(CASES)('$what can’t be read, then $place: a tag picked meanwhile isn’t replaced (W5)', async ({ troubles, move }) => {
    const card = await waitingCard(troubles)
    card.enter('Read')
    card.tab.timer.setTag(null)
    const next = await move(card)
    await tryAgain(next)
    expect(next.state()).toMatchObject({ noteName: 'Read', waiting: null, tagId: null })
  })

  it.each(PLACES)('with the sessions unread, two sessions each get what was written since, %s in between; once they can be read, the words are in the new task’s note once (K6)', async (_place, move) => {
    const card = await waitingCard({ readsFail: true })
    card.enter('Read')
    card.write(' new')
    card.leave()
    await finish(card)
    const next = await move(card)
    next.press('skip')
    await finish(next)
    expect((await storedSessions()).slice(2)).toMatchObject([
      { taskName: 'Read', note: 'new' },
      { taskName: 'Read', note: 'new' },
    ])
    await tryAgain(next)
    expect(next.state()).toMatchObject({ noteName: 'Read', waiting: null })
    expect(next.note()).toBe(`${READ}\n\nnew`)
    expect(await storedNotes()).toEqual({ write: WRITE, read: `${READ}\n\nnew` })
    // Looked up in the second one's break, so that one goes on with the task's whole note, as before (B1).
    expect((await storedSessions()).slice(2)).toMatchObject([{ note: 'new' }, { note: `${READ}\n\nnew` }])
  })

  it('is looked up in the tab that takes the timer, if that one can read them', async () => {
    const card = await waitingCard({ readsFail: true })
    card.enter('Read')
    card.write(' new')
    const next = await useHere(card, { readsFail: false })
    expect(next.state()).toMatchObject({ noteName: 'Read', waiting: null, tagId: READING.id })
    expect(next.note()).toBe(`${READ}\n\nnew`)
  })
})

describe('a saved timer that can’t be read, with words written while a name waited (W2, D-176)', () => {
  /** "Read" waits on the saved card, with a word written since; the tab can't read that timer. */
  async function unreadTimer(): Promise<Card> {
    await seed({ sessions: [session('Write'), session('Read'), session('Plan')], notes: [note('Write', 'Slides'), note('Read', 'Pages')] })
    const first = await openedCard()
    first.enter('Write')
    const second = await reload(first, { readsFail: true })
    second.enter('Read')
    second.write(' new')
    return reload(second, { timerReadsFail: true })
  }

  it('the first Start replaces it, not at once and not a second time either, and its words are in their task’s note', async () => {
    const card = await unreadTimer()
    expect(card.tab.log.getSnapshot().restoreFailed).toBe(true)
    card.enter('Plan')
    card.write('Rooms')
    await settle()
    // Nothing on this card is saved yet, so all of it is still there.
    expect(await storedTimer()).toMatchObject({ state: { taskName: 'Read', waiting: { text: 'Slides new' } } })
    card.press('start')
    await settle()
    expect(await storedTimer()).toMatchObject({ state: { taskName: 'Plan', waiting: null } })
    expect(await storedNotes()).toEqual({ write: 'Slides', read: 'Pages\n\nnew', plan: 'Rooms' })
    card.enter('Read')
    expect(card.note()).toBe('Pages\n\nnew')
  })

  it('replaces it also when the save itself can’t read it, as before', async () => {
    const card = await unreadTimer()
    const real = IDBObjectStore.prototype.get
    vi.spyOn(IDBObjectStore.prototype, 'get').mockImplementation(function (this: IDBObjectStore, key) {
      // Adding what is there already fails as a request does: with an event that undoes the transaction, unless that is prevented.
      return this.name === 'timer' ? this.add({}, TIMER_KEY) : real.call(this, key)
    })
    card.press('start')
    await settle()
    vi.mocked(IDBObjectStore.prototype.get).mockRestore()
    expect(await storedTimer()).toMatchObject({ state: { taskName: '', waiting: null, timer: { countdown: { status: 'running' } } } })
    expect(savingTrouble(card.tab.log.getSnapshot())).toBeNull()
  })
})

describe('a name is looked up while you are typing in the note (W1, C4)', () => {
  it.each(['a', 'a l'])('with "%s" typed so far, which its note may hold already: typing goes on under it', async (typed) => {
    await seed({ sessions: [session('Write'), session('Read')], notes: [note('Write', 'Slides'), note('Read', 'see a l')] })
    const first = await openedCard()
    first.enter('Write')
    const card = await reload(first, { readsFail: true })
    card.enter('Read')
    card.write(` ${typed}`)
    await tryAgain(card)
    expect(card.state()).toMatchObject({ noteName: 'Read', waiting: null })
    card.write('x')
    await settle()
    expect((await storedNotes()).read).toBe(`see a l\n\n${typed}x`)
    expect((await storedNotes()).write).toBe('Slides')
  })
})

describe('a name that waits through a break whose last words aren’t saved yet (N5, N7, B3)', () => {
  it.each([
    ['here', async (card: Card) => card],
    ['after Use here', (card: Card) => useHere(card)],
    ['after Use here in a tab where all works', (card: Card) => useHere(card, { readsFail: false, savesFail: false })],
  ] as const)('%s, each word is in its note once', async (_where, move) => {
    const card = await openedCard({ readsFail: true })
    card.write('one')
    card.enter('Read')
    card.press('start')
    card.write(' two')
    await settle()
    clock.now += 25 * MINUTE
    card.tab.timer.tick()
    card.write(' th') // Saved half typed, and then saving fails.
    await settle()
    card.storage.trouble.savesFail = true
    card.write('ree')
    await settle()
    card.press('skip')
    card.write(' four')
    await settle()
    const next = await move(card)
    await tryAgain(next)
    expect(next.note()).toBe('one two three four')
    expect(await storedNotes()).toMatchObject({ read: 'one two three four' })
    expect((await storedSessions()).map(({ note: copy }) => copy)).toEqual(['two three'])
  })
})

describe('a note handed over to a tab that can’t read the notes, while a name waits there (S3, W4, W6)', () => {
  /** A name waits on a card without one, and the next tab couldn't read that timer: what it wrote is on a card of its own. */
  async function handedOn(): Promise<Card> {
    const first = await openedCard({ readsFail: true })
    first.press('start')
    first.enter('Read')
    await settle()
    const second = await openedCard({ timerReadsFail: true })
    second.tab.log.askForTimer()
    await settle()
    expect(second.state()).toMatchObject({ taskName: '', waiting: null })
    second.write('mine')
    await settle()
    first.storage.trouble.noteReadsFail = true
    first.tab.log.askForTimer()
    await settle()
    expect(first.state()).toMatchObject({ taskName: 'Read', noteName: '', waiting: { name: 'Read' }, notesUnread: true })
    return first
  }

  it('it is on the card, and going back to the first name keeps it', async () => {
    const card = await handedOn()
    expect(card.note()).toBe('mine')
    card.add('more')
    card.enter('')
    expect(card.note()).toBe('mine more')
    await tryAgain(card)
    expect(await storedNotes()).toEqual({ '': 'mine more' })
  })

  it('and so is what was stored before, which neither tab could read', async () => {
    await seed({ notes: [note('', 'stored')] })
    const card = await openedCard({ readsFail: true, noteReadsFail: true })
    card.press('start')
    card.enter('Read')
    card.write('one')
    await settle()
    const second = await useHere(card, { timerReadsFail: true, noteReadsFail: true })
    second.write('mine')
    await settle()
    card.tab.log.askForTimer()
    await settle()
    expect(card.note()).toBe('one\n\nmine')
    card.add('more')
    await settle()
    card.enter('')
    await settle()
    await tryAgain(card)
    expect(await storedNotes()).toEqual({ '': 'stored\n\none\n\nmine more' })
  })

  it('or it comes along to the name that waited', async () => {
    const card = await handedOn()
    card.add('more')
    await tryAgain(card)
    expect(card.state()).toMatchObject({ noteName: 'Read', waiting: null })
    expect(await storedNotes()).toEqual({ '': '', read: 'mine more' })
  })
})

describe('a tab that couldn’t read the notes only adds to a stored one (W6)', () => {
  /** "Write" with a stored note is on the card of a tab that couldn't read it, and something was written there. */
  async function unreadCard(troubles: Troubles = {}): Promise<Card> {
    await seed({ sessions: [session('Write')], notes: [note('Write', 'Slides')] })
    const first = await openedCard()
    first.enter('Write')
    const card = await reload(first, { noteReadsFail: true, ...troubles })
    expect(card.note()).toBe('')
    return card
  }

  it('opening, then a save', async () => {
    const card = await unreadCard()
    card.write('new')
    await settle()
    expect(await storedNotes()).toEqual({ write: 'Slides\n\nnew' })
    card.write(' words')
    await settle()
    expect(await storedNotes()).toEqual({ write: 'Slides\n\nnew words' })
    // Emptied there, it is still what this tab knows to have stored.
    expect(card.note()).toBe('Slides\n\nnew words')
  })

  it('an empty note there empties nothing', async () => {
    const card = await unreadCard()
    card.write('n')
    card.tab.timer.setNote('')
    card.press('start')
    await settle()
    expect((await storedNotes()).write).toContain('Slides')
  })

  it('Try again, with saves that failed before', async () => {
    const card = await unreadCard({ savesFail: true })
    card.write('new')
    await settle()
    expect(await storedNotes()).toEqual({ write: 'Slides' })
    await tryAgain(card)
    expect(card.note()).toBe('Slides\n\nnew')
    expect(await storedNotes()).toEqual({ write: 'Slides\n\nnew' })
  })

  it.each([
    ['can read them', false],
    ['can’t either', true],
  ])('the hand-over, to a tab that %s', async (_can, noteReadsFail) => {
    const card = await unreadCard({ savesFail: true })
    card.write('new')
    await settle()
    const next = await useHere(card, { noteReadsFail })
    await settle()
    expect(await storedNotes()).toEqual({ write: 'Slides\n\nnew' })
    await tryAgain(next)
    expect(next.note()).toBe('Slides\n\nnew')
  })

  // "a" and "see" are in the stored note, but what is being typed isn't "a" yet, or "see": it can become any word.
  it.each([
    ['a word the stored note has', 'and see it'],
    ['a letter that is a word there', 'a list'],
    ['the start of it', 'see a page'],
    ['a space', ' and more'],
    ['an empty line', '\n\nand more'],
  ])('typed letter by letter, each one saved before the next, beginning with %s: all of it goes under the stored one', async (_what, text) => {
    const card = await unreadCard()
    await withDatabase((db) => db.put('notes', note('Write', 'see a doc')))
    let caret = 0
    for (const letter of text) {
      const before = card.note()
      card.tab.timer.holdNote(true)
      card.tab.timer.setNote(before.slice(0, caret) + letter + before.slice(caret))
      const typed = card.note()
      await settle()
      caret = movedCaret(typed, card.note(), caret + 1)
    }
    expect(card.note()).toBe(`see a doc\n\n${text}`)
    expect(caret).toBe(card.note().length)
    expect(await storedNotes()).toEqual({ write: `see a doc\n\n${text}` })
  })

  it('looking up a name that waited', async () => {
    const card = await unreadCard()
    card.write('old')
    card.enter('Read')
    card.write(' new')
    await tryAgain(card)
    expect(await storedNotes()).toEqual({ write: 'Slides\n\nold', read: 'new' })
    expect(card.note()).toBe('new')
  })
})

// --- Each session's copy, and writing in a break ---------------------------------

describe('the copy of a session that ended while the app was closed (C5)', () => {
  it.each([
    ['under a name', 'Write', 'Slides'],
    ['without one', '', ''],
  ])('gets the note as it was saved, %s', async (_name, name, nextCopy) => {
    const card = await openedCard()
    card.enter(name)
    card.press('start')
    card.write('Slides')
    await settle()
    close(card)
    clock.now += 40 * MINUTE
    const next = await openedCard()
    expect(await storedSessions()).toMatchObject([{ taskName: name, note: 'Slides', outcome: 'completed' }])
    // Nothing changed since: another session gets the same note under a name, and none without one (C1, D-196).
    next.press('skip')
    await finish(next)
    expect((await storedSessions()).map((record) => record.note)).toEqual(['Slides', nextCopy])
  })
})

/** What another tab can do to a session of "Write" with the note "one", and what is stored of it then. */
const CHANGES: readonly (readonly [string, SessionChange, Partial<SessionRecord>])[] = [
  ['renamed', { taskName: 'Read' }, { taskName: 'Read', note: 'one' }],
  ['deleted', { deleted: true }, { taskName: 'Write', note: 'one', deleted: true }],
  ['edited', { note: 'one, edited' }, { taskName: 'Write', note: 'one, edited' }],
]

/**
 * Makes one of them in the tab `other`. A note edited in a row changes the
 * task's living note with it since slice R6b (L3, finishedRows.test.ts), so
 * the copy that is changed alone is changed in the database.
 */
async function changeElsewhere(other: Card, id: string, change: SessionChange): Promise<void> {
  if (change.note === undefined) {
    expect(await other.tab.log.changeSession(id, change)).toMatchObject({ type: 'applied' })
  } else {
    await withDatabase(async (db) => db.put('sessions', { ...((await db.get('sessions', id)) as SessionRecord), ...change }))
  }
}

describe('a session in which nothing was written (C2)', () => {
  it.each(CHANGES.flatMap((change) => PLACES.map(([place, move]) => [...change, place, move] as const)))(
    'gets the note too, also after the one that has it was %s in another tab',
    async (_how, change, left, _place, move) => {
      const card = await openedCard()
      card.enter('Write')
      card.write('one')
      card.leave()
      await finish(card)
      const other = await openedCard()
      const [{ id }] = await storedSessions()
      await changeElsewhere(other, id, change)
      close(other)
      const next = await move(card)
      next.press('skip')
      await finish(next)
      expect(await storedSessions()).toMatchObject([
        { id, ...left },
        { taskName: 'Write', note: 'one' },
      ])
      // The task keeps its note, and what is written later is in the next copy only.
      expect(await storedNotes()).toEqual({ write: 'one' })
      next.press('skip')
      next.write(' two')
      next.leave()
      await finish(next)
      expect((await storedSessions()).map((record) => record.note)).toEqual([left.note, 'one', 'one two'])
    },
  )
})

describe('a copy with every session that has a task name (D-196)', () => {
  const copies = async (): Promise<readonly string[]> => (await storedSessions()).map((record) => record.note)

  /** Four sessions of "Write" with "Slides" typed once. The fourth's break is on offer. */
  async function fourSessions(): Promise<Card> {
    const card = await openedCard()
    card.enter('Write')
    card.write('Slides')
    card.leave()
    for (let count = 0; count < 4; count++) {
      card.press('skip')
      await finish(card)
    }
    expect(await copies()).toEqual(['Slides', 'Slides', 'Slides', 'Slides'])
    return card
  }

  it('four in a row have four copies, and a row each with its note in the finished list; sessions from before aren’t filled in (K1, K11)', async () => {
    const before = session('Write', {}, '2026-12-09')
    await seed({ sessions: [before], notes: [note('Write', 'Slides')] })
    const card = await openedCard()
    card.enter('Write')
    for (let count = 0; count < 4; count++) {
      card.press('skip')
      await finish(card)
    }
    const [first, ...four] = await storedSessions()
    expect(first).toEqual(before)
    expect(four).toMatchObject(Array.from({ length: 4 }, () => ({ taskName: 'Write', note: 'Slides' })))
    expect(await storedNote('Write')).toMatchObject({ text: 'Slides', copiedTo: four[3].id })

    const { sessions } = card.tab.log.getSnapshot()
    const list = finishedList(null, { sessions, today: '2026-12-10', tags: [], lastReadTags: [], locale: 'en-US' })
    expect(list?.rows.map(({ id, name, note: shown }) => ({ id, name, shown }))).toEqual(four.toReversed().map(({ id }) => ({ id, name: 'Write', shown: 'Slides' })))
    expect(list?.rows.every(({ spoken }) => spoken.endsWith('has a note'))).toBe(true)
  })

  it.each(PLACES)('with a session of another task in between, and %s before the next one (K2)', async (_place, move) => {
    await seed({ sessions: [session('Read')], notes: [note('Read', 'Pages')] })
    const card = await openedCard()
    card.enter('Write')
    card.write('Slides')
    await finish(card)
    card.press('skip')
    card.enter('Read')
    await finish(card)
    card.press('skip')
    card.enter('Write')
    const next = await move(card)
    await finish(next)
    expect((await storedSessions()).slice(1)).toMatchObject([
      { taskName: 'Write', note: 'Slides' },
      { taskName: 'Read', note: 'Pages' },
      { taskName: 'Write', note: 'Slides' },
    ])
  })

  it.each([
    ['at zero', 'completed', false],
    ['after an hour on pause', 'auto_ended', true],
  ] as const)('one that ended %s while the app was closed, after a session that has the same text (K2)', async (_how, outcome, paused) => {
    const card = await openedCard()
    card.enter('Write')
    card.write('Slides')
    card.leave()
    await finish(card)
    card.press('skip')
    card.press('start')
    passes(20 * MINUTE)
    if (paused) {
      card.press('pause')
    }
    await settle()
    close(card)
    clock.now += 2 * HOUR
    const next = await openedCard()
    const [first, second] = await storedSessions()
    expect([first, second]).toMatchObject([{ note: 'Slides' }, { note: 'Slides', outcome }])
    expect(await storedNote('Write')).toMatchObject({ copiedTo: second.id })
    expect(next.note()).toBe('Slides')
  })

  it('one that ends after an hour on pause, with the app open (K2)', async () => {
    const card = await fourSessions()
    card.press('skip')
    card.press('start')
    passes(20 * MINUTE)
    card.press('pause')
    passes(HOUR)
    await settle()
    expect((await storedSessions())[4]).toMatchObject({ note: 'Slides', outcome: 'auto_ended' })
  })

  it('a note emptied after a copy was made, or with only spaces left: the next session has none, the one before keeps its own (K3)', async () => {
    const card = await openedCard()
    card.enter('Write')
    card.write('Slides')
    await finish(card)
    card.press('skip')
    for (const text of ['', ' \n']) {
      card.write('')
      card.tab.timer.setNote(text)
      card.leave()
      await finish(card)
      card.press('skip')
    }
    expect(await copies()).toEqual(['Slides', '', ''])
  })

  it('without a name, a second session while you are still in the note gets none, and the words stay with the first (K5)', async () => {
    const card = await openedCard()
    card.write('Loose')
    await finish(card)
    card.press('skip')
    await finish(card)
    expect(await copies()).toEqual(['Loose', ''])
    card.press('skip')
    card.leave()
    await settle()
    expect(card.note()).toBe('')
    expect(await copies()).toEqual(['Loose', ''])
  })

  it.each(PLACES)('what is written in the fourth’s break goes to that one only, with %s in the middle, and so does emptying it; the next session has none then (K8, K9)', async (_place, move) => {
    const card = await fourSessions()
    const { id } = (await storedSessions())[3]
    card.write(' done')
    await settle()
    expect(await copies()).toEqual(['Slides', 'Slides', 'Slides', 'Slides done'])
    const next = await move(card)
    expect(next.state().follows).toBe(id)
    next.write(' now')
    await settle()
    expect(await copies()).toEqual(['Slides', 'Slides', 'Slides', 'Slides done now'])
    expect(await storedNote('Write')).toMatchObject({ text: 'Slides done now', copiedTo: id })

    next.tab.timer.setNote('')
    next.leave()
    await settle()
    expect(await copies()).toEqual(['Slides', 'Slides', 'Slides', ''])
    expect(await storedNotes()).toEqual({ write: '' })
    next.press('skip')
    await finish(next)
    expect(await copies()).toEqual(['Slides', 'Slides', 'Slides', '', ''])
  })

  it.each(PLACES)('with nothing written in the break before %s, what is written after it still goes to the fourth only (K8, K9)', async (_place, move) => {
    const next = await move(await fourSessions())
    next.write(' done')
    await settle()
    expect(await copies()).toEqual(['Slides', 'Slides', 'Slides', 'Slides done'])
  })

  it('also when the fourth still waits to be saved (K9)', async () => {
    const card = await openedCard()
    card.enter('Write')
    card.write('Slides')
    card.leave()
    await finish(card)
    card.storage.trouble.savesFail = true
    card.press('skip')
    await finish(card)
    card.write(' done')
    await settle()
    expect(await copies()).toEqual(['Slides'])
    await tryAgain(card)
    expect(await copies()).toEqual(['Slides', 'Slides done'])
  })
})

describe('writing in a break (B1 to B5)', () => {
  /** A session of "Write" with a note just ended, its break is offered, and the cursor is in the note. */
  async function inBreak(name = 'Write'): Promise<Card> {
    const card = await openedCard()
    card.enter(name)
    card.write('one')
    await finish(card)
    expect(await storedSessions()).toMatchObject([{ taskName: name, note: 'one' }])
    return card
  }

  it('changes the task’s note and that session’s copy, through starting, pausing and resuming the break, a reload and Use here (B1, B2)', async () => {
    let card = await inBreak()
    card.write(' two')
    await settle()
    expect(await storedSessions()).toMatchObject([{ note: 'one two' }])
    card.press('start')
    card.write(' three')
    card.press('pause')
    card.write(' four')
    card.press('resume')
    card.write(' five')
    const words = ['one two three four five']
    for (const [place, move] of MOVES) {
      tabs.filter((other) => other !== card).forEach(close)
      card = await move(card)
      card.write(` ${place}`)
      words.push(place)
      await settle()
      expect(await storedSessions()).toMatchObject([{ note: words.join(' ') }])
      expect(await storedNotes()).toEqual({ write: words.join(' ') })
    }
    expect(card.tab.timer.getSnapshot().view).toMatchObject({ mode: 'short_break', status: 'running' })
    // What is written after the next session starts is its own.
    card.leave()
    card.press('skip')
    card.press('start')
    card.write(' last')
    passes(25 * MINUTE)
    await settle()
    expect((await storedSessions()).map((record) => record.note)).toEqual([words.join(' '), `${words.join(' ')} last`])
  })

  it('a session that waits to be saved takes it in memory, and is saved with it, once (B3)', async () => {
    const card = await openedCard()
    card.enter('Write')
    card.write('one')
    card.storage.trouble.savesFail = true
    await finish(card)
    card.write(' two')
    await settle()
    expect(await storedSessions()).toEqual([])
    await tryAgain(card)
    expect(await storedSessions()).toMatchObject([{ note: 'one two' }])
    expect(card.storage.saved.filter(({ sessions }) => sessions.length > 0)).toHaveLength(1)
  })

  it.each(MOVES.slice(1))('one that waits is handed over with it: %s (B3)', async (_move, move) => {
    const card = await openedCard()
    card.enter('Write')
    card.write('one')
    card.storage.trouble.savesFail = true
    await finish(card)
    card.write(' two')
    const next = await move(card, {})
    next.write(' three')
    await settle()
    expect(await storedSessions()).toMatchObject([{ note: 'one two three' }])
  })

  it.each(CHANGES.flatMap((change) => PLACES.map(([place, move]) => [...change, place, move] as const)))(
    'a session %s in another tab takes nothing any more; the words stay with the task (B4)',
    async (_how, change, left, _place, move) => {
      const card = await inBreak()
      const other = await openedCard()
      const [{ id }] = await storedSessions()
      await changeElsewhere(other, id, change)
      close(other)
      const next = await move(card)
      next.write(' two')
      await settle()
      next.write(' three')
      next.press('start')
      await settle()
      expect(await storedSessions()).toMatchObject([{ id, ...left }])
      expect(await storedNotes()).toEqual({ write: 'one two three' })
      // They are copied to the next session: no session has them yet (C1).
      next.leave()
      next.press('skip')
      await finish(next)
      expect((await storedSessions())[1]).toMatchObject({ note: 'one two three' })
    },
  )

  it('100 letters don’t make a tab read the sessions again; the others hear of it once you leave the note (B5)', async () => {
    const card = await inBreak()
    const other = await openedCard()
    const reads = () => [card.storage.tries.sessionReads, other.storage.tries.sessionReads]
    const before = reads()
    const told = posted('session_saved')
    for (let letter = 0; letter < 100; letter++) {
      card.write('x')
      await settle()
    }
    expect(reads()).toEqual(before)
    expect(posted('session_saved')).toBe(told)
    expect(await storedSessions()).toMatchObject([{ note: `one${'x'.repeat(100)}` }])
    card.leave()
    await settle()
    expect(posted('session_saved')).toBe(told + 1)
    expect(reads()).toEqual(before.map((count) => count + 1))
    expect(other.tab.log.getSnapshot().sessions).toMatchObject([{ note: `one${'x'.repeat(100)}` }])
    expect(card.tab.log.getSnapshot().sessions).toMatchObject([{ note: `one${'x'.repeat(100)}` }])
  }, 20_000)

  it('and at the latest when the timer goes to another tab (B5)', async () => {
    const card = await inBreak()
    card.write(' two')
    await settle()
    const told = posted('session_saved')
    const next = await useHere(card)
    expect(posted('session_saved')).toBe(told + 1)
    expect(next.tab.log.getSnapshot().sessions).toMatchObject([{ note: 'one two' }])
    expect(card.tab.log.getSnapshot().sessions).toMatchObject([{ note: 'one two' }])
  })
})

// --- A note without a task name -----------------------------------------------------

describe('a note without a task name (E1 to E4)', () => {
  it('is emptied once it is saved with a session and the break is over (E1)', async () => {
    const card = await openedCard()
    card.write('one')
    await finish(card)
    card.leave()
    expect(card.note()).toBe('one')
    card.press('start')
    passes(5 * MINUTE)
    await settle()
    expect(card.note()).toBe('')
    expect(await storedNotes()).toEqual({ '': '' })
    expect(await storedSessions()).toMatchObject([{ taskName: '', note: 'one' }])
  })

  it('after an auto-ended session, which has no break, right after the save (E1)', async () => {
    const card = await openedCard()
    card.write('one')
    card.leave()
    card.press('start')
    passes(20 * MINUTE)
    card.press('pause')
    passes(HOUR)
    await settle()
    expect(await storedSessions()).toMatchObject([{ outcome: 'auto_ended', note: 'one' }])
    expect(card.note()).toBe('')
    expect((await reload(card)).note()).toBe('')
  })

  it('stays while its session can’t be saved, and is emptied once that worked (E2)', async () => {
    const card = await openedCard()
    card.write('one')
    card.storage.trouble.savesFail = true
    await finish(card)
    card.write(' two')
    card.leave()
    card.press('skip')
    await settle()
    expect(card.note()).toBe('one two')
    await tryAgain(card)
    expect(await storedSessions()).toMatchObject([{ note: 'one two' }])
    expect(card.note()).toBe('')
    expect(await storedNotes()).toEqual({ '': '' })
  })

  it.each([
    ['edited', { note: 'changed' }],
    ['deleted', { deleted: true }],
    ['renamed', { taskName: 'Read' }],
  ] as const)('stays if that session was %s elsewhere and didn’t get its last words (E2)', async (_how, change) => {
    const card = await openedCard()
    card.write('one')
    await finish(card)
    const other = await openedCard()
    const [{ id }] = await storedSessions()
    await changeElsewhere(other, id, change)
    card.write(' two')
    card.leave()
    card.press('skip')
    await settle()
    expect(card.note()).toBe('one two')
    close(other)
    const next = await reload(card)
    expect(next.note()).toBe('one two')
    // The next session copies it, and then it empties.
    await finish(next)
    next.press('skip')
    await settle()
    expect((await storedSessions())[1]).toMatchObject({ note: 'one two' })
    expect(next.note()).toBe('')
  })

  it.each(['the break ends', 'you skip it'])('stays while you type in it when %s, and what you add goes to that session; it empties once you leave it (E3)', async (how) => {
    const card = await openedCard()
    card.write('one')
    await finish(card)
    if (how === 'you skip it') {
      card.press('skip')
    } else {
      card.press('start')
      passes(5 * MINUTE)
    }
    await settle()
    expect(card.tab.timer.getSnapshot().view.mode).toBe('focus')
    expect(card.note()).toBe('one')
    card.write(' two')
    await settle()
    expect(card.note()).toBe('one two')
    expect(await storedSessions()).toMatchObject([{ note: 'one two' }])
    card.leave()
    await settle()
    expect(card.note()).toBe('')
    expect(await storedNotes()).toEqual({ '': '' })
    expect(await storedSessions()).toMatchObject([{ note: 'one two' }])
  })

  it.each(MOVES)('left by %s with the cursor in it after the break, it empties, and its session has the words (E3)', async (_how, move) => {
    const card = await openedCard()
    card.write('one')
    await finish(card)
    card.press('skip')
    card.write(' two')
    const next = await move(card)
    await settle()
    expect(next.note()).toBe('')
    expect(await storedSessions()).toMatchObject([{ note: 'one two' }])
  })

  it('stays after a session under 15 minutes, and the next session copies it (E4)', async () => {
    const card = await openedCard()
    card.press('start')
    card.write('one')
    card.leave()
    passes(10 * MINUTE)
    card.press('stop')
    await settle()
    expect(card.note()).toBe('one')
    expect(await storedSessions()).toEqual([])
    await finish(card)
    expect(await storedSessions()).toMatchObject([{ note: 'one' }])
  })

  it('goes to the task you enter, and an empty note comes back when you clear the name (N4)', async () => {
    const card = await openedCard()
    card.write('one')
    card.enter('Write')
    expect(card.note()).toBe('one')
    await finish(card)
    card.leave()
    card.enter('')
    expect(card.note()).toBe('')
    await settle()
    expect(await storedNotes()).toEqual({ '': '', write: 'one' })
  })
})

// --- Saving and tabs ------------------------------------------------------------------

describe('saving, and more than one tab (S1 to S4)', () => {
  it.each(['the next timer step', 'Try again'])('a note that can’t be saved stays on the card, the line shows, and %s saves it, once (S1)', async (how) => {
    const card = await openedCard()
    card.enter('Write')
    await settle()
    card.storage.trouble.savesFail = true
    card.write('Slides')
    await settle()
    expect(card.note()).toBe('Slides')
    expect(savingTrouble(card.tab.log.getSnapshot())).toBe('timer')
    if (how === 'Try again') {
      await tryAgain(card)
    } else {
      card.storage.trouble.savesFail = false
      card.press('start')
      await settle()
    }
    expect(savingTrouble(card.tab.log.getSnapshot())).toBeNull()
    expect(await storedNotes()).toEqual({ write: 'Slides' })
    const saves = card.storage.saved.length
    await card.tab.log.tryAgain()
    await settle()
    expect(card.storage.saved.length).toBe(saves)
  })

  it('an unsaved note counts as unsaved in an out-of-date tab, a saved one doesn’t (S2, D-170)', async () => {
    const card = await openedCard()
    card.enter('Write')
    card.write('Slides')
    await settle()
    card.storage.close('newer_version')
    await settle()
    expect(card.tab.log.getSnapshot()).toMatchObject({ status: 'stepped_aside', unsavedHere: false })
    card.write(' new')
    await settle()
    expect(card.tab.log.getSnapshot().unsavedHere).toBe(true)
    const next = await useHere(card)
    expect(next.note()).toBe('Slides new')
    expect(await storedNotes()).toEqual({ write: 'Slides new' })
  })

  it('Use here brings every unsaved living note, each with the version it was made from, and what was written in a break (S3)', async () => {
    await seed({ sessions: [session('Read'), session('Plan')], notes: [note('Read', 'Pages')] })
    const card = await openedCard()
    card.enter('Write')
    card.write('one')
    await finish(card)
    card.storage.trouble.savesFail = true
    card.write(' two')
    card.enter('Read')
    card.write(' new')
    card.enter('Plan')
    card.write('Rooms')
    await settle()
    const next = await useHere(card, {})
    const [{ message }] = channels.posted.filter(({ message }) => (message as { readonly type?: unknown }).type === 'handover') as unknown as [{ message: { state: object } }]
    expect(message.state).toMatchObject({
      notes: [
        { note: { key: 'write', text: 'one two' }, madeFrom: { key: 'write', text: 'one' } },
        { note: { key: 'read', text: 'Pages new' }, madeFrom: { key: 'read', text: 'Pages' } },
        { note: { key: 'plan', text: 'Rooms' }, madeFrom: null },
      ].sort((a, b) => ['read', 'write', 'plan'].indexOf(a.note.key) - ['read', 'write', 'plan'].indexOf(b.note.key)),
      written: [{ name: 'Write', text: 'one two', was: 'one' }],
    })
    expect(next.note()).toBe('Rooms')
    expect(await storedNotes()).toEqual({ write: 'one two', read: 'Pages new', plan: 'Rooms' })
    expect((await storedSessions()).at(-1)).toMatchObject({ taskName: 'Write', note: 'one two' })
  })

  it.each([
    ['saved', false],
    ['handed over', true],
  ])('a note that is %s replaces the stored one only if that one is still the version it was made from (S4)', async (_how, handsOver) => {
    await seed({ sessions: [session('Write')], notes: [note('Write', 'Slides')] })
    const card = await openedCard()
    card.enter('Write')
    await settle()
    // Another tab, or this one in another life, wrote there meanwhile.
    await withDatabase((db) => db.put('notes', note('Write', 'Slides by hand')))
    if (handsOver) {
      card.storage.trouble.savesFail = true
    }
    card.write(' new')
    await settle()
    const last = handsOver ? await useHere(card, {}) : card
    expect(last.note()).toBe('Slides by hand\n\nSlides new')
    last.write('er')
    await settle()
    expect(await storedNotes()).toEqual({ write: 'Slides by hand\n\nSlides newer' })
  })

  it('back and forth between two tabs, with saves that fail in the first: nothing is lost, and nothing is there twice', async () => {
    const a = await openedCard()
    const b = await openedCard()
    a.storage.trouble.savesFail = true
    a.enter('Write')
    const words: string[] = []
    let [here, there] = [a, b]
    for (let round = 0; round < 6; round++) {
      const word = `word${round}`
      here.write(words.length === 0 ? word : ` ${word}`)
      words.push(word)
      if (round === 3) {
        await finish(here)
      }
      there.tab.log.askForTimer()
      await settle()
      ;[here, there] = [there, here]
      expect(here.note()).toBe(words.join(' '))
    }
    await tryAgain(here)
    expect(await storedNotes()).toEqual({ write: words.join(' ') })
    expect(await storedSessions()).toMatchObject([{ note: words.join(' ') }])
  })
})

// --- Personal text -----------------------------------------------------------------------

describe('names and notes never reach the console (P2)', () => {
  const MARKER = 'marker-n178'

  it('through every failed check of what is stored or handed over, and saves and reads that fail', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) => (method === 'warn' ? warned : vi.spyOn(console, method).mockImplementation(() => undefined)))
    const good = note(MARKER, MARKER)
    const bad: readonly (readonly [string, object])[] = [
      ['fields', { ...good, key: 'a', text: 5 }],
      ['note', { ...good, text: MARKER.repeat(10_000) }],
      ['copied_to', { ...good, copiedTo: MARKER }],
    ]
    await withDatabase((db) => db.put('notes', bad[2][1]))
    const card = await openedCard()
    card.enter(MARKER)
    card.write(MARKER)
    await finish(card)
    card.storage.trouble.savesFail = true
    card.write(` ${MARKER}`)
    await settle()
    Object.assign(card.storage.trouble, { readsFail: true, noteReadsFail: true })
    await card.tab.log.tryAgain()
    await settle()

    // A tab running other code hands over notes and break writes that fail their checks.
    const channel = channels.forTab('X')()
    close(card)
    let letGo = (): void => undefined
    await new Promise<void>((granted) => {
      void locks.forTab('X').request('logbook.timer', {}, () => {
        granted()
        return new Promise<void>((done) => {
          letGo = done
        })
      })
    })
    const written = { sessionId: crypto.randomUUID(), name: MARKER, text: MARKER, was: MARKER }
    channel.onmessage = ({ data }) => {
      const { type, request } = data as { readonly type?: unknown; readonly request?: unknown }
      if (type === 'use_here') {
        channel.postMessage({
          type: 'handover',
          request,
          state: {
            timer: null,
            sessions: [],
            presets: [],
            notes: [...bad.map(([, record]) => ({ note: record, madeFrom: null })), { note: MARKER }, MARKER],
            written: [{ ...written, sessionId: MARKER }, { ...written, name: ` ${MARKER}` }, { ...written, text: MARKER.repeat(10_000) }, { ...written, was: 5 }, MARKER],
          },
        })
        letGo()
      }
    }
    const next = await openedCard()
    next.tab.log.askForTimer()
    await settle()
    expect(next.tab.timer.getSnapshot().loaded).toBe(true)

    const printed = spies.flatMap((spy) => spy.mock.calls.map((call: readonly unknown[]) => call.map((value) => (value instanceof Error ? `${value.name} ${value.message} ${value.stack}` : (JSON.stringify(value) ?? String(value)))).join(' ')))
    expect(printed.join('\n')).not.toContain('marker')
    // It says which check failed, for each of them.
    for (const check of ['copied_to', 'note', 'fields', 'session_id', 'task_name']) {
      expect(printed.some((line: string) => line.includes(`\\"${check}\\"`))).toBe(true)
    }
    expect(printed.filter((line: string) => line.includes('handed over by another tab was left out'))).toHaveLength(5)
    expect(printed.filter((line: string) => line.includes('What was written in a break was left out'))).toHaveLength(5)
  })

  it('and markup in them is stored as it was typed (P1)', async () => {
    const markup = '<b>bold</b> <script>alert(1)</script>'
    const card = await openedCard()
    card.enter(markup)
    card.write(markup)
    await finish(card)
    expect(await storedSessions()).toMatchObject([{ taskName: markup, note: markup }])
    expect((await reload(card)).note()).toBe(markup)
    expect(await storedNote(markup)).toMatchObject({ text: markup })
  })
})

describe('the next day', () => {
  it('the name and its note are still there, and the first session gets the note, changed or not (C1, D-100, D-196)', async () => {
    const card = await openedCard()
    card.enter('Write')
    card.write('one')
    await finish(card)
    clock.now += DAY
    const next = await reload(card)
    expect(next.tab.timer.getSnapshot().view).toMatchObject({ mode: 'focus', status: 'idle' })
    expect(next.note()).toBe('one')
    await finish(next)
    expect((await storedSessions()).map((record) => record.note)).toEqual(['one', 'one'])
  })
})
