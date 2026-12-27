/**
 * What you do in a finished session's open row (spec 3.5, 3.8, 6.2, 6.8, 6.10;
 * handoff 4.5; D-148, D-179, D-186): rename it, give it another tag, write in
 * its note, delete it, take either back, and work on it again.
 *
 * Plain TypeScript with a subscribe/getSnapshot pair, over the session log,
 * which saves the changes, and the timer store. It belongs to the app and not
 * to a page, so what you typed outlives the row and the page it was typed in:
 *
 * - A name counts when you finish it. An emptied one, and one that says what it
 *   said, change nothing.
 * - A note is saved as you type, one save at a time, always with the latest
 *   text, so saves never queue up behind your typing.
 * - A tag counts as you pick it, and shows once it is saved.
 * - What is done after it waits until it is saved: a new name, a tag, a delete
 *   and Work on this again get the note as you left it, whole words and all.
 * - What couldn't be saved stays as you typed it until it is, or until the page
 *   reloads. The next letter and leaving the field try again.
 * - The row you are typing in, or whose tag list is open, stays in the list
 *   until you leave its field or the list closes, so its session is kept here
 *   as it was last known.
 *
 * Names, notes and tags are never logged.
 */

import { rebasedNote } from '../timer/noteText.ts'
import type { SessionRecord } from '../timer/session.ts'
import type { SessionChange } from '../timer/sessionChange.ts'
import { chosenAnnouncement, chosenTagName } from '../timer/tagPicker.ts'
import { shownName } from '../stats/finished.ts'
import type { TaskTaken, TimerStore } from '../timer/timerStore.ts'
import { takeNote, takeTaskName } from '../timer/typedText.ts'
import { keptTaskName } from '../timer/validation.ts'
import type { SessionChangeResult, SessionLog } from './sessionLog.ts'

/** What was typed in a row and isn't saved yet. */
export interface TypedInRow {
  /** The name's field as typed. */
  readonly name?: string
  /** What the note says. */
  readonly note?: string
}

/** What the message at the bottom says about a finished session (spec 3.8, 6.10). */
export interface RowNews {
  /** One more with each, so the shell shows each once. */
  readonly count: number
  /**
   * It was deleted, or left the tag's page it was on for another tag's or for
   * none, which Undo takes back; that Undo couldn't be saved; or another
   * change couldn't.
   */
  readonly kind: 'session_deleted' | 'session_moved' | 'tag_removed' | 'undo_failed' | 'save_failed'
  /** The deleted session as its row named it, the tag it was moved to, or '' for a message that names nothing. */
  readonly name: string
}

export interface RowEditsSnapshot {
  /** By session ID: only sessions with something typed. */
  readonly typed: ReadonlyMap<string, TypedInRow>
  /** The session whose row you are typing in, or whose tag list is open, as last known, or null. */
  readonly held: SessionRecord | null
  /** The latest message, or null until the first. */
  readonly news: RowNews | null
  /** The latest pick of a tag, for screen readers, unless a message says it: "Reading chosen" (D-186). */
  readonly said: { readonly text: string; readonly count: number }
  /** How many names, tags and letters were changed in rows here: your next change ends an older Undo (D-152). */
  readonly changes: number
}

export interface RowEdits {
  readonly getSnapshot: () => RowEditsSnapshot
  readonly subscribe: (listener: () => void) => () => void
  /** The name's field says `text`. Kept to one line of 120 characters. */
  readonly typeName: (sessionId: string, text: string) => void
  /** The name is finished: Enter, leaving the field, closing the row, or another page. It is saved if it is another one. */
  readonly finishName: (sessionId: string) => void
  /** Esc: the name is what it was. */
  readonly dropName: (sessionId: string) => void
  /** What the note says now, typed or not. */
  readonly noteOf: (sessionId: string) => string
  /** The note's field says `text`. Kept to 5,000 characters, and saved. */
  readonly writeNote: (sessionId: string, text: string) => void
  /** You left the note: what couldn't be saved is tried again, and the other tabs hear of the rest. */
  readonly leaveNote: (sessionId: string) => void
  /** The cursor is in a field of this row, or its tag list is open; or neither, in any row (null): that row stays in the list (F4). */
  readonly hold: (sessionId: string | null) => void
  /** The ID of the session's tag, in use or not, or null for none. On a tag's page too, where the rows don't say it. */
  readonly tagOf: (sessionId: string) => string | null
  /**
   * A pick in the row's tag list (D-186): the session gets the tag, or none
   * (null), and nothing else changes. On the page of another tag, `pageTag`,
   * it leaves the list, so a message says so and has Undo; anywhere else
   * (null) the pick is read out, as is one of the tag it has. One in a session
   * that was deleted in another tab is saved, without a message. If it can't
   * be saved, a message says so. Settles with whether the session has the tag.
   */
  readonly setTag: (sessionId: string, tagId: string | null, pageTag: string | null) => Promise<boolean>
  /** Deletes the session at once. Settles with whether it is gone. */
  readonly remove: (sessionId: string) => Promise<boolean>
  /**
   * Undo of the last delete, or of the last move away from a tag's page,
   * whichever came last, saved like any change (D-179, D-186): the session is
   * back, or has the tag it had. Settles with its ID, or null. Then a message
   * says that it couldn't be saved, and it can be tried again. A second call
   * while the first is under way does nothing.
   */
  readonly undoDelete: () => Promise<string | null>
  /**
   * Work on this again: the session's task and its own tag go on the card, at
   * once, or as soon as what was just typed in its row is saved, so the card
   * gets that name and that note. Settles with null if it can't be now.
   */
  readonly workOnAgain: (sessionId: string) => Promise<TaskTaken | null>
}

type LogForRows = Pick<SessionLog, 'getSnapshot' | 'subscribe' | 'changeSession' | 'writeSessionNote' | 'leaveSessionNote' | 'earlierTasks'>

/** A note being saved: what it said when what was typed began, and what was last sent. */
interface NoteSaving {
  from: string
  sent: string | null
  /** A save failed since one worked: said once, and again when you leave the field. */
  failed: boolean
}

const isNameless = (taskName: string): boolean => taskName === ''

const wasSaved = ({ type }: SessionChangeResult): boolean => type === 'applied' || type === 'unchanged'

export function createRowEdits(log: LogForRows, timer: Pick<TimerStore, 'workOnAgain'>): RowEdits {
  let snapshot: RowEditsSnapshot = { typed: new Map(), held: null, news: null, said: { text: '', count: 0 }, changes: 0 }
  const listeners = new Set<() => void>()
  const saving = new Map<string, NoteSaving>()
  /** The last save of each session's name, tag and note that is still under way. */
  const underWay = new Map<string, Promise<void>>()
  /** What Undo does: the other way round what the last delete or move did. */
  let undoable: { readonly sessionId: string; readonly change: SessionChange } | null = null
  let undoing = false

  function update(change: Partial<RowEditsSnapshot>): void {
    snapshot = { ...snapshot, ...change }
    for (const listener of listeners) {
      listener()
    }
  }

  /** The sessions the rows are made from: the saved ones, or in an out-of-date tab the ones that finished there. */
  const listed = (): readonly SessionRecord[] => log.getSnapshot().sessions ?? log.getSnapshot().finishedHere ?? []

  const sessionOf = (sessionId: string): SessionRecord | undefined =>
    listed().find(({ id }) => id === sessionId) ?? (snapshot.held?.id === sessionId ? snapshot.held : undefined)

  const typedIn = (sessionId: string): TypedInRow => snapshot.typed.get(sessionId) ?? {}

  function setTyped(sessionId: string, { name, note }: TypedInRow, change: Partial<RowEditsSnapshot> = {}): void {
    const others = [...snapshot.typed].filter(([id]) => id !== sessionId)
    const now: TypedInRow = { ...(name === undefined ? {} : { name }), ...(note === undefined ? {} : { note }) }
    update({ typed: new Map(name === undefined && note === undefined ? others : [...others, [sessionId, now]]), ...change })
  }

  /** The row you are typing in shows its session as it is saved now, also when it isn't in the list any more. */
  function keepHeld(sessionId: string, saved: Partial<SessionRecord>): void {
    const { held } = snapshot
    if (held?.id === sessionId) {
      snapshot = { ...snapshot, held: { ...held, ...saved } }
    }
  }

  /** Settles once nothing typed or picked in this row is being saved any more. */
  async function saved(sessionId: string): Promise<void> {
    if (underWay.has(sessionId)) {
      await underWay.get(sessionId)
    }
  }

  /** Remembers a save until it is over. */
  function follow(sessionId: string, save: Promise<unknown>): void {
    const last: Promise<void> = Promise.all([underWay.get(sessionId), save]).then(() => {
      if (underWay.get(sessionId) === last) {
        underWay.delete(sessionId)
      }
    })
    underWay.set(sessionId, last)
  }

  const news = (kind: RowNews['kind'], name = ''): Pick<RowEditsSnapshot, 'news'> => ({ news: { count: (snapshot.news?.count ?? 0) + 1, kind, name } })

  /** While you are typing in a row, its session as it is by now: a letter saved, or a name changed in another tab. */
  log.subscribe(() => {
    const { held } = snapshot
    const now = held === null ? undefined : listed().find(({ id }) => id === held.id)
    if (now !== undefined && now !== held) {
      update({ held: now })
    }
  })

  // --- The name ---

  async function saveName(sessionId: string, taskName: string): Promise<void> {
    await saved(sessionId)
    const isSaved = wasSaved(await log.changeSession(sessionId, { taskName }))
    const now = typedIn(sessionId)
    if (isSaved) {
      keepHeld(sessionId, { taskName })
      if (now.name === taskName) {
        setTyped(sessionId, { ...now, name: undefined })
      }
    } else if (now.name !== undefined) {
      update(news('save_failed'))
    }
  }

  function finishName(sessionId: string): void {
    const typed = typedIn(sessionId)
    const session = sessionOf(sessionId)
    if (typed.name === undefined || session === undefined) {
      return
    }
    const taskName = keptTaskName(typed.name)
    // "Focus" stands for no name, and is never saved as one unless you typed another first.
    if (taskName === '' || taskName === shownName(session.taskName)) {
      setTyped(sessionId, { ...typed, name: undefined })
      return
    }
    setTyped(sessionId, { ...typed, name: taskName }, { changes: snapshot.changes + 1 })
    follow(sessionId, saveName(sessionId, taskName))
  }

  // --- The note ---

  const noteOf = (sessionId: string): string => typedIn(sessionId).note ?? sessionOf(sessionId)?.note ?? ''

  /** Saves what the note says, again and again until the latest text is saved, or a save fails. Settles then. */
  async function saveNote(sessionId: string): Promise<void> {
    const state = saving.get(sessionId)
    const text = typedIn(sessionId).note
    if (state === undefined || state.sent !== null || text === undefined) {
      return // Nothing to save, or the save under way goes on with the latest text.
    }
    state.sent = text
    const result = await log.writeSessionNote(sessionId, state.from, text)
    state.sent = null
    const typed = typedIn(sessionId)
    if (!wasSaved(result) || typed.note === undefined) {
      if (!state.failed && typed.note !== undefined) {
        state.failed = true
        update(news('save_failed'))
      }
      return
    }
    state.failed = false
    // As it is stored: another tab can have written in it too.
    const stored = result.type === 'applied' ? result.session.note : text
    keepHeld(sessionId, { note: stored })
    if (typed.note === text) {
      saving.delete(sessionId)
      setTyped(sessionId, { ...typed, note: undefined })
      return
    }
    state.from = stored
    setTyped(sessionId, { ...typed, note: rebasedNote(stored, text, typed.note, true) })
    await saveNote(sessionId)
  }

  function writeNote(sessionId: string, typed: string): void {
    const before = noteOf(sessionId)
    const { text } = takeNote(before, typed)
    if (text === before || sessionOf(sessionId) === undefined) {
      return
    }
    if (!saving.has(sessionId)) {
      saving.set(sessionId, { from: before, sent: null, failed: false })
    }
    setTyped(sessionId, { ...typedIn(sessionId), note: text }, { changes: snapshot.changes + 1 })
    follow(sessionId, saveNote(sessionId))
  }

  async function leaveNote(sessionId: string): Promise<void> {
    const state = saving.get(sessionId)
    if (state !== undefined) {
      state.failed = false // Said again, now that you leave it like that.
      await saved(sessionId)
      await saveNote(sessionId)
    }
    log.leaveSessionNote() // With the last letters, so the other tabs never keep half a word.
  }

  // --- The tag ---

  async function saveTag(sessionId: string, tagId: string | null, pageTag: string | null): Promise<boolean> {
    // The row can be gone by the time it is saved: then this is how the session was when it was picked.
    const picked = sessionOf(sessionId)
    await saved(sessionId)
    const before = sessionOf(sessionId) ?? picked
    const hadIt = before?.tagId === tagId
    // Also the one it has, by this tab: another can have changed it a moment ago.
    const result = await log.changeSession(sessionId, { tagId })
    if (!wasSaved(result) && !hadIt) {
      update(news('save_failed'))
      return false
    }
    const { tags, lastReadTags } = log.getSnapshot()
    const name = chosenTagName(tagId, tags, lastReadTags)
    const said = { text: chosenAnnouncement(name), count: snapshot.said.count + 1 }
    if (result.type !== 'applied') {
      update({ said })
      return true
    }
    keepHeld(sessionId, { tagId })
    const changes = snapshot.changes + 1
    const isMove = pageTag !== null && pageTag !== tagId && before !== undefined && !hadIt && !result.session.deleted
    if (isMove) {
      undoable = { sessionId, change: { tagId: before.tagId } }
      update({ changes, ...(name === null ? news('tag_removed') : news('session_moved', name)) })
    } else {
      update({ changes, said })
    }
    return true
  }

  function setTag(sessionId: string, tagId: string | null, pageTag: string | null): Promise<boolean> {
    const save = saveTag(sessionId, tagId, pageTag)
    follow(sessionId, save)
    return save
  }

  // --- Delete and Undo ---

  async function remove(sessionId: string): Promise<boolean> {
    await saved(sessionId)
    const session = sessionOf(sessionId)
    if (session === undefined) {
      return false
    }
    const result = await log.changeSession(sessionId, { deleted: true })
    if (!wasSaved(result)) {
      update(news('save_failed'))
      return false
    }
    // It goes now, also if you came to Delete from one of its fields, and so still held it (F4).
    const held = snapshot.held?.id === sessionId ? null : snapshot.held
    if (result.type === 'applied') {
      undoable = { sessionId, change: { deleted: false } }
      update({ held, ...news('session_deleted', shownName(result.session.taskName)) })
    } else {
      update({ held })
    }
    return true
  }

  async function undoDelete(): Promise<string | null> {
    const last = undoable
    if (last === null || undoing) {
      return null
    }
    undoing = true
    const save = saved(last.sessionId).then(() => log.changeSession(last.sessionId, last.change))
    follow(last.sessionId, save) // So a tag picked right after it is the last one given.
    const result = await save
    undoing = false
    if (!wasSaved(result)) {
      update(news('undo_failed'))
      return null
    }
    undoable = undoable === last ? null : undoable
    return last.sessionId
  }

  return {
    getSnapshot: () => snapshot,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    typeName: (sessionId, text) => {
      const typed = typedIn(sessionId)
      const before = typed.name ?? shownName(sessionOf(sessionId)?.taskName ?? '')
      setTyped(sessionId, { ...typed, name: takeTaskName(before, text).text })
    },
    finishName,
    dropName: (sessionId) => setTyped(sessionId, { ...typedIn(sessionId), name: undefined }),
    noteOf,
    writeNote,
    leaveNote: (sessionId) => void leaveNote(sessionId),
    hold: (sessionId) => {
      const held = sessionId === null ? null : (sessionOf(sessionId) ?? null)
      if (held !== snapshot.held) {
        update({ held })
      }
    },
    tagOf: (sessionId) => sessionOf(sessionId)?.tagId ?? null,
    setTag,
    remove,
    undoDelete,
    workOnAgain: async (sessionId) => {
      finishName(sessionId)
      await saved(sessionId)
      const session = sessionOf(sessionId)
      if (session === undefined || isNameless(session.taskName)) {
        return null // There is no task to work on: its button is hidden.
      }
      // Only an out-of-date tab can't look in the saved sessions: then the ones that finished there are all it knows.
      return timer.workOnAgain(session, log.earlierTasks().sessions ?? listed())
    },
  }
}
