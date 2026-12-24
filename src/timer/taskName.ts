/**
 * The task name on the card (handoff 4.2; D-147, D-174): what the field
 * takes, what is saved of it, what Enter, Esc and leaving the field do, and
 * the tag an earlier task brings back.
 *
 * A pure reducer, like timerScreen.ts and tagPicker.ts, so these rules are
 * tested here and the screen stays thin (D-69): each event in the field gives
 * its next state, the name to put on the card, whether to look for an earlier
 * task, and where keyboard focus goes. runNameStep carries it out on the
 * timer store, with the sessions and tags as last read.
 *
 * The name is on the card, and saved, as it is typed, so a reload keeps it.
 * Only the look-up waits until you finish: letter by letter, "Reply to emails
 * from Dana" would pass through an earlier "Reply to emails" and take its tag
 * and its note.
 */

import { finishName, nameUnfinished, type NotesOnCard } from './cardNote.ts'
import type { Instant } from './countdown.ts'
import { sameName, trimName } from './names.ts'
import type { SessionRecord } from './session.ts'
import { type Tag, tagInUse } from './tags.ts'
import type { TimerStore } from './timerStore.ts'
import { takeTaskName } from './typedText.ts'
import { keptTaskName, type TimerMode } from './validation.ts'

export const TASK_NAME_WORDS = {
  /** The empty field's hint, and its accessible name. */
  hint: 'What are you working on?',
} as const

// --- The field ---------------------------------------------------------------

/** The field while the cursor is in it. */
export interface NameEdit {
  /** The field as typed. The name on the card is this without the spaces at its ends. */
  readonly text: string
  /** The name when you went into the field: what Esc puts back. */
  readonly before: string
  /** The last name an earlier task was looked for, or need not be: a look-up runs only for another one. */
  readonly settled: string
}

export type NameEvent =
  /** The cursor is in the field. The browser says so again when the window comes back to the front. */
  | { readonly type: 'focus' }
  | { readonly type: 'type'; readonly text: string }
  | { readonly type: 'enter' }
  | { readonly type: 'escape' }
  /**
   * The cursor left the field: a click, Tab, the page going, or another window
   * coming to the front (D-174). `focusMoved`: something else on the page has focus now.
   */
  | { readonly type: 'leave'; readonly focusMoved: boolean }
  /** A focus session or break was started with the cursor still in the field, from the pop-out. */
  | { readonly type: 'started' }

/** The timer as the field sees it. */
export interface NameContext {
  /** The name on the card now. */
  readonly name: string
  readonly mode: TimerMode
}

export interface NameStep {
  readonly edit: NameEdit | null
  /** The name to put on the card, or null to leave it. */
  readonly name: string | null
  /** Look for an earlier task with the name on the card, and bring back its tag. */
  readonly lookUp: boolean
  /** The name is finished, an emptied one too, though the field is still open: its note comes onto the card (D-178). */
  readonly finished?: true
  /** Focus goes to the main button. */
  readonly focus: 'primary' | null
}

function step(edit: NameEdit | null, changes: Partial<Omit<NameStep, 'edit'>> = {}): NameStep {
  return { edit, name: null, lookUp: false, focus: null, ...changes }
}

/**
 * The name is finished: look for an earlier task only if it is another name
 * than the one that was settled. Clicking in and out, or changing only
 * capitals, leaves a tag picked by hand alone.
 */
function isOther(edit: NameEdit): boolean {
  const name = keptTaskName(edit.text)
  return name !== '' && !sameName(name, edit.settled)
}

/** The field after an event, the name to put on the card, whether to look for an earlier task, and where focus goes (D-147, D-174). */
export function nameStep(edit: NameEdit | null, event: NameEvent, context: NameContext): NameStep {
  if (event.type === 'focus') {
    return step(edit ?? { text: context.name, before: context.name, settled: context.name })
  }
  if (event.type === 'type') {
    // A letter that comes with no word of focus first, after the window came back: the field is open from here.
    const open = edit ?? { before: context.name, settled: context.name }
    // A full name takes no more letters, and never loses its end to one (D-178).
    const { text } = takeTaskName(edit?.text ?? context.name, event.text)
    return step({ ...open, text }, { name: text })
  }
  if (edit === null) {
    return step(null)
  }
  switch (event.type) {
    case 'enter':
      return step(null, { lookUp: isOther(edit), focus: 'primary' })
    case 'escape':
      // After a start with another name in the field, that one was looked up, so the old one is too.
      return step(null, { name: edit.before, lookUp: !sameName(edit.before, edit.settled) && edit.before !== '', focus: 'primary' })
    case 'leave':
      // On a break the field goes now, and focus with it unless it has moved on.
      return step(null, { lookUp: isOther(edit), focus: context.mode !== 'focus' && !event.focusMoved ? 'primary' : null })
    case 'started': {
      const name = keptTaskName(edit.text)
      if (isOther(edit)) {
        return step({ ...edit, settled: name }, { lookUp: true })
      }
      return sameName(name, edit.settled) ? step(edit) : step({ ...edit, settled: name }, { finished: true })
    }
  }
}

/**
 * Is the name's place on the card the field? During focus always; on a break
 * only while the cursor is still in it, from a session that ended while you
 * typed (D-174). Otherwise it says "Short break" or "Long break".
 */
export function nameFieldShown(edit: NameEdit | null, mode: TimerMode): boolean {
  return mode === 'focus' || edit !== null
}

/**
 * What a key press in the field means (D-174): Enter keeps the name, Esc puts
 * the old one back, and any other key is the field's own. An Enter or Esc
 * that belongs to an input method's composition, picking Japanese characters
 * say, is neither.
 */
export function nameKey({ key, isComposing }: { readonly key: string; readonly isComposing: boolean }): 'enter' | 'escape' | null {
  if (isComposing) {
    return null
  }
  if (key === 'Enter') {
    return 'enter'
  }
  return key === 'Escape' ? 'escape' : null
}

// --- An earlier task ---------------------------------------------------------

/** What an earlier task is looked for in: null while the sessions or the tags can't be read. */
export interface EarlierTasks {
  /**
   * The saved sessions, in any order, with the ones finished here that aren't
   * in that list yet (earlierTasks, sessionLog.ts). A deleted one is never
   * looked at.
   */
  readonly sessions: readonly Pick<SessionRecord, 'id' | 'taskName' | 'tagId' | 'note' | 'startedAt' | 'deleted'>[] | null
  /** The tags in use. */
  readonly tags: readonly Tag[] | null
}

/**
 * The tag the task `name` brings back (D-147): the one its newest session
 * has. Null, so the tag on the card stays, if there is no such task, if that
 * session has no tag or a deleted one, or if the sessions or the tags can't
 * be read.
 */
export function tagOfTask(name: string, { sessions, tags }: EarlierTasks): Tag | null {
  if (sessions === null || tags === null || trimName(name) === '') {
    return null
  }
  let newest: (typeof sessions)[number] | null = null
  for (const session of sessions) {
    // Stored times all have the same form, so they compare as text.
    if (!session.deleted && sameName(session.taskName, name) && (newest === null || session.startedAt > newest.startedAt)) {
      newest = session
    }
  }
  return newest === null || newest.tagId === null ? null : (tagInUse(tags, newest.tagId) ?? null)
}

/** What is on the card that a finished name can change. */
type OnCard = NotesOnCard & { readonly tagId: string | null }

/**
 * The name on the card is finished, or one that waited can be looked up now:
 * its task's note and tag come onto the card, in one step (D-147, D-178).
 * Changes nothing if it is the name the note on the card has already. While
 * the sessions or the notes can't be read, the name waits, and the tag stays.
 * A tag picked by hand while it waited stays too. `lookUpTag` false leaves the
 * tag alone in any case. `typing`: the cursor is in the note (finishName).
 */
export function finishedTask<State extends OnCard>(
  state: State,
  earlier: EarlierTasks,
  now: Instant,
  lookUpTag = true,
  typing = false,
): { readonly state: State; readonly tag: Tag | null } {
  if (state.waiting === null && !nameUnfinished(state)) {
    return { state: finishName(state, earlier.sessions, now, typing), tag: null }
  }
  // Picked for the name that waited, not for another one.
  const picked = state.waiting !== null && state.waiting.tagPicked && !nameUnfinished(state)
  const next = finishName(state, earlier.sessions, now, typing)
  const tag = lookUpTag && !picked && next.waiting === null ? tagOfTask(next.taskName, earlier) : null
  return tag === null || tag.id === next.tagId ? { state: next, tag: null } : { state: { ...next, tagId: tag.id }, tag }
}

/**
 * Runs a step in the field on the timer store: the name goes on the card, and
 * once it is finished, its task's note comes with it (D-178), and its tag,
 * read out like a pick, "Reading chosen" (D-107). A tag that is on the card
 * already changes nothing and says nothing.
 */
export function runNameStep(
  store: Pick<TimerStore, 'getSnapshot' | 'setTaskName' | 'finishName'>,
  { edit, name, lookUp, finished }: Pick<NameStep, 'edit' | 'name' | 'lookUp' | 'finished'>,
  earlier: EarlierTasks,
): void {
  if (name !== null) {
    store.setTaskName(name)
  }
  if (edit === null || lookUp || finished === true) {
    store.finishName(earlier, lookUp)
  }
}
