/**
 * The note on the card (spec 3.7; D-147, D-172, D-178): whose it is, what is
 * written in it, what a finished session copies, and where it goes when the
 * name on the card changes.
 *
 * Pure functions over the timer's state, which holds every living note as the
 * presets are held: all of them in memory, the ones changed here saved with
 * the next step. timer.ts runs these as timer steps.
 *
 * Whose note is on the card isn't always the name on the card:
 * - While a name is being typed, the note is still the old task's. It moves
 *   when the name is finished: never letter by letter (D-147).
 * - While the sessions or the notes can't be read, a finished name waits
 *   (WaitingName): the note on the card stays, and what is written in it from
 *   then on is the new task's (D-172).
 */

import type { Instant } from './countdown.ts'
import { nameKey, sameName, trimName } from './names.ts'
import { type LivingNote, livingNote } from './notes.ts'
import { holdsWords, isWritten, joinedNote, noteBeforeWaiting, rebasedNote, writtenSince } from './noteText.ts'
import type { SessionRecord } from './session.ts'
import { takeNote } from './typedText.ts'

/**
 * A finished name that waits to be looked up, because the sessions or the
 * notes can't be read (D-172, D-178). The text, and the two marks, are saved
 * and handed over with the timer; the rest is worked out again.
 */
export interface WaitingName {
  /** The name that waits. While you type another, the one on the card differs from it. In memory only: saved, it is the one on the card. */
  readonly name: string
  /** What is in the note on the card: the old task's note, with whatever was done to it since. */
  readonly text: string
  /**
   * What it said when the name began to wait, or null while that isn't known:
   * after a reload in which the notes can't be read either. In memory only.
   */
  readonly from: string | null
  /** The stored notes couldn't be read when it came onto the card, so it may be only a part of the old task's note. */
  readonly notesUnread: boolean
  /** A tag was picked since, so the look-up leaves the tag alone. */
  readonly tagPicked: boolean
  /** The session that has, or gets with the next save, a copy of exactly what was written since. In memory only. */
  readonly copiedTo: string | null
}

/** The part of the timer's state these rules are about. */
export interface NotesOnCard {
  /** The name on the card, as typed so far. */
  readonly taskName: string
  /** The task whose note is on the card, or '' for a note without a name (D-178). */
  readonly noteName: string
  /** The name that waits to be looked up, or null for none. */
  readonly waiting: WaitingName | null
  /**
   * The session that what is written goes to as well, or null (D-178): the
   * one that just ended, while its break lasts. For a note without a name,
   * also after that, until you leave the note.
   */
  readonly follows: string | null
  /** The name that session was saved with, if this tab knows it. In memory only. */
  readonly followsName?: string | undefined
  /** Every living note on this device as far as this tab knows, with what was done here. */
  readonly notes: readonly LivingNote[]
  /** The stored notes couldn't be read, so `notes` has only what was written here. In memory only. */
  readonly notesUnread?: true | undefined
}

/** A text, and the session that has a copy of exactly it. */
export interface Copied {
  readonly text: string
  readonly copiedTo: string | null
}

const NOTHING: Copied = { text: '', copiedTo: null }

/** The living note of the task `name` in `notes`, an emptied one included. */
export function livingNoteOf(notes: readonly LivingNote[], name: string): LivingNote | undefined {
  const key = nameKey(name)
  return notes.find((note) => note.key === key)
}

/** `notes` with `note` in place of the one with its key, or after the others. */
export function withNote(notes: readonly LivingNote[], note: LivingNote): readonly LivingNote[] {
  return notes.some(({ key }) => key === note.key) ? notes.map((other) => (other.key === note.key ? note : other)) : [...notes, note]
}

/** What the note on the card says. */
export function noteOnCard({ waiting, notes, noteName }: Pick<NotesOnCard, 'waiting' | 'notes' | 'noteName'>): string {
  return waiting === null ? (livingNoteOf(notes, noteName)?.text ?? '') : waiting.text
}

/**
 * The session that what is written on the card goes to as well, or null: the
 * one the break follows, if it is the task's whose note is on the card. Once
 * you enter another name in the break, what you write is that task's alone.
 * The save has the last word (noteSaving.ts).
 */
function writtenTo({ follows, followsName, noteName, waiting }: Pick<NotesOnCard, 'follows' | 'followsName' | 'noteName' | 'waiting'>): string | null {
  return followsName === undefined || sameName(followsName, waiting?.name ?? noteName) ? follows : null
}

/** Is there a note on the card? One of only spaces is none. */
export function hasNote(state: Pick<NotesOnCard, 'waiting' | 'notes' | 'noteName'>): boolean {
  return isWritten(noteOnCard(state))
}

/**
 * The name on the card isn't finished: it is another one than the last that
 * was. Nothing may be looked up for it, whatever else happens meanwhile.
 */
export function nameUnfinished({ taskName, noteName, waiting }: Pick<NotesOnCard, 'taskName' | 'noteName' | 'waiting'>): boolean {
  return !sameName(taskName, waiting?.name ?? noteName)
}

/**
 * What of the note on the card belongs to the name on it, so what a session
 * that ends now would copy (D-178). While the name waits, that is what was
 * written since. Null while the name is being typed, or while it isn't known
 * what the note said before: then the old task's words would go along.
 */
export function noteOfCard(state: Pick<NotesOnCard, 'taskName' | 'noteName' | 'waiting' | 'notes'>): Copied | null {
  const { waiting, notes, noteName } = state
  if (nameUnfinished(state)) {
    return null
  }
  if (waiting === null) {
    return livingNoteOf(notes, noteName) ?? NOTHING
  }
  return waiting.from === null ? null : { text: writtenSince(waiting.from, waiting.text), copiedTo: waiting.copiedTo }
}

/**
 * The copy a session that ends now gets, or null for none. With a task name it
 * is the note as it is, whether or not a session has exactly that text already
 * (D-196). A note without a name goes with one session only, so there it has to
 * have changed since the last copy (D-169). One without text is no note.
 */
export function copyForSession(state: Pick<NotesOnCard, 'taskName' | 'noteName' | 'waiting' | 'notes'>): string | null {
  const note = noteOfCard(state)
  const isDue = note !== null && (trimName(state.taskName) !== '' || note.copiedTo === null)
  return isDue && isWritten(note.text) ? note.text : null
}

/** The session `sessionId` has a copy of exactly what the note on the card says, of what belongs to its name. */
export function withCopyIn<State extends NotesOnCard>(state: State, sessionId: string): State {
  if (state.waiting !== null) {
    return { ...state, waiting: { ...state.waiting, copiedTo: sessionId } }
  }
  const note = livingNoteOf(state.notes, state.noteName)
  return note === undefined ? state : { ...state, notes: withNote(state.notes, { ...note, copiedTo: sessionId }) }
}

/**
 * Writes in the note on the card: what the field would say (takeNote says how
 * much of it is kept). During a break, and for a note without a name until you
 * leave it, it goes to the session that just ended too. The save decides
 * whether that one takes it (noteSaving.ts).
 */
export function writeNote<State extends NotesOnCard>(state: State, typed: string, now: Instant): State {
  const before = noteOnCard(state)
  const { text } = takeNote(before, typed)
  if (text === before) {
    return state
  }
  if (state.waiting !== null) {
    return { ...state, waiting: { ...state.waiting, text, copiedTo: writtenTo(state) } }
  }
  return { ...state, notes: withNote(state.notes, livingNote(state.noteName, text, now, writtenTo(state))) }
}

// --- A finished name -----------------------------------------------------------

/** What an earlier task is looked for in, for its note. A deleted session is never looked at. */
export type NamedSession = Pick<SessionRecord, 'id' | 'taskName' | 'note' | 'startedAt' | 'deleted'>

/** Can a name be looked up now? Only with both the sessions and the notes (D-172). */
export function canLookUp(state: Pick<NotesOnCard, 'notesUnread'>, sessions: readonly NamedSession[] | null): sessions is readonly NamedSession[] {
  return sessions !== null && state.notesUnread !== true
}

/** The note the task `name` starts with if it never had a living one: the one of its newest session that has one (D-178). */
export function noteOfNewestSession(sessions: readonly NamedSession[], name: string): Copied {
  let newest: NamedSession | null = null
  for (const session of sessions) {
    if (!session.deleted && isWritten(session.note) && sameName(session.taskName, name) && (newest === null || session.startedAt > newest.startedAt)) {
      newest = session
    }
  }
  return newest === null ? NOTHING : { text: newest.note, copiedTo: newest.id }
}

/**
 * The name on the card is finished (Enter, leaving the field, Start, or a
 * reload in the middle of it): its task's note comes onto the card (D-147,
 * D-178). `sessions` are all that count, one that just ended included; null
 * while they can't be read, and then the name waits.
 *
 * - The same name again moves nothing.
 * - The old note stays with a task that has finished sessions. From any other
 *   name, and from none, it comes along, under the note the new task has.
 * - What was written while the name waited goes under the new task's note. Back
 *   at the first name, all of it is that task's.
 *
 * `typing`: the cursor is in the note, as when a name that waited is looked up
 * at last (joinedNote).
 */
export function finishName<State extends NotesOnCard>(state: State, sessions: readonly NamedSession[] | null, now: Instant, typing = false): State {
  const { taskName, noteName, waiting } = state
  if (waiting !== null && sameName(taskName, noteName)) {
    return backAtFirstName(state, waiting, now)
  }
  if (waiting === null && sameName(taskName, noteName)) {
    return taskName === noteName ? state : { ...state, noteName: taskName }
  }
  if (canLookUp(state, sessions)) {
    return lookedUp(state, sessions, now, typing)
  }
  if (waiting !== null) {
    // Another name while one waits: what was written since the first is the last one's.
    return sameName(taskName, waiting.name) ? state : { ...state, waiting: { ...waiting, name: taskName, tagPicked: false } }
  }
  const text = noteOnCard(state)
  return { ...state, waiting: { name: taskName, text, from: text, notesUnread: state.notesUnread === true, tagPicked: false, copiedTo: null } }
}

/** You went back to the task whose note was on the card all along, so what is on the card is its note. */
function backAtFirstName<State extends NotesOnCard>(state: State, { text, from }: WaitingName, now: Instant): State {
  const { taskName, notes } = state
  const before = livingNoteOf(notes, taskName)
  // Not knowing what it said before, its note is never replaced: what isn't on the card stays in it.
  const whole = rebasedNote(before?.text ?? '', from ?? noteBeforeWaiting(before?.text ?? '', text, true), text)
  const next: State = { ...state, noteName: taskName, waiting: null }
  return whole === (before?.text ?? '') ? next : { ...next, notes: withNote(notes, livingNote(taskName, whole, now, writtenTo(next))) }
}

/** What the old name's note leaves for the new name, and whether the old one keeps its own. */
function comingAlong(state: NotesOnCard, sessions: readonly NamedSession[]): Copied & { readonly oldStays: boolean } {
  const { noteName, waiting, notes } = state
  const old = livingNoteOf(notes, noteName) ?? NOTHING
  const oldStays = trimName(noteName) !== '' && sessions.some((session) => !session.deleted && sameName(session.taskName, noteName))
  if (waiting === null) {
    return { ...(oldStays ? NOTHING : old), oldStays }
  }
  const from = waiting.from ?? noteBeforeWaiting(old.text, waiting.text, waiting.notesUnread)
  const written = writtenSince(from, waiting.text)
  if (oldStays) {
    return { text: written, copiedTo: waiting.copiedTo, oldStays }
  }
  const whole = rebasedNote(old.text, from, waiting.text)
  return { text: whole, copiedTo: whole === old.text ? old.copiedTo : whole === written ? waiting.copiedTo : null, oldStays }
}

function lookedUp<State extends NotesOnCard>(state: State, sessions: readonly NamedSession[], now: Instant, typing: boolean): State {
  const { taskName, noteName, waiting, notes, follows } = state
  const along = comingAlong(state, sessions)
  const living = livingNoteOf(notes, taskName)
  // Only a task that never had a living note starts with a session's. One without a name is no task.
  const own: Copied = living ?? (trimName(taskName) === '' ? NOTHING : noteOfNewestSession(sessions, taskName))
  // A session's copy that is an earlier version of what comes along isn't put in front of it: it was made from
  // that very text, while the name waited, and it stays with its session.
  const earlier = living === undefined && own.copiedTo !== null && (own.copiedTo === follows || own.copiedTo === waiting?.copiedTo || holdsWords(along.text, own.text))
  const text = !isWritten(along.text) ? own.text : earlier ? along.text : joinedNote(own.text, along.text, typing && waiting !== null)
  const copiedTo = (text === own.text ? own.copiedTo : text === along.text ? along.copiedTo : null) ?? (isWritten(text) ? writtenTo({ ...state, noteName: taskName, waiting: null }) : null)
  let next = notes
  const old = livingNoteOf(notes, noteName)
  if (!along.oldStays && old !== undefined && old.text !== '') {
    next = withNote(next, livingNote(noteName, '', now))
  }
  if (living === undefined ? text !== '' : text !== living.text || copiedTo !== living.copiedTo) {
    // One that only learns where its copy goes hasn't changed.
    next = withNote(next, living !== undefined && text === living.text ? { ...living, copiedTo } : livingNote(taskName, text, now, copiedTo))
  }
  return { ...state, noteName: taskName, waiting: null, notes: next }
}

/**
 * Work on this again puts the task `name` on the card (D-179). Unlike with a
 * name you type, the note that was there always stays where it was, also one
 * without a name, or under a name with no finished sessions; what was written
 * while a name waited is that name's. The card gets the note the task has by
 * now. `sessions` are all that are known.
 */
export function putTaskOnCard<State extends NotesOnCard>(state: State, name: string, sessions: readonly NamedSession[], now: Instant): State {
  const notes = notesWithWaiting(state, now)
  const own = livingNoteOf(notes, name) === undefined ? noteOfNewestSession(sessions, name) : NOTHING
  return {
    ...state,
    taskName: name,
    noteName: name,
    waiting: null,
    notes: own.text === '' ? notes : withNote(notes, livingNote(name, own.text, now, own.copiedTo)),
  }
}

// --- When the card's timer goes away ---------------------------------------------

/**
 * The living notes, with what was written while a name waited under that
 * name's note. For when the timer that knows about the waiting name goes away
 * and another takes its place (D-172): the words stay with their task. Also
 * for a saved timer; `known` are the notes as that one last had them.
 */
export function notesWithWaiting(
  state: Pick<NotesOnCard, 'noteName' | 'waiting' | 'notes' | 'notesUnread'>,
  now: Instant,
  known: readonly LivingNote[] = state.notes,
): readonly LivingNote[] {
  const { waiting, notes, noteName } = state
  if (waiting === null) {
    return notes
  }
  // Not knowing what it said before, all of it: some words twice rather than none.
  const from = waiting.from ?? (state.notesUnread === true ? '' : noteBeforeWaiting(livingNoteOf(known, noteName)?.text ?? '', waiting.text, waiting.notesUnread))
  const own = livingNoteOf(notes, waiting.name)?.text ?? ''
  const text = joinedNote(own, writtenSince(from, waiting.text))
  return text === own ? notes : withNote(notes, livingNote(waiting.name, text, now))
}

// --- When the living notes change around the card ----------------------------------

/**
 * What was written in the row of a finished session (it said `was`), done to
 * the note on the card too, while the card's name waits and that session has a
 * copy of what was written there since (D-179). No living note has those words
 * yet. In any other case the state stays as it is: the living notes tell.
 */
export function withRowNote<State extends Pick<NotesOnCard, 'waiting'>>(state: State, { id, taskName, note }: Pick<SessionRecord, 'id' | 'taskName' | 'note'>, was: string): State {
  const { waiting } = state
  if (waiting === null || waiting.from === null || waiting.copiedTo !== id || !sameName(waiting.name, taskName)) {
    return state
  }
  return { ...state, waiting: { ...waiting, text: rebasedNote(waiting.text, was, note, true) } }
}

/**
 * The note of the session that the break follows was changed in its row, and
 * the one on the card is another one (D-179): what is written there from now
 * on doesn't go to that session any more, so it never replaces those words.
 */
export function withoutFollowing<State extends Pick<NotesOnCard, 'follows' | 'followsName'>>(state: State, sessionId: string): State {
  return state.follows === sessionId ? { ...state, follows: null, followsName: undefined } : state
}

/**
 * A timer as it comes onto the card in a tab that can't read the notes, with
 * the ones it was handed (`notes`; `known` are those the timer was made next
 * to). If one of them is for the task whose note is on the card while another
 * name waits, its words are shown there too: what is on the card is taken for
 * all of that note once the name is looked up.
 */
export function withHandedOnCard<State extends Pick<NotesOnCard, 'noteName' | 'waiting' | 'notes' | 'notesUnread'>>(state: State, known: readonly LivingNote[]): State {
  const { noteName, waiting, notes, notesUnread } = state
  const handed = livingNoteOf(notes, noteName)
  if (waiting === null || waiting.from !== null || notesUnread !== true || handed === undefined || handed.text === livingNoteOf(known, noteName)?.text) {
    return state
  }
  return { ...state, waiting: { ...waiting, text: joinedNote(waiting.text, handed.text) } }
}

/**
 * The state with `notes` as its living notes. `known` are the ones it goes by
 * so far: as they were when what is on the card was last read, saved or handed
 * over. While a name waits, that tells what the old task's note said before,
 * and what was added to it elsewhere since is added on the card too, never
 * taken for something you deleted there.
 */
export function withNotesAround<State extends Pick<NotesOnCard, 'noteName' | 'waiting' | 'notes' | 'notesUnread'>>(state: State, known: readonly LivingNote[], notes: readonly LivingNote[]): State {
  const { noteName, waiting, notesUnread } = state
  if (waiting === null || (waiting.from === null && notesUnread === true)) {
    return { ...state, notes }
  }
  const before = livingNoteOf(known, noteName)?.text ?? ''
  const after = livingNoteOf(notes, noteName)?.text ?? ''
  const from = waiting.from ?? noteBeforeWaiting(before, waiting.text, waiting.notesUnread)
  const moved = from === before && after !== before
  return { ...state, notes, waiting: moved ? { ...waiting, from: after, text: rebasedNote(after, before, waiting.text), notesUnread: false } : from === waiting.from ? waiting : { ...waiting, from } }
}
