/**
 * What a save writes of the notes (spec 3.5, 3.7; D-147, D-172, D-178).
 *
 * The living notes changed here, what was written in a break for the session
 * that just ended, and whether a note without a name is emptied: all of it is
 * decided inside the transaction that saves the timer, from what is stored at
 * that moment (decideNotes). A pure function over plain data; db.ts runs it.
 *
 * - A living note replaces the stored one only if that one is still the version
 *   it was made from (`base`). Otherwise both are kept, the stored one first. A
 *   tab that couldn't read the notes doesn't know that version, so it only ever
 *   adds to a stored note.
 * - A session takes what was written in its break only if it isn't deleted,
 *   still has that name, and its note is empty or still what this tab last
 *   stored there. What it doesn't take stays with the task.
 * - `copiedTo` is stored as it is true then: the session it names has exactly
 *   that text.
 * - A note without a name is emptied once its break is over, and only if the
 *   session it went to has exactly its text by then.
 * - What was written while a name waited is only in the saved timer. A new timer
 *   that replaces one that was never read (D-176) takes those words out of it
 *   first, for that name's note, if the transaction can read it.
 * - A session that was renamed or deleted while it waited to be saved (D-179)
 *   does to its task's living note what it would have done as a saved one
 *   (taskNote.ts), now that the other sessions can be read.
 */

import { livingNoteOf, type NotesOnCard, notesWithWaiting, type WaitingName, withNote, withNotesAround } from './cardNote.ts'
import type { Instant } from './countdown.ts'
import { nameKey, sameName } from './names.ts'
import { checkNoteRecord, type LivingNote, livingNote, type NoteCheck } from './notes.ts'
import { isWritten, joinedNote, rebasedNote } from './noteText.ts'
import { type CheckedSavedTimer, checkSavedTimer } from './savedTimer.ts'
import type { SessionRecord } from './session.ts'
import { changedSession } from './sessionChange.ts'
import { type CardNames, countingNamed, notesWithChange } from './taskNote.ts'
import { checkSessionRecord, isNote, isTaskName, isUuid } from './validation.ts'

/** What was written in a break, for the session it follows. */
export interface BreakWrite {
  readonly sessionId: string
  /** The name that session was saved with: it takes nothing once it has another. */
  readonly name: string
  readonly text: string
  /** The note this tab, or the one before it, last stored in that session; '' for none. */
  readonly was: string
}

/** A living note to save, and the stored version it was made from: null for none, undefined while that isn't known. */
export interface NoteToSave {
  readonly note: LivingNote
  readonly base: LivingNote | null | undefined
  /** The cursor is in it: its last word isn't finished. */
  readonly typing?: boolean
}

/**
 * A session that was renamed or deleted while it waited to be saved, and what
 * the save, which can read the other sessions, still has to decide about its
 * task's living note. What the card decides is settled at the change itself:
 * the note of a task that was on the card then never goes with it.
 */
export interface WaitingChange {
  readonly sessionId: string
  /** What it was called when its note can last have been its task's: another name than now if a rename may take the note along. */
  readonly was: string
  /** What its note said then. What was written in it since comes after the rename. */
  readonly note: string
  /** It was deleted while its task wasn't on the card, so the living note goes with the task's last session. */
  readonly empties: boolean
}

/** What the rules for a session that was renamed or deleted while it waited go by, besides what is stored (D-179). */
export interface ChangedWaiting {
  readonly sessions: readonly WaitingChange[]
  readonly card: CardNames
  /** The living notes here. */
  readonly notes: readonly LivingNote[]
}

/** Everything about the notes that one save has to write. */
export interface NotesToSave {
  readonly notes: readonly NoteToSave[]
  readonly writes: readonly BreakWrite[]
  /** The note without a name, once its break is over: emptied if its session has exactly its text. */
  readonly empties: LivingNote | null
  /** The counted sessions saved in the same transaction. */
  readonly sessions: readonly SessionRecord[]
  /** The living notes here, if this save replaces a saved timer that was never read; null if not. */
  readonly replacing: Pick<NotesOnCard, 'notes' | 'notesUnread'> | null
  /** Left out if none of `sessions` was renamed or deleted while it waited. */
  readonly changed?: ChangedWaiting
}

/** What is stored as the transaction runs, unchecked: whatever is under the keys and IDs asked for. */
export interface StoredNow {
  readonly notes: readonly unknown[]
  readonly sessions: readonly unknown[]
  /** Every stored session, if that was asked for. */
  readonly around?: readonly unknown[]
  /** The saved timer about to be replaced, if that was asked for and it can be read. */
  readonly timer?: unknown
}

/** What to write, and what became of each part. */
export interface NotesDecided {
  /** The living notes to write. */
  readonly notes: readonly LivingNote[]
  /** The sessions to write: the ones saved now, and stored ones that take what was written in their break. */
  readonly sessions: readonly SessionRecord[]
  /** Each living note there was to save, and how it is stored now. */
  readonly stored: readonly { readonly sent: LivingNote; readonly now: LivingNote }[]
  /** The note each session has now, of the ones this save stored or changed. */
  readonly sessionNotes: ReadonlyMap<string, string>
  /** The sessions that didn't take what was written in their break. */
  readonly refused: ReadonlySet<string>
  /** The living note that a deleted session's task had, by the session's ID, if it was emptied with it. Undo needs it. */
  readonly emptied: ReadonlyMap<string, LivingNote>
}

/** Is there anything to do? */
export function hasNotesToSave({ notes, writes, empties, replacing, changed }: NotesToSave): boolean {
  return notes.length > 0 || writes.length > 0 || empties !== null || replacing !== null || changed !== undefined
}

/** The sessions that were renamed or deleted while they waited, as they were and as they are now, for the rules (taskNote.ts). */
function changedWaiting({ sessions, changed }: NotesToSave): readonly { readonly before: SessionRecord; readonly after: SessionRecord }[] {
  if (changed === undefined) {
    return []
  }
  return sessions.flatMap((session) => {
    const change = changed.sessions.find(({ sessionId }) => sessionId === session.id)
    return change === undefined ? [] : [{ before: { ...session, deleted: false, taskName: change.was, note: change.note }, after: { ...session, deleted: session.deleted && change.empties } }]
  })
}

/** The keys of the living notes, and the IDs of the sessions, that decideNotes goes by. */
export function neededForNotes(job: NotesToSave): { readonly noteKeys: readonly string[]; readonly sessionIds: readonly string[]; readonly allSessions?: true } {
  const { notes, writes, empties, changed } = job
  const claimed = [...notes.map(({ note }) => note.copiedTo), empties?.copiedTo ?? null].filter((id) => id !== null)
  const names = changedWaiting(job).flatMap(({ before, after }) => [nameKey(before.taskName), nameKey(after.taskName)])
  return {
    noteKeys: [...new Set([...notes.map(({ note }) => note.key), ...(empties === null ? [] : [empties.key]), ...names])],
    sessionIds: [...new Set([...writes.map(({ sessionId }) => sessionId), ...claimed])],
    ...(changed === undefined ? {} : { allSessions: true }),
  }
}

/** What a saved timer about to be replaced holds of a name that waits, or null for none. */
function waitingIn(record: unknown, now: Instant): Pick<NotesOnCard, 'noteName'> & { readonly waiting: WaitingName } | null {
  const checked = checkSavedTimer(record, now)
  if (!checked.ok) {
    return null
  }
  const { noteName, waiting } = checked.value.state
  return waiting === null ? null : { noteName, waiting }
}

/** The keys of the living notes that what waits in such a saved timer is decided from. */
export function neededForTimer(record: unknown, now: Instant): readonly string[] {
  const left = waitingIn(record, now)
  return left === null ? [] : [nameKey(left.noteName), nameKey(left.waiting.name)]
}

/**
 * A living note changed here, next to the stored one: the text to keep. The
 * stored one is replaced only if it is still the version this one was made
 * from. Without such a version, all of `text` was typed here, and as long as
 * that goes on it isn't looked for in the stored one (joinedNote).
 */
export function mergedText(stored: string, base: LivingNote | null | undefined, text: string, typing = false): string {
  return base !== undefined && stored === (base?.text ?? '') ? text : joinedNote(stored, text, typing && !isWritten(base?.text ?? ''))
}

/** The stored living note under each key, of those that pass their checks: one that doesn't counts as none. */
function checkedNotes(records: readonly unknown[]): Map<string, LivingNote> {
  const notes = new Map<string, LivingNote>()
  for (const record of records) {
    const checked = checkNoteRecord(record)
    if (checked.ok) {
      notes.set(checked.value.key, checked.value)
    }
  }
  return notes
}

/** The living note of the task `name` as it is here, with nothing changed. */
function unchangedNote(name: string, { replacing }: NotesToSave, now: Instant): NoteToSave {
  const here = livingNoteOf(replacing?.notes ?? [], name)
  return { note: here ?? livingNote(name, '', now), base: here ?? (replacing?.notesUnread === true ? undefined : null) }
}

/** Decides what one save writes of the notes, from what is stored at that moment. */
export function decideNotes(job: NotesToSave, records: StoredNow, now: Instant): NotesDecided {
  const storedNotes = checkedNotes(records.notes)
  const written = new Map<string, LivingNote>()

  // --- What waits in the saved timer that goes ---
  const waits = job.replacing === null ? null : waitingIn(records.timer, now)
  const [left] = waits === null ? [] : notesWithWaiting({ ...waits, notes: [] }, now, [...storedNotes.values()])
  const notes = left === undefined || job.notes.some(({ note }) => note.key === left.key) ? job.notes : [...job.notes, unchangedNote(left.name, job, now)]

  // --- The living notes, next to the stored ones ---
  const merged = notes.map(({ note, base, typing }) => {
    const stored = storedNotes.get(note.key)
    const text = mergedText(stored?.text ?? '', base, note.text, typing)
    return { sent: note, stored, text: note.key === left?.key ? joinedNote(text, left.text) : text }
  })
  /** Two notes became one: its session gets the whole of it. */
  const joined = new Map(merged.filter(({ sent, text }) => text !== sent.text && sent.copiedTo !== null).map(({ sent, text }) => [sent.copiedTo, { was: sent.text, text }]))
  const wholeNote = (sessionId: string, text: string): string => {
    const join = joined.get(sessionId)
    return join !== undefined && join.was === text ? join.text : text
  }

  // --- The sessions ---
  const sessions = new Map<string, SessionRecord>()
  /** Each session as it is stored once this is done, deleted ones left out. */
  const notesOf = new Map<string, string>()
  const sessionNotes = new Map<string, string>()
  for (const session of job.sessions) {
    const note = wholeNote(session.id, session.note)
    sessions.set(session.id, note === session.note ? session : { ...session, note })
    notesOf.set(session.id, note)
    sessionNotes.set(session.id, note)
  }
  const storedSessions = new Map<string, { readonly record: unknown; readonly checked: SessionRecord }>()
  for (const record of records.sessions) {
    const checked = checkSessionRecord(record)
    if (checked.ok && !sessions.has(checked.value.id)) {
      storedSessions.set(checked.value.id, { record, checked: checked.value })
      if (!checked.value.deleted) {
        notesOf.set(checked.value.id, checked.value.note)
      }
    }
  }
  for (const { sessionId, name, text, was } of job.writes) {
    const stored = storedSessions.get(sessionId)
    if (stored === undefined || stored.checked.deleted || !sameName(stored.checked.taskName, name)) {
      continue // Not there (it failed a check, say), deleted, or another task's by now.
    }
    const whole = wholeNote(sessionId, text)
    const { note } = stored.checked
    /** What was last stored there with the task's note, for a tab that couldn't read either. */
    const living = storedNotes.get(nameKey(name))
    const lastStored = living?.copiedTo === sessionId ? living.text : was
    if (!['', was, lastStored, text, whole].includes(note)) {
      continue // Changed elsewhere meanwhile.
    }
    const change = changedSession(stored.record, { note: whole }, now)
    if (change.ok) {
      if (change.record !== null) {
        sessions.set(sessionId, change.record)
      }
      notesOf.set(sessionId, whole)
      sessionNotes.set(sessionId, whole)
    }
  }

  // --- Which session really has a copy ---
  for (const { sent, stored, text } of merged) {
    /** What the stored one says still holds for its own text, also once that session's copy was edited (D-178). */
    const known = stored?.text === text && (text !== sent.text || sent.copiedTo === stored.copiedTo) ? stored.copiedTo : null
    const copiedTo = sent.copiedTo !== null && notesOf.get(sent.copiedTo) === text ? sent.copiedTo : known
    if (stored?.text === text && text !== sent.text && stored.copiedTo === copiedTo) {
      written.set(sent.key, stored)
    } else {
      written.set(sent.key, text === sent.text && copiedTo === sent.copiedTo ? sent : { ...sent, text, copiedTo })
    }
  }

  // --- Sessions that were renamed or deleted while they waited ---
  const emptied = new Map<string, LivingNote>()
  if (job.changed !== undefined) {
    const { card } = job.changed
    const waiting = changedWaiting(job)
    const names = waiting.flatMap(({ before, after }) => [before.taskName, after.taskName])
    /** Every counting session with one of these names, as it was until the change to it is reached. */
    const around = new Map(countingNamed(records.around ?? [], names).map((session) => [session.id, session]))
    for (const session of sessions.values()) {
      around.set(session.id, waiting.find(({ after }) => after.id === session.id)?.before ?? session)
    }
    for (const { before, after } of waiting) {
      around.delete(after.id)
      const others = [...around.values()].filter(({ deleted }) => !deleted)
      const living = new Map([...storedNotes, ...written])
      // Written in since the delete, on the card: those words never go with a session that was gone already.
      const isNewer = [before, after].some(({ taskName }) => (living.get(nameKey(taskName))?.updatedAt ?? '') > (after.changedAt ?? ''))
      const change = notesWithChange(before, isNewer ? { ...after, deleted: false } : after, { others, notes: [...living.values()], card, emptied: null }, now)
      for (const note of change.notes) {
        written.set(note.key, note)
      }
      if (change.emptied !== null) {
        emptied.set(after.id, change.emptied)
      }
      around.set(after.id, after)
    }
    // Deleted together, whichever went last: Undo of that one brings the note back.
    for (const note of [...emptied.values()]) {
      for (const { after } of waiting) {
        if (after.deleted && sameName(after.taskName, note.name)) {
          emptied.set(after.id, note)
        }
      }
    }
  }

  // --- The note without a name ---
  if (job.empties !== null) {
    const { key, copiedTo } = job.empties
    const note = written.get(key) ?? storedNotes.get(key)
    if (note !== undefined && note.copiedTo !== null && isWritten(note.text)) {
      const hasAllOfIt = note.copiedTo === copiedTo && notesOf.get(copiedTo) === note.text
      written.set(key, hasAllOfIt ? livingNote('', '', now) : { ...note, copiedTo: null })
    }
  }

  const saved = [...notes.map(({ note }) => note), ...(job.empties === null || notes.some(({ note }) => note.key === '') ? [] : [job.empties])]
  for (const { key, name } of written.values()) {
    if (!saved.some((note) => note.key === key)) {
      saved.push(livingNoteOf(job.changed?.notes ?? [], key) ?? livingNote(name, '', now)) // It changed with a session that waited.
    }
  }
  return {
    notes: [...written.values()],
    sessions: [...sessions.values()],
    stored: saved.map((sent) => ({ sent, now: written.get(sent.key) ?? storedNotes.get(sent.key) ?? sent })),
    sessionNotes,
    refused: new Set(job.writes.map(({ sessionId }) => sessionId).filter((id) => !sessionNotes.has(id))),
    emptied,
  }
}

// --- What the timer's state holds after that --------------------------------------

/** The note without a name that a save may empty now (D-169, D-178): its break is over, you left it, and it went to a session. */
export function noteToEmpty({ noteName, waiting, follows, notes }: Pick<NotesOnCard, 'noteName' | 'waiting' | 'follows' | 'notes'>): LivingNote | null {
  if (noteName !== '' || waiting !== null || follows !== null) {
    return null
  }
  const note = livingNoteOf(notes, '')
  return note !== undefined && note.copiedTo !== null && isWritten(note.text) ? note : null
}

/** The same for one that isn't on the card any more: Work on this again, in its break, left it where it was (D-179). */
export function noteLeftToEmpty(state: Pick<NotesOnCard, 'noteName' | 'waiting' | 'follows' | 'notes'>): LivingNote | null {
  return state.noteName === '' ? null : noteToEmpty({ ...state, noteName: '' })
}

type WithNotes = Pick<NotesOnCard, 'notes' | 'noteName' | 'waiting' | 'notesUnread'>

/**
 * The timer's state once a save has worked: each living note as it is stored
 * now. One that was changed meanwhile keeps that change, so typing goes on in
 * a note that was joined with another, and the next save doesn't join them
 * again.
 */
export function withStoredNotes<State extends WithNotes>(state: State, { stored, refused }: Pick<NotesDecided, 'stored' | 'refused'>): State {
  let { notes, waiting } = state
  for (const { sent, now } of stored) {
    if (sent === now) {
      continue
    }
    const here = livingNoteOf(notes, sent.key)
    if (here === sent || here === undefined) {
      notes = withNote(notes, now)
    } else if (now.text !== sent.text && isWritten(now.text)) {
      // An emptied note that you wrote in again stays as it is.
      notes = withNote(notes, { ...here, text: rebasedNote(now.text, sent.text, here.text, true) })
    }
    if (sent.key === nameKey(state.noteName)) {
      ;({ waiting } = withNotesAround({ ...state, waiting }, [sent], [now]))
    }
  }
  if (waiting !== null && waiting.copiedTo !== null && refused.has(waiting.copiedTo)) {
    waiting = { ...waiting, copiedTo: null }
  }
  return notes === state.notes && waiting === state.waiting ? state : { ...state, notes, waiting }
}

/**
 * Notes that come next to the ones in `stored`: changed here, or handed over,
 * each with the version it was made from. The same rule as in a save
 * (mergedText), for a tab that can read the notes before it saves.
 */
export function notesNextTo(stored: readonly LivingNote[], changed: readonly NoteToSave[]): readonly LivingNote[] {
  let notes = stored
  for (const { note, base, typing } of changed) {
    const before = livingNoteOf(notes, note.key)
    const text = mergedText(before?.text ?? '', base, note.text, typing)
    if (before === undefined || text !== before.text || (text === note.text && note.copiedTo !== before.copiedTo)) {
      notes = withNote(notes, text === note.text ? note : { ...note, text })
    }
  }
  return notes
}

/**
 * The timer's state once the stored notes are read at last (D-172, D-178):
 * `read`, with what was written here meanwhile (`changed`) added to it.
 */
export function withNotesRead<State extends NotesOnCard>(state: State, read: readonly LivingNote[], changed: readonly NoteToSave[]): State {
  // A note that was handed over or written here is the one the waiting name's text was made from.
  const known = livingNoteOf(state.notes, state.noteName) ?? livingNoteOf(read, state.noteName)
  return withNotesAround({ ...state, notesUnread: undefined }, known === undefined ? [] : [known], notesNextTo(read, changed))
}

/**
 * The living notes after a saved timer was ended for another one (D-172): its
 * session has a copy of its note, and what was written there while a name
 * waited is under that name's note. `stored` are the notes as that session was
 * given its copy from.
 */
export function notesOfEndedTimer(
  { state }: CheckedSavedTimer,
  session: SessionRecord | null,
  { notes, notesUnread }: Pick<NotesOnCard, 'notes' | 'notesUnread'>,
  stored: ReadonlyMap<string, LivingNote>,
  now: Instant,
): readonly LivingNote[] {
  const note = livingNoteOf(notes, state.noteName)
  const hasCopy = session !== null && session.note !== '' && state.waiting === null && note !== undefined && stored.get(note.key) === note
  return notesWithWaiting({ ...state, notes: hasCopy ? withNote(notes, { ...note, copiedTo: session.id }) : notes, notesUnread }, now, [...stored.values()])
}

// --- What another tab hands over ------------------------------------------------

/** The check that something handed over about the notes failed: its name only, never what is in it. */
export type HandedNoteCheck = NoteCheck | 'session_id'

type Handed<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly check: HandedNoteCheck }

function fieldsOf(input: unknown): (name: string) => unknown {
  return typeof input !== 'object' || input === null || Array.isArray(input)
    ? () => undefined
    : (name) => (Object.hasOwn(input, name) ? (input as Readonly<Record<string, unknown>>)[name] : undefined)
}

/**
 * A living note as another tab hands it over (spec 9, D-178): `{ note,
 * madeFrom }`. A version it was made from that fails its checks counts as not
 * known, so both notes are kept.
 */
export function checkHandedNote(input: unknown): Handed<NoteToSave> {
  const field = fieldsOf(input)
  const checked = checkNoteRecord(field('note'))
  if (!checked.ok) {
    return checked
  }
  const madeFrom = field('madeFrom')
  const base = madeFrom === null ? null : checkNoteRecord(madeFrom)
  return { ok: true, value: { note: checked.value, base: base === null ? null : base.ok ? base.value : undefined } }
}

/** What was written in a break, as another tab hands it over. */
export function checkHandedWrite(input: unknown): Handed<BreakWrite> {
  const field = fieldsOf(input)
  const [sessionId, name, text, was] = [field('sessionId'), field('name'), field('text'), field('was')]
  if (typeof sessionId !== 'string' || typeof name !== 'string' || typeof text !== 'string' || typeof was !== 'string') {
    return { ok: false, check: 'fields' }
  }
  if (!isUuid(sessionId)) {
    return { ok: false, check: 'session_id' }
  }
  if (!isTaskName(name)) {
    return { ok: false, check: 'task_name' }
  }
  return isNote(text) && isNote(was) ? { ok: true, value: { sessionId, name, text, was } } : { ok: false, check: 'note' }
}

/** What a session that was renamed or deleted while it waited was before, as another tab hands it over (D-179). */
export function checkHandedChange(input: unknown): Handed<WaitingChange> {
  const field = fieldsOf(input)
  const [sessionId, was, note, empties] = [field('sessionId'), field('was'), field('note'), field('empties')]
  if (typeof sessionId !== 'string' || typeof was !== 'string' || typeof note !== 'string' || typeof empties !== 'boolean') {
    return { ok: false, check: 'fields' }
  }
  if (!isUuid(sessionId)) {
    return { ok: false, check: 'session_id' }
  }
  if (!isTaskName(was)) {
    return { ok: false, check: 'task_name' }
  }
  return isNote(note) ? { ok: true, value: { sessionId, was, note, empties } } : { ok: false, check: 'note' }
}

/** A living note to hand over, with the version it was made from, if that is known. */
export function handedNote({ note, base }: NoteToSave): { readonly note: LivingNote; readonly madeFrom?: LivingNote | null } {
  return base === undefined ? { note } : { note, madeFrom: base }
}
