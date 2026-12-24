/**
 * What a change to a finished session does to its task's living note (spec
 * 3.5; D-148, D-172, D-179): a rename can take it along, writing in the newest
 * session's note writes in it too, and deleting a task's last session empties
 * it, which Undo takes back.
 *
 * Pure functions over plain data. They go by what is stored at that moment, so
 * the storage layer runs them inside the transaction that changes the session
 * (sessionLog.ts), or, for a session that waited to be saved, in the one that
 * saves it (noteSaving.ts).
 *
 * A note that moves, changes together with its session or comes back keeps the
 * session it was last copied to (copiedTo, D-178): so the next session without
 * writing gets no copy, and what is written later in the break still goes to
 * the session that ended.
 *
 * A session without a name has no task, so "the other sessions without one"
 * say nothing about the note written without a name. That one belongs to a
 * session only while its break is on, or while it is exactly that session's.
 */

import { livingNoteOf, type NamedSession, noteOfNewestSession, type NotesOnCard } from './cardNote.ts'
import type { Instant } from './countdown.ts'
import { nameKey, sameName, trimName } from './names.ts'
import { type LivingNote, livingNote } from './notes.ts'
import { isWritten } from './noteText.ts'
import { checkSavedTimer } from './savedTimer.ts'
import type { SessionRecord } from './session.ts'
import { checkSessionRecord, toUtcSecond } from './validation.ts'

/** What of the card counts for these rules. */
export interface CardNames {
  /** The name on the card, the one its note belongs to, and one that waits to be looked up. */
  readonly names: readonly string[]
  /** The session without a name whose note is on the card too, because its break is on (D-178); null for none. */
  readonly sharesNote: string | null
}

export function cardNames({ taskName, noteName, waiting, follows }: Pick<NotesOnCard, 'taskName' | 'noteName' | 'waiting' | 'follows'>): CardNames {
  return { names: [taskName, noteName, ...(waiting === null ? [] : [waiting.name])], sharesNote: waiting === null && noteName === '' ? follows : null }
}

/** The same from the saved timer, for a tab that doesn't have it, checked as on load: one that fails a check leaves a fresh card, with no name. */
export function cardNamesIn(record: unknown, now: Instant): CardNames {
  const checked = checkSavedTimer(record, now)
  return checked.ok ? cardNames(checked.value.state) : { names: [''], sharesNote: null }
}

/**
 * Of the session records as stored, the ones that count and have one of
 * `names`. Only these are checked, so thousands of others cost next to nothing.
 */
export function countingNamed(records: readonly unknown[], names: readonly string[]): readonly SessionRecord[] {
  const keys = new Set(names.map(nameKey))
  /** Each name as it is written, and whether it is one of them: most sessions share theirs with others. */
  const known = new Map<string, boolean>()
  const isNamed = (record: unknown): boolean => {
    // One saved before version 6 of the database has no name (D-148).
    const taskName = typeof record === 'object' && record !== null && 'taskName' in record && typeof record.taskName === 'string' ? record.taskName : ''
    const is = known.get(taskName) ?? keys.has(nameKey(taskName))
    known.set(taskName, is)
    return is
  }
  return records.filter(isNamed).flatMap((record) => {
    const checked = checkSessionRecord(record)
    return checked.ok && !checked.value.deleted ? [checked.value] : []
  })
}

/** What is stored around the session that changes. */
export interface AroundSession {
  /** Every other session that counts: no deleted one, and none that fails its checks. */
  readonly others: readonly NamedSession[]
  /** Every living note that these rules could need, emptied ones included. */
  readonly notes: readonly LivingNote[]
  readonly card: CardNames
  /** The note that this session's delete emptied, for Undo; null when there was none, or it isn't known here. */
  readonly emptied: LivingNote | null
}

export interface NotesWithChange {
  /** The living notes to write with the session: at most two. */
  readonly notes: readonly LivingNote[]
  /** The note as it was, if it was emptied because its task's last session is deleted. Undo needs it. */
  readonly emptied: LivingNote | null
}

const NO_CHANGE: NotesWithChange = { notes: [], emptied: null }

const isNameless = (name: string): boolean => trimName(name) === ''

/**
 * A rename. In other capitals it is still the same task: its note stays, under
 * the name as it was typed now. Another name takes the note along only if no
 * other session has the old one, that name isn't on the card, and the new task
 * has no note.
 */
function renamed(from: string, to: string, { others, notes, card }: AroundSession, now: Instant): readonly LivingNote[] {
  const note = livingNoteOf(notes, from)
  if (note === undefined || !isWritten(note.text) || isNameless(from) || isNameless(to)) {
    return []
  }
  if (sameName(from, to)) {
    return [{ ...note, name: trimName(to), updatedAt: toUtcSecond(now) }]
  }
  const stays =
    others.some(({ taskName }) => sameName(taskName, from)) ||
    card.names.some((name) => sameName(name, from)) ||
    isWritten(livingNoteOf(notes, to)?.text ?? '')
  return stays ? [] : [livingNote(to, note.text, now, note.copiedTo), livingNote(note.name, '', now)]
}

/**
 * A note. If it is the task's newest session and the living note says the
 * same, or there never was one, both change. Without a name, only the session
 * whose break is on shares its note with the card.
 */
function written(before: SessionRecord, after: SessionRecord, { others, notes, card }: AroundSession, now: Instant): readonly LivingNote[] {
  const { id, taskName, startedAt } = after
  const isShared = isNameless(taskName) ? card.sharesNote === id : !others.some((other) => sameName(other.taskName, taskName) && other.startedAt > startedAt)
  const note = livingNoteOf(notes, taskName)
  return isShared && (note === undefined || note.text === before.note) ? [livingNote(note?.name ?? taskName, after.note, now, id)] : []
}

/**
 * A delete. The living note goes with the task's last session, unless the task
 * is on the card. Otherwise the task's note stays as it was, also when it was
 * this session's, because the task never had a living one.
 */
function deleted(session: SessionRecord, { others, notes, card }: AroundSession, now: Instant): NotesWithChange {
  const { id, taskName } = session
  const note = livingNoteOf(notes, taskName)
  const isOnCard = card.names.some((name) => sameName(name, taskName))
  const stays = isOnCard || (isNameless(taskName) ? note?.copiedTo !== id : others.some((other) => sameName(other.taskName, taskName)))
  if (!stays) {
    return note === undefined || note.text === '' ? NO_CHANGE : { notes: [livingNote(note.name, '', now)], emptied: note }
  }
  if (note !== undefined || isNameless(taskName)) {
    return NO_CHANGE
  }
  const own = noteOfNewestSession([session, ...others], taskName)
  return own.copiedTo === id ? { notes: [livingNote(taskName, own.text, now, id)], emptied: null } : NO_CHANGE
}

/**
 * Undo of a delete: the note it emptied is back, if its task has none by now.
 * If the session was renamed while it was deleted (you were still typing in
 * its row, D-179), it comes back under that name, else under the old one.
 */
function cameBack({ taskName }: SessionRecord, { notes, emptied }: AroundSession, now: Instant): readonly LivingNote[] {
  if (emptied === null) {
    return []
  }
  const isFree = (name: string): boolean => !isWritten(livingNoteOf(notes, name)?.text ?? '')
  const name = [sameName(taskName, emptied.name) ? emptied.name : taskName, emptied.name].find(isFree)
  return name === undefined ? [] : [livingNote(name, emptied.text, now, emptied.copiedTo)]
}

/**
 * The living notes to write when a session changes from `before` to `after`,
 * and nothing else about it changed but its name, tag, note and deleted flag.
 * A session that stays deleted changes none.
 */
export function notesWithChange(before: SessionRecord, after: SessionRecord, around: AroundSession, now: Instant): NotesWithChange {
  if (before.deleted) {
    return after.deleted ? NO_CHANGE : { notes: cameBack(after, around, now), emptied: null }
  }
  const changed = new Map<string, LivingNote>()
  /** Everything around it, with what the step before this one changed. */
  const soFar = (): AroundSession => ({ ...around, notes: [...changed.values(), ...around.notes.filter(({ key }) => !changed.has(key))] })
  const keep = (notes: readonly LivingNote[]): void => notes.forEach((note) => changed.set(note.key, note))
  if (before.taskName !== after.taskName) {
    keep(renamed(before.taskName, after.taskName, soFar(), now))
  }
  if (before.note !== after.note) {
    keep(written(before, after, soFar(), now))
  }
  const gone = after.deleted ? deleted({ ...after, deleted: false }, soFar(), now) : NO_CHANGE
  keep(gone.notes)
  return { notes: [...changed.values()], emptied: gone.emptied }
}
