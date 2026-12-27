/**
 * Keeps the timer and its counted sessions in this browser (D-82 to D-88).
 * Plain TypeScript with a subscribe/getSnapshot pair, like the timer store:
 * React reads it with useSyncExternalStore, and tests drive it with a timer
 * store on their own clock, an in-memory database, and fake tabs.
 *
 * It follows the timer store and decides when it runs here; the timer itself
 * never waits for storage:
 * - Start-up (D-88): the database opens, and the tab asks for the one-tab
 *   lock (D-81). Once this tab runs the timer, the saved timer is read,
 *   checked (D-87) and replayed at the current time (D-86), and only then
 *   loaded into the timer store, so nothing can start a fresh timer that the
 *   saved one would then overwrite. If the upgrade is blocked by an older
 *   tab, the page says so and the open carries on by itself. If the database
 *   can't be opened at all, a fresh timer is loaded, and nothing is saved
 *   until Try again opens it.
 * - The presets are read with the saved timer, each time this tab takes the
 *   timer, and checked before use (D-91): one that fails is left out; if
 *   none in use is left, Pomodoro is used and saved again. The console names
 *   the failed check, never the record.
 * - A saved timer that fails a check is deleted; a fresh timer is loaded, and
 *   the page says "Couldn't restore your last timer." until the next Start.
 *   The console names the failed check, never the record (D-87).
 * - A saved timer that can't be read, though the database opened, isn't
 *   written over before the first Start (D-176): a letter in the task name, a
 *   tag or a preset change saves nothing until then. That Start reads it once
 *   more. If that works, its session ends at that moment (endSavedTimer) and
 *   is saved with the new timer, in one transaction, if it counts; if it still
 *   can't be read or fails a check, the new timer replaces it.
 * - At each timer step (a change of the timer's state: start, pause, resume,
 *   stop, skip, discard, a saved edit, a preset change, a run ending), the
 *   timer record, any counted session not saved yet and any preset changed
 *   since the last save are saved in one transaction (D-86, D-93). Ticks
 *   save nothing. If the save fails, the timer keeps going, the page says so
 *   until a save has worked, and everything is tried again at the next step,
 *   or with Try again. If the page closes first, it is lost (D-85, D-176).
 * - Try again (D-176) opens the database again if there is none, saves
 *   everything that waited in one transaction, as it is at that moment, and
 *   reads the sessions, tags and settings; in a tab without the timer it only
 *   opens and reads. The card stays as it is, a one-off length and Undo
 *   included. The one exception is a tab that never read the saved timer: with
 *   no session started there, the saved timer comes onto the card; with one,
 *   that one carries on and the saved one is ended when it started. After the
 *   browser closed or cleared the database, the timer, every preset and the
 *   chosen tag are written again, since a new database has none of them. An
 *   older tab holding up the opening makes the try fail; if the database opens
 *   later after all, everything carries on by itself.
 * - Use here in another tab (D-81): the timer is taken out of the store (the
 *   Timer page shows the notice, which closes any popover or prompt without
 *   applying it), saved, and the lock is let go. If it can't be saved and
 *   something here is unsaved, the timer, the sessions still waiting, the
 *   presets and notes changed since the last save and what was written in a
 *   break go to the other tab in the hand-over message instead (D-89, D-93,
 *   D-178). Unsaved means a finished session, a changed preset or note, or a
 *   timer that a reload wouldn't bring back as it is here, so
 *   not a one-off length (sameOnReload); and always the timer, once the
 *   browser has closed or cleared the database. With nothing unsaved, nothing
 *   is sent, and the other tab reads the saved timer (D-172).
 * - A tab that never read the saved timer (its database couldn't be opened, or
 *   the read failed) can't know what is saved, so it never puts its own timer
 *   over it at Use here (D-172). With no session started here, it sends no
 *   timer, only the presets added here. With one, it sends its timer, every
 *   session finished here (kept in memory for this, and for Try again) and
 *   the moment the first one was started. The Pomodoro it made up
 *   because it couldn't read the presets is never sent.
 * - A tab that was handed something it can't save keeps all of it and passes
 *   it on at the next Use here; one asked before it has loaded a hand-over
 *   passes that on as it came (D-172).
 * - Taking the timer from a tab that couldn't save it, the timer it sent gets
 *   the same checks and replay as a saved one (a version 1 timer from a 7b
 *   tab included, D-93), each session it sent the session checks and each
 *   preset the preset checks (spec 9); what passes is saved at once, in one
 *   transaction. The console names a failed check, never the data (D-89).
 *   With a moment, the saved timer is read too and ended at that moment
 *   (endSavedTimer): a focus session that counts is saved with the rest,
 *   without an alert. If the moment or the timer sent with it fails its
 *   check, the saved timer is used instead (D-172).
 * - If the connection closes while the app is open (a newer version in
 *   another tab, or the browser), this tab stops saving, and the page says so.
 *   The timer carries on; nothing reloads by itself.
 * - A tab whose connection closed for a newer version, or whose database
 *   turns out to be newer than it can open, is out of date (D-95): the
 *   status is the same as stepping aside, and the tab never takes the timer.
 *   One running the timer keeps it until Use here, and the snapshot says
 *   whether anything here is unsaved (what Use here would send) and which
 *   sessions finished here wait for it (D-170, D-176): worked out again at
 *   every step, when a save finishes and when the tab steps aside, with a save
 *   under way counted as saved. Any other tab, including one whose timer
 *   hasn't been loaded yet, stops waiting for it, and the Timer page asks for
 *   a reload.
 * - Every saved session is read in one go (D-135), in every tab, since the
 *   Stats page works in every tab (D-81): when the database opens, after this
 *   tab saves a session, when another tab says it saved one (the data-free
 *   session_saved message, D-82), and when this tab takes the timer over (a
 *   frozen page may have missed messages). The records are checked
 *   (usableSessions, D-127): one that fails stays stored and is left out of
 *   every number, and the console says how many and which checks, once per
 *   page load and again only when that changes, never a record. A read that
 *   fails hides the list and every number, a later one like the first (D-171),
 *   and the console says "Couldn't read the saved sessions." once, until a
 *   read works, which brings them back. The checked list is
 *   kept in the snapshot, and Today's total, Sessions today, This week and
 *   the current streak are worked out from it (timerNumbers), with
 *   overlapping time counted once (D-82, D-121, D-137). When the
 *   timer's view moves to a new local date (the timer store ticks at least
 *   once a minute in every tab, whether it runs the timer or not), they are
 *   worked out again from the list in memory, with no new read. While the
 *   sessions can't be read, the list and all four numbers are null, and they
 *   are hidden (D-82, D-137).
 * - Right after a session is saved, it may ask the browser for persistent
 *   storage (D-83).
 * - Tags (D-102, D-103) are read in every tab, since the Tags page works in
 *   every tab (D-81): when the database opens, and again whenever another
 *   tab says they changed. They are checked before use: one that fails is
 *   left out and stays stored, and the console names the check, never the
 *   record. The tags in use are kept in the snapshot (null while they can't
 *   be read) and given to the timer store, which, in the tab running the
 *   timer, drops a chosen tag that is no longer in use: a timer step, so it
 *   is saved. While they can't be read, the chosen tag is kept as it is, and
 *   the snapshot keeps the last list read, for its name only (D-106).
 * - A Tags page in a tab that doesn't run the timer reads the saved timer
 *   record when its delete confirmation opens, checked as on load, to learn
 *   the tag of the session in progress (D-102).
 * - Adding, renaming and deleting a tag each run in one transaction that
 *   reads the stored tags again and runs the rules there, so two tabs can't
 *   both get past them (D-103). Once saved, the other tabs are told, with no
 *   tag data in the message. A delete that drops the chosen tag in the tab
 *   running the timer saves the timer step in the same transaction.
 * - A finished session's task name, tag, note and deleted flag can change
 *   (D-148), from any tab, in one transaction that reads the stored record
 *   again, checks it and writes only what changed. Once saved, the other tabs
 *   get the same data-free session_saved message as for a new session, and
 *   every tab, this one included, reads the sessions again. A deleted session
 *   stays stored and is left out of the list and of every number.
 * - What such a change does to its task's living note (timer/taskNote.ts) is
 *   decided and saved in the same transaction (D-179), from the sessions, the
 *   notes and the saved timer stored then. The name on the card counts: from
 *   the timer in the tab that runs it, else from the saved timer. The tab with
 *   the timer holds every living note in memory, so it takes each one that
 *   changed: at once if it made the change, else once a tab says that the
 *   sessions changed, when it reads the notes again too.
 * - A note written in a finished row saves at each letter, but nobody reads all
 *   sessions again for that: the list here follows in memory, and the other
 *   tabs are told once you leave the note, as for a note written in a break.
 * - A session that finished here and can't be saved is changed in memory
 *   (D-179) and saved, or handed over, like that. Its note goes with the one on
 *   the card at once; what a new name or a delete does to the living note waits
 *   for the save, which can read the other sessions: in this tab, or in the one
 *   that takes the timer, which hears what the session was called before.
 * - Living notes (D-147, D-178) are read with the saved timer, each one checked
 *   like the other records, and kept in the timer's state like the presets. A
 *   note changed on the card is a timer step, saved in the same transaction as
 *   the timer and a session that ended. That transaction reads the stored note
 *   and the session again and decides what is written (timer/noteSaving.ts): a
 *   stored note that isn't the version this tab started from is never replaced,
 *   and a session takes what was written in its break only if nothing about it
 *   changed elsewhere. The timer's state then gets each note as it is stored.
 * - A tab that couldn't read the notes tries again after each save and each
 *   read of the sessions, and with Try again. Until it can, and while the
 *   sessions can't be read, a finished task name waits; it is looked up as soon
 *   as both are here (lookUpWaiting), in the sessions read, the ones that wait
 *   to be saved and the ones saved but not read back yet (earlierTasks).
 * - What was written in a break doesn't make every tab read all sessions again
 *   at each letter: the others are told once you leave the note, or when the
 *   timer goes to another tab.
 * - Settings (D-114) follow the tags: read in every tab when the database
 *   opens (before the timer loads, so the shortcuts setting is known), and
 *   again whenever a tab says they changed. Each record is checked; one that
 *   fails is ignored and its setting keeps its default, the record stays
 *   stored, and the console names the check, never the record. A missing
 *   record means the default and is never written. While they can't be
 *   read, the snapshot keeps the last values read. A change is saved in one
 *   transaction, then every other tab is told, with no data, and this tab
 *   reads them again too.
 * - When the notification permission was asked for (D-113) is kept in the
 *   meta store. It is read each time this tab takes the timer, before the
 *   timer loads, so whether Start should ask is known at once, in memory,
 *   when Start is pressed. Asking marks it in memory at once, then saves it.
 *
 * Storage work runs one task at a time, in order, so a save, a load, a read
 * of the sessions and a persistent storage request never overlap.
 */

import { APP_NAME } from '../appName.ts'
import { addDays } from '../stats/dates.ts'
import { leftOutWarning, usableSessions } from '../stats/sessions.ts'
import type { CurrentStreak } from '../stats/streaks.ts'
import { type TimerNumbers, timerNumbers } from '../stats/timerNumbers.ts'
import { tagSecondsOn } from '../stats/today.ts'
import {
  createTabCoordinator,
  type HandedOver,
  type TabDevice,
  type TabRole,
  timerIsElsewhere,
} from '../tabs/tabCoordinator.ts'
import type { RunEnd } from '../timer/alerts.ts'
import { POMODORO_ID } from '../timer/defaults.ts'
import { canLookUp, livingNoteOf, nameUnfinished, noteOfCard, notesWithWaiting, withNote, withNotesAround, withoutFollowing, withRowNote } from '../timer/cardNote.ts'
import { nameKey, sameName } from '../timer/names.ts'
import { checkNoteRecord, checkStoredNotes, type LivingNote, livingNote, type NoteCheck } from '../timer/notes.ts'
import {
  type BreakWrite,
  type ChangedWaiting,
  checkHandedNote,
  checkHandedChange,
  checkHandedWrite,
  decideNotes,
  handedNote,
  hasNotesToSave,
  neededForNotes,
  neededForTimer,
  type NotesDecided,
  notesNextTo,
  notesOfEndedTimer,
  type NotesToSave,
  noteLeftToEmpty,
  noteToEmpty,
  type NoteToSave,
  type WaitingChange,
  withNotesRead,
  withStoredNotes,
} from '../timer/noteSaving.ts'
import { rebasedNote } from '../timer/noteText.ts'
import type { PopOutTab } from '../timer/popOut.ts'
import { checkPresetRecord, checkStoredPresets, type Preset, presetInUse } from '../timer/presets.ts'
import {
  type CheckedSavedTimer,
  checkSavedTime,
  checkSavedTimer,
  endSavedTimer,
  sameOnReload,
  savedSessionTag,
  type SavedState,
  type SavedTimer,
  type StoredForNotes,
  toSavedTimer,
} from '../timer/savedTimer.ts'
import type { SessionRecord } from '../timer/session.ts'
import { changedSession, type ChangedSession, type SessionChange } from '../timer/sessionChange.ts'
import { checkStoredSettings, type SettingName, type Settings, sameSettings, settingRecord } from '../timer/settings.ts'
import {
  addTag as addTagRule,
  checkStoredTags,
  deleteTag as deleteTagRule,
  renameTag as renameTagRule,
  type Tag,
  type TagChange,
  tagsInUse,
  undeleteTag as undeleteTagRule,
} from '../timer/tags.ts'
import type { EarlierTasks } from '../timer/taskName.ts'
import { cardNames, type CardNames, cardNamesIn, countingNamed, notesWithChange, type NotesWithChange } from '../timer/taskNote.ts'
import { createTimerState, dropMissingTag, type TimerState } from '../timer/timer.ts'
import type { TimerStore } from '../timer/timerStore.ts'
import { checkSessionRecord, type SessionCheck } from '../timer/validation.ts'
import type { AroundSessionChange, ClosedReason, LogbookStorage, NotesInStep, NotesWithSession, StepToSave } from './db.ts'

export type StorageStatus =
  /** Until the database answers. */
  | 'opening'
  /** The upgrade is waiting for an older Logbook tab to close its connection (D-88). It carries on by itself. */
  | 'upgrade_blocked'
  | 'ready'
  /** The database couldn't be opened, so nothing is saved. */
  | 'unavailable'
  /** This tab closed its connection so a newer version in another tab could upgrade the database. */
  | 'stepped_aside'
  /** The browser closed the connection, or the database was deleted. */
  | 'closed_by_browser'

/** Why a counted session isn't saved. */
export type Unsaved =
  /** A save failed, or there is no database; it is tried again at the next timer step, or with Try again. */
  | 'retrying'
  /** This tab has stopped saving (stepped aside, or closed by the browser), so it never will be. */
  | 'stopped'

/** A focus session that ended by itself after an hour on pause (D-13, D-176). */
export interface PauseEnd {
  readonly focusedSeconds: number
  /** It had 15 minutes, and it is saved; false when it was thrown away. */
  readonly saved: boolean
}

/** What Try again is doing (D-176): saving what waited, or only loading. */
export type Trying = 'saving' | 'loading'

export interface SessionLogSnapshot {
  readonly status: StorageStatus
  /**
   * Every saved session that passes the session checks and isn't deleted
   * (usableSessions, D-127, D-148), as last read, in every tab (D-135): what every number is built
   * from (the timer's numbers here, and the Stats page). Null while the
   * saved sessions can't be read: the database is opening, can't be opened,
   * the last read failed (D-171), or this tab has stopped saving or is out of
   * date. Null hides every number built from it.
   */
  readonly sessions: readonly SessionRecord[] | null
  /**
   * True until the first read of the sessions has settled, whether it worked
   * or failed, or the database is known not to open (unavailable, stepped
   * aside, out of date, a newer database). True once more while they are read
   * after Try again has opened the database (D-176). While the database opens
   * and that read is under way, the Stats page shows only its title, so
   * "can't be loaded" never flashes at a normal load (D-134).
   */
  readonly sessionsPending: boolean
  /**
   * Today's total in seconds (D-82, D-135): the day total for today's local
   * date from `sessions`, overlap counted once; null whenever `sessions` is.
   * Null hides Today, rather than showing a total that could be wrong.
   */
  readonly todaySeconds: number | null
  /**
   * How many of `sessions` have today's local date (D-121): the pop-out's
   * Sessions today. Refreshed with todaySeconds, and null whenever it is.
   */
  readonly todaySessions: number | null
  /**
   * This week's seconds, Sunday to Saturday, all tags (D-133, D-137): the
   * pop-out's This week. Refreshed with todaySeconds, and null whenever it is.
   */
  readonly weekSeconds: number | null
  /**
   * The current streak, all tags (D-131, D-137): the pop-out's Streak. Refreshed with todaySeconds, and null whenever it is,
   * so "0 days" never shows while the sessions can't be read.
   */
  readonly streak: CurrentStreak | null
  /**
   * Today's seconds for each tag that has any, by tag ID (handoff 4.1): the
   * times in the sidebar. Refreshed with todaySeconds, and null whenever it is.
   */
  readonly tagSecondsToday: ReadonlyMap<string, number> | null
  /** Why a counted session isn't saved, or null when there is none. It stays while the next try is under way, and goes once a save has worked (D-176). */
  readonly unsaved: Unsaved | null
  /** The last save failed, of a session or of only a start or a pause, and none has worked since (D-176). */
  readonly saveFailed: boolean
  /**
   * The session here ended by itself after an hour on pause, live or found
   * while loading the timer; null until its record is saved, and again from
   * the next Start, or once the timer has moved to another tab (D-176).
   */
  readonly pauseEnd: PauseEnd | null
  /**
   * In a tab that runs the timer and is out of date: something here isn't
   * saved, so Use here in another tab has something to take (D-170, D-176).
   * False in every other tab.
   */
  readonly unsavedHere: boolean
  /**
   * In a tab that runs the timer and is out of date: the sessions finished
   * here and not saved, oldest first, the same list until it changes
   * (D-170), as they were changed since, without the deleted ones (D-179).
   * Null in every other tab.
   */
  readonly finishedHere: readonly SessionRecord[] | null
  /** What Try again is doing, for at least TRY_SHOWN_MS after it was pressed; null when it isn't (D-176). */
  readonly trying: Trying | null
  /** The saved timer couldn't be restored, so a fresh one was loaded; true until the next Start (spec 3.2, D-87). */
  readonly restoreFailed: boolean
  /**
   * The presets couldn't be read when this tab took the timer, nor since: it
   * runs on a stand-in Pomodoro, or on the ones it was handed, and none can be
   * changed (D-177).
   */
  readonly presetsUnread: boolean
  /** Whether this tab runs the timer (D-81). */
  readonly tab: TabRole
  /**
   * The tags in use, A–Z (D-102), as last read from the database, in every
   * tab; or null while they can't be read: the database is opening, can't be
   * opened, or this tab has stopped saving or is out of date (D-103).
   */
  readonly tags: readonly Tag[] | null
  /**
   * The last list of tags in use read successfully, for display only
   * (D-106): while `tags` is null, the pill and the Up next line keep the
   * chosen tag's name from it. Null until a read has worked. It never feeds
   * the timer: choosing a tag and the drop rule use `tags` alone (D-103).
   */
  readonly lastReadTags: readonly Tag[] | null
  /**
   * True until the first read of the tags has settled, whether it worked or
   * not, or the database is known not to open. While the database opens and
   * that read is under way, the Tags page shows nothing yet, rather than say
   * the tags can't be read, as the Timer page waits for the saved timer (D-88).
   */
  readonly tagsPending: boolean
  /**
   * The tag changes made in this tab and saved, since the app opened: how
   * many in all, and how many of them added a tag. Another tab's don't count.
   * Your next change ends Undo, and adding a tag clears the message at the
   * bottom (spec 3.8).
   */
  readonly tagChanges: { readonly made: number; readonly added: number }
  /**
   * Every setting's value as last read from the database (D-114), missing or
   * failed records as their defaults; or null while they can't be read: the
   * database is opening, can't be opened, or this tab has stopped saving or
   * is out of date.
   */
  readonly settings: Settings | null
  /**
   * The last settings read successfully, or null until a read has worked.
   * While settings is null, the app keeps to these, else the defaults
   * (settingsInEffect), and the Settings page shows them read-only (D-114).
   */
  readonly lastReadSettings: Settings | null
  /** True until the first read of the settings has settled, as tagsPending. The Settings page shows only its title until then. */
  readonly settingsPending: boolean
  /**
   * Whether Logbook has asked for the notification permission on this device
   * (D-113), as read from the meta store when this tab took the timer, or
   * marked since. Null while that isn't known: the timer hasn't loaded here,
   * there is no database, or the read failed. Start asks only when it is
   * false (shouldAskAtStart).
   */
  readonly notificationsAsked: boolean | null
}

/** What became of a setting change (D-114): saved, or not saved (no database here, or the save failed). */
export type SettingChangeResult = { readonly type: 'applied' } | { readonly type: 'failed' }

/** What became of a change to a finished session (D-148). */
export type SessionChangeResult =
  /** Saved. `session` is the session as it is now, a deleted one with its flag set. */
  | { readonly type: 'applied'; readonly session: SessionRecord }
  /** The change changes nothing, so nothing was written and no tab was told. */
  | { readonly type: 'unchanged' }
  /**
   * Nothing was written: no session with this ID is stored ('unknown'), or the
   * stored record or a new value fails this check. The check's name only.
   */
  | { readonly type: 'refused'; readonly reason: 'unknown' | SessionCheck }
  /** Nothing was saved: this tab can't reach the database (none, stopped saving, or out of date), or the save failed. */
  | { readonly type: 'failed' }

/** What became of a living note to save (D-147). */
export type NoteSaveResult =
  | { readonly type: 'applied' }
  /** Nothing was written: the name or the text fails this check. */
  | { readonly type: 'refused'; readonly check: NoteCheck }
  /** Nothing was saved: no database here, or the save failed. */
  | { readonly type: 'failed' }

/** What became of a tag change (D-102, D-103). */
export type TagChangeResult =
  /** Saved. `tag` is the tag as it is now: new, renamed, or deleted with its flag set. */
  | { readonly type: 'applied'; readonly tag: Tag }
  /** Refused by the tag rules, checked against the stored tags: `message` says why, in the words the page shows. */
  | { readonly type: 'refused'; readonly message: string }
  /** Nothing was saved: this tab can't reach the database (none, stopped saving, or out of date), or the save failed. */
  | { readonly type: 'failed' }

/** The browser's storage manager (navigator.storage); older or locked-down browsers lack it or its methods. */
export interface PersistentStorageManager {
  readonly persist?: () => Promise<boolean>
  readonly persisted?: () => Promise<boolean>
}

/** What the database tells the session log while it is open, or while it opens. */
export interface OpenEvents {
  /** The connection closed while the app was using it. */
  readonly onClosed: (reason: ClosedReason) => void
  /** The upgrade is waiting for an older tab to close its connection. */
  readonly onBlocked: () => void
}

export interface SessionLogOptions {
  readonly timer: Pick<
    TimerStore,
    'getSnapshot' | 'subscribe' | 'load' | 'unload' | 'setTagsInUse' | 'putStoredPresets' | 'changeNotes' | 'finishName'
  >
  /** Opens the database (openLogbook in the app), reporting its events. */
  readonly open: (events: OpenEvents) => Promise<LogbookStorage>
  /** navigator.storage in the app; undefined where the browser has none. */
  readonly storageManager: PersistentStorageManager | undefined
  /** The current time in milliseconds (Date.now in the app): when a record is saved, and the time saved records are checked against. */
  readonly now: () => number
  /**
   * navigator.locks and the channel to other tabs (D-81). Without them, or
   * without locks, this tab runs the timer without the one-tab rule (D-88).
   */
  readonly tabs?: TabDevice
  /** Makes a UUID for a new tag: crypto.randomUUID by default. */
  readonly newId?: () => string
  /** Runs `run` in `ms` milliseconds: setTimeout by default. How long Try again shows that it tries. */
  readonly after?: (ms: number, run: () => void) => void
}

export interface SessionLog {
  readonly getSnapshot: () => SessionLogSnapshot
  readonly subscribe: (listener: () => void) => () => void
  /**
   * Opens the database, asks for the one-tab lock and starts following the
   * timer. Returns the function that stops it all, lets the lock go and
   * closes the database. Starting again after that opens it again (React's
   * development mode does this once).
   */
  readonly start: () => () => void
  /** Use here: asks the tab running the timer to hand it over (D-81). */
  readonly askForTimer: () => void
  /**
   * Try again (D-176): opens the database again if there is none, saves what
   * waited here and reads the sessions, tags and settings. Does nothing while
   * a try is under way, while the database opens for the first time, or in a
   * tab that is out of date. Settles once the try has been shown long enough.
   */
  readonly tryAgain: () => Promise<void>
  /**
   * The tag changes (D-102, D-103), from any tab. Each runs in one
   * transaction that checks the rules against the tags stored at that
   * moment. Once saved, the other tabs are told, and this tab's tags follow.
   * Deleting the chosen tag in the tab running the timer drops it from the
   * timer, saved in the same transaction. Settles with what became of it.
   */
  readonly addTag: (name: string) => Promise<TagChangeResult>
  readonly renameTag: (tagId: string, name: string) => Promise<TagChangeResult>
  readonly deleteTag: (tagId: string) => Promise<TagChangeResult>
  /**
   * Undo of a delete (D-186), checked against the stored tags in the same way.
   * The timer that lost the tag to the delete, here or in another tab, puts it
   * back on its card (setTagsInUse), and saves that like any step.
   */
  readonly undeleteTag: (tagId: string) => Promise<TagChangeResult>
  /**
   * Changes a finished session's task name, tag, note or deleted flag
   * (D-148), from any tab: any of the four, and nothing else, whatever else
   * `change` holds. Runs after the storage work queued so far, in one
   * transaction that checks the stored record and the new values. Setting
   * `deleted` back to false is Undo. Settles with what became of it.
   */
  readonly changeSession: (sessionId: string, change: SessionChange) => Promise<SessionChangeResult>
  /**
   * The same for what is written in a finished session's note, at each letter
   * (D-179): `text`, written in a note that said `from`. If it says something
   * else by now, what was written is done to that, so no word is lost. The
   * other tabs are told once `leaveSessionNote` is called.
   */
  readonly writeSessionNote: (sessionId: string, from: string, text: string) => Promise<SessionChangeResult>
  /** You left the note of a finished session: the other tabs hear of what was written there, once it is saved. */
  readonly leaveSessionNote: () => void
  /**
   * Every living note that passes its checks (D-147), emptied ones included,
   * which count as none (noteFor, D-173); null while they can't be read. One
   * that fails stays stored, and the console names the check, never the note.
   */
  readonly readNotes: () => Promise<readonly LivingNote[] | null>
  /** Saves the living note of the task `name`, replacing the one it has. An empty text is a deleted note (D-173). */
  readonly saveNote: (name: string, text: string) => Promise<NoteSaveResult>
  /**
   * What a task name is looked up in now (D-147, D-178): the tags in use, and
   * the saved sessions with the ones finished here that aren't in that list
   * yet, because they wait to be saved or weren't read back. Null sessions
   * while the saved ones can't be read: then the name waits.
   */
  readonly earlierTasks: () => EarlierTasks
  /**
   * The tag of the session in progress as the saved timer record tells it,
   * for a Tags page in a tab that doesn't run the timer (D-102): read now,
   * after the storage work queued so far, and checked as on load (D-87).
   * Settles with null when the record can't be read, fails a check, or holds
   * no focus session running or paused with a tag.
   */
  readonly readSessionTag: () => Promise<string | null>
  /**
   * Saves one setting (D-114) in one transaction, after the storage work
   * queued so far. Once saved, the other tabs are told and every tab, this
   * one included, reads the settings again. Settles with what became of it.
   */
  readonly changeSetting: (name: SettingName, value: boolean) => Promise<SettingChangeResult>
  /**
   * Logbook has just asked for the notification permission (D-113): marked
   * at once in the snapshot, so the next Start knows without waiting, then
   * saved in the meta store after the storage work queued so far. A save
   * that fails is logged, and the mark stays in memory for this page.
   */
  readonly markNotificationsAsked: () => void
  /** Settles once the storage work queued so far, and any work it queued, is done. For tests. */
  readonly settled: () => Promise<void>
}

/** If the browser didn't grant persistent storage, ask again at most this often (D-83). */
export const PERSIST_RETRY_MS = 30 * 24 * 60 * 60 * 1000

/** How long "Saving" and "Loading your sessions" stay after Try again, at least, so you see that it tried (D-176). */
export const TRY_SHOWN_MS = 500

/**
 * The words of the one quiet line about trouble (spec 6.10; handoff 4.13 and
 * 4.15; D-162, D-170, D-176), and of its buttons. Which one shows, and where,
 * is in src/shell/troubleLine.ts.
 */
export const STORAGE_WORDS = {
  /** The tab with the timer is out of date, with nothing unsaved here. */
  carriesOn: `${APP_NAME} was updated. Reload this tab and your timer carries on.`,
  /** The same, with something unsaved here. */
  cantSaveHere: "This tab can't save your time. Press Use here in a new one.",
  reloadToSee: 'Reload this tab to see your sessions.',
  closeOthers: `Close other ${APP_NAME} tabs to see your sessions.`,
  /** A finished session waits to be saved. */
  saveFailed: "Your last session isn't saved yet. Keep this tab open.",
  notSaving: "Your sessions aren't being saved right now.",
  cantLoad: "Your sessions can't be loaded right now.",
  restoreFailed: "Couldn't restore your last timer.",
  loading: 'Loading your sessions',
  saving: 'Saving',
  tryAgain: 'Try again',
  openNewTab: 'Open a new tab',
} as const

/**
 * What isn't being saved here (spec 6.10; D-176): a finished session that
 * waits ('session'), or only the timer ('timer'), because there is no
 * database, the browser closed it, or the last save failed. Null when saving
 * works. Only the tab with the timer says so.
 */
export function savingTrouble({ status, unsaved, saveFailed }: Pick<SessionLogSnapshot, 'status' | 'unsaved' | 'saveFailed'>): 'session' | 'timer' | null {
  if (unsaved !== null) {
    return 'session'
  }
  return saveFailed || status === 'unavailable' || status === 'closed_by_browser' ? 'timer' : null
}

/**
 * What the Timer page shows (D-81, D-88, D-95):
 * - `upgrading`: the database upgrade waits for an older tab: "Close other Wellspent tabs to finish updating", in the card's place.
 * - `out_of_date`: a newer version runs in another tab, so this tab never takes the timer: the message with Reload tab.
 * - `elsewhere`: another tab runs the timer: the message with Use here.
 * - `loading`: no timer yet, until the saved one has been read; no input.
 * - `ready`: the timer.
 */
export type TimerPagePhase = 'upgrading' | 'out_of_date' | 'elsewhere' | 'loading' | 'ready'

export function timerPagePhase(log: Pick<SessionLogSnapshot, 'status' | 'tab'>, timerLoaded: boolean): TimerPagePhase {
  if (log.status === 'upgrade_blocked') {
    return 'upgrading'
  }
  if (log.tab === 'out_of_date') {
    return 'out_of_date'
  }
  if (timerIsElsewhere(log.tab)) {
    return 'elsewhere'
  }
  return timerLoaded ? 'ready' : 'loading'
}

/**
 * Does a newer version run in another tab (D-95)? This one then keeps what it
 * has on screen, but reads and saves nothing more until it is reloaded.
 */
export function isOutOfDate(log: Pick<SessionLogSnapshot, 'status' | 'tab'>): boolean {
  // Stepped aside is set only for a newer version: the connection closed for its upgrade, or a database too new to open.
  return log.tab === 'out_of_date' || log.status === 'stepped_aside'
}

/**
 * What decides whether the pop-out may be open in this tab and its button
 * shown (D-119, D-120): this tab runs the timer (the Timer page shows it),
 * and whether it is out of date (D-95). A tab running the timer that
 * stepped aside for a newer version keeps its timer until Use here (D-85),
 * but is out of date from then on, so its pop-out closes.
 */
export function popOutTabOf(log: Pick<SessionLogSnapshot, 'status' | 'tab'>, timerLoaded: boolean): PopOutTab {
  return {
    runsTimer: timerPagePhase(log, timerLoaded) === 'ready',
    outOfDate: isOutOfDate(log),
  }
}

/** Did the connection close under this tab? It stays so until a reload, or, if the browser closed it, until Try again opens it. */
function hasStoppedSaving(status: StorageStatus): boolean {
  return status === 'stepped_aside' || status === 'closed_by_browser'
}

/**
 * The saved sessions can't be read here (D-82, D-135): the list and every
 * number built from it are null, so they are hidden rather than wrong.
 */
const SESSIONS_UNREAD = {
  sessions: null,
  todaySeconds: null,
  todaySessions: null,
  weekSeconds: null,
  streak: null,
  tagSecondsToday: null,
} as const satisfies Partial<SessionLogSnapshot>

/**
 * Today's total, Sessions today, This week and the current streak (D-82,
 * D-121, D-137), and each tag's time today (handoff 4.1), from the checked
 * sessions in memory (D-135), for `today`'s local date. Called after each
 * read and at a date change, never at a tick.
 */
function todayFrom(sessions: readonly SessionRecord[], today: string): TimerNumbers & { readonly tagSecondsToday: ReadonlyMap<string, number> } {
  return { ...timerNumbers(sessions, today), tagSecondsToday: tagSecondsOn(sessions, today) }
}

/** Two versions of a session that differ in nothing a change can touch (D-148). */
function sameSession(a: SessionRecord, b: SessionRecord): boolean {
  return a.id === b.id && a.taskName === b.taskName && a.tagId === b.tagId && a.note === b.note && a.deleted === b.deleted && a.changedAt === b.changedAt
}

/** Two living notes that are the same in everything that is stored. */
function sameNote(a: LivingNote | undefined, b: LivingNote): boolean {
  return a !== undefined && a.name === b.name && a.text === b.text && a.copiedTo === b.copiedTo && a.updatedAt === b.updatedAt
}

/**
 * How many days before a session's own local date another one can have that
 * started later: time zones are up to 26 hours apart.
 */
const DAYS_BETWEEN_ZONES = 2

/** What there is to read before the living notes that change with a session are known (D-179). `timer`: the card is in another tab. */
function neededAround(before: SessionRecord, after: SessionRecord, emptied: LivingNote | undefined, timer: boolean): AroundSessionChange {
  const names = [before.taskName, after.taskName, ...(emptied === undefined ? [] : [emptied.name])]
  const isGone = after.deleted && !before.deleted
  // Is there another session of the task? For what is written in its newest one, only later ones matter.
  const sessions = before.taskName !== after.taskName || isGone ? 'all' : before.note !== after.note ? { from: addDays(after.localDate, -DAYS_BETWEEN_ZONES) } : 'none'
  return { noteKeys: [...new Set(names.map(nameKey))], sessions, timer }
}

/** No other tabs: no locks, so this tab runs the timer uncoordinated and never sends its database version. */
const NO_TABS: TabDevice = { locks: undefined, openChannel: () => undefined, databaseVersion: 0 }

/** The open failed because the stored database is newer than this code can open: a newer version runs elsewhere (D-95). */
function isNewerDatabase(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'name' in error && error.name === 'VersionError'
}

/** Are the two lists the same tags, as far as anything shows? Keeps the snapshot as it is after a read that found no change. */
function sameTags(a: readonly Tag[] | null, b: readonly Tag[] | null): boolean {
  if (a === null || b === null) {
    return a === b
  }
  return (
    a.length === b.length &&
    a.every((tag, index) => {
      const other = b[index]
      return tag.id === other.id && tag.name === other.name && tag.deleted === other.deleted && tag.updatedAt === other.updatedAt
    })
  )
}

/**
 * A timer step that drops the chosen tag, made inside a tag delete's
 * transaction (D-103): the state it was made from, and what is saved.
 */
interface TagDrop {
  readonly base: TimerState
  /** The step that saves the same state without the tag. */
  readonly prepared: PreparedStep
}

/** A save handed to the database that hasn't finished: what it saves. */
interface SaveUnderWay {
  /** The timer's state, presets included; null for one that leaves the stored timer alone. */
  readonly state: TimerState | null
  readonly sessions: readonly SessionRecord[]
  /** The living notes it saves, as they are here. */
  readonly notes: readonly LivingNote[]
  /** What was written in a break and goes with it: to a stored session, or in one of `sessions`. */
  readonly writes: readonly BreakWrite[]
}

/** A timer step ready to be saved: what it saves, and what its transaction decided about the notes once that ran. */
interface PreparedStep {
  readonly save: SaveUnderWay & { readonly state: TimerState }
  readonly step: StepToSave
  readonly decided: () => NotesDecided | null
}

/** What this tab knows of what is stored: what is left to save goes by it. */
interface KnownStored {
  /** Counted sessions not saved yet, oldest first. */
  readonly pending: readonly SessionRecord[]
  readonly savedPresets: readonly Preset[]
  readonly madeUpPomodoro: boolean
  readonly handedPomodoro: Preset | null
  readonly savedState: SavedState | null
  readonly savedTimerUnread: boolean
  readonly firstStart: number | null
  readonly storedNotes: ReadonlyMap<string, LivingNote>
  readonly notesLost: boolean
  readonly writes: readonly BreakWrite[]
}

/** A database being opened again by Try again. */
interface Reopening {
  /** Settles once it is open and what waited has been saved, or it couldn't be opened. */
  readonly done: Promise<void>
  /** Settles if an older tab holds the opening up. */
  readonly heldUp: Promise<void>
}

/** The presets to use, and which of them are stored as they are (presetsToUse). */
interface PresetsToUse {
  readonly presets: readonly Preset[]
  readonly saved: readonly Preset[]
  readonly madeUpPomodoro: boolean
  readonly handedPomodoro: Preset | null
}

/** The saved timer record as one read found it. Null when there was no database to read it from, or the read failed. */
interface StoredTimer {
  /** The record exactly as stored, unchecked, or undefined for none. */
  readonly record: unknown
}

/** What a hand-over message says about the timer, checked (D-89, D-172). */
interface ReceivedTimer {
  /** The timer to carry on with; null when it failed its check, for a fresh one. */
  readonly timer: CheckedSavedTimer | null
  /** When the first session was started over the saved timer; null when the timer sent takes the saved one's place. */
  readonly firstStart: number | null
}

/** A tag rule (tags.ts), given every checked tag stored and the current time. */
type TagRule = (tags: readonly Tag[], now: number) => TagChange

/** What to say of a run that ended, if it was a focus session that ran out of its hour on pause (D-13, D-176); null for any other end. */
function pauseEndOf(end: RunEnd | null): { readonly shown: PauseEnd; readonly record: SessionRecord | null } | null {
  const ended = end?.ended
  if (ended?.type === 'focus_saved' && ended.record.outcome === 'auto_ended') {
    return { shown: { focusedSeconds: ended.record.focusedSeconds, saved: true }, record: ended.record }
  }
  if (ended?.type === 'focus_discarded' && ended.outcome === 'auto_ended') {
    return { shown: { focusedSeconds: ended.focusedSeconds, saved: false }, record: null }
  }
  return null
}

/** A record's ID, if it has one as text: to put a handed-over preset in place of the stored one. */
function idOf(record: unknown): string | undefined {
  if (typeof record !== 'object' || record === null || !Object.hasOwn(record, 'id')) {
    return undefined
  }
  const { id } = record as { readonly id: unknown }
  return typeof id === 'string' ? id : undefined
}

export function createSessionLog({
  timer,
  open,
  storageManager,
  now,
  tabs = NO_TABS,
  newId = () => crypto.randomUUID(),
  after = (ms, run) => {
    setTimeout(run, ms)
  },
}: SessionLogOptions): SessionLog {
  let snapshot: SessionLogSnapshot = {
    status: 'opening',
    ...SESSIONS_UNREAD,
    sessionsPending: true,
    unsaved: null,
    saveFailed: false,
    pauseEnd: null,
    unsavedHere: false,
    finishedHere: null,
    trying: null,
    restoreFailed: false,
    presetsUnread: false,
    tab: 'starting',
    tags: null,
    lastReadTags: null,
    tagsPending: true,
    tagChanges: { made: 0, added: 0 },
    settings: null,
    lastReadSettings: null,
    settingsPending: true,
    notificationsAsked: null,
  }
  const listeners = new Set<() => void>()

  let storage: LogbookStorage | null = null
  /**
   * Counted sessions not saved yet, oldest first. In memory only. A tab
   * without a database keeps its own here too, for Try again and to hand
   * over (D-172, D-176).
   */
  let pending: readonly SessionRecord[] = []
  /** The last try to save failed, and none has worked since (D-176). */
  let saveFailed = false
  /** The same, of a try that had a session to save. */
  let sessionRefused = false
  /** The save the database is working on, or null: once the tab steps aside, it still counts as saved (D-170, D-176). */
  let underWay: SaveUnderWay | null = null
  /** The session that ended by itself after an hour on pause, with its record if it counts (D-176). */
  let pauseEnd: { readonly shown: PauseEnd; readonly record: SessionRecord | null } | null = null
  let lastEndCount = timer.getSnapshot().endCount
  /** How many of the timer's records have been taken into `pending`. */
  let taken = timer.getSnapshot().records.length
  let lastState: TimerState = timer.getSnapshot().kept
  let lastLoaded = timer.getSnapshot().loaded
  let lastToday = timer.getSnapshot().view.today
  /** The timer state to save: the latest one while this tab runs the timer, null while it doesn't. */
  let toSave: TimerState | null = null
  /** The presets as they are stored, as of the last load or save: any other in the timer state is saved at the next step (D-93). */
  let savedPresets: readonly Preset[] = []
  /** The stored presets couldn't be read when this tab took the timer, so it doesn't know them (D-172). */
  let presetsUnread = false
  /** Pomodoro is one this tab made up because it couldn't read the presets, changed or not: never saved or handed over (D-172, D-177). */
  let madeUpPomodoro = false
  /** The deleted Pomodoro this tab was handed, while a made-up one runs in its place: passed on, so the deletion isn't lost (D-172). */
  let handedPomodoro: Preset | null = null
  /** What was handed to this tab, until it is loaded: another Use here before then passes it on as it came (D-172). */
  let incoming: HandedOver | null = null
  /**
   * The timer state a reload would start from, as far as this tab knows: as
   * read or last saved here. Null when it was handed over and not saved yet,
   * or never read.
   */
  let savedState: SavedState | null = null
  /** The browser closed or cleared the database while this tab had it: nothing is known to be stored any more, until it is opened again (D-172). */
  let lostByBrowser = false
  /** The database was opened again after that: the tag on the card goes with the next save, in case it was cleared (D-176). */
  let tagToPutBack = false
  /** The database Try again is opening, kept while an older tab holds it up, so the next press doesn't open another (D-176). */
  let reopening: Reopening | null = null
  /** The saved timer is coming onto the card in place of the one there: not a timer step (D-176). */
  let replacing = false
  /** The saved timer was never read here, nor replaced by a save or a hand-over: this tab can't know what it holds (D-172). */
  let savedTimerUnread = false
  /** While savedTimerUnread: when the first focus session was started since, here or in the tab before, or null (D-172). */
  let firstStart: number | null = null
  /**
   * The preset that was in use, if this tab can't read the presets and doesn't
   * know that one: the timer is saved and passed on with it, unless another
   * preset is chosen here (D-172, D-177).
   */
  let unknownPresetId: string | null = null
  /**
   * Each living note as this tab last read or stored it, by its key (D-178):
   * the version a change here was made from. One in the timer's state that
   * isn't this very object is saved with the next step.
   */
  let storedNotes: ReadonlyMap<string, LivingNote> = new Map()
  /** The browser closed or cleared the database since: every living note is written again, as the presets are (D-176, D-178). */
  let notesLost = false
  /** What was written in a break and isn't in its session yet, one for each session. In memory only. */
  let writes: readonly BreakWrite[] = []
  /** The note this tab, or the one before it, last stored in a session whose break it followed. */
  let sessionNotes: ReadonlyMap<string, string> = new Map()
  /** Sessions saved here that no read of the sessions has brought back yet: they count when a name is looked up (D-178). */
  let unlisted: readonly SessionRecord[] = []
  /** A stored session took what was written in its break, and the other tabs weren't told yet (D-178). */
  let untold = false
  /** The same for a note written in a finished row (D-179). */
  let untoldNote = false
  /** Another tab changed the sessions, and perhaps the living notes with them: they are read again as soon as that works (D-179). */
  let notesStale = false
  /** What sessions in `pending` were before they were renamed or deleted, by ID, until the save has decided about their tasks' notes (D-179). */
  let undecided: ReadonlyMap<string, WaitingChange> = new Map()
  /** The living note that was emptied with each session deleted here, by its ID: Undo brings back both (D-179). In memory only. */
  let emptiedNotes: ReadonlyMap<string, LivingNote> = new Map()
  let lastInNote = timer.getSnapshot().inNote
  /** The timer's state is getting notes as they are stored: not a timer step. */
  let absorbing = false
  /** The last read of the notes failed: the console said so, and says it again only after a read that works. */
  let notesReadFailed = false
  /** The last read of the tags failed: the console said so, and says it again only after a read that works. */
  let tagReadFailed = false
  /** The same, for the settings. */
  let settingsReadFailed = false
  /** The last read of the sessions failed: the console said so, and says it again only after a read that works (D-135). */
  let sessionReadFailed = false
  /**
   * The failures of the last read of the sessions that worked, as the
   * console warning words them (null for none): a read with the same count
   * and check names doesn't warn again (D-135).
   */
  let lastLeftOut: string | null = null
  /** Timer steps so far, and how many of them are saved. Ticks are not steps. */
  let steps = 0
  let savedSteps = 0
  /** Bumped each time this tab takes the timer or hands it over: a load from an earlier turn does nothing. */
  let charge = 0
  /** The current start() call, numbered; 0 while stopped. Work from an earlier start does nothing. */
  let run = 0
  let runs = 0
  let work: Promise<void> = Promise.resolve()

  function update(change: Partial<SessionLogSnapshot>): void {
    const next = { ...snapshot, ...change }
    if ((Object.keys(next) as (keyof SessionLogSnapshot)[]).every((key) => next[key] === snapshot[key])) {
      return
    }
    snapshot = next
    for (const listener of listeners) {
      listener()
    }
  }

  /** Why the sessions in `pending` aren't saved. One that is being saved for the first time shows nothing. */
  function unsavedIn(status: StorageStatus): Unsaved | null {
    if (pending.length === 0) {
      return null
    }
    if (hasStoppedSaving(status)) {
      return 'stopped'
    }
    return status === 'unavailable' || sessionRefused ? 'retrying' : null
  }

  /**
   * What the page is told about saving, as of now, or once the status turns
   * `status`: worked out again at every step, when a save finishes, and when
   * the connection closes.
   */
  function savingNow(
    status: StorageStatus = snapshot.status,
  ): Pick<SessionLogSnapshot, 'unsaved' | 'saveFailed' | 'pauseEnd' | 'unsavedHere' | 'finishedHere'> {
    const { kept: state, loaded } = timer.getSnapshot()
    // It keeps the timer until Use here, and can't save any more (D-170).
    const keepsTimer = status === 'stepped_aside' && loaded
    return {
      unsaved: unsavedIn(status),
      saveFailed,
      // "18 minutes are saved" is said only once they are.
      pauseEnd: pauseEnd === null || pending.some(({ id }) => id === pauseEnd?.record?.id) ? null : pauseEnd.shown,
      unsavedHere: keepsTimer && leftUnsaved(state) !== null,
      finishedHere: keepsTimer ? waitingHere() : null,
    }
  }

  /**
   * The sessions finished here and not saved, as they are now: with what was
   * written in a break since, without the deleted ones (D-179). The same list
   * as last time, or at least the same sessions in it, where nothing changed.
   */
  function waitingHere(): readonly SessionRecord[] {
    const known = knownStored()
    const last = snapshot.finishedHere ?? []
    const waiting = withBreakWrites(known.pending, known.writes)
      .sessions.filter(({ deleted }) => !deleted)
      .map((record) => last.find((other) => sameSession(other, record)) ?? record)
    return snapshot.finishedHere !== null && last.length === waiting.length && last.every((record, index) => record === waiting[index]) ? last : waiting
  }

  function enqueue(task: () => Promise<void>): void {
    work = work.then(task).catch((error: unknown) => {
      // Each task handles its own storage errors, so this is a bug; report it and keep the queue going.
      console.error(error)
    })
  }

  const tabCoordinator = createTabCoordinator(tabs, {
    takeCharge: (handedOver) => {
      const thisRun = run
      const thisCharge = ++charge
      incoming = handedOver
      // At start-up the open, still under way, has just read the sessions; a page that waited may have been frozen since.
      const takesOver = snapshot.status !== 'opening'
      enqueue(() => loadTimer(thisRun, thisCharge, handedOver, takesOver))
    },
    handOver: () => handOver(),
    // The message carries nothing: every tab, whether it runs the timer or not, reads the sessions itself (D-82, D-135).
    // A living note can have changed with one, so the tab with the timer reads those too (D-179).
    sessionSavedElsewhere: () =>
      enqueue(async () => {
        notesStale = true
        await refreshSessions()
      }),
    // The message carries nothing: the tags are read from the database (D-103).
    tagsChangedElsewhere: () => enqueue(refreshTags),
    settingsChangedElsewhere: () => enqueue(refreshSettings),
    onRole: (tab) => update({ tab }),
  })

  /** The connection closed under this tab (D-85): stop saving, hide the sessions and Today, and say so. The timer carries on. */
  function onClosed(thisRun: number, reason: ClosedReason): void {
    if (thisRun !== run) {
      return
    }
    storage = null
    if (reason === 'newer_version') {
      stepAside()
      return
    }
    lostByBrowser = true
    notesLost = true
    stopReading('closed_by_browser')
  }

  /** There is no database to read or save in from now on: `status` says why. */
  function stopReading(status: 'unavailable' | 'closed_by_browser' | 'stepped_aside'): void {
    update({
      status,
      ...SESSIONS_UNREAD,
      ...savingNow(status),
      sessionsPending: false,
      tagsPending: false,
      // The last values read stay in effect (D-114).
      settings: null,
      settingsPending: false,
    })
    // The tags can't be read here now: the chosen tag is kept as it is (D-103).
    setTagsInUse(null)
  }

  /** A newer version has the database: it closed under this tab, or is too new to open. */
  function stepAside(): void {
    stopReading('stepped_aside')
    becomeOutOfDate()
  }

  /**
   * A newer version runs in another tab (D-95). A timer running here carries
   * on until Use here, and so does one just handed to this tab, which is
   * nowhere else (D-172); otherwise this tab steps back, and a load of the
   * timer still queued does nothing, so it never starts a timer it can't
   * read or save.
   */
  function becomeOutOfDate(): void {
    const handedTimer = incoming !== null && incoming.timer !== null
    if (tabCoordinator.outOfDate(timer.getSnapshot().loaded || handedTimer)) {
      charge += 1
    }
  }

  async function openStorage(thisRun: number): Promise<void> {
    if (thisRun !== run) {
      return
    }
    let opened: LogbookStorage
    try {
      opened = await open({
        onClosed: (reason) => onClosed(thisRun, reason),
        onBlocked: () => {
          if (thisRun === run && snapshot.status === 'opening') {
            update({ status: 'upgrade_blocked' })
          }
        },
      })
    } catch (error) {
      if (thisRun !== run) {
        return
      }
      if (isNewerDatabase(error)) {
        stepAside() // The same as when it closes for a newer version (D-95).
        return
      }
      // Nothing is saved until Try again opens it, and today's total can't be read (D-82, D-85).
      stopReading('unavailable')
      return
    }
    if (thisRun !== run || hasStoppedSaving(snapshot.status)) {
      opened.close()
      return
    }
    storage = opened
    update({ status: 'ready' })
    await refreshSessions()
    await refreshTags()
    // Before the timer loads (queued after this), so the shortcuts setting is known when it shows.
    await refreshSettings()
  }

  /**
   * Try again (D-176). It is shown for at least TRY_SHOWN_MS, and says what
   * it does: saving, in a tab whose timer or sessions aren't being saved, and
   * loading in any other.
   */
  async function tryAgain(): Promise<void> {
    const { status } = snapshot
    if (run === 0 || snapshot.trying !== null || status === 'opening' || status === 'upgrade_blocked' || status === 'stepped_aside') {
      return
    }
    update({ trying: timer.getSnapshot().loaded && savingTrouble(snapshot) !== null ? 'saving' : 'loading' })
    const shown = new Promise<void>((resolve) => after(TRY_SHOWN_MS, resolve))
    const thisRun = run
    if (storage === null) {
      reopening ??= reopen(thisRun)
      // Held up by an older tab, this try has failed; if it opens later after all, everything carries on by itself.
      await Promise.race([reopening.done, reopening.heldUp])
    } else {
      await queued(() => catchUp(thisRun))
    }
    await shown
    update({ trying: null })
  }

  /**
   * Opens the database again, outside the queue: until it is open, a step
   * made meanwhile and Use here in another tab go on as they are. The status
   * stays as it is until then, so a try that fails changes nothing.
   */
  function reopen(thisRun: number): Reopening {
    let holdUp = (): void => undefined
    const heldUp = new Promise<void>((resolve) => {
      holdUp = resolve
    })
    const openAndCatchUp = async (): Promise<void> => {
      let closed = false
      let opened: LogbookStorage
      try {
        opened = await open({
          onClosed: (reason) => {
            closed = true
            onClosed(thisRun, reason)
          },
          onBlocked: () => holdUp(),
        })
      } catch (error) {
        if (thisRun === run && isNewerDatabase(error)) {
          stepAside() // The timer, if it runs here, stays until Use here (D-95, D-172).
        }
        return
      }
      await queued(async () => {
        if (thisRun !== run || closed) {
          opened.close()
          return
        }
        storage = opened
        openedAgain()
        await catchUp(thisRun)
      })
    }
    const done = openAndCatchUp().finally(() => {
      reopening = null
    })
    return { done, heldUp }
  }

  /**
   * The database is open again. If the browser had closed it, it may be a new,
   * empty one, so the timer, every preset, every living note and the tag on
   * the card are saved again (D-176, D-178). The line about saving stays until a save has worked, or
   * until it is known that nothing is left to save (catchUp): a session may
   * have ended in a saved timer that still has to be read.
   */
  function openedAgain(): void {
    const { loaded, kept: state } = timer.getSnapshot()
    if (loaded && lostByBrowser) {
      savedState = null
      // The Pomodoro this tab made up still never replaces a stored one (D-172).
      savedPresets = madeUpPomodoro ? state.presets.filter((preset) => preset.id === POMODORO_ID && savedPresets.includes(preset)) : []
      tagToPutBack = true
      steps += 1
    }
    lostByBrowser = false
    saveFailed = loaded && (steps !== savedSteps || (savedTimerUnread && firstStart === null))
    sessionRefused = pending.length > 0
    update({ status: 'ready', sessionsPending: true, ...savingNow('ready') })
  }

  /** What Try again does once there is a database: saves what waited here, as it is now, and reads the rest again. */
  async function catchUp(thisRun: number): Promise<void> {
    const target = storage
    if (thisRun !== run || target === null) {
      return
    }
    if (timer.getSnapshot().loaded) {
      await readWhatWasMissed(target, thisRun)
      if (steps === savedSteps) {
        // Nothing is left to save: a letter typed on the card before the saved timer came onto it went with that card.
        saveFailed = false
        update(savingNow())
      }
      await saveStep()
      if (snapshot.notificationsAsked === null) {
        const asked = await readNotificationsAsked(target)
        update({ notificationsAsked: snapshot.notificationsAsked ?? asked })
      }
    }
    await readSessionsAgain()
    await refreshTags()
    await refreshSettings()
    // Last, so a name that waited brings its tag back too (D-172).
    await lookUpWaiting()
  }

  /**
   * In a tab that never read the saved timer, the presets or the notes, reads
   * them now (D-172, D-176). With no session started here, the saved timer comes onto
   * the card, replayed as at start-up; without one there, the card stays and
   * is saved. With a session started, the card stays, and saveStep ends the
   * saved timer. Presets added or changed here are kept, on top of the stored
   * ones; the Pomodoro this tab made up gives way to the real one. What was
   * written here is added to the stored notes, also when another card comes.
   */
  async function readWhatWasMissed(target: LogbookStorage, thisRun: number): Promise<void> {
    const notesUnread = timer.getSnapshot().state.notesUnread === true
    if (!savedTimerUnread && !presetsUnread && !notesUnread) {
      return
    }
    const thisCharge = charge
    const storedPresets = presetsUnread ? await readStoredPresets(target) : null
    const notesRead = notesUnread ? await readSavedNotes(target) : null
    const stored = savedTimerUnread && firstStart === null ? await readStoredTimer(target) : null
    const { kept: state, loaded } = timer.getSnapshot()
    if (thisRun !== run || thisCharge !== charge || !loaded) {
      return // The timer went to another tab meanwhile, with everything unsaved here.
    }
    if (notesRead !== null) {
      takeNotesRead(notesRead)
    }
    let presets = state.presets
    if (storedPresets !== null) {
      const merged = presetsToUse(storedPresets, passedOnPresets(state), 'A preset added in this tab')
      presets = merged.presets
      takePresets(merged, true)
    }
    if (savedTimerUnread && firstStart === null) {
      if (stored === null) {
        update({ restoreFailed: true })
      } else {
        const { saved, broken } = checkedStored(stored)
        savedTimerUnread = false
        if (saved !== null) {
          putOnCard(saved, presets)
          return
        }
        // Nothing to bring back: the card stays, and is saved. A record that fails a check is replaced by it (D-87).
        savedState = broken ? null : createTimerState(presets)
        steps += broken ? 1 : 0
        update({ restoreFailed: broken })
      }
    }
    if (storedPresets !== null) {
      const selected = unknownPresetId ?? state.presetId
      unknownPresetId = null
      timer.putStoredPresets(presets, selected)
    }
  }

  /** Puts the saved timer on the card in place of the one there, on which no session was started (D-172, D-176). */
  function putOnCard(saved: CheckedSavedTimer, presets: readonly Preset[]): void {
    const { presetId } = saved.state
    unknownPresetId = presetsUnread && presetInUse(presets, presetId) === undefined ? presetId : null
    savedSteps = steps // Whatever was done to the card before is gone with it, but for what was written in its note.
    const { state } = timer.getSnapshot()
    const notes = notesWithWaiting(state, now())
    const known = [...storedNotes.values()]
    knowFollowed(saved.state, known)
    replacing = true
    const changed = timer.load(saved, presets, { notes, known, notesUnread: state.notesUnread === true, earlier: earlierTasks() })
    replacing = false
    savedState = saved.state
    if (changed || pending.length > 0 || presets.some((preset) => !savedPresets.includes(preset)) || notesToSaveNow()) {
      steps += 1
    }
    update({ restoreFailed: false, ...savingNow() })
  }

  /**
   * This tab runs the timer now (D-81, D-88). Queued after the database
   * opens, so the presets and the saved timer are read first: checked (D-87,
   * D-91), replayed at the current time and loaded. A run that ended while
   * the app was closed is saved at once, with the new timer record, in one
   * transaction.
   *
   * With `handedOver`, the tab that had the timer sent what it couldn't save
   * (D-89). The timer it sent gets the same checks and replay as a stored one;
   * each session gets the session checks; each preset it sent replaces the
   * stored one with its ID and gets the preset checks. What passes is saved
   * at once, in one transaction. The stored timer is older and isn't read,
   * unless the other tab never read it either (D-172): then it is ended at
   * the moment that tab started its first session, or, if none was started
   * there, it is the timer to load.
   *
   * Everything that waits comes first. From then on it runs in one go, so a
   * Use here meanwhile finds the hand-over either not touched yet, to pass
   * on, or loaded (D-172).
   */
  async function loadTimer(thisRun: number, thisCharge: number, handedOver: HandedOver | null, takesOver: boolean): Promise<void> {
    if (thisRun !== run || thisCharge !== charge) {
      return
    }
    const target = storage
    const storedPresets = target === null ? null : await readStoredPresets(target)
    // The tags were read when the database opened and follow every change since (another tab's
    // notice); only if that read failed are they tried again, so a chosen tag deleted meanwhile
    // can be dropped as the timer loads.
    if (target !== null && snapshot.tags === null) {
      await refreshTags()
    }
    const replacesStored = handedOver !== null && handedOver.timer !== null && handedOver.firstStartedAt === undefined
    const stored = target === null || replacesStored ? null : await readStoredTimer(target)
    const asked = target === null ? null : await readNotificationsAsked(target)
    const notesRead = target === null ? null : await readSavedNotes(target)
    if (takesOver && needsLookUp(handedOver?.timer ?? stored?.record)) {
      await refreshSessions() // The name is looked up as the timer loads (D-178), so in every session there is.
    }
    if (thisRun !== run || thisCharge !== charge) {
      return
    }

    incoming = null
    const received = handedOver === null ? null : checkedReceivedTimer(handedOver)
    let failed = handedOver !== null && handedOver.timer !== null && (received === null || received.timer === null)
    const { saved, broken } = stored === null ? { saved: null, broken: false } : checkedStored(stored)
    if (broken) {
      failed = true
    } else if (stored === null && target !== null && !replacesStored) {
      failed = true
      console.warn("Couldn't restore the last timer: it couldn't be read.")
    }
    savedTimerUnread = stored === null && !replacesStored
    firstStart = savedTimerUnread ? (received?.firstStart ?? null) : null
    if (target !== null) {
      lostByBrowser = false // This is the database everything is read from now.
    }
    tagToPutBack = false
    pauseEnd = null
    const handed = takeHandedNotes(handedOver, notesRead)
    let notes = notesNextTo(notesRead ?? [], handed)
    // Finished before anything the replay ends, so saved first. The saved timer's session was started before all of them.
    const endsSaved = received !== null && received.firstStart !== null && saved !== null
    const ended = endsSaved ? endSavedTimer(saved, received.firstStart, newId, notesRead) : null
    if (endsSaved) {
      notes = notesOfEndedTimer(saved, ended, { notes, notesUnread: notesRead === null ? true : undefined }, storedNotes, now())
    }
    const sessions = [...(ended === null ? [] : [ended]), ...(handedOver === null ? [] : checkedSessions(handedOver.sessions))]
    pending = [...pending, ...sessions]
    // Asked in this page already: true, even if the save of that hasn't happened or failed.
    update({ ...savingNow(), notificationsAsked: snapshot.notificationsAsked === true ? true : asked })

    const presets = presetsToUse(storedPresets, handedOver?.presets ?? [], 'A preset handed over by another tab')
    takePresets(presets, storedPresets !== null)
    const toLoad = received === null ? saved : received.timer
    const selected = toLoad?.state.presetId ?? null
    unknownPresetId = storedPresets === null && selected !== null && presetInUse(presets.presets, selected) === undefined ? selected : null
    // The timer that was handed over was made next to the notes that came with it, the stored one next to the stored ones.
    const known = (received === null ? [] : handed).reduce((all, { note }) => withNote(all, note), notesRead ?? [])
    knowFollowed(toLoad?.state ?? null, known)
    const forNotes: StoredForNotes = { notes, known, notesUnread: notesRead === null, earlier: earlierTasks() }
    const changed = timer.load(toLoad, presets.presets, forNotes)
    // With no saved timer to go by, a reload gives a fresh one, as here.
    savedState = received !== null || savedTimerUnread ? null : (saved?.state ?? timer.getSnapshot().kept)
    update({ restoreFailed: failed })

    let isSaved = false
    // A handed-over timer is newer than the stored record, so it is saved even if the replay changed nothing; so are sessions, presets and notes not stored yet.
    if (changed || received !== null || sessions.length > 0 || presets.presets.some((preset) => !presets.saved.includes(preset)) || notesToSaveNow()) {
      steps += 1
      // A session this saves (a run that ended while the app was closed, or one handed over) is read back with the rest.
      isSaved = await saveStep()
    }
    if (broken && !isSaved && target !== null) {
      try {
        await target.deleteTimer()
      } catch {
        // Left for the next step to overwrite.
      }
    }
    // Read again when this tab takes the timer over (D-82, as since slice 7b): a tab whose page was frozen
    // missed the session_saved messages meanwhile. At start-up this is a second read, right after the open's.
    await refreshSessions()
  }

  /**
   * The stored timer record, checked (D-87): null for none, or for one that
   * fails a check, which is `broken`. The console names the check only: the
   * record itself is never logged.
   */
  function checkedStored({ record }: StoredTimer): { readonly saved: CheckedSavedTimer | null; readonly broken: boolean } {
    if (record === undefined) {
      return { saved: null, broken: false }
    }
    const checked = checkSavedTimer(record, now())
    if (checked.ok) {
      return { saved: checked.value, broken: false }
    }
    console.warn(`Couldn't restore the last timer: its saved record failed the "${checked.check}" check.`)
    return { saved: null, broken: true }
  }

  /** Every preset as stored, or null if they can't be read. */
  async function readStoredPresets(target: LogbookStorage): Promise<readonly unknown[] | null> {
    try {
      return await target.readPresets()
    } catch {
      console.warn("Couldn't read the saved presets.")
      return null
    }
  }

  /** The timer record as stored, or null if it can't be read, which isn't the same as there being none (D-172). */
  async function readStoredTimer(target: LogbookStorage): Promise<StoredTimer | null> {
    try {
      return { record: await target.readTimer() }
    } catch {
      return null
    }
  }

  /**
   * The timer another tab handed over, checked like a stored one (D-89), and
   * the moment that came with it, checked like a stored time (D-172). Null
   * when the saved timer is the one to use: no timer was sent, or it came
   * with a moment and one of the two fails. Without a moment the saved timer
   * is out of date, so a timer that fails leaves a fresh one. The console
   * names the check, never the data.
   */
  function checkedReceivedTimer(handedOver: HandedOver): ReceivedTimer | null {
    if (handedOver.timer === null) {
      return null
    }
    const checked = checkSavedTimer(handedOver.timer, now())
    if (!checked.ok) {
      console.warn(`Couldn't restore the timer handed over by another tab: it failed the "${checked.check}" check.`)
    }
    if (handedOver.firstStartedAt === undefined) {
      return { timer: checked.ok ? checked.value : null, firstStart: null }
    }
    const moment = checkSavedTime(handedOver.firstStartedAt, now())
    if (!moment.ok) {
      console.warn(`Couldn't restore the timer handed over by another tab: the start of its first session failed the "${moment.check}" check.`)
    }
    return checked.ok && moment.ok ? { timer: checked.value, firstStart: moment.value } : null
  }

  /** Whether the notification permission was asked for on this device (D-113), or null if the meta store can't be read. */
  async function readNotificationsAsked(target: LogbookStorage): Promise<boolean | null> {
    try {
      return (await target.notificationsAskedAt()) !== null
    } catch {
      console.warn("Couldn't read when notifications were asked for.")
      return null
    }
  }

  /**
   * The presets to use (D-91, D-93): the stored ones, with any a tab that
   * couldn't save handed over in place of the stored one with the same ID
   * (they are newer), all checked like outside input. The console names each
   * check that fails, never the record. Returns them with the ones that are
   * stored as they are; the others are saved at the next save. A Pomodoro put
   * back because none passed is saved, unless the stored presets couldn't be
   * read at all (`stored` null): they may hold a deleted or changed Pomodoro,
   * so this one is only made up, to have a preset to run on (D-172). `newer`
   * says where the ones in `handed` come from, for the console.
   */
  function presetsToUse(stored: readonly unknown[] | null, handed: readonly unknown[], newer: string): PresetsToUse {
    const handedIds = new Set(handed.map(idOf).filter((id) => id !== undefined))
    const kept = (stored ?? []).filter((record) => {
      const id = idOf(record)
      return id === undefined || !handedIds.has(id)
    })
    const checked = checkStoredPresets([...kept, ...handed], now())
    for (const { index, check } of checked.leftOut) {
      const source = index < kept.length ? 'A saved preset' : newer
      // The check's name only: the record itself is never logged (D-91).
      console.warn(`${source} was left out: it failed the "${check}" check.`)
    }
    const madeUp = checked.pomodoroAdded && stored === null
    const saved = checked.presets.filter((preset) => {
      if (checked.pomodoroAdded && preset.id === POMODORO_ID) {
        return madeUp
      }
      return !handedIds.has(preset.id)
    })
    // In use, it would be in the list and none would be made up: so a handed one that passes is a deleted one.
    const handedOne = madeUp ? checkPresetRecord(handed.find((record) => idOf(record) === POMODORO_ID)) : null
    return { presets: checked.presets, saved, madeUpPomodoro: madeUp, handedPomodoro: handedOne?.ok === true ? handedOne.value : null }
  }

  /** The presets this tab goes by from now on; `read` when they come from the database. */
  function takePresets(presets: PresetsToUse, read: boolean): void {
    savedPresets = presets.saved
    madeUpPomodoro = presets.madeUpPomodoro
    handedPomodoro = presets.handedPomodoro
    presetsUnread = !read
    update({ presetsUnread })
  }

  /** The handed-over sessions that pass the session checks (spec 9, D-89). The console names each failed check, never the session. */
  function checkedSessions(sessions: readonly unknown[]): SessionRecord[] {
    const passed: SessionRecord[] = []
    for (const session of sessions) {
      const checked = checkSessionRecord(session)
      if (checked.ok) {
        passed.push(checked.value)
      } else {
        console.warn(`A session handed over by another tab wasn't saved: it failed the "${checked.check}" check.`)
      }
    }
    return passed
  }

  /** Is there a name in this timer record, as stored or handed over, that is looked up as it loads (D-178)? */
  function needsLookUp(record: unknown): boolean {
    const checked = checkSavedTimer(record, now())
    return checked.ok && (checked.value.state.waiting !== null || nameUnfinished(checked.value.state))
  }

  /**
   * The living notes to load (D-172, D-178): the stored ones, `read` (null if
   * they can't be read), with the ones another tab handed over. One of those
   * replaces the stored one only if it was made from that very version;
   * otherwise both are kept. What was written in a break there still has to go
   * to its session. The console names each check that fails, never the text.
   */
  function takeHandedNotes(handedOver: HandedOver | null, read: readonly LivingNote[] | null): readonly NoteToSave[] {
    const handed: NoteToSave[] = []
    for (const input of handedOver?.notes ?? []) {
      const checked = checkHandedNote(input)
      if (checked.ok) {
        handed.push(checked.value)
      } else {
        console.warn(`A note handed over by another tab was left out: it failed the "${checked.check}" check.`)
      }
    }
    const written: BreakWrite[] = []
    for (const input of handedOver?.written ?? []) {
      const checked = checkHandedWrite(input)
      if (checked.ok) {
        written.push(checked.value)
      } else {
        console.warn(`What was written in a break was left out of its session: it failed the "${checked.check}" check.`)
      }
    }
    writes = written
    sessionNotes = new Map(written.map(({ sessionId, was }) => [sessionId, was]))
    untold = false
    undecided = new Map([...undecided, ...handedChanges(handedOver).map((change) => [change.sessionId, change] as const)])
    const madeFrom = handed.map(({ base }) => base).filter((base) => base !== undefined && base !== null)
    setStoredNotes(read ?? madeFrom)
    return handed
  }

  /** What sessions handed over by another tab were before they were renamed or deleted there (D-179). */
  function handedChanges(handedOver: HandedOver | null): readonly WaitingChange[] {
    const changes: WaitingChange[] = []
    for (const input of handedOver?.changed ?? []) {
      const checked = checkHandedChange(input)
      if (checked.ok) {
        changes.push(checked.value)
      } else {
        console.warn(`A change to a session handed over by another tab was left out: it failed the "${checked.check}" check.`)
      }
    }
    return changes
  }

  /**
   * What the session a break follows has as its note, as far as the saved
   * timer and the stored notes tell: only then may it be replaced by what is
   * written from now on (D-178).
   */
  function knowFollowed(state: SavedState | null, notes: readonly LivingNote[]): void {
    const follows = state?.follows ?? null
    if (state === null || follows === null || sessionNotes.has(follows)) {
      return
    }
    const note = noteOfCard(withNotesAround({ ...state, notes }, notes, notes))
    const has = note !== null && (state.waiting !== null || note.copiedTo === follows) ? note.text : ''
    sessionNotes = new Map([...sessionNotes, [follows, has]])
  }

  /**
   * Use here in another tab (D-81): input stops at once, and the page shows
   * the notice, which closes any popover or prompt without applying it. The
   * timer is saved after any save still under way, and the returned promise
   * settles once it is, so the lock is let go only then. If it couldn't be
   * saved, it settles with what is unsaved here (leftUnsaved), which goes to
   * the other tab in the hand-over message instead (D-89, D-93, D-172); this
   * tab no longer holds it. A tab that never read the saved timer doesn't
   * save its own over it (D-172).
   */
  function handOver(): Promise<HandedOver | null> {
    const thisRun = run
    charge += 1 // A load still queued from taking the timer does nothing now.
    if (!timer.getSnapshot().loaded) {
      // Nothing has been loaded here yet, so what this tab was handed goes on
      // as it came (D-172); with nothing handed, the saved record is still
      // the latest. No timer save can be queued: let go at once, without
      // waiting for the database to open.
      const passedOn = incoming
      incoming = null
      return Promise.resolve(passedOn)
    }
    const state = timer.unload()
    toSave = state
    steps += 1
    // What was said about this timer goes with it (D-176).
    pauseEnd = null
    update({ restoreFailed: false, ...savingNow() })
    return new Promise<HandedOver | null>((resolve) => {
      enqueue(async () => {
        const saved = thisRun !== run || (!savedTimerUnread && (await saveStep()))
        // A save that was still under way may have joined a note with the stored one meanwhile.
        const last = toSave ?? state
        toSave = null
        if (untold || untoldNote) {
          untold = false
          untoldNote = false
          tabCoordinator.sessionSaved() // What was written in a break, or in a finished row, at the latest now (D-178, D-179).
        }
        if (saved) {
          resolve(null)
          return
        }
        const unsaved = leftUnsaved(last)
        pending = []
        undecided = new Map()
        writes = []
        saveFailed = false
        sessionRefused = false
        update(savingNow())
        resolve(unsaved)
      })
    })
  }

  /**
   * What to hand over because it isn't saved and can't be saved here (D-89,
   * D-172), or null for nothing:
   *
   * - The finished sessions still waiting, and the presets changed since the
   *   last save (changedPresets), with a deleted Pomodoro this tab was handed.
   * - The living notes changed since the last save, each with the version it
   *   was made from, and what was written in a break for a session that is
   *   stored already (D-178). One that waits has it with it.
   * - The timer, if anything here is unsaved: one of those, or a timer that a
   *   reload wouldn't bring back as it is here. Once the browser has closed or
   *   cleared the database, the timer always counts as unsaved.
   * - In a tab that never read the saved timer, the timer only if a session
   *   was started since, with the moment the first one was.
   *
   * A save under way counts as saved (knownStored); at Use here there is none.
   */
  function leftUnsaved(state: TimerState): HandedOver | null {
    const known = knownStored()
    const { sessions, others } = withBreakWrites(known.pending, known.writes)
    const presets = passedOnPresets(state, known)
    const staysBehind = known.savedTimerUnread && known.firstStart === null
    // With no timer to go along with, what was written while a name waits goes as that task's note.
    const notes = unsavedNotes(staysBehind ? { ...state, notes: notesWithWaiting(state, now()) } : state, known).map(handedNote)
    const changed = undecidedAmong(sessions)
    const written = { ...(notes.length === 0 ? {} : { notes }), ...(others.length === 0 ? {} : { written: others }), ...(changed.length === 0 ? {} : { changed }) }
    const more = sessions.length > 0 || presets.length > 0 || notes.length > 0 || others.length > 0
    if (staysBehind) {
      return more ? { timer: null, sessions, presets, ...written } : null
    }
    const timerUnsaved = lostByBrowser || known.savedState === null || !sameOnReload(state, known.savedState)
    if (!more && !timerUnsaved) {
      return null
    }
    const record = timerRecord(state)
    return known.firstStart === null
      ? { timer: record, sessions, presets, ...written }
      : { timer: record, sessions, presets, ...written, firstStartedAt: new Date(known.firstStart).toISOString() }
  }

  /** What the save still has to decide about the living notes of these sessions' tasks (D-179). */
  function undecidedAmong(sessions: readonly SessionRecord[]): readonly WaitingChange[] {
    return sessions.flatMap(({ id }) => undecided.get(id) ?? [])
  }

  /** What the save goes by for the ones that were renamed or deleted while they waited (D-179), or null for none. */
  function changedWhileWaiting(sessions: readonly SessionRecord[], state: TimerState): ChangedWaiting | null {
    const changes = undecidedAmong(sessions)
    return changes.length === 0 ? null : { sessions: changes, card: cardNames(state), notes: state.notes }
  }

  /** The living notes here that aren't stored as they are, each with the version it was made from (D-178). */
  function unsavedNotes(state: Pick<TimerState, 'notes' | 'notesUnread' | 'noteName'>, known: Pick<KnownStored, 'storedNotes' | 'notesLost'> = knownStored()): readonly NoteToSave[] {
    const { inNote } = timer.getSnapshot()
    return state.notes
      .filter((note) => known.notesLost || known.storedNotes.get(note.key) !== note)
      .map((note) => {
        const base = known.storedNotes.get(note.key) ?? (state.notesUnread === true ? undefined : null)
        return inNote && note.key === nameKey(state.noteName) ? { note, base, typing: true } : { note, base }
      })
  }

  /**
   * The sessions that wait to be saved, each with what was written in its
   * break since, and the writes left over, for sessions that are stored
   * already, with the note that was last stored there (D-178).
   */
  function withBreakWrites(waiting: readonly SessionRecord[], all: readonly BreakWrite[]): { readonly sessions: readonly SessionRecord[]; readonly others: readonly BreakWrite[] } {
    if (all.length === 0) {
      return { sessions: waiting, others: all }
    }
    const sessions = waiting.map((record) => {
      const text = all.find(({ sessionId }) => sessionId === record.id)?.text ?? record.note
      return text === record.note ? record : { ...record, note: text }
    })
    const others = all.filter(({ sessionId }) => !waiting.some(({ id }) => id === sessionId))
    return { sessions, others: others.map((write) => ({ ...write, was: sessionNotes.get(write.sessionId) ?? write.was })) }
  }

  /** Is there anything about the notes on the card that a save has to write? */
  function notesToSaveNow(): boolean {
    const { kept: state } = timer.getSnapshot()
    return unsavedNotes(state).length > 0 || writes.length > 0 || noteWithoutNameToEmpty(state) !== null
  }

  function noteWithoutNameToEmpty(state: TimerState): LivingNote | null {
    return noteToEmpty(state) ?? noteLeftToEmpty(state)
  }

  /**
   * The step that saves `state` as it is now, with every session, preset and
   * note not saved yet (D-86, D-93, D-178). What becomes of the notes is
   * decided in its transaction.
   */
  function preparedStep(state: TimerState, tag?: Tag): PreparedStep {
    const { sessions, others } = withBreakWrites(pending, writes)
    const changed = changedWhileWaiting(sessions, state)
    const job: NotesToSave = {
      notes: unsavedNotes(state),
      writes: others,
      empties: noteWithoutNameToEmpty(state),
      sessions,
      replacing: savedTimerUnread ? state : null,
      ...(changed === null ? {} : { changed }),
    }
    let decided: NotesDecided | null = null
    const notes: NotesInStep = {
      ...neededForNotes(job),
      ...(savedTimerUnread ? { noteKeysForTimer: (record: unknown) => neededForTimer(record, now()) } : {}),
      decide: (stored) => {
        decided = decideNotes(job, stored, now())
        return decided
      },
    }
    const presets = changedPresets(state, { savedPresets, madeUpPomodoro })
    return {
      save: { state, sessions, notes: job.notes.map(({ note }) => note), writes },
      step: { timer: timerRecord(state), sessions, presets, ...(tag === undefined ? {} : { tag }), ...(hasNotesToSave(job) ? { notes } : {}) },
      decided: () => decided,
    }
  }

  /** The timer record to save or hand over: it names the preset that was in use, also while this tab can't read it (D-172, D-177). */
  function timerRecord(state: SavedState): SavedTimer {
    return toSavedTimer(unknownPresetId === null ? state : { ...state, presetId: unknownPresetId }, now())
  }

  /**
   * The presets here that aren't stored: added or changed since the last save.
   * Never a Pomodoro this tab made up, changed or not: the real one is in the
   * database, only not to be read right now (D-172, D-177).
   */
  function changedPresets(state: TimerState, known: Pick<KnownStored, 'savedPresets' | 'madeUpPomodoro'>): readonly Preset[] {
    return state.presets.filter((preset) => !known.savedPresets.includes(preset) && !(known.madeUpPomodoro && preset.id === POMODORO_ID))
  }

  /** The same, with the deleted Pomodoro this tab was handed, if there is one: for the next tab, and for the presets read at last. */
  function passedOnPresets(state: TimerState, known: KnownStored = knownStored()): readonly Preset[] {
    const changed = changedPresets(state, known)
    return known.handedPomodoro === null ? changed : [known.handedPomodoro, ...changed]
  }

  /** What is stored as far as this tab knows, with the save under way, if there is one, counted as saved. */
  function knownStored(): KnownStored {
    const known: KnownStored = { pending, savedPresets, madeUpPomodoro, handedPomodoro, savedState, savedTimerUnread, firstStart, storedNotes, notesLost, writes }
    return underWay === null ? known : onceSaved(known, underWay)
  }

  /**
   * What is stored once `save` has worked: its sessions, and, unless it left
   * the stored timer alone, the timer, with nothing older left to read or to
   * end (D-172), its notes, and its presets, all but a Pomodoro this tab made
   * up. What was written in a break while it was under way is still to save.
   */
  function onceSaved(known: KnownStored, { state, sessions, notes, writes: written }: SaveUnderWay): KnownStored {
    const waiting = known.pending.filter((record) => !sessions.some(({ id }) => id === record.id))
    const stillToWrite = known.writes.filter((write) => !written.includes(write))
    if (state === null) {
      return { ...known, pending: waiting, writes: stillToWrite }
    }
    return {
      ...known,
      pending: waiting,
      writes: stillToWrite,
      storedNotes: new Map([...known.storedNotes, ...notes.map((note) => [note.key, note] as const)]),
      notesLost: false,
      savedPresets: state.presets,
      savedState: state,
      savedTimerUnread: false,
      firstStart: null,
    }
  }

  /** A save has worked: what it saved is stored, and nothing waits for another try (D-176). */
  function recordSaved(save: SaveUnderWay): void {
    ;({ pending, savedPresets, madeUpPomodoro, handedPomodoro, savedState, savedTimerUnread, firstStart, storedNotes, notesLost, writes } = onceSaved(
      { pending, savedPresets, madeUpPomodoro, handedPomodoro, savedState, savedTimerUnread, firstStart, storedNotes, notesLost, writes },
      save,
    ))
    sessionNotes = new Map([...sessionNotes, ...save.sessions.map(({ id, note }) => [id, note] as const)])
    unlisted = [...unlisted, ...save.sessions]
    undecided = new Map([...undecided].filter(([id]) => pending.some((record) => record.id === id)))
    saveFailed = false
    sessionRefused = false
  }

  /**
   * The timer's state gets notes that were read or stored: not a timer step,
   * unless what is written while a name waits changed with them. A timer that
   * is just leaving for another tab gets them too, before it is saved or
   * handed over.
   */
  function changeNotes(change: (state: TimerState) => TimerState): void {
    if (!timer.getSnapshot().loaded) {
      toSave = toSave === null ? null : change(toSave)
      return
    }
    const before = timer.getSnapshot().state.waiting?.text
    absorbing = true
    timer.changeNotes(change)
    absorbing = false
    if (timer.getSnapshot().state.waiting?.text !== before) {
      saveSoon()
    }
  }

  /** What a save's transaction decided about the notes is how they are stored now, and how the timer has them. */
  function takeDecided({ stored, sessionNotes: inSessions, refused, emptied }: NotesDecided): void {
    storedNotes = new Map([...storedNotes, ...stored.map(({ now: note }) => [note.key, note] as const)])
    sessionNotes = new Map([...sessionNotes, ...inSessions])
    emptiedNotes = new Map([...emptiedNotes, ...emptied])
    changeNotes((state) => withStoredNotes(state, { stored, refused }))
  }

  function setStoredNotes(notes: readonly LivingNote[]): void {
    storedNotes = new Map(notes.map((note) => [note.key, note]))
    notesLost = false
    notesStale = false
  }

  /**
   * Living notes that changed with a finished session, here or in another tab
   * (D-179), as they are stored now: the timer gets them, so the next name on
   * the card finds them, and a save doesn't bring the old ones back. What is
   * being typed on the card stays, and goes on in the new text.
   *
   * A task's note never goes with its last session while the task is on the
   * card. Another tab knows only the saved timer, so while this one can't save,
   * it may have emptied the note on this card: then it stays, and is saved again.
   */
  function takeStoredNotes(notes: readonly LivingNote[]): void {
    const state = timerHere()
    const isOnCard = ({ key }: LivingNote): boolean => state !== null && cardNames(state).names.some((name) => nameKey(name) === key)
    const taken = notes.filter((note) => note.text !== '' || note.copiedTo !== null || !isOnCard(note))
    const stored = taken.map((now) => ({ sent: storedNotes.get(now.key) ?? { ...now, text: '', copiedTo: null }, now }))
    storedNotes = new Map([...storedNotes, ...notes.map((note) => [note.key, note] as const)])
    // A session that has a copy of it has exactly this text (D-178).
    sessionNotes = new Map([...sessionNotes, ...notes.flatMap(({ copiedTo, text }) => (copiedTo !== null && sessionNotes.has(copiedTo) ? [[copiedTo, text] as const] : []))])
    changeNotes((current) => withStoredNotes(current, { stored, refused: new Set() }))
    if (taken.length < notes.length) {
      saveSoon()
    }
  }

  /** The notes could be read at last: what was written here is added to them (D-172, D-178), and saved. */
  function takeNotesRead(read: readonly LivingNote[]): void {
    const { state } = timer.getSnapshot()
    const changed = unsavedNotes(state)
    setStoredNotes(read)
    const { follows } = state
    const living = follows === null ? undefined : read.find(({ copiedTo }) => copiedTo === follows)
    if (follows !== null && living !== undefined) {
      sessionNotes = new Map([...sessionNotes, [follows, living.text]])
    }
    changeNotes((current) => withNotesRead(current, read, changed))
    if (notesToSaveNow()) {
      saveSoon()
    }
  }

  /** A session with what was written in its break, if that still waits to be saved and it will take it (decideNotes). */
  function withBreakWrite(session: SessionRecord): SessionRecord {
    const write = writes.find(({ sessionId }) => sessionId === session.id)
    const takes = write !== undefined && sameName(session.taskName, write.name) && ['', write.was, sessionNotes.get(session.id)].includes(session.note)
    return takes ? { ...session, note: write.text } : session
  }

  /** What a task name is looked up in now (D-147, D-178). */
  function earlierTasks(): EarlierTasks {
    const { sessions, tags } = snapshot
    if (sessions === null) {
      return { sessions, tags }
    }
    const all = [...sessions, ...pending, ...unlisted]
    return { sessions: writes.length === 0 ? all : all.map(withBreakWrite), tags }
  }

  /**
   * In the tab with the timer: reads the notes if they couldn't be read
   * before, or if another tab may have changed them (D-179), and looks up a name that waits as soon as the sessions and the
   * notes are both here (D-172, D-178). Never one that is still being typed.
   */
  async function lookUpWaiting(): Promise<void> {
    const target = storage
    if (target === null || !timer.getSnapshot().loaded) {
      return
    }
    if (timer.getSnapshot().state.notesUnread === true) {
      const thisCharge = charge
      const read = await readSavedNotes(target)
      if (read === null || thisCharge !== charge || storage !== target || !timer.getSnapshot().loaded) {
        return
      }
      takeNotesRead(read)
    } else if (notesStale) {
      const thisCharge = charge
      const read = await readSavedNotes(target)
      if (read === null || thisCharge !== charge || storage !== target || !timer.getSnapshot().loaded) {
        return
      }
      notesStale = false
      takeStoredNotes(read.filter((note) => !sameNote(storedNotes.get(note.key), note)))
    }
    const { state } = timer.getSnapshot()
    const earlier = earlierTasks()
    if (state.waiting !== null && !nameUnfinished(state) && canLookUp(state, earlier.sessions)) {
      timer.finishName(earlier)
    }
  }

  /**
   * A stored session took what was written in its break: the other tabs are
   * told, and this one reads the sessions again too. Not at each letter, only
   * once you left the note (D-178).
   */
  async function tellOfBreakWrites(): Promise<void> {
    if (untold && !timer.getSnapshot().inNote) {
      untold = false
      tabCoordinator.sessionSaved()
      await refreshSessions()
    }
  }

  /** Queues a save of everything as it is by then. */
  function saveSoon(): void {
    steps += 1
    enqueue(async () => {
      await saveStep()
    })
  }

  /**
   * Reads the tags from the database again, checks them (D-102) and passes
   * the ones in use on (setTagsInUse). The console names each failed check, never
   * the record. If they can't be read, they are null, and the chosen tag is
   * kept; the console says so once, not at each try.
   */
  async function refreshTags(): Promise<void> {
    const target = storage
    if (target === null) {
      return
    }
    let stored: unknown[]
    try {
      stored = await target.readTags()
    } catch {
      if (storage === target) {
        if (!tagReadFailed) {
          console.warn("Couldn't read the saved tags.")
        }
        tagReadFailed = true
        setTagsInUse(null)
        update({ tagsPending: false })
      }
      return
    }
    if (storage !== target) {
      return // This tab stopped saving meanwhile, so its tags stay unread.
    }
    tagReadFailed = false
    const checked = checkStoredTags(stored)
    for (const { check } of checked.leftOut) {
      // The check's name only: the record itself is never logged (D-102).
      console.warn(`A saved tag was left out: it failed the "${check}" check.`)
    }
    setTagsInUse(tagsInUse(checked.tags))
    update({ tagsPending: false })
  }

  /**
   * Reads the settings from the database again and checks them (D-114): a
   * record that fails is ignored and its setting keeps its default, and the
   * console names the check, never the record. Nothing is written, even for
   * a missing record. If they can't be read, they are null and the last
   * values read stay in effect; the console says so once, not at each try.
   */
  async function refreshSettings(): Promise<void> {
    const target = storage
    if (target === null) {
      return
    }
    let stored: unknown[]
    try {
      stored = await target.readSettings()
    } catch {
      if (storage === target) {
        if (!settingsReadFailed) {
          console.warn("Couldn't read the saved settings.")
        }
        settingsReadFailed = true
        update({ settings: null, settingsPending: false })
      }
      return
    }
    if (storage !== target) {
      return // This tab stopped saving meanwhile, so its settings stay unread.
    }
    settingsReadFailed = false
    const checked = checkStoredSettings(stored)
    for (const { check } of checked.leftOut) {
      // The check's name only: the record itself is never logged (D-114).
      console.warn(`A saved setting was ignored: it failed the "${check}" check.`)
    }
    // The same values keep the same objects, so nothing re-renders for a read that found no change.
    const settings = sameSettings(snapshot.settings, checked.settings) ? snapshot.settings : checked.settings
    const lastReadSettings = sameSettings(snapshot.lastReadSettings, settings) ? snapshot.lastReadSettings : settings
    update({ settings, lastReadSettings, settingsPending: false })
  }

  /** Queues a setting change after the storage work already queued, and settles with what became of it. */
  function changeSetting(name: SettingName, value: boolean): Promise<SettingChangeResult> {
    return new Promise<SettingChangeResult>((resolve) => {
      enqueue(async () => {
        const target = storage
        if (target === null) {
          resolve({ type: 'failed' })
          return
        }
        try {
          await target.saveSetting(settingRecord(name, value, now()))
        } catch {
          resolve({ type: 'failed' }) // Nothing was saved, so nothing changes here either.
          return
        }
        tabCoordinator.settingsChanged()
        // This tab reads them again too, as every other tab does (D-114).
        await refreshSettings()
        resolve({ type: 'applied' })
      })
    })
  }

  /**
   * The tag of the session in progress, from the saved timer record, checked
   * as on load (savedSessionTag). Null when there is no database, or the
   * record can't be read or fails a check; the record is never logged.
   */
  function readSessionTag(): Promise<string | null> {
    return new Promise<string | null>((resolve) => {
      enqueue(async () => {
        const target = storage
        if (target === null) {
          resolve(null)
          return
        }
        try {
          resolve(savedSessionTag(await target.readTimer(), now()))
        } catch {
          resolve(null)
        }
      })
    })
  }

  /**
   * The tags in use now, or null while they can't be read: kept in the
   * snapshot, and given to the timer store, which drops a chosen tag that is
   * no longer in use in the tab running the timer, as a timer step (D-103).
   * A list read also becomes the last one read, which the screen shows names
   * from while they can't be read (D-106); the timer is never given that one.
   */
  function setTagsInUse(tags: readonly Tag[] | null): void {
    if (!sameTags(snapshot.tags, tags)) {
      update(tags === null ? { tags } : { tags, lastReadTags: tags })
    }
    timer.setTagsInUse(tags)
  }

  /** Queues a tag change after the storage work already queued, and settles with what became of it. */
  function changeTag(rule: TagRule, adds = false): Promise<TagChangeResult> {
    return new Promise<TagChangeResult>((resolve) => {
      enqueue(async () => {
        resolve(await runTagChange(rule, adds))
      })
    })
  }

  /**
   * Runs a tag change in one transaction (D-103): the rule runs against the
   * tags stored at that moment, checked as on any read (without logging
   * again), never against this tab's copy. A delete that drops the chosen tag
   * in the tab running the timer saves the timer step with it. Once saved,
   * the other tabs are told and this tab's tags follow; a refusal also brings
   * this tab's tags up to what is stored, as the rule saw them. `adds`: the
   * rule adds a tag.
   */
  async function runTagChange(rule: TagRule, adds: boolean): Promise<TagChangeResult> {
    const target = storage
    if (target === null) {
      return { type: 'failed' }
    }
    if (savedTimerUnread && firstStart !== null) {
      await endUnreadTimer(target) // A delete may save the timer with it, so the saved one is ended first (D-176).
    }
    const decided: { value?: { readonly change: TagChange; readonly inUse: readonly Tag[]; readonly drop: TagDrop | null } } = {}
    try {
      await target.changeTags((stored) => {
        const checked = checkStoredTags(stored)
        const change = rule(checked.tags, now())
        const saving = change.ok && change.changed
        const inUse = tagsInUse(change.ok ? change.tags : checked.tags)
        const drop = saving ? droppingChosenTag(inUse) : null
        decided.value = { change, inUse, drop }
        underWay = drop?.prepared.save ?? null
        return { tag: saving ? change.tag : null, step: drop?.prepared.step ?? null }
      })
    } catch {
      underWay = null
      update(savingNow())
      return { type: 'failed' } // Nothing was saved, so nothing changes here either.
    }
    underWay = null
    const { value } = decided
    if (value === undefined) {
      return { type: 'failed' } // Not reached: the transaction always runs `decide` before it commits.
    }
    const { change, inUse, drop } = value
    if (!change.ok) {
      if (storage === target) {
        setTagsInUse(inUse)
      }
      return { type: 'refused', message: change.error }
    }
    if (change.changed) {
      tabCoordinator.tagsChanged()
      const { made, added } = snapshot.tagChanges
      update({ tagChanges: { made: made + 1, added: adds ? added + 1 : added } })
    }
    const before = timer.getSnapshot().kept
    if (storage === target) {
      setTagsInUse(inUse)
    } else if (drop !== null) {
      // The connection closed while this was being saved. It is saved, so the timer drops the tag here too.
      timer.setTagsInUse(inUse)
      timer.setTagsInUse(null)
    }
    if (drop !== null) {
      await savedWithTag(drop, before)
    }
    return { type: 'applied', tag: change.tag }
  }

  /**
   * In the tab running the timer, the timer step that drops a deleted chosen
   * tag, to save in the tag's own transaction (D-103), with every session and
   * preset not saved yet, as saveStep would save it (D-86, D-93). Null when
   * the chosen tag stays, or the timer doesn't run here, or must not be saved
   * yet because the saved one couldn't be read (D-176): then only the tag is
   * deleted. Changes nothing: the timer drops the tag only once the
   * transaction has committed.
   */
  function droppingChosenTag(inUse: readonly Tag[]): TagDrop | null {
    const { kept: state, loaded } = timer.getSnapshot()
    if (!loaded || (savedTimerUnread && firstStart === null)) {
      return null
    }
    const dropped = dropMissingTag(state, inUse)
    if (dropped === state) {
      return null
    }
    return { base: state, prepared: preparedStep(dropped) }
  }

  /**
   * A tag delete saved a timer step with it, and the timer store has now
   * dropped the tag too (setTagsInUse). If it dropped it from the very state the
   * step was made from, that is what was saved, so the step isn't saved
   * again; if the timer moved on meanwhile, the next save writes the latest
   * state. Either way the sessions, presets and notes saved with it are saved.
   */
  async function savedWithTag({ base, prepared }: TagDrop, before: TimerState): Promise<void> {
    recordSaved(prepared.save)
    if (before === base && timer.getSnapshot().kept !== before) {
      savedSteps = steps
    }
    await afterSaved(prepared)
  }

  /** What follows once a timer step is saved: the timer has the notes as they are stored, and the other tabs hear of a session. */
  async function afterSaved({ save, decided }: PreparedStep): Promise<void> {
    const notes = decided()
    if (notes !== null) {
      takeDecided(notes)
    }
    update(savingNow())
    // Besides the ones saved now, only a session that took what was written in its break is among them.
    const wroteIn = notes?.sessions.filter(({ id }) => !save.sessions.some((saved) => saved.id === id)) ?? []
    untold ||= wroteIn.length > 0
    putNotesInList(wroteIn) // An open row shows it at once (D-179), with no read.
    if (save.sessions.length > 0) {
      untold = false
      tabCoordinator.sessionSaved()
      await refreshSessions()
      await requestPersistence()
      return
    }
    await tellOfBreakWrites()
    await lookUpWaiting()
  }

  /**
   * What counts as on the card (D-179): what the timer holds in the tab that
   * runs it, and what the saved timer (`record`) holds in any other. In a tab
   * that couldn't read the saved timer yet, both.
   */
  function cardNow(record: unknown): CardNames {
    const state = timerHere()
    if (state !== null && !savedTimerUnread) {
      return cardNames(state)
    }
    const stored = cardNamesIn(record, now())
    if (state === null) {
      return stored
    }
    const here = cardNames(state)
    return { names: [...here.names, ...stored.names], sharesNote: here.sharesNote ?? stored.sharesNote }
  }

  /** The timer this tab runs, or has just given away and is still saving. */
  function timerHere(): TimerState | null {
    const { kept: state, loaded } = timer.getSnapshot()
    return loaded ? state : toSave
  }

  /** `change`, with what was written in a note that said `noteFrom` done to what the note says now. */
  function askedOf(note: string, change: SessionChange, noteFrom: string | undefined): SessionChange {
    return noteFrom === undefined || change.note === undefined ? change : { ...change, note: rebasedNote(note, noteFrom, change.note, true) }
  }

  /**
   * Changes a finished session in one transaction (D-148): changedSession runs
   * against the record stored at that moment, and the rules for its task's
   * living note against the sessions, the notes and the card stored then
   * (D-179): both are saved, or neither. Once saved, the other tabs are told
   * that the saved sessions changed, in the message a new session sends (it
   * carries nothing), and this tab reads them again too.
   *
   * With `noteFrom`, it is what was written in a row's note that said that:
   * then nobody reads all sessions for it, and the others are told once you
   * leave the note (leaveSessionNote).
   */
  async function runSessionChange(sessionId: string, change: SessionChange, noteFrom?: string): Promise<SessionChangeResult> {
    if (isWaiting(sessionId)) {
      await saveStep() // It may only just have ended.
      if (isWaiting(sessionId)) {
        return changeWaiting(sessionId, change, noteFrom)
      }
    }
    const target = storage
    if (target === null) {
      return { type: 'failed' }
    }
    const decided: { value?: ChangedSession | null; before?: SessionRecord; after?: SessionRecord; notes?: NotesWithChange } = {}
    const emptied = emptiedNotes.get(sessionId)
    const notes: NotesWithSession = {
      needs: () => {
        const { before, after } = decided
        return before === undefined || after === undefined
          ? { noteKeys: [], sessions: 'none', timer: false }
          : neededAround(before, after, emptied, timerHere() === null || savedTimerUnread)
      },
      decide: (around) => {
        const { before, after } = decided
        if (before === undefined || after === undefined) {
          return []
        }
        const others = countingNamed([...around.sessions, ...pending], [before.taskName, after.taskName]).filter(({ id }) => id !== sessionId)
        decided.notes = notesWithChange(before, after, { others, notes: checkStoredNotes(around.notes).notes, card: cardNow(around.timer), emptied: emptied ?? null }, now())
        return decided.notes.notes
      },
    }
    try {
      await target.changeSession(
        sessionId,
        (stored) => {
          const before = stored === undefined ? null : checkSessionRecord(stored)
          const value = stored === undefined || before === null ? null : before.ok ? changedSession(stored, askedOf(before.value.note, change, noteFrom), now()) : before
          decided.value = value
          if (value?.ok !== true || value.record === null || before?.ok !== true) {
            return null
          }
          decided.before = before.value
          decided.after = value.session
          return value.record
        },
        notes,
      )
    } catch {
      return { type: 'failed' } // Nothing was saved, so nothing changes here either.
    }
    const { value } = decided
    if (value === undefined) {
      return { type: 'failed' } // Not reached: the transaction always runs `decide` before it commits.
    }
    if (value === null) {
      return { type: 'refused', reason: 'unknown' }
    }
    if (!value.ok) {
      return { type: 'refused', reason: value.check }
    }
    if (value.record === null) {
      return { type: 'unchanged' }
    }
    const { session } = value
    noteEmptied(session, decided.notes?.emptied ?? null)
    if (session.note !== decided.before?.note) {
      followRowNote(session, decided.before?.note ?? '', decided.notes?.notes ?? [])
    }
    takeStoredNotes(decided.notes?.notes ?? [])
    if (noteFrom !== undefined) {
      untoldNote = true
      putNotesInList([session])
      return { type: 'applied', session }
    }
    putInList(session) // At once: with years of sessions, reading them all takes a moment.
    untoldNote = false
    tabCoordinator.sessionSaved()
    await refreshSessions()
    return { type: 'applied', session }
  }

  /**
   * The note of a session was changed in its row: is the one on the card the
   * same one, because its break is on? It is if a living note changed with it,
   * or if the card has it while its name waits. Then what is written on the
   * card still goes to that session, else not any more (D-179).
   */
  function followRowNote(session: SessionRecord, was: string, changed: readonly LivingNote[]): void {
    const state = timerHere()
    if (state === null) {
      return
    }
    const isWaitingCard = withRowNote(state, session, was) !== state
    if (isWaitingCard) {
      sessionNotes = new Map([...sessionNotes, [session.id, session.note]])
    }
    if (isWaitingCard || !changed.some(({ copiedTo }) => copiedTo === session.id)) {
      changeNotes((current) => (isWaitingCard ? withRowNote(current, session, was) : withoutFollowing(current, session.id)))
    }
  }

  function isWaiting(sessionId: string): boolean {
    return pending.some(({ id }) => id === sessionId)
  }

  /** Keeps the living note that was emptied with a deleted session, for Undo; one that is back needs none. */
  function noteEmptied({ id, deleted }: SessionRecord, note: LivingNote | null): void {
    if (note !== null) {
      emptiedNotes = new Map([...emptiedNotes, [id, note]])
    } else if (!deleted && emptiedNotes.has(id)) {
      emptiedNotes = new Map([...emptiedNotes].filter(([other]) => other !== id))
    }
  }

  /**
   * Changes a session that finished here and can't be saved (D-179), in
   * memory: it is saved, or handed over, like that, once. What was written in
   * its break is part of it by now. Its note and the living one change
   * together at once. What a new name or a delete does to the living note, and
   * what is written after it, waits for the save, which can read the other
   * sessions (noteSaving.ts); but the card counts as it is now: if the task is
   * on it, its note stays, wherever the card goes until then.
   */
  function changeWaiting(sessionId: string, change: SessionChange, noteFrom: string | undefined): SessionChangeResult {
    const { sessions } = withBreakWrites(pending, writes)
    const before = sessions.find(({ id }) => id === sessionId)
    if (before === undefined) {
      return { type: 'refused', reason: 'unknown' }
    }
    const value = changedSession(before, askedOf(before.note, change, noteFrom), now())
    if (!value.ok) {
      return { type: 'refused', reason: value.check }
    }
    if (value.record === null) {
      return { type: 'unchanged' }
    }
    const { session } = value
    pending = pending.map((record) => (record.id === sessionId ? session : record))
    writes = writes.filter((write) => write.sessionId !== sessionId)
    const state = timerHere()
    const isOnCard = (name: string): boolean => state !== null && cardNames(state).names.some((other) => sameName(other, name))
    const earlier = undecided.get(sessionId)
    const isSettled = earlier === undefined && (sameName(before.taskName, session.taskName) || isOnCard(before.taskName))
    const first: WaitingChange = {
      sessionId,
      was: isSettled ? session.taskName : (earlier?.was ?? before.taskName),
      note: earlier?.note ?? before.note,
      empties: session.deleted && (before.deleted ? earlier?.empties === true : !isOnCard(session.taskName)),
    }
    const isUndecided = first.was !== session.taskName || first.empties
    undecided = new Map([...[...undecided].filter(([id]) => id !== sessionId), ...(isUndecided ? [[sessionId, first] as const] : [])])
    // Not knowing the stored notes, a living one that isn't here may say something else.
    const isKnown = state?.notesUnread !== true || livingNoteOf(state.notes, session.taskName) !== undefined
    if (state !== null && isKnown && !isUndecided && !session.deleted && (session.note !== first.note || session.taskName !== before.taskName)) {
      const others = sessions.filter(({ id, deleted }) => id !== sessionId && !deleted)
      const around = { others, notes: state.notes, card: cardNames(state), emptied: null }
      const { notes } = notesWithChange({ ...session, taskName: isSettled ? before.taskName : session.taskName, note: first.note }, session, around, now())
      if (withRowNote(state, session, first.note) === state) {
        changeNotes((current) => withNotesAround(current, current.notes, notes.reduce(withNote, current.notes)))
      }
      if (session.note !== first.note) {
        followRowNote(session, first.note, notes)
      }
    } else if (session.note !== before.note) {
      followRowNote(session, before.note, [])
    }
    if (storage === null) {
      steps += 1 // For the next save there is.
    } else {
      saveSoon()
    }
    update(savingNow())
    return { type: 'applied', session }
  }

  /** The list, and every number, with a session as it is saved now: until the next read, which the caller asks for. */
  function putInList(session: SessionRecord): void {
    const { sessions } = snapshot
    if (sessions === null) {
      return
    }
    const isListed = sessions.some(({ id }) => id === session.id)
    const others = isListed ? sessions.map((other) => (other.id === session.id ? session : other)) : [...sessions, session]
    const next = others.filter(({ deleted }) => !deleted)
    update({ sessions: next, ...todayFrom(next, timer.getSnapshot().view.today) })
  }

  /** The list with these sessions as their notes are saved now (D-179). No number is worked out from a note. */
  function putNotesInList(changed: readonly SessionRecord[]): void {
    const { sessions } = snapshot
    if (sessions === null || changed.length === 0) {
      return
    }
    const now = new Map(changed.map((session) => [session.id, session]))
    update({ sessions: sessions.map((session) => now.get(session.id) ?? session) })
    unlisted = unlisted.map((session) => now.get(session.id) ?? session)
  }

  /** You left the note of a finished session: the other tabs are told of what was saved there (D-179). */
  async function tellOfSessionNotes(): Promise<void> {
    if (untoldNote) {
      untoldNote = false
      tabCoordinator.sessionSaved()
    }
  }

  /**
   * The living notes that pass their checks, or null if they can't be read.
   * The console never says more than that, once until a read works, or a
   * check's name.
   */
  async function readSavedNotes(target: LogbookStorage): Promise<readonly LivingNote[] | null> {
    let stored: unknown[]
    try {
      stored = await target.readNotes()
    } catch {
      if (!notesReadFailed) {
        console.warn("Couldn't read the saved notes.")
      }
      notesReadFailed = true
      return null
    }
    notesReadFailed = false
    const { notes, failedChecks } = checkStoredNotes(stored)
    for (const check of failedChecks) {
      console.warn(`A saved note was left out: it failed the "${check}" check.`)
    }
    return notes
  }

  /** Checks one living note as it would be read back, and saves it. */
  async function saveCheckedNote(name: string, text: string): Promise<NoteSaveResult> {
    const target = storage
    if (target === null) {
      return { type: 'failed' }
    }
    const checked = checkNoteRecord(livingNote(name, text, now()))
    if (!checked.ok) {
      return { type: 'refused', check: checked.check }
    }
    try {
      await target.saveNote(checked.value)
    } catch {
      return { type: 'failed' }
    }
    return { type: 'applied' }
  }

  /** Queues storage work after what is already queued, and settles with its result. */
  function queued<T>(task: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve) => {
      enqueue(async () => {
        resolve(await task())
      })
    })
  }

  /**
   * Reads every saved session again (D-135), keeps those that pass the
   * session checks (usableSessions, D-127), and works the timer's numbers
   * out from them (todayFrom) for the date the timer shows now. Records
   * that fail stay stored and are left out of every number; the console says
   * how many and which checks, never a record (warnLeftOut). If the read
   * fails, a first one or a later one, the list and every number are hidden
   * (D-171), until the next save, message, take-over or Try again reads them.
   * The console says so once, not at each try, and again only after a read
   * that works (D-135, as for the tags). A task name that waits is looked up
   * in them (D-172).
   */
  async function refreshSessions(): Promise<void> {
    await readSessionsAgain()
    await lookUpWaiting()
  }

  async function readSessionsAgain(): Promise<void> {
    const target = storage
    if (target === null) {
      return
    }
    let records: unknown[]
    try {
      records = await target.readSessions()
    } catch {
      if (storage === target) {
        if (!sessionReadFailed) {
          console.warn("Couldn't read the saved sessions.")
        }
        sessionReadFailed = true
        update({ ...SESSIONS_UNREAD, sessionsPending: false })
      }
      return
    }
    if (storage !== target) {
      return // This tab stopped saving meanwhile, so the sessions stay hidden.
    }
    sessionReadFailed = false
    unlisted = []
    const { sessions, failedChecks } = usableSessions(records)
    warnLeftOut(leftOutWarning(failedChecks))
    // Today as of now: a date change while the read ran is already in the view.
    update({ sessions, sessionsPending: false, ...todayFrom(sessions, timer.getSnapshot().view.today) })
  }

  /**
   * One console warning per page load for the records a read left out
   * (D-135), and another only when their count or check names change, so a
   * broken record doesn't warn at every save. The words come from the check
   * names alone, never a record.
   */
  function warnLeftOut(warning: string | null): void {
    if (warning !== null && warning !== lastLeftOut) {
      console.warn(warning)
    }
    lastLeftOut = warning
  }

  /**
   * Saves the latest timer state, every session not saved yet and every
   * preset and note changed since the last save, in one transaction (D-86,
   * D-93, D-178), if there is a step not saved yet. On failure nothing is saved, and the next
   * step or Try again tries again with whatever there is by then; the page
   * says so until a save has worked (D-176). Settles with false if there was
   * a step to save and it couldn't be saved.
   *
   * While the saved timer couldn't be read, nothing on the card is saved
   * before the first Start, only sessions that wait (one that was handed to
   * this tab, say). From that Start on, the saved timer is ended first.
   */
  async function saveStep(): Promise<boolean> {
    const target = storage
    if (toSave === null || steps === savedSteps) {
      return true
    }
    if (target === null) {
      return false
    }
    await endUnreadTimer(target)
    // Taken now, just before the save, with whatever was done to the card meanwhile.
    const state = toSave
    const upTo = steps
    if (savedTimerUnread && firstStart === null) {
      await saveWaitingSessions(target)
      return false
    }
    const tag = tagToPutBack ? snapshot.lastReadTags?.find(({ id }) => id === state.tagId) : undefined
    const prepared = preparedStep(state, tag)
    underWay = prepared.save
    try {
      await target.saveStep(prepared.step)
    } catch {
      saveHasFailed(prepared.save)
      return false
    }
    underWay = null
    recordSaved(prepared.save)
    savedSteps = upTo
    tagToPutBack = false
    if (tag !== undefined) {
      tabCoordinator.tagsChanged()
    }
    await afterSaved(prepared)
    return true
  }

  function saveHasFailed({ sessions }: SaveUnderWay): void {
    underWay = null
    saveFailed = true
    sessionRefused = sessions.length > 0
    update(savingNow())
  }

  /** While nothing on the card may be saved, because the saved timer couldn't be read (D-176): saves the sessions that wait, if there are any. */
  async function saveWaitingSessions(target: LogbookStorage): Promise<void> {
    const { sessions, others } = withBreakWrites(pending, writes)
    if (sessions.length === 0) {
      saveFailed = false // Nothing here may be saved yet.
      update(savingNow())
      return
    }
    const left = new Set(others.map(({ sessionId }) => sessionId))
    const save: SaveUnderWay = { state: null, sessions, notes: [], writes: writes.filter(({ sessionId }) => !left.has(sessionId)) }
    underWay = save
    try {
      await target.saveSessions(sessions)
    } catch {
      saveHasFailed(save)
      return
    }
    underWay = null
    recordSaved(save)
    update(savingNow())
    tabCoordinator.sessionSaved()
    await refreshSessions()
    await requestPersistence()
  }

  /**
   * The saved timer couldn't be read when this tab took the timer, and a
   * session has been started here since: reads it once more, and if that
   * works, ends it at that Start (D-172, D-176). Its session, if it counts,
   * waits with the others from then on, so a save that fails doesn't end it a
   * second time. If it still can't be read, the next save replaces it.
   */
  async function endUnreadTimer(target: LogbookStorage): Promise<void> {
    const startedAt = firstStart
    if (!savedTimerUnread || startedAt === null) {
      return
    }
    const stored = await readStoredTimer(target)
    if (stored === null) {
      return
    }
    const { saved } = checkedStored(stored)
    if (saved !== null) {
      // Its session gets the note as it is stored, without what was written on this card since.
      const notesThen = toSave?.notesUnread === true ? null : [...storedNotes.values()]
      const ended = endSavedTimer(saved, startedAt, newId, notesThen)
      pending = ended === null ? pending : [ended, ...pending]
      changeNotes((state) => ({ ...state, notes: notesOfEndedTimer(saved, ended, state, storedNotes, now()) }))
    }
    savedTimerUnread = false
    firstStart = null
    savedState = null
  }

  /**
   * D-83: only right after a successful save, ask the browser to keep this
   * site's data under storage pressure, unless that's unsupported, already
   * granted, or was asked less than 30 days ago. The answer changes nothing.
   */
  async function requestPersistence(): Promise<void> {
    const manager = storageManager
    const target = storage
    if (target === null || manager?.persist === undefined) {
      return
    }
    try {
      if (manager.persisted !== undefined && (await manager.persisted())) {
        return
      }
      const last = await target.persistRequestedAt()
      const at = now()
      if (last !== null && at - last < PERSIST_RETRY_MS) {
        return
      }
      // Kept first, so a second save while Firefox's prompt is still open doesn't ask again.
      await target.setPersistRequestedAt(at)
      // Not awaited: Firefox waits for the user's answer, and the next save mustn't wait with it.
      manager.persist().catch(() => {
        // Refused or failed: the app works the same either way.
      })
    } catch {
      // Same: no request this time; the next save tries again.
    }
  }

  function onTimerChange(): void {
    // Only ever what is kept: a new preset nobody touched is in no write, and nothing here knows of it (D-177).
    const { kept: state, view, records, loaded, endCount, lastEnd, inNote } = timer.getSnapshot()
    const fresh = records.slice(taken)
    taken = records.length
    // A step is a change of state while the timer runs here. Loading or unloading the timer is not one, nor is getting the notes as they are stored.
    const stepped = loaded && lastLoaded && !replacing && !absorbing && state !== lastState
    if (stepped && state.presetId !== lastState.presetId && lastState.presetId !== unknownPresetId) {
      unknownPresetId = null // Another preset was chosen here.
    }
    const started = stepped && lastState.timer.countdown.status === 'idle' && state.timer.countdown.status !== 'idle'
    lastState = state
    lastLoaded = loaded
    if (loaded) {
      toSave = state
    }
    const newDay = view.today !== lastToday
    lastToday = view.today
    const leftNote = lastInNote && !inNote
    lastInNote = inNote

    const { mode, countdown } = state.timer
    if (loaded && savedTimerUnread && firstStart === null && mode === 'focus' && countdown.status !== 'idle') {
      firstStart = countdown.startedAt // The saved timer ends then, if this tab never gets to read it (D-172).
    }
    if (stepped) {
      steps += 1
    }
    if (fresh.length > 0) {
      pending = [...pending, ...fresh]
    }
    if (loaded) {
      noteBreakWrite(state)
    }
    if (endCount !== lastEndCount) {
      lastEndCount = endCount
      pauseEnd = pauseEndOf(lastEnd) ?? pauseEnd
    }
    if (started) {
      pauseEnd = null
    }
    if (stepped || fresh.length > 0) {
      // That the last timer couldn't be restored is said until the next Start (spec 3.2, D-87, D-176): a letter typed in the task name is a step too.
      update({ ...(started ? { restoreFailed: false } : {}), ...savingNow() })
    }
    if (snapshot.status !== 'ready') {
      return // Nothing can be saved or read here: what waits is kept for Try again and Use here (D-172, D-176).
    }
    const { sessions } = snapshot
    if (newDay && sessions !== null) {
      // From the list in memory, with no new read (D-135): nothing was saved, only the date moved on.
      update(todayFrom(sessions, view.today))
    }
    if (stepped) {
      enqueue(async () => {
        await saveStep()
      })
    }
    if (leftNote) {
      enqueue(tellOfBreakWrites)
    }
  }

  /**
   * What is written in a break goes to the session that just ended too
   * (D-178): kept here until a save, with that session if it still waits, or
   * else into the stored one, if that one takes it.
   */
  function noteBreakWrite(state: TimerState): void {
    const { follows, taskName } = state
    const note = follows === null ? null : noteOfCard(state)
    if (follows === null || note === null || note.copiedTo !== follows) {
      return
    }
    const waits = pending.find(({ id }) => id === follows)
    if (waits !== undefined && (waits.deleted || !sameName(waits.taskName, taskName))) {
      return // Another task's note by now, or no session's any more (D-179). For a stored session the save finds that out (noteSaving.ts).
    }
    const last = writes.find(({ sessionId }) => sessionId === follows)?.text ?? waits?.note ?? sessionNotes.get(follows) ?? ''
    // While a name waits, what was written since comes without the spaces at its end (writtenSince).
    if (note.text !== last && !(state.waiting !== null && note.text === last.trimEnd())) {
      const write: BreakWrite = { sessionId: follows, name: taskName, text: note.text, was: sessionNotes.get(follows) ?? '' }
      writes = [...writes.filter(({ sessionId }) => sessionId !== follows), write]
    }
  }

  return {
    getSnapshot: () => snapshot,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    start: () => {
      const thisRun = ++runs
      run = thisRun
      const unsubscribe = timer.subscribe(onTimerChange)
      onTimerChange() // Anything the timer did before this start.
      enqueue(() => openStorage(thisRun))
      // May take the timer at once (no Web Locks); its load is queued after the open.
      const stopTabs = tabCoordinator.start()
      return () => {
        if (run === thisRun) {
          run = 0
        }
        stopTabs()
        unsubscribe()
        enqueue(async () => {
          storage?.close()
          storage = null
        })
      }
    },
    askForTimer: () => tabCoordinator.askForTimer(),
    tryAgain,
    addTag: (name) => changeTag((tags, at) => addTagRule(tags, name, newId(), at), true),
    renameTag: (tagId, name) => changeTag((tags, at) => renameTagRule(tags, tagId, name, at)),
    deleteTag: (tagId) => changeTag((tags, at) => deleteTagRule(tags, tagId, at)),
    undeleteTag: (tagId) => changeTag((tags, at) => undeleteTagRule(tags, tagId, at)),
    changeSession: (sessionId, change) => queued(() => runSessionChange(sessionId, change)),
    writeSessionNote: (sessionId, from, text) => queued(() => runSessionChange(sessionId, { note: text }, from)),
    leaveSessionNote: () => enqueue(tellOfSessionNotes),
    readNotes: () => queued(async () => (storage === null ? null : readSavedNotes(storage))),
    saveNote: (name, text) => queued(() => saveCheckedNote(name, text)),
    earlierTasks,
    readSessionTag,
    changeSetting,
    markNotificationsAsked: () => {
      update({ notificationsAsked: true })
      enqueue(async () => {
        const target = storage
        if (target === null) {
          return
        }
        try {
          await target.setNotificationsAskedAt(now())
        } catch {
          console.warn("Couldn't save when notifications were asked for.")
        }
      })
    },
    settled: async () => {
      let current: Promise<void>
      do {
        current = work
        await current
      } while (current !== work)
    },
  }
}
