/**
 * Holds the app's timer while the app is open: the logic's state, what the
 * screen shows now, the latest screen-reader announcement, and the counted
 * session records. Records are never logged. The session log (src/storage)
 * follows this store, saves the timer at each step and each new record
 * (D-85, D-86), and decides when this tab runs the timer (D-81, D-88); the
 * timer never waits for it and knows nothing about storage.
 *
 * The store starts with no timer loaded: until the saved timer has been read
 * (D-88), and after the timer has moved to another tab (D-81), button presses
 * and edits do nothing and ticks don't advance it. `load` puts the timer in
 * place, `unload` takes it away again.
 *
 * The session log also tells it which tags are in use (`setTagsInUse`), as it
 * reads them: choosing a tag checks against them, and a chosen tag that is
 * no longer in use is dropped (D-103).
 *
 * A session that Stop threw away is kept here, in memory only, for Undo
 * (D-149), and so is a preset that was deleted (D-152): never in the state, so
 * neither is ever saved, and a reload or another tab taking the timer ends the
 * chance.
 *
 * No timer rules live here. Each button press or tick runs one timer.ts
 * operation with the device inputs from `contextAt`, and the words come from
 * display.ts. It is plain TypeScript with a subscribe/getSnapshot pair: React
 * reads it with useSyncExternalStore, and tests drive it with their own clock.
 */

import { type RunEnd, whenEnded } from './alerts.ts'
import type { NamedSession } from './cardNote.ts'
import { announcement, type TimerAction } from './display.ts'
import { type Preset, type PresetDraft, pomodoroPreset } from './presets.ts'
import { type CheckedSavedTimer, NOTHING_STORED, restoreTimer, type RestoredTimer, type StoredForNotes } from './savedTimer.ts'
import type { SessionRecord } from './session.ts'
import { chosenAnnouncement } from './tagPicker.ts'
import { type Tag, tagInUse } from './tags.ts'
import { type EarlierTasks, finishedTask } from './taskName.ts'
import {
  addPreset,
  advanceTimer,
  bringBackTag,
  createTimerState,
  type DeletedPreset,
  deletedPreset,
  deletePreset,
  dropMissingTag,
  dropUntouched,
  editPreset,
  keptState,
  leaveNote,
  movePreset,
  newPreset,
  pauseTimer,
  resumeTimer,
  returnLostTag,
  setNote,
  setPlannedMinutes,
  setTag,
  setTaskName,
  skipBreak,
  startTimer,
  startWithTag,
  type Step,
  stopFocus,
  type StoppedFocus,
  stoppedFocus,
  switchPreset,
  type TaskAgain,
  TIMER_ERRORS,
  type TimerContext,
  type TimerState,
  type TimerView,
  undoDelete,
  undoStop,
  viewTimer,
  withStoredPresets,
  workOnAgain,
} from './timer.ts'

/** What the message at the bottom says about a preset (handoff 4.3, 4.11). */
export interface PresetNews {
  /** One more with each, so the shell shows each once. */
  readonly count: number
  /** It was deleted, which Undo takes back; or a name you typed is taken, by the preset called `name`. */
  readonly kind: 'preset_deleted' | 'name_taken'
  readonly name: string
}

/** Work on this again put a task on the card (workOnAgain). */
export interface TaskTaken {
  /**
   * Its tag was read out, or that it has none: the card had another one. The
   * press says so itself, because the page it was on may show the new count
   * before the next page opens (D-179).
   */
  readonly tagSaid: boolean
}

export interface TimerSnapshot {
  readonly state: TimerState
  /**
   * The same timer without a new preset nobody touched (keptState): the only
   * state the session log ever looks at, so that preset is in nothing it
   * saves, hands over or counts as unsaved (D-177). The very same object as
   * `state` when there is no such preset.
   */
  readonly kept: TimerState
  /** What to show, as of the last button press or tick. */
  readonly view: TimerView
  /** The latest change of state, for the screen reader status region; empty until the first one. */
  readonly announcement: string
  /**
   * How many announcements have been made. It goes up by one with each, even
   * one in the same words as the last (picking the tag already chosen, D-107),
   * so the screen can have the status region say them again; a step or tick
   * with nothing to say leaves it as it is.
   */
  readonly announcementCount: number
  /** Counted sessions that ended since the app opened, oldest first. Only ever added to; the session log saves each one. */
  readonly records: readonly SessionRecord[]
  /**
   * This tab runs the timer: the saved one has been read, or there was none
   * (D-88). False until then, and after the timer moves to another tab
   * (D-81): the Timer page shows no timer, and input does nothing.
   */
  readonly loaded: boolean
  /**
   * How many run ends this store has reported: one for each focus session or
   * break that ended, by a press or a tick (live) or while replaying a timer
   * at load (D-66, D-81). It goes up by one with each, so the alerter
   * handles each end once (D-111).
   */
  readonly endCount: number
  /** The latest run end, with when it really ended and when it was noticed; null until the first. */
  readonly lastEnd: RunEnd | null
  /**
   * How many times Stop has thrown a session away and offered Undo (D-149).
   * It goes up by one with each, so the shell shows the message once for each.
   */
  readonly undoableStops: number
  /** The latest message about a preset, or null until the first. */
  readonly presetNews: PresetNews | null
  /** The cursor is in the note on the card (holdNote). */
  readonly inNote: boolean
  /**
   * How many times the notes here were brought in step with the stored ones
   * (changeNotes): after a save, say, or a change in another tab. That is no
   * change of yours, so it doesn't end an older Undo (D-152).
   */
  readonly notesInStep: number
  /**
   * How many times the tag on the card followed the tags in use (setTagsInUse):
   * a delete took it off, here or in another tab, or its Undo put it back.
   * That belongs to the delete and its Undo. It is no change of yours either,
   * so it doesn't end an older Undo (D-186).
   */
  readonly tagInStep: number
}

export interface TimerStore {
  readonly getSnapshot: () => TimerSnapshot
  readonly subscribe: (listener: () => void) => () => void
  /**
   * Catches up with the clock. The app calls it about once a second while a
   * timer has started, at the moment a running countdown reaches zero (the
   * end timer, endTimer.ts), and as soon as the tab is visible again; a run that
   * ended meanwhile is reported at the moment it really ended (D-64). Before
   * the timer is loaded it only moves the view's date along (D-82).
   */
  readonly tick: () => void
  /** A button press. Does nothing until the timer is loaded. Its 'stop' never offers Undo: the pop-out's Discard has asked first. */
  readonly act: (action: TimerAction) => void
  /**
   * Stop on the Today page (D-149): the same step as act('stop'), but a
   * session it throws away is kept for Undo (undoStop) and counted in
   * `undoableStops`.
   */
  readonly stopWithUndo: () => void
  /**
   * Undo after an early stop (D-149, D-174): brings the session back, paused,
   * as a timer step. Returns false, with nothing changed and nothing said,
   * when there is none to bring back: a new session has started, another tab
   * has taken the timer, or it has been paused for an hour. Each stopped
   * session comes back once.
   */
  readonly undoStop: () => boolean
  /**
   * "Just this once" (D-35, D-73, D-150): this run's length in whole minutes,
   * before it starts. The preset is not changed. `justOnce` only to put back
   * what Esc undoes, marked as it was (setPlannedMinutes). Does nothing until
   * the timer is loaded.
   */
  readonly editLength: (minutes: number, justOnce?: boolean) => void
  /**
   * The preset changes (D-90, D-91): pick a preset, add one (it is in use at
   * once), save changes to one, delete one, move one to another place in the
   * list (D-151). Each is a timer step, and is refused at any time but before
   * a focus session (D-150). Returns why it was refused, or null once applied.
   *
   * `newPreset` is the plus: one that isn't yours until you touch it (D-177).
   * `addPreset` adds one that is, with everything filled in.
   */
  readonly switchPreset: (presetId: string) => string | null
  readonly newPreset: () => string | null
  readonly addPreset: (draft: PresetDraft) => string | null
  readonly editPreset: (presetId: string, draft: PresetDraft) => string | null
  readonly deletePreset: (presetId: string) => string | null
  readonly movePreset: (presetId: string, toIndex: number) => string | null
  /** The panel has closed, or the page with it: a new preset nobody touched goes away (D-177). */
  readonly dropUntouched: () => void
  /**
   * Undo after Delete (D-152, D-177): the preset is back, as a timer step, at
   * any time, a session included. Returns false, with nothing changed, when
   * there is none to bring back. Each deleted preset comes back once.
   */
  readonly undoDelete: () => boolean
  /** The name just typed is the preset `name`'s, so the old one is back: the message at the bottom says so. */
  readonly sayNameTaken: (name: string) => void
  /**
   * The cursor is in a preset's name, one of its numbers or "Just this once":
   * `finish` finishes it as leaving the field would; null once it is finished.
   * The store runs it before anything that ends the edit wherever it comes
   * from: a start, a pick, plus, Delete, Undo, the panel closing, or another
   * tab taking the timer (D-177). A field that goes with its page, or while
   * another window has focus, fires no blur, so none of these can rely on one.
   */
  readonly holdField: (finish: (() => void) | null) => void
  /**
   * Chooses a tag, or no tag (null), during focus, before or during the
   * session (D-09, D-100): a timer step. Refused during a break, and for an
   * ID that isn't a tag in use as of the last setTagsInUse (while the tags can't
   * be read, only "No tag" is accepted). Returns why it was refused, in the
   * words the screen shows, or null once applied.
   */
  readonly setTag: (tagId: string | null) => string | null
  /**
   * The task name as it is typed (D-147, D-174), in any mode and status: a
   * timer step at each letter that changes the name as it is kept, so a
   * reload in the middle of typing keeps it. A letter is never refused; a run
   * that has just ended keeps the name as it was before the letter.
   */
  readonly setTaskName: (typed: string) => void
  /**
   * The tag an earlier task brings back (D-147), in any mode, a break
   * included. A timer step; returns false if nothing changed: the tag is on
   * the card already, or isn't one in use as of the last setTagsInUse.
   */
  readonly bringBackTag: (tagId: string) => boolean
  /**
   * The name on the card is finished (Enter, leaving the field, Start), or one
   * that waited may be looked up now (D-147, D-178): its task's note comes onto
   * the card, and its tag, which is read out like a pick, "Reading chosen".
   * One timer step, or none if nothing changes. While the sessions or the notes
   * can't be read, the name waits. `lookUpTag` false leaves the tag as it is.
   */
  readonly finishName: (earlier: EarlierTasks, lookUpTag?: boolean) => void
  /**
   * Work on this again (D-179): a finished session's task and its own tag come
   * onto the card, with the task's note, and the note that was there stays
   * where it was (workOnAgain, timer.ts). `sessions` are all that are known. A
   * timer step; another tag than before is read out, like a pick. Returns
   * null, with nothing changed, while a session is under way, and in a tab
   * that doesn't run the timer.
   */
  readonly workOnAgain: (task: TaskAgain, sessions: readonly NamedSession[]) => TaskTaken | null
  /**
   * Start a session on a tag's page (D-186): the tag comes onto the card and
   * the task name is empty, after a break is skipped (startWithTag, timer.ts).
   * The tag is read out like a pick, also when it was there already. Returns
   * false, with nothing changed, while a session is under way, in a tab that
   * doesn't run the timer, and for a tag that isn't in use as of the last
   * setTagsInUse.
   */
  readonly startWithTag: (tagId: string) => boolean
  /**
   * What the note on the card says now, as it is typed (D-147, D-178), in any
   * mode and status: a timer step at each letter. It takes at most 5,000
   * characters, and a full one keeps its end (takeNote).
   */
  readonly setNote: (typed: string) => void
  /**
   * The cursor is in the note on the card, or has left it. A note without a
   * name then stays when its break ends, until you leave it (D-178). Not a
   * timer step, unless leaving it ends that. `by`: whose field, since the
   * pop-out has one too, and leaving that one, or closing the window with the
   * cursor in it, isn't leaving the other (D-189).
   */
  readonly holdNote: (inNote: boolean, by?: NoteHolder) => void
  /**
   * The living notes as they are now that some were saved, read or handed
   * over: `change` is given the state and returns the one with them. Not
   * something you did, so nothing is said, and Undo stays.
   */
  readonly changeNotes: (change: (state: TimerState) => TimerState) => void
  /**
   * The tags in use, as the session log just read them, or null while they
   * can't be read (D-103). Choosing a tag checks against them. In the tab
   * running the timer, a chosen tag that isn't one of them is dropped at
   * once, in any timer state: a timer step, so it is saved. Null keeps the
   * chosen tag as it is.
   *
   * The store remembers the tag it dropped. When that one is in use again,
   * because of Undo, here or in another tab, it goes back on the card, also as
   * a timer step (D-186). Not if anything was picked since: another tag, "No
   * tag", Start a session, Work on this again, or a task name that brought its
   * tag back. In memory only, so a reload or another tab taking the timer ends
   * it too.
   */
  readonly setTagsInUse: (tags: readonly Tag[] | null) => void
  /**
   * Makes `text` the latest announcement, for a change the screen words
   * itself: a preset switch, "Deep work selected" (D-99). It is read out from
   * the same status region as the timer's own announcements, every time, even
   * in the same words as the last (D-107). Does nothing until the timer is
   * loaded.
   */
  readonly announce: (text: string) => void
  /**
   * Puts the timer in place and runs it from now on, with the presets read
   * from storage (D-93) and the tags of the last setTagsInUse (D-103): a checked
   * saved timer, replayed at the current time (D-64, D-86), or a fresh focus
   * timer for null. A focus session that ended while the app was closed joins
   * `records`. Returns whether the replay changed the saved state (a run
   * ended, or a deleted tag was dropped, say), in which case the record is
   * saved again. Such an end is reported as replayed (lastEnd). `stored` has
   * the living notes, and what a name that was never finished, or that waits,
   * is looked up in (D-178).
   */
  readonly load: (saved: CheckedSavedTimer | null, presets: readonly Preset[], stored?: StoredForNotes) => boolean
  /**
   * The presets as they are stored, read only now because they couldn't be
   * when the timer was loaded (D-172, D-176), with `presetId` selected. The
   * card stays as it is (withStoredPresets), and so does Undo. Does nothing
   * unless the timer is loaded.
   */
  readonly putStoredPresets: (presets: readonly Preset[], presetId: string) => void
  /**
   * Stops running the timer here, because another tab takes it over (D-81):
   * input is ignored from now on, and the store holds a fresh, idle timer
   * that ticks can't end. Returns the state it had, to save for that tab:
   * without a new preset nobody touched (keptState).
   */
  readonly unload: () => TimerState
}

/** The note's field on the card, or distraction-free's, or the one in the pop-out. */
export type NoteHolder = 'card' | 'popout'

type Operation = (state: TimerState, context: TimerContext) => Step

/** What a step leaves for Undo. */
type Offer = { readonly type: 'stop' } | { readonly type: 'delete'; readonly presetId: string }

const OPERATIONS: { readonly [A in TimerAction]: Operation } = {
  start: startTimer,
  pause: pauseTimer,
  resume: resumeTimer,
  stop: stopFocus,
  skip: skipBreak,
}

function sameView(a: TimerView, b: TimerView): boolean {
  return (Object.keys(a) as (keyof TimerView)[]).every((key) => a[key] === b[key])
}

/**
 * Starts with no timer loaded; until one is, it holds a fresh timer on
 * Pomodoro, which nothing runs or saves. `contextAt` returns the device
 * inputs at the moment it is called: the current time, the time zone and an
 * ID maker (deviceContext(Date.now()) in the app).
 */
export function createTimerStore(contextAt: () => TimerContext): TimerStore {
  const initial = createTimerState([pomodoroPreset(contextAt().now)])
  let snapshot: TimerSnapshot = {
    state: initial,
    kept: initial,
    view: viewTimer(initial, contextAt()),
    announcement: '',
    announcementCount: 0,
    records: [],
    loaded: false,
    endCount: 0,
    lastEnd: null,
    undoableStops: 0,
    presetNews: null,
    inNote: false,
    notesInStep: 0,
    tagInStep: 0,
  }
  const listeners = new Set<() => void>()
  /** The tags in use as of the last setTagsInUse, or null while they can't be read (or haven't been yet). */
  let tags: readonly Tag[] | null = null
  /** The session Undo would bring back, or null. Gone once a run has started, or the timer was loaded or taken away. */
  let stopped: StoppedFocus | null = null
  /** The preset Undo would bring back, or null. Only one of the two is ever kept: a new message replaces the last one. */
  let deleted: DeletedPreset | null = null
  /** The tag that a delete took off the card, or null: none did, it is back, or something was picked since (setTagsInUse). */
  let lostTag: string | null = null
  /** Finishes the field the cursor is in, or null while it is in none (holdField). */
  let finishField: (() => void) | null = null
  const noteHolders = new Set<NoteHolder>()

  /** Finishes the field the cursor is in, before something that ends the edit. */
  function finishEdit(): void {
    const finish = finishField
    finishField = null
    finish?.()
  }

  function publish(change: Omit<TimerSnapshot, 'kept'>): void {
    const next: TimerSnapshot = { ...change, kept: change.state === snapshot.state ? snapshot.kept : keptState(change.state) }
    const unchanged =
      next.state === snapshot.state &&
      next.announcement === snapshot.announcement &&
      next.announcementCount === snapshot.announcementCount &&
      next.records === snapshot.records &&
      next.loaded === snapshot.loaded &&
      next.endCount === snapshot.endCount &&
      next.presetNews === snapshot.presetNews &&
      next.inNote === snapshot.inNote &&
      sameView(next.view, snapshot.view)
    if (unchanged) {
      return // Keep the same snapshot, so nothing re-renders.
    }
    snapshot = next
    for (const listener of listeners) {
      listener()
    }
  }

  /**
   * The end fields for a step that ended a run at `noticedAt` (or none):
   * counted, with what comes next, so the alerter can tell a live end from
   * one found at load and how late it was noticed (D-111).
   */
  function endFields(
    step: Pick<Step, 'state' | 'ended'>,
    view: TimerView,
    noticedAt: number,
    replayed: boolean,
  ): Pick<TimerSnapshot, 'endCount' | 'lastEnd'> {
    const { ended } = step
    if (ended === null) {
      return { endCount: snapshot.endCount, lastEnd: snapshot.lastEnd }
    }
    const next = { mode: view.mode, focusSession: view.focusSession, plannedMinutes: view.plannedMinutes }
    return { endCount: snapshot.endCount + 1, lastEnd: { ended, endedAt: whenEnded(ended), noticedAt, replayed, next } }
  }

  const news = (kind: PresetNews['kind'], name: string): PresetNews => ({ count: (snapshot.presetNews?.count ?? 0) + 1, kind, name })

  /**
   * Runs one operation on the loaded timer; returns why it was refused, or
   * null once applied. With an `offer`, the session it throws away or the
   * preset it deletes is kept for Undo.
   */
  function apply(operation: Operation, offer: Offer | null = null): string | null {
    if (!snapshot.loaded) {
      return TIMER_ERRORS.notLoaded // No timer runs here yet, or any more (D-81, D-88).
    }
    const context: TimerContext = { ...contextAt(), inNote: snapshot.inNote }
    const step = operation(snapshot.state, context)
    const { ended } = step
    // Once per step that says something; a tick with nothing to say keeps the last words, not read again.
    const said = announcement(snapshot.state, step)
    const view = viewTimer(step.state, context)
    const discarded = offer?.type === 'stop' ? stoppedFocus(snapshot.state, step, context.now) : null
    const gone = offer?.type === 'delete' && step.error === null ? deletedPreset(snapshot.state, offer.presetId) : null
    if (discarded !== null || gone !== null || view.status !== 'idle') {
      stopped = discarded // A newer one takes its place, and a run that has started ends the chance (D-149).
    }
    if (discarded !== null || gone !== null) {
      deleted = gone
    } else if (deleted !== null && view.mode === 'focus' && view.status !== 'idle') {
      deleted = { ...deleted, backInUse: false } // A session has started since (D-177).
    }
    publish({
      state: step.state,
      view,
      announcement: said ?? snapshot.announcement,
      announcementCount: said === null ? snapshot.announcementCount : snapshot.announcementCount + 1,
      records: ended?.type === 'focus_saved' ? [...snapshot.records, ended.record] : snapshot.records,
      loaded: true,
      ...endFields(step, view, context.now, false),
      undoableStops: discarded === null ? snapshot.undoableStops : snapshot.undoableStops + 1,
      presetNews: gone === null ? snapshot.presetNews : news('preset_deleted', gone.preset.name),
      inNote: snapshot.inNote,
      notesInStep: snapshot.notesInStep,
      tagInStep: snapshot.tagInStep,
    })
    return step.error
  }

  /** Reads out the tag that is on the card now, or that there is none, like a pick (D-107). */
  function sayTag(name: string | null): void {
    publish({ ...snapshot, announcement: chosenAnnouncement(name), announcementCount: snapshot.announcementCount + 1 })
  }

  /** The same for a tag that came back with a name (D-147), if one did. It counts as a pick. */
  function sayChosen(tag: Tag | null): void {
    if (tag !== null) {
      lostTag = null
      sayTag(tag.name)
    }
  }

  /** Adds a preset, which leaves nothing to undo (spec 3.8). Plus adds none while there is one nobody touched. */
  function add(operation: Operation): string | null {
    finishEdit()
    const { presets, presetId } = snapshot.state
    const refusal = apply(operation)
    const { state } = snapshot
    if (state.presets.length > presets.length) {
      stopped = null
      deleted = null
    } else if (deleted !== null && state.presetId !== presetId) {
      deleted = { ...deleted, backInUse: false } // Plus went back to that one, which is a pick.
    }
    return refusal
  }

  return {
    getSnapshot: () => snapshot,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    tick: () => {
      if (snapshot.loaded) {
        apply(advanceTimer)
      } else {
        // Nothing to advance, but the view's local date moves on, so Today's total follows midnight here too.
        publish({ ...snapshot, view: viewTimer(snapshot.state, contextAt()) })
      }
    },
    act: (action) => {
      if (action === 'start') {
        finishEdit()
      }
      apply(OPERATIONS[action])
    },
    stopWithUndo: () => {
      apply(stopFocus, { type: 'stop' })
    },
    undoStop: () => {
      const context = contextAt()
      const state = stopped === null ? null : undoStop(snapshot.state, stopped, context)
      stopped = null
      if (state === null) {
        return false
      }
      publish({ ...snapshot, state, view: viewTimer(state, context) })
      return true
    },
    editLength: (minutes, justOnce) => {
      apply((state, context) => setPlannedMinutes(state, minutes, context, justOnce))
    },
    switchPreset: (presetId) => {
      finishEdit()
      const refusal = apply((state, context) => switchPreset(state, presetId, context))
      if (refusal === null && deleted !== null) {
        deleted = { ...deleted, backInUse: false } // Another was picked since (D-177).
      }
      return refusal
    },
    newPreset: () => add(newPreset),
    addPreset: (draft) => add((state, context) => addPreset(state, draft, context)),
    editPreset: (presetId, draft) => apply((state, context) => editPreset(state, presetId, draft, context)),
    deletePreset: (presetId) => {
      finishEdit()
      return apply((state, context) => deletePreset(state, presetId, context), { type: 'delete', presetId })
    },
    movePreset: (presetId, toIndex) => apply((state, context) => movePreset(state, presetId, toIndex, context)),
    dropUntouched: () => {
      finishEdit()
      apply(dropUntouched)
    },
    undoDelete: () => {
      finishEdit()
      const context = contextAt()
      const state = deleted === null || !snapshot.loaded ? null : undoDelete(snapshot.state, deleted, context)
      deleted = null
      if (state === null) {
        return false
      }
      publish({ ...snapshot, state, view: viewTimer(state, context) })
      return true
    },
    sayNameTaken: (name) => {
      if (snapshot.loaded) {
        publish({ ...snapshot, presetNews: news('name_taken', name) })
      }
    },
    holdField: (finish) => {
      finishField = finish
    },
    setTag: (tagId) => {
      const refusal = apply((state, context) => setTag(state, tagId, tags ?? [], context))
      if (refusal === null) {
        lostTag = null
      }
      return refusal
    },
    setTaskName: (typed) => {
      apply((state, context) => setTaskName(state, typed, context))
    },
    bringBackTag: (tagId) => {
      const before = snapshot.state.tagId
      apply((state, context) => bringBackTag(state, tagId, tags ?? [], context))
      if (snapshot.state.tagId === before) {
        return false
      }
      lostTag = null
      return true
    },
    finishName: (earlier, lookUpTag = true) => {
      let tag: Tag | null = null
      apply((state, context) => {
        const caughtUp = advanceTimer(state, context)
        // A tag deleted since the list was read never comes back.
        const inUse = earlier.tags?.filter(({ id }) => tagInUse(tags ?? [], id) !== undefined) ?? null
        const finished = finishedTask(caughtUp.state, { ...earlier, tags: inUse }, context.now, lookUpTag, snapshot.inNote)
        tag = finished.tag
        return finished.state === caughtUp.state ? caughtUp : { ...caughtUp, state: finished.state }
      })
      sayChosen(tag)
    },
    workOnAgain: (task, sessions) => {
      const before = snapshot.state.tagId
      const refusal = apply((state, context) => workOnAgain(state, task, sessions, tags, context))
      if (refusal !== null) {
        return null
      }
      lostTag = null
      const { tagId } = snapshot.state
      const tag = tagInUse(tags ?? [], tagId)
      const tagSaid = tagId !== before && (tagId === null || tag !== undefined)
      if (tagSaid) {
        sayTag(tag?.name ?? null)
      }
      return { tagSaid }
    },
    startWithTag: (tagId) => {
      const tag = tagInUse(tags ?? [], tagId)
      const { mode, status } = snapshot.view
      // Asked before the step, which would read out why it was refused: the button isn't there then, so nothing was pressed.
      if (!snapshot.loaded || tag === undefined || (mode === 'focus' && status !== 'idle')) {
        return false
      }
      apply((state, context) => startWithTag(state, tagId, tags ?? [], context))
      lostTag = null
      sayTag(tag.name)
      return true
    },
    setNote: (typed) => {
      apply((state, context) => setNote(state, typed, context))
    },
    holdNote: (isIn, by = 'card') => {
      if (isIn) {
        noteHolders.add(by)
      } else {
        noteHolders.delete(by)
      }
      const inNote = noteHolders.size > 0
      if (inNote === snapshot.inNote) {
        return
      }
      const state = inNote || !snapshot.loaded ? snapshot.state : leaveNote(snapshot.state)
      publish({ ...snapshot, state, inNote })
    },
    changeNotes: (change) => {
      if (snapshot.loaded) {
        publish({ ...snapshot, state: change(snapshot.state), notesInStep: snapshot.notesInStep + 1 })
      }
    },
    setTagsInUse: (next) => {
      tags = next
      if (!snapshot.loaded) {
        return // Nothing runs here: the tags are used when the timer is loaded.
      }
      const before = snapshot.state
      const dropped = dropMissingTag(before, next)
      if (dropped !== before) {
        lostTag = before.tagId
      }
      const state = lostTag === null ? dropped : returnLostTag(dropped, lostTag, next)
      if (state.tagId !== null) {
        lostTag = null
      }
      if (state !== before) {
        publish({ ...snapshot, state, view: viewTimer(state, contextAt()), tagInStep: snapshot.tagInStep + 1 })
      }
    },
    announce: (text) => {
      if (snapshot.loaded) {
        // Counted even when the words are the last ones again, so they are read out again (D-107).
        publish({ ...snapshot, announcement: text, announcementCount: snapshot.announcementCount + 1 })
      }
    },
    load: (saved, presets, stored = NOTHING_STORED) => {
      const context = contextAt()
      const { notes } = stored
      const restored: RestoredTimer =
        saved === null
          ? { state: { ...createTimerState(presets), notes, notesUnread: stored.notesUnread ? true : undefined }, ended: null, changed: false }
          : restoreTimer(saved, presets, tags, context, stored)
      const { state, ended, tag } = restored
      // A run that ended while the app was closed is announced with what comes next; else a tag that came back with a name.
      const said = ended === null ? (tag === undefined ? '' : chosenAnnouncement(tag.name)) : (announcement(state, { state, ended, error: null }) ?? '')
      const view = viewTimer(state, context)
      stopped = null
      deleted = null
      lostTag = null
      publish({
        state,
        view,
        announcement: said,
        announcementCount: said === '' ? snapshot.announcementCount : snapshot.announcementCount + 1,
        records: ended?.type === 'focus_saved' ? [...snapshot.records, ended.record] : snapshot.records,
        loaded: true,
        // Found while replaying, so it never alerts (D-66, D-111), however recent.
        ...endFields({ state, ended }, view, context.now, true),
        undoableStops: snapshot.undoableStops,
        presetNews: snapshot.presetNews,
        inNote: snapshot.inNote,
        notesInStep: snapshot.notesInStep,
        tagInStep: snapshot.tagInStep,
      })
      return restored.changed
    },
    putStoredPresets: (presets, presetId) => {
      if (snapshot.loaded) {
        const state = withStoredPresets(snapshot.state, presets, presetId)
        publish({ ...snapshot, state, view: viewTimer(state, contextAt()) })
      }
    },
    unload: () => {
      finishEdit()
      // The note goes with the card, so you have left it.
      noteHolders.clear()
      const kept = leaveNote(snapshot.kept)
      stopped = null
      deleted = null
      lostTag = null
      const fresh = createTimerState(kept.presets, kept.presetId)
      publish({ ...snapshot, state: fresh, view: viewTimer(fresh, contextAt()), announcement: '', loaded: false, inNote: false })
      return kept
    },
  }
}
