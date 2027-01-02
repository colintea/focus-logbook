import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { openDB } from 'idb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FakeChannels, FakeLocks, FakeTimeouts } from '../testing/fakeTabs.ts'
import { type Clock, HOUR, MINUTE, openTab, SECOND, type Tab, toronto } from '../testing/logHarness.ts'
import { tagId } from '../testing/tags.ts'
import { type TroubledStorage, troubledStorage } from '../testing/troubledStorage.ts'
import { livingNoteOf, nameUnfinished, noteOnCard } from '../timer/cardNote.ts'
import { nameKey, sameName } from '../timer/names.ts'
import type { LivingNote } from '../timer/notes.ts'
import { type Cursor, movedCursor, typedAtCursor } from '../timer/noteText.ts'
import type { SessionRecord } from '../timer/session.ts'
import { cardNames, cardNamesIn } from '../timer/taskNote.ts'
import { type NameEdit, type NameEvent, nameStep, runNameStep } from '../timer/taskName.ts'
import type { TimerState } from '../timer/timer.ts'
import { DB_NAME, DB_VERSION } from './db.ts'
import { createRowEdits, type RowEdits } from './rowEdits.ts'
import { savingTrouble } from './sessionLog.ts'

// Slice R6a's random runs (spec 14, "Task names and notes"): one or two tabs
// are used at random, as their screens would use them, while saves and reads
// fail and work again. Every word written is another one. In the end
// everything works, Try again is pressed, and what a tab still holds is taken
// over with Use here: each word has to be in a stored living note or session.
// The seeds are fixed, so every run of the tests is the same.
//
// Slice R6b (spec 14, "Changing finished sessions"; D-179) adds the finished
// rows, in both tabs: rename, write in the note, delete, Undo, and Work on this
// again. A copy of each session as it finished is kept apart: only its name,
// tag, note and deleted flag may ever differ from it (C1). Deleting a task's
// last session empties the task's note (L5), so words that were only in there
// may go, and no others: "gone" keeps them, as they were at that moment.
//
// Slice R8b (spec 14, "Tags"; D-186) adds picks of a tag in those rows, on a
// tag's page or not, and their Undo. "tags" keeps the last tag each session was
// given, by a pick or an Undo that was saved: it has to end with that one.
//
// Slice R17 (D-196) watches each session as it ends: with a task name it has
// exactly what belonged to that name on the card at that moment, whether or not
// another session has it already, and nothing if that has no words.

const RUNS = 300
const STEPS = 78
const NAMES = ['Write', 'Read', 'Plan', 'write ', '']
/** What a pick in a row gives: a tag, or none. That there is a tag with the ID is for the list to say. */
const TAGS = [tagId(1), tagId(2), tagId(3), null]

/** Numbers from 0 up to 1, the same ones for the same seed. */
function randomFrom(seed: number): () => number {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state)
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296
  }
}

/** The whole words in a text, also two with nothing between them. */
const wordsIn = (text: string): readonly string[] => text.match(/w\d+x/g) ?? []

/** Lets a little of the storage work happen, and leaves the rest under way. */
async function aMoment(turns: number): Promise<void> {
  for (let turn = 0; turn < turns; turn++) {
    await new Promise((resolve) => setImmediate(resolve))
  }
}

/** A tab and what its screen holds: the field the cursor is in, if any. */
interface OpenTab {
  readonly tab: Tab
  readonly storage: TroubledStorage
  readonly called: string
  readonly rows: RowEdits
  name: NameEdit | null
  /** The last change of a tag in a row: the session, and the tag its row said. */
  tagged: { readonly id: string; readonly had: string | null } | null
  /** What Undo gives back here: a tag, or a deleted session (null). */
  moved: OpenTab['tagged']
}

/** What happened in a session: all of it but what can change (C1). */
function happened({ taskName: _taskName, tagId: _tagId, note: _note, deleted: _deleted, changedAt: _changedAt, ...rest }: SessionRecord): string {
  return JSON.stringify(rest, Object.keys(rest).toSorted().concat('start', 'end'))
}

interface Outcome {
  readonly did: readonly string[]
  readonly notes: readonly LivingNote[]
  readonly sessions: readonly SessionRecord[]
  /** Every word that was in the note once it was typed, in order. */
  readonly written: readonly string[]
  /** The words written under a task that had a finished session already: they are that one's for good. */
  readonly fixed: ReadonlyMap<string, string>
  /** A session was renamed, edited or deleted from its own row, in any tab. */
  readonly changed: { readonly named: boolean; readonly deleted: boolean }
  /** A tab had the timer while it couldn't read the notes, so its text was added to a stored one. */
  readonly added: boolean
  /** The words in the note of a task whose last session was deleted, while it wasn't on the card. */
  readonly gone: ReadonlySet<string>
  /** What each session was when it finished, by ID (C1). */
  readonly copies: ReadonlyMap<string, string>
  /** The tag each session has to have, by ID: the one last given to it, or the one it finished with. */
  readonly tags: ReadonlyMap<string, string | null>
  /** The sessions with a name that ended with another note than the card had for them, in words. */
  readonly miscopied: readonly string[]
  /** How many sessions with a name ended with a copy, and how many of them with a text that an earlier one had already. */
  readonly copied: { readonly all: number; readonly again: number }
  /** How often each thing in a row was done, and worked. */
  readonly inRows: Readonly<Record<InRows, number>>
}

type InRows = 'renamed' | 'wrote' | 'deleted' | 'undone' | 'again' | 'picked' | 'moved back'
const NOTHING_DONE: Readonly<Record<InRows, number>> = { renamed: 0, wrote: 0, deleted: 0, undone: 0, again: 0, picked: 0, 'moved back': 0 }

interface Kind {
  /** Do reads and saves fail in these runs? */
  readonly troubles: boolean
}

async function run(seed: number, { troubles }: Kind): Promise<Outcome> {
  globalThis.indexedDB = new IDBFactory()
  const random = randomFrom(seed)
  const pick = <T,>(options: readonly T[]): T => options[Math.floor(random() * options.length)]
  const clock: Clock = { now: toronto('2026-12-10', pick(['06:00', '15:00', '22:30'])) }
  const locks = new FakeLocks()
  const channels = new FakeChannels()
  const timeouts = new FakeTimeouts()
  const did: string[] = []
  const written: string[] = []
  const fixed = new Map<string, string>()
  const changed = { named: false, deleted: false }
  const gone = new Set<string>()
  const copies = new Map<string, string>()
  /** Every name each session has had: one renamed while it waits can still take the old name's note along. */
  const hadNames = new Map<string, Set<string>>()
  const inRows = { ...NOTHING_DONE }
  const tags = new Map<string, string | null>()
  /** The number of the pick or Undo that gave each session its tag: one that began later counts, whichever is saved first. */
  const givenBy = new Map<string, number>()
  let gives = 0
  /** The last pick or Undo of one, until it is saved or couldn't be. */
  let giving: Promise<unknown> = Promise.resolve()
  let lastGiver: OpenTab | null = null
  let added = false
  const tabs: OpenTab[] = []
  let opened = 0
  const miscopied: string[] = []
  const copied = { all: 0, again: 0 }

  /** A session with a name has just ended on this card: does it have what belongs to that name there (D-196)? Worked out here, not asked of the code. */
  function checkCopy({ id, taskName, note }: SessionRecord, card: TimerState): void {
    const { waiting } = card
    const shown = noteOnCard(card)
    let isRight: boolean
    if (!sameName(taskName, waiting?.name ?? card.noteName) || waiting?.from === null) {
      isRight = note === '' // Another name is being typed, or nobody knows which words are the old task's.
    } else if (waiting === null) {
      isRight = note === (shown.trim() === '' ? '' : shown)
    } else {
      const old = new Set(wordsIn(waiting.from ?? ''))
      isRight = wordsIn(note).join(' ') === wordsIn(shown).filter((word) => !old.has(word)).join(' ')
    }
    if (!isRight) {
      miscopied.push(`session ${id} of "${taskName}" ended with ${JSON.stringify(note)}, and the card said ${JSON.stringify({ shown, noteName: card.noteName, waiting })}`)
    }
    copied.all += note === '' ? 0 : 1
    copied.again += note !== '' && (waiting ?? livingNoteOf(card.notes, taskName) ?? { copiedTo: null }).copiedTo !== null ? 1 : 0
  }

  /** Looks at each session as it ends in this tab, or is found to have ended while the app was closed. */
  function watchCopies({ timer }: Tab): void {
    let before = timer.getSnapshot()
    timer.subscribe(() => {
      const last = before
      before = timer.getSnapshot()
      const { mode, countdown } = last.state.timer
      // It ended on the card as it was before this step: a letter typed in the same step comes after it. One that no
      // card here had under way ended while the app was closed, so on the one that was just loaded.
      const wasHere = last.loaded && mode === 'focus' && countdown.status !== 'idle'
      for (const record of before.records.slice(last.records.length)) {
        if (record.taskName !== '') {
          checkCopy(record, wasHere ? last.state : before.state)
        }
      }
    })
  }

  async function settle(): Promise<void> {
    for (let round = 0; round < 4; round++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await Promise.all(tabs.map(({ tab }) => tab.log.settled()))
    }
  }

  function open(): OpenTab {
    const called = `tab ${++opened}`
    const storage = troubledStorage(clock)
    const tab = openTab({
      clock,
      open: storage.open,
      tabs: { locks: locks.forTab(called), openChannel: channels.forTab(called), after: timeouts.after, databaseVersion: DB_VERSION },
    })
    watchCopies(tab)
    const log: Tab['log'] = {
      ...tab.log,
      changeSession: (id, change) => {
        one.tagged = change.tagId === undefined ? one.tagged : { id, had: one.rows.tagOf(id) }
        return tab.log.changeSession(id, change)
      },
    }
    const one: OpenTab = { tab, storage, called, rows: createRowEdits(log, tab.timer), name: null, tagged: null, moved: null }
    let heard = 0
    one.rows.subscribe(() => {
      const { news } = one.rows.getSnapshot()
      if (news !== null && news.count > heard) {
        heard = news.count
        one.moved = news.kind === 'session_moved' || news.kind === 'tag_removed' ? one.tagged : news.kind === 'session_deleted' ? null : one.moved
      }
    })
    tabs.push(one)
    return one
  }

  function close({ called, rows }: OpenTab): void {
    // What couldn't be saved in a row stays there until the page reloads (T2).
    for (const { note = '' } of rows.getSnapshot().typed.values()) {
      wordsIn(note).forEach((word) => gone.add(word))
    }
    locks.closeTab(called)
    channels.closeTab(called)
    tabs.splice(tabs.findIndex((other) => other.called === called), 1)
  }

  /** The tab with the timer, if one has it now. */
  const running = (): OpenTab | undefined => tabs.find(({ tab }) => tab.timer.getSnapshot().loaded)
  /** Closing it asks first: something there is in no other place. */
  const wouldLose = ({ tab }: OpenTab): boolean => {
    const { restoreFailed, unsavedHere } = tab.log.getSnapshot()
    return tab.timer.getSnapshot().loaded && (savingTrouble(tab.log.getSnapshot()) !== null || restoreFailed || unsavedHere)
  }

  // --- What the screen does ---

  function inName(one: OpenTab, event: NameEvent): void {
    const { timer, log } = one.tab
    timer.tick()
    const { state, view } = timer.getSnapshot()
    const step = nameStep(one.name, event, { name: state.taskName, mode: view.mode })
    one.name = step.edit
    runNameStep(timer, step, log.earlierTasks())
  }
  const leaveFields = (one: OpenTab): void => {
    inName(one, { type: 'leave', focusMoved: true })
    one.tab.timer.holdNote(false)
  }

  /** Types a word letter by letter, on a line of its own or in the middle of the text, and now and then a space first. */
  async function write(one: OpenTab): Promise<void> {
    inName(one, { type: 'leave', focusMoved: true })
    if (one.rows.getSnapshot().typed.size > 0) {
      await settle() // The last letters in a row are saved by the time you type here.
    }
    const { timer } = one.tab
    timer.holdNote(true)
    const word = `w${written.length + 1}x`
    did.push(word)
    const text = (): string => noteOnCard(timer.getSnapshot().state)
    const before = text()
    const gaps = [...before.matchAll(/\s/g)].map(({ index }) => index)
    const at = gaps.length > 0 && random() < 0.3 ? pick(gaps) : before.length
    const space = pick(at === 0 ? ['', '', ' ', '\n'] : [' ', '\n'])
    // What the field shows, with its cursor, which moves along when the text changes around it (pages/fieldTyping.ts).
    let shown = before
    let cursor: Cursor = { at, front: '', behind: '' }
    let typed = ''
    const slowly = random() < 0.2
    for (const letter of `${space}${word}`) {
      if (slowly) {
        await settle() // Each letter is saved before the next one.
      } else if (random() < 0.3) {
        await aMoment(1 + Math.floor(random() * 4))
      }
      const now = text()
      cursor = now === shown ? cursor : movedCursor(shown, cursor, now)
      if (!now.slice(0, cursor.at).endsWith(typed)) {
        break // Another note is on the card, or none: you see your letters go, and stop.
      }
      const put = typedAtCursor(cursor, letter)
      timer.setNote(now.slice(0, cursor.at) + put.text + now.slice(cursor.at))
      shown = text()
      cursor = put.cursor
      typed += letter.trim()
    }
    if (wordsIn(text()).includes(word)) {
      written.push(word)
      // Counted here, and not asked of the look-up: the sessions in the list, and the ones that ended in this tab, saved or not (N3).
      const { state, records } = timer.getSnapshot()
      const finished = [...(one.tab.log.getSnapshot().sessions ?? []), ...records]
      const has = finished.some(({ taskName, deleted }) => !deleted && sameName(taskName, state.taskName))
      if (has && state.taskName !== '' && state.waiting === null && !nameUnfinished(state)) {
        fixed.set(word, nameKey(state.taskName))
      }
    } else {
      written.push('')
    }
    if (random() < 0.3) {
      timer.holdNote(false)
    }
  }

  async function typeName(one: OpenTab): Promise<void> {
    one.tab.timer.holdNote(false)
    inName(one, { type: 'focus' })
    const name = pick(NAMES)
    did.push(JSON.stringify(name))
    for (let length = 0; length <= name.length; length += 1 + Math.floor(random() * 3)) {
      inName(one, { type: 'type', text: name.slice(0, length) })
      if (random() < 0.2) {
        await aMoment(1)
      }
    }
    inName(one, { type: 'type', text: name })
  }

  /** Presses a button: the field the cursor is in is left first, but not when a key on the page or the pop-out does it. */
  function press(one: OpenTab, action: 'start' | 'pause' | 'resume' | 'skip' | 'stop'): void {
    if (random() < 0.7) {
      leaveFields(one)
    }
    one.tab.timer.act(action)
    if (action === 'start' && one.name !== null) {
      inName(one, { type: 'started' })
    }
  }

  function passes(ms: number): void {
    clock.now += ms
    for (const { tab } of tabs) {
      tab.timer.tick()
    }
  }

  /** In any tab: going there leaves the field the cursor is in, and by the time you change something its list is up to date. */
  async function changeASession(change: (session: SessionRecord) => Parameters<Tab['log']['changeSession']>[1]): Promise<void> {
    const { tab } = pick(tabs)
    await withTimer(leaveFields)()
    for (const { rows } of tabs) {
      for (const id of [...rows.getSnapshot().typed.keys(), rows.getSnapshot().held?.id ?? '']) {
        rows.leaveNote(id)
      }
    }
    await settle()
    const sessions = tab.log.getSnapshot().sessions ?? []
    if (sessions.length > 0) {
      const session = pick(sessions.toSorted((a, b) => a.startedAt.localeCompare(b.startedAt)).slice(-3))
      const asked = change(session)
      if (asked.deleted === true) {
        await mayGo(session.id)
      }
      const { note } = asked
      const result = await (note === undefined ? tab.log.changeSession(session.id, asked) : tab.log.writeSessionNote(session.id, session.note, note))
      if (result.type === 'applied') {
        changed.named ||= asked.deleted === undefined
        changed.deleted ||= asked.deleted !== undefined
      } else {
        // Not from a row, so nothing keeps what it wrote (T2).
        const had = new Set(wordsIn(session.note))
        wordsIn(asked.note ?? '').filter((word) => !had.has(word)).forEach((word) => gone.add(word))
      }
    }
  }

  // --- The finished rows (slice R6b) ---

  /** The sessions, the living notes and the names on the card as stored now, read around the tabs. */
  async function stored(): Promise<{ readonly sessions: readonly SessionRecord[]; readonly notes: readonly LivingNote[]; readonly card: readonly string[] }> {
    const db = await openDB(DB_NAME)
    try {
      const [timer] = await db.getAll('timer')
      return { sessions: (await db.getAll('sessions')) as SessionRecord[], notes: (await db.getAll('notes')) as LivingNote[], card: cardNamesIn(timer, clock.now)?.names ?? [] }
    } finally {
      db.close()
    }
  }

  /**
   * A session is about to be deleted: what the note of its task says now may
   * go with it, if no other session has the name and no card has it (L5). It
   * goes by what is stored (C2, C3), or by what an out-of-date tab with the
   * timer has too, if it is deleted there.
   */
  async function mayGo(sessionId: string): Promise<void> {
    const { sessions, notes, card: savedCard } = await stored()
    const waiting = tabs.flatMap(({ tab }) => tab.log.getSnapshot().finishedHere ?? [])
    const all = [...notes, ...tabs.flatMap(({ tab }) => tab.timer.getSnapshot().state.notes)]
    const card = tabs.filter(({ tab }) => tab.timer.getSnapshot().loaded).flatMap(({ tab }) => cardNames(tab.timer.getSnapshot().state).names)
    const isLast = (name: string, known: readonly SessionRecord[], onCard: readonly string[]): boolean =>
      !known.some(({ id, deleted, taskName }) => id !== sessionId && !deleted && sameName(taskName, name)) && !onCard.some((other) => sameName(other, name))
    // Also the name it has in the database, which a tab that can't read the sessions doesn't know.
    const names = [...(hadNames.get(sessionId) ?? []), ...sessions.filter(({ id }) => id === sessionId).map(({ taskName }) => taskName)]
    for (const name of names) {
      if (isLast(name, sessions, savedCard) || isLast(name, [...sessions, ...waiting], card)) {
        all.filter(({ key }) => key === nameKey(name)).forEach(({ text }) => wordsIn(text).forEach((word) => gone.add(word)))
      }
    }
  }

  /** What each session was when it finished, and the names it has by now. */
  function watchSessions(): void {
    for (const { tab } of tabs) {
      const { sessions, finishedHere } = tab.log.getSnapshot()
      for (const session of [...tab.timer.getSnapshot().records, ...(sessions ?? []), ...(finishedHere ?? [])]) {
        const { id, taskName, tagId } = session
        if (!copies.has(id)) {
          copies.set(id, happened(session))
          tags.set(id, tags.has(id) ? (tags.get(id) ?? null) : tagId)
        }
        hadNames.set(id, (hadNames.get(id) ?? new Set()).add(taskName))
      }
    }
  }

  /** One of the last rows on Today, in any tab, with the card's fields left. */
  const inARow = (act: (one: OpenTab, session: SessionRecord) => void | Promise<void>) => async () => {
    const one = pick(tabs)
    await withTimer(leaveFields)()
    const { sessions, finishedHere } = one.tab.log.getSnapshot()
    const listed = (sessions ?? finishedHere ?? []).toSorted((a, b) => a.startedAt.localeCompare(b.startedAt))
    if (listed.length > 0) {
      const session = pick(listed.slice(-3))
      one.rows.hold(session.id)
      await act(one, session)
      if (random() < 0.7) {
        one.rows.hold(null)
      }
    }
  }

  async function writeInRow({ rows }: OpenTab, { id }: SessionRecord): Promise<void> {
    const word = `w${written.length + 1}x`
    did.push(word)
    let typed = ''
    for (const letter of `${rows.noteOf(id) === '' ? '' : pick([' ', '\n'])}${word}`) {
      if (!rows.noteOf(id).endsWith(typed)) {
        break // It changed around the cursor: you see that, and stop.
      }
      rows.writeNote(id, rows.noteOf(id) + letter)
      typed = `${typed}${letter}`.trimStart()
      if (random() < 0.3) {
        await aMoment(1 + Math.floor(random() * 4))
      }
    }
    written.push(wordsIn(rows.noteOf(id)).includes(word) ? word : '')
    inRows.wrote += 1
    changed.named = true // A session's own note may come back with its name later, next to the task's (N5).
    if (random() < 0.7) {
      rows.leaveNote(id)
    }
  }

  function renameInRow({ rows }: OpenTab, { id }: SessionRecord): void {
    const name = pick(['Write', 'Read', 'Plan', 'Other', 'WRITE', ''])
    did.push(JSON.stringify(name))
    rows.typeName(id, name)
    if (random() < 0.1) {
      rows.dropName(id)
      return
    }
    hadNames.get(id)?.add(name)
    rows.finishName(id)
    inRows.renamed += 1
    changed.named = true
  }

  /** By the time you do the next thing it is done, or mayGo would go by another card than the delete did. */
  async function deleteARow({ rows }: OpenTab, { id }: SessionRecord): Promise<void> {
    await settle()
    await mayGo(id)
    if (await rows.remove(id)) {
      inRows.deleted += 1
      changed.deleted = true
    }
  }

  /** The session has this tag now, as far as you know: you gave it as number `by`, and it was saved. */
  function given(id: string, tag: string | null, by: number): void {
    if (by > (givenBy.get(id) ?? 0)) {
      givenBy.set(id, by)
      tags.set(id, tag)
    }
  }

  /**
   * One pick, or two right after each other, on the page of the tag it has or
   * anywhere else. In another tab than the last one, that one is over by then.
   */
  async function pickInRow(one: OpenTab, { id }: SessionRecord): Promise<void> {
    if (one !== lastGiver) {
      await giving
    }
    lastGiver = one
    for (let times = random() < 0.3 ? 2 : 1; times > 0; times--) {
      const tag = pick(TAGS)
      const by = ++gives
      did.push(`tag ${tag?.at(-1) ?? 'none'}`)
      const picked = one.rows.setTag(id, tag, random() < 0.6 ? (one.rows.tagOf(id) ?? 'another page') : null).then((isSaved) => {
        if (isSaved) {
          given(id, tag, by)
          inRows.picked += 1
        }
      })
      giving = Promise.all([giving, picked])
    }
    if (random() < 0.5) {
      await giving
    }
  }

  async function undoTheLast(): Promise<void> {
    const [one] = tabs.toSorted((a, b) => (b.rows.getSnapshot().news?.count ?? 0) - (a.rows.getSnapshot().news?.count ?? 0))
    if (one !== lastGiver) {
      await giving
    }
    lastGiver = one
    const { moved } = one
    const by = ++gives
    const undoing = one.rows.undoDelete().then((id) => {
      if (id === null) {
        return
      }
      if (moved === null) {
        inRows.undone += 1
        return
      }
      given(moved.id, moved.had, by)
      inRows['moved back'] += 1
      one.moved = one.moved === moved ? null : one.moved
    })
    giving = Promise.all([giving, undoing])
    if (random() < 0.7) {
      await undoing
    }
  }

  async function again({ rows }: OpenTab, { id }: SessionRecord): Promise<void> {
    if (await rows.workOnAgain(id)) {
      inRows.again += 1
    }
  }

  const withTimer = (act: (one: OpenTab) => void | Promise<void>) => async () => {
    const one = running()
    if (one !== undefined) {
      await act(one)
    }
  }

  const trouble = (what: 'savesFail' | 'readsFail' | 'noteReadsFail' | 'timerReadsFail', fails: boolean) => () => {
    pick(tabs).storage.trouble[what] = fails
  }

  const usual: readonly (readonly [string, number, () => void | Promise<void>])[] = [
    ['write', 14, withTimer(write)],
    ['type a name', 5, withTimer(typeName)],
    ['Enter', 3, withTimer((one) => inName(one, { type: 'enter' }))],
    ['Esc', 1, withTimer((one) => inName(one, { type: 'escape' }))],
    ['leave the field', 3, withTimer(leaveFields)],
    ['start', 7, withTimer((one) => press(one, 'start'))],
    ['pause', 2, withTimer((one) => press(one, 'pause'))],
    ['resume', 2, withTimer((one) => press(one, 'resume'))],
    ['stop', 2, withTimer((one) => press(one, 'stop'))],
    ['skip', 3, withTimer((one) => press(one, 'skip'))],
    [
      'stop, and undo it',
      1,
      withTimer(({ tab }) => {
        tab.timer.stopWithUndo()
        tab.timer.undoStop()
      }),
    ],
    ['time passes', 7, () => passes(pick([20 * SECOND, 5 * MINUTE, 16 * MINUTE, 26 * MINUTE, 61 * MINUTE]))],
    ['midnight', 1, () => passes(toronto(new Date(clock.now + 19 * HOUR).toISOString().slice(0, 10), '00:01') - clock.now)],
    [
      'reload',
      3,
      async () => {
        const one = pick(tabs)
        await settle()
        if (!wouldLose(one)) {
          close(one)
          clock.now += pick([0, 0, 3 * MINUTE, 30 * MINUTE, 2 * HOUR])
          open()
          await settle()
        }
      },
    ],
    [
      'a second tab',
      2,
      async () => {
        if (tabs.length < 2) {
          open()
          await aMoment(5)
        }
      },
    ],
    [
      'close the other tab',
      1,
      async () => {
        await settle()
        const other = tabs.find((one) => !one.tab.timer.getSnapshot().loaded)
        if (other !== undefined && tabs.length > 1) {
          close(other)
        }
      },
    ],
    [
      'Use here',
      4,
      async () => {
        for (const { tab } of tabs) {
          if (!tab.timer.getSnapshot().loaded) {
            tab.log.askForTimer()
          }
        }
        await aMoment(3)
      },
    ],
    [
      'out of date',
      1,
      async () => {
        const one = running()
        if (one !== undefined && tabs.length > 1 && one.tab.log.getSnapshot().status === 'ready') {
          one.storage.close('newer_version')
          await aMoment(2)
        }
      },
    ],
    ['rename a session', 1, () => changeASession(() => ({ taskName: pick(['Write', 'Read', 'Plan', 'Other']) }))],
    ['delete a session', 1, () => changeASession(({ deleted }) => ({ deleted: !deleted }))],
    [
      'edit a session',
      1,
      () =>
        changeASession(({ note }) => {
          const word = `w${written.length + 1}x`
          written.push(word)
          did.push(word)
          return { note: `${note}\n${word}` }
        }),
    ],
    ['write in a row', 5, inARow(writeInRow)],
    ['rename a row', 3, inARow(renameInRow)],
    ['delete a row', 3, inARow(deleteARow)],
    ['pick a tag in a row', 6, inARow(pickInRow)],
    ['Undo', 9, undoTheLast],
    ['Work on this again', 4, inARow(again)],
    ['a moment', 6, () => aMoment(1 + Math.floor(random() * 6))],
    ['everything settles', 3, settle],
  ]
  const failing: typeof usual = [
    ['saving fails', 3, trouble('savesFail', true)],
    ['saving works', 3, trouble('savesFail', false)],
    ['loading fails', 2, trouble('readsFail', true)],
    ['loading works', 2, trouble('readsFail', false)],
    ['the notes can’t be read', 2, trouble('noteReadsFail', true)],
    ['the notes can be read', 2, trouble('noteReadsFail', false)],
    ['the timer can’t be read', 1, trouble('timerReadsFail', true)],
    ['the timer can be read', 1, trouble('timerReadsFail', false)],
    ['Try again', 3, () => void pick(tabs).tab.log.tryAgain()],
  ]
  const weighted = (troubles ? [...usual, ...failing] : usual).flatMap((step) => Array.from({ length: step[1] }, () => step))

  open()
  await settle()
  for (let step = 0; step < STEPS; step++) {
    const [name, , act] = pick(weighted)
    did.push(name)
    await act()
    clock.now += SECOND
    watchSessions()
    added ||= running()?.tab.timer.getSnapshot().state.notesUnread === true
  }

  // Everything works again, you leave the field, and Try again is pressed in every tab.
  for (const one of tabs) {
    Object.assign(one.storage.trouble, { open: 'works', savesFail: false, readsFail: false, noteReadsFail: false, timerReadsFail: false })
  }
  await settle()
  const last = running()
  if (last !== undefined) {
    leaveFields(last)
  }
  for (const { rows } of tabs) {
    for (const id of rows.getSnapshot().typed.keys()) {
      rows.finishName(id)
      rows.leaveNote(id)
    }
  }
  await settle()
  for (const { tab } of [...tabs]) {
    await tab.log.tryAgain()
  }
  await settle()
  // What a tab still can't save goes to a new one. A tab that says everything is saved is closed, so a new one reads it.
  const holds = running()
  if (holds !== undefined && !wouldLose(holds)) {
    close(holds)
  }
  const other = open()
  await settle()
  other.tab.log.askForTimer()
  await settle()
  // The first Start saves a card that waited for the saved timer (spec 3.2).
  running()?.tab.timer.act('start')
  await settle()

  // An out-of-date tab can't save what was typed in a row there: it still shows it.
  for (const { rows } of tabs) {
    for (const { note = '' } of rows.getSnapshot().typed.values()) {
      wordsIn(note).forEach((word) => gone.add(word))
    }
  }
  try {
    return { did, fixed, changed, added, gone, copies, tags, miscopied, copied, inRows, written: written.filter((word) => word !== ''), ...(await stored()) }
  } finally {
    for (const { tab } of tabs) {
      tab.stop()
    }
  }
}

beforeEach(() => {
  // Messages between tabs wait their turn like everything else, so a run is the same each time.
  vi.stubGlobal('setTimeout', (act: () => void) => setImmediate(act))
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** What went wrong in a run, or nothing. */
function wrongIn({ written, fixed, changed, added, gone, copies, tags, miscopied, notes, sessions }: Outcome): readonly string[] {
  const texts = [...notes.map(({ text }) => text), ...sessions.map(({ note }) => note)]
  const all = new Set(texts.flatMap(wordsIn))
  const wrong = written.filter((word) => !all.has(word) && !gone.has(word)).map((word) => `lost ${word}`)

  // What happened in a session never changes (C1).
  // One that no tab has had in a list yet, because it ended at the last hand-over, has nothing to compare it with.
  wrong.push(...sessions.filter((session) => (copies.get(session.id) ?? happened(session)) !== happened(session)).map(({ id }) => `session ${id} isn't what it was`))

  // Every session that ended with a name got what belonged to it on the card (D-196).
  wrong.push(...miscopied)

  // Every session has the tag last given to it (slice R8b).
  wrong.push(...sessions.filter(({ id, tagId }) => (tags.has(id) ? tags.get(id) : tagId) !== tagId).map(({ id, tagId }) => `session ${id} has the tag ${tagId}, and not ${tags.get(id)}`))

  // A word stays with the task it was written for. After a rename or a delete, another task can have it (N3, N5).
  if (!changed.named && !changed.deleted) {
    for (const { key, text } of [...notes, ...sessions.map(({ taskName, note }) => ({ key: nameKey(taskName), text: note }))]) {
      const others = wordsIn(text).filter((word) => (fixed.get(word) ?? key) !== key)
      wrong.push(...others.map((word) => `${word} went from "${fixed.get(word)}" to "${key}"`))
    }
  }

  // Never twice in one note, unless two different versions were kept as one: a session's own was changed in
  // its row and then came back with its name (N5), or a tab that couldn't read the notes added its text (W6).
  if (!changed.named && !added) {
    for (const text of texts) {
      const words = wordsIn(text)
      if (new Set(words).size !== words.length) {
        wrong.push(`twice in ${JSON.stringify(text)}`)
      }
    }
  }
  return wrong
}

describe('words written at random', () => {
  it.each([
    ['while everything works', { troubles: false }],
    ['while saves and reads fail and work again', { troubles: true }],
  ] as const)(`none is lost, and none ends up with another task, %s, in ${RUNS} runs`, async (_when, kind) => {
    const errors = vi.mocked(console.error)
    const bad: string[] = []
    let words = 0
    let sessions = 0
    let mayBeGone = 0
    const copied = { all: 0, again: 0 }
    const inRows = { ...NOTHING_DONE }
    for (let seed = 1; seed <= RUNS; seed++) {
      const outcome = await run(seed, kind)
      const wrong = [...wrongIn(outcome), ...errors.mock.calls.map(String)]
      errors.mockClear()
      words += outcome.written.length
      sessions += outcome.sessions.length
      copied.all += outcome.copied.all
      copied.again += outcome.copied.again
      mayBeGone += outcome.written.filter((word) => outcome.gone.has(word)).length
      for (const what of Object.keys(inRows) as InRows[]) {
        inRows[what] += outcome.inRows[what]
      }
      if (wrong.length > 0) {
        bad.push(`seed ${seed}: ${wrong.join('; ')}\n${outcome.did.join(', ')}`)
      }
    }
    expect(bad).toEqual([])
    // The runs are worth something: many words, and many sessions.
    expect(words).toBeGreaterThan(8 * RUNS)
    expect(sessions).toBeGreaterThan(RUNS / 2)
    // Many of them got a copy, and some of a text that an earlier one had already.
    expect(copied.all).toBeGreaterThan(RUNS / 3)
    expect(copied.again).toBeGreaterThan(RUNS / 15)
    // Nearly every word had to be there, and every action in a row was done, and worked, many times.
    expect(mayBeGone).toBeLessThan(words / 5)
    expect(Math.min(...Object.values(inRows))).toBeGreaterThan(RUNS / 15)
  }, 120_000)
})
