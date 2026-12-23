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
 *   can't be opened at all, a fresh timer is loaded and nothing is saved.
 * - The presets are read with the saved timer, each time this tab takes the
 *   timer, and checked before use (D-91): one that fails is left out; if
 *   none in use is left, Pomodoro is used and saved again. The console names
 *   the failed check, never the record.
 * - A saved timer that fails a check is deleted; a fresh timer is loaded, and
 *   the page says "Couldn't restore the last timer." until the next Start.
 *   The console names the failed check, never the record (D-87).
 * - At each timer step (a change of the timer's state: start, pause, resume,
 *   stop, skip, discard, a saved edit, a preset change, a run ending), the
 *   timer record, any counted session not saved yet and any preset changed
 *   since the last save are saved in one transaction (D-86, D-93). Ticks
 *   save nothing. If the save fails, the timer keeps going, a session waiting
 *   to be saved is reported in words, and everything is tried again at the
 *   next step. If the page closes first, that session is lost (D-85).
 * - Use here in another tab (D-81): the timer is taken out of the store (the
 *   Timer page shows the notice, which closes any popover or prompt without
 *   applying it), saved, and the lock is let go. If it can't be saved and
 *   something here is unsaved, the timer, the sessions still waiting and the
 *   presets changed since the last save go to the other tab in the hand-over
 *   message instead (D-89, D-93). Unsaved means a finished session, a changed
 *   preset, or a timer that a reload wouldn't bring back as it is here, so
 *   not a one-off length (sameOnReload); and always the timer, once the
 *   browser has closed or cleared the database. With nothing unsaved, nothing
 *   is sent, and the other tab reads the saved timer (D-172).
 * - A tab that never read the saved timer (its database couldn't be opened, or
 *   the read failed) can't know what is saved, so it never puts its own timer
 *   over it at Use here (D-172). With no session started here, it sends no
 *   timer, only the presets added here. With one, it sends its timer, every
 *   session finished here (kept in memory for this; the page says nothing of
 *   them) and the moment the first one was started. The Pomodoro it made up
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
 *   another tab, or the browser), this tab stops saving: the status says
 *   "Not saving" and asks for a reload, and a session that ends afterwards
 *   is reported as not saved. The timer carries on; nothing reloads by itself.
 * - A tab whose connection closed for a newer version, or whose database
 *   turns out to be newer than it can open, is out of date (D-95): the
 *   status is the same as stepping aside, and the tab never takes the timer.
 *   One running the timer keeps it until Use here; any other, including one
 *   whose timer hasn't been loaded yet, stops waiting for it, and the Timer
 *   page asks for a reload.
 * - Every saved session is read in one go (D-135), in every tab, since the
 *   Stats page works in every tab (D-81): when the database opens, after this
 *   tab saves a session, when another tab says it saved one (the data-free
 *   session_saved message, D-82), and when this tab takes the timer over (a
 *   frozen page may have missed messages). The records are checked
 *   (usableSessions, D-127): one that fails stays stored and is left out of
 *   every number, and the console says how many and which checks, once per
 *   page load and again only when that changes, never a record. A read that
 *   fails keeps the last list and numbers, and the console says "Couldn't
 *   read the saved sessions." once, until a read works. The checked list is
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
 * - Living notes (D-147) can be read, each one checked like the other records,
 *   and saved one at a time. Nothing in the app does that yet: when a note is
 *   written, copied, moved or cleared comes in slice R6.
 * - Settings (D-114) follow the tags: read in every tab when the database
 *   opens (before the timer loads, so the shortcuts setting is known), and
 *   again whenever a tab says they changed. Each record is checked; one that
 *   fails is ignored and its setting keeps its default, the record stays
 *   stored, and the console names the check, never the record. A missing
 *   record means the default and is never written. While they can't be
 *   read, the snapshot keeps the last values read. A change is saved in one
 *   transaction, then every other tab is told, with no data, and this tab
 *   reads them again too.
 *
 * - When the notification permission was asked for (D-113) is kept in the
 *   meta store. It is read each time this tab takes the timer, before the
 *   timer loads, so whether Start should ask is known at once, in memory,
 *   when Start is pressed. Asking marks it in memory at once, then saves it.
 *
 * Storage work runs one task at a time, in order, so a save, a load, a read
 * of the sessions and a persistent storage request never overlap.
 */

import { APP_NAME } from '../appName.ts'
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
import { POMODORO_ID } from '../timer/defaults.ts'
import { checkNoteRecord, checkStoredNotes, type LivingNote, livingNote, type NoteCheck } from '../timer/notes.ts'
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
} from '../timer/tags.ts'
import { dropMissingTag, type TimerState } from '../timer/timer.ts'
import type { TimerStore } from '../timer/timerStore.ts'
import { checkSessionRecord, type SessionCheck } from '../timer/validation.ts'
import type { ClosedReason, LogbookStorage, StepToSave } from './db.ts'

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
  /** A save failed; it is tried again at the next timer step. */
  | 'retrying'
  /** This tab has stopped saving (stepped aside, or closed by the browser), so it never will be. */
  | 'stopped'

export interface SessionLogSnapshot {
  readonly status: StorageStatus
  /**
   * Every saved session that passes the session checks and isn't deleted
   * (usableSessions, D-127, D-148), as last read, in every tab (D-135): what every number is built
   * from (the timer's numbers here, and the Stats page). Null while the
   * saved sessions can't be read: the database is opening, can't be opened,
   * or this tab has stopped saving or is out of date. Null hides every number
   * built from it.
   */
  readonly sessions: readonly SessionRecord[] | null
  /**
   * True until the first read of the sessions has settled, whether it worked
   * or failed, or the database is known not to open (unavailable, stepped
   * aside, out of date, a newer database); never true again after that, as
   * tagsPending. While the database opens and that read is under way, the
   * Stats page shows only its title, so "Stats can't be shown" never flashes
   * at a normal load (D-134).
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
  /** Why a counted session isn't saved, or null when there is none (or nothing tries to save). */
  readonly unsaved: Unsaved | null
  /** The saved timer couldn't be restored, so a fresh one was loaded; true until the next Start (spec 3.2, D-87). */
  readonly restoreFailed: boolean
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
  readonly timer: Pick<TimerStore, 'getSnapshot' | 'subscribe' | 'load' | 'unload' | 'setTagsInUse'>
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
   * Changes a finished session's task name, tag, note or deleted flag
   * (D-148), from any tab: any of the four, and nothing else, whatever else
   * `change` holds. Runs after the storage work queued so far, in one
   * transaction that checks the stored record and the new values. Setting
   * `deleted` back to false is Undo. Settles with what became of it.
   */
  readonly changeSession: (sessionId: string, change: SessionChange) => Promise<SessionChangeResult>
  /**
   * Every living note that passes its checks (D-147), emptied ones included,
   * which count as none (noteFor, D-173); null while they can't be read. One
   * that fails stays stored, and the console names the check, never the note.
   */
  readonly readNotes: () => Promise<readonly LivingNote[] | null>
  /** Saves the living note of the task `name`, replacing the one it has. An empty text is a deleted note (D-173). */
  readonly saveNote: (name: string, text: string) => Promise<NoteSaveResult>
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

/** The words for storage on the page. */
export const STORAGE_WORDS = {
  saveFailed: "Couldn't save this session in this browser. Trying again at the next step.",
  stoppedSaving: "This session wasn't saved because this tab has stopped saving. Reload it to save new sessions.",
  restoreFailed: "Couldn't restore the last timer.",
  upgradeBlocked: `Close other ${APP_NAME} tabs to finish updating.`,
  /** For screen readers, once the spinner shows. */
  loading: 'Loading the timer.',
} as const

/**
 * Reading the saved timer is normally too quick to notice (D-88), so the
 * Timer page shows a spinner only if it takes longer than this.
 */
export const SPINNER_AFTER_MS = 300

/** The message under the card for a session that isn't saved, or null for none. */
export function unsavedMessage(unsaved: Unsaved | null): string | null {
  if (unsaved === 'retrying') {
    return STORAGE_WORDS.saveFailed
  }
  return unsaved === 'stopped' ? STORAGE_WORDS.stoppedSaving : null
}

/**
 * The message under the Today page's card, or null for none. Never two at once:
 * a session that isn't saved comes first (D-85), then a saved timer that
 * couldn't be restored (D-87), then that this tab isn't saving at all, which
 * is said only in the tab that runs the timer.
 */
export function timerPageMessage(log: Pick<SessionLogSnapshot, 'status' | 'unsaved' | 'restoreFailed'>, phase: TimerPagePhase): string | null {
  const session = unsavedMessage(log.unsaved)
  if (session !== null || phase !== 'ready') {
    return session
  }
  if (log.restoreFailed) {
    return STORAGE_WORDS.restoreFailed
  }
  const { saving, tooltip } = deviceStatus(log.status)
  return saving ? null : tooltip
}

/**
 * What the Timer page shows (D-81, D-88, D-95):
 * - `upgrading`: the database upgrade waits for an older tab: "Close other Wellspent tabs to finish updating."
 * - `out_of_date`: a newer version runs in another tab, so this tab never takes the timer: the reload message with Reload tab.
 * - `elsewhere`: another tab runs the timer: the notice with Use here.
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

/** Has this tab stopped saving for good (until it is reloaded)? */
function hasStoppedSaving(status: StorageStatus): boolean {
  return status === 'stepped_aside' || status === 'closed_by_browser'
}

/**
 * Whether sessions are being saved here (D-57, D-85): `saving`, and in words.
 * Only the longer sentence shows for now, under the Today page's card while
 * this tab isn't saving (timerPageMessage); the label comes back on the
 * Settings page (slice R9).
 */
export function deviceStatus(status: StorageStatus): {
  readonly label: string
  readonly tooltip: string
  readonly saving: boolean
} {
  switch (status) {
    case 'unavailable':
      return {
        label: 'Not saving',
        tooltip: "This browser's storage can't be opened, so sessions aren't saved. The timer still works.",
        saving: false,
      }
    case 'stepped_aside':
      return {
        label: 'Not saving',
        tooltip: `${APP_NAME} was updated in another tab. Reload this tab to keep saving sessions.`,
        saving: false,
      }
    case 'closed_by_browser':
      return {
        label: 'Not saving',
        tooltip: `This browser closed ${APP_NAME}'s storage. Reload this tab to keep saving sessions.`,
        saving: false,
      }
    default:
      return { label: 'On this device', tooltip: 'Sessions are saved in this browser. Sync arrives with accounts.', saving: true }
  }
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
  /** The same state without the tag: what `step` saves. */
  readonly dropped: TimerState
  readonly step: StepToSave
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
}: SessionLogOptions): SessionLog {
  let snapshot: SessionLogSnapshot = {
    status: 'opening',
    ...SESSIONS_UNREAD,
    sessionsPending: true,
    unsaved: null,
    restoreFailed: false,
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
   * without a database keeps its own here too, to hand over (D-172).
   */
  let pending: SessionRecord[] = []
  /** The last try to save failed. */
  let lastSaveFailed = false
  /** How many of the timer's records have been taken into `pending`. */
  let taken = timer.getSnapshot().records.length
  let lastState: TimerState = timer.getSnapshot().state
  let lastLoaded = timer.getSnapshot().loaded
  let lastToday = timer.getSnapshot().view.today
  /** The timer state to save: the latest one while this tab runs the timer, null while it doesn't. */
  let toSave: TimerState | null = null
  /** The presets as they are stored, as of the last load or save: any other in the timer state is saved at the next step (D-93). */
  let savedPresets: readonly Preset[] = []
  /** Pomodoro is one this tab made up because it couldn't read the presets: never handed over (D-172). */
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
  /** The saved timer was never read here, nor replaced by a save or a hand-over: this tab can't know what it holds (D-172). */
  let savedTimerUnread = false
  /** While savedTimerUnread: when the first focus session was started since, here or in the tab before, or null (D-172). */
  let firstStart: number | null = null
  /**
   * The selected preset of a timer this tab was handed, if it can't read the
   * presets and doesn't know that one: passed on with the timer, unless
   * another preset is chosen here (D-172).
   */
  let unknownPresetId: string | null = null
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

  /** Why the sessions in `pending` aren't saved, as of now. A save that is under way shows nothing. */
  function unsavedNow(): Unsaved | null {
    if (pending.length === 0 || snapshot.status === 'unavailable') {
      return null // Without a database, "Not saving" in the sidebar says it all (D-85).
    }
    if (hasStoppedSaving(snapshot.status)) {
      return 'stopped'
    }
    return lastSaveFailed ? 'retrying' : null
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
      enqueue(() => loadTimer(thisRun, thisCharge, handedOver))
    },
    handOver: () => handOver(),
    // The message carries nothing: every tab, whether it runs the timer or not, reads the sessions itself (D-82, D-135).
    sessionSavedElsewhere: () => enqueue(refreshSessions),
    // The message carries nothing: the tags are read from the database (D-103).
    tagsChangedElsewhere: () => enqueue(refreshTags),
    settingsChangedElsewhere: () => enqueue(refreshSettings),
    onRole: (tab) => update({ tab }),
  })

  /** The connection closed under this tab (D-85): stop saving, hide the sessions and Today, and say why. The timer carries on. */
  function onClosed(thisRun: number, reason: ClosedReason): void {
    if (thisRun !== run) {
      return
    }
    storage = null
    update({
      status: reason === 'newer_version' ? 'stepped_aside' : 'closed_by_browser',
      ...SESSIONS_UNREAD,
      // Sessions still waiting for a retry will never be saved here now.
      unsaved: pending.length > 0 ? 'stopped' : null,
      sessionsPending: false,
      tagsPending: false,
      // The last values read stay in effect (D-114).
      settings: null,
      settingsPending: false,
    })
    // The tags can't be read here now: the chosen tag is kept as it is (D-103).
    setTagsInUse(null)
    if (reason === 'newer_version') {
      becomeOutOfDate()
    }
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
        // Like stepping aside: same status and tooltip, Today hidden, and the tab is out of date (D-95).
        update({ status: 'stepped_aside', ...SESSIONS_UNREAD, unsaved: unsavedNow(), sessionsPending: false, tagsPending: false, settingsPending: false })
        becomeOutOfDate()
        return
      }
      // Nothing tries to save from now on, and today's total can't be read (D-82, D-85).
      update({ status: 'unavailable', ...SESSIONS_UNREAD, unsaved: null, sessionsPending: false, tagsPending: false, settingsPending: false })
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
  async function loadTimer(thisRun: number, thisCharge: number, handedOver: HandedOver | null): Promise<void> {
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
    if (thisRun !== run || thisCharge !== charge) {
      return
    }

    incoming = null
    const received = handedOver === null ? null : checkedReceivedTimer(handedOver)
    let failed = handedOver !== null && handedOver.timer !== null && (received === null || received.timer === null)
    let saved: CheckedSavedTimer | null = null
    let broken = false
    if (stored !== null && stored.record !== undefined) {
      const checked = checkSavedTimer(stored.record, now())
      if (checked.ok) {
        saved = checked.value
      } else {
        failed = true
        broken = true
        // The check's name only: the record itself is never logged (D-87).
        console.warn(`Couldn't restore the last timer: its saved record failed the "${checked.check}" check.`)
      }
    } else if (stored === null && target !== null && !replacesStored) {
      failed = true
      console.warn("Couldn't restore the last timer: it couldn't be read.")
    }
    savedTimerUnread = stored === null && !replacesStored
    firstStart = savedTimerUnread ? (received?.firstStart ?? null) : null
    // Finished before anything the replay ends, so saved first. The saved timer's session was started before all of them.
    const ended = received !== null && received.firstStart !== null && saved !== null ? endSavedTimer(saved, received.firstStart, newId) : null
    const sessions = [...(ended === null ? [] : [ended]), ...(handedOver === null ? [] : checkedSessions(handedOver.sessions))]
    pending.push(...sessions)
    // Asked in this page already: true, even if the save of that hasn't happened or failed.
    update({ unsaved: unsavedNow(), notificationsAsked: snapshot.notificationsAsked === true ? true : asked })

    const presets = presetsToUse(storedPresets, handedOver?.presets ?? [])
    savedPresets = presets.saved
    madeUpPomodoro = presets.madeUpPomodoro
    handedPomodoro = presets.handedPomodoro
    const toLoad = received === null ? saved : received.timer
    const selected = toLoad?.state.presetId ?? null
    unknownPresetId = storedPresets === null && selected !== null && presetInUse(presets.presets, selected) === undefined ? selected : null
    const changed = timer.load(toLoad, presets.presets)
    // With no saved timer to go by, a reload gives a fresh one, as here.
    savedState = received !== null || savedTimerUnread ? null : (saved?.state ?? timer.getSnapshot().state)
    update({ restoreFailed: failed })

    let isSaved = false
    // A handed-over timer is newer than the stored record, so it is saved even if the replay changed nothing; so are sessions and presets not stored yet.
    if (changed || received !== null || sessions.length > 0 || presets.presets.some((preset) => !presets.saved.includes(preset))) {
      if (received === null && savedTimerUnread) {
        // The timer here is a fresh one: it isn't put over a saved one that couldn't be read (D-172). The rest waits for the next step.
        lastSaveFailed = pending.length > 0
        update({ unsaved: unsavedNow() })
      } else {
        steps += 1
        // A session this saves (a run that ended while the app was closed, or one handed over) is read back with the rest.
        isSaved = await saveStep()
      }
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
   * so this one is only made up, to have a preset to run on (D-172).
   */
  function presetsToUse(
    stored: readonly unknown[] | null,
    handed: readonly unknown[],
  ): {
    readonly presets: readonly Preset[]
    readonly saved: readonly Preset[]
    readonly madeUpPomodoro: boolean
    readonly handedPomodoro: Preset | null
  } {
    const handedIds = new Set(handed.map(idOf).filter((id) => id !== undefined))
    const kept = (stored ?? []).filter((record) => {
      const id = idOf(record)
      return id === undefined || !handedIds.has(id)
    })
    const checked = checkStoredPresets([...kept, ...handed], now())
    for (const { index, check } of checked.leftOut) {
      const source = index < kept.length ? 'A saved preset' : 'A preset handed over by another tab'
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
    return new Promise<HandedOver | null>((resolve) => {
      enqueue(async () => {
        const saved = thisRun !== run || (!savedTimerUnread && (await saveStep()))
        toSave = null
        if (saved) {
          resolve(null)
          return
        }
        const unsaved = leftUnsaved(state)
        pending = []
        update({ unsaved: unsavedNow() })
        resolve(unsaved)
      })
    })
  }

  /**
   * What to hand over because it isn't saved and can't be saved here (D-89,
   * D-172), or null for nothing:
   *
   * - The finished sessions still waiting, and the presets changed since the
   *   last save. Never a Pomodoro this tab made up because it couldn't read
   *   the presets, changed or not.
   * - The timer, if anything here is unsaved: one of those, or a timer that a
   *   reload wouldn't bring back as it is here. Once the browser has closed or
   *   cleared the database, the timer always counts as unsaved.
   * - In a tab that never read the saved timer, the timer only if a session
   *   was started since, with the moment the first one was.
   */
  function leftUnsaved(state: TimerState): HandedOver | null {
    const sessions = pending
    const changed = state.presets.filter((preset) => !savedPresets.includes(preset) && !(madeUpPomodoro && preset.id === POMODORO_ID))
    const presets = handedPomodoro === null ? changed : [handedPomodoro, ...changed]
    const more = sessions.length > 0 || presets.length > 0
    if (savedTimerUnread && firstStart === null) {
      return more ? { timer: null, sessions, presets } : null
    }
    const timerUnsaved = snapshot.status === 'closed_by_browser' || savedState === null || !sameOnReload(state, savedState)
    if (!more && !timerUnsaved) {
      return null
    }
    const record = toSavedTimer(unknownPresetId === null ? state : { ...state, presetId: unknownPresetId }, now())
    return firstStart === null
      ? { timer: record, sessions, presets }
      : { timer: record, sessions, presets, firstStartedAt: new Date(firstStart).toISOString() }
  }

  /** The timer is stored, as `state`: nothing older is left to read or to end (D-172). */
  function timerSaved(state: SavedState): void {
    savedState = state
    savedTimerUnread = false
    firstStart = null
  }

  /** The presets are stored, as `presets`: a changed Pomodoro among them is the real one from now on. */
  function presetsSaved(presets: readonly Preset[]): void {
    if (presets.some((preset) => preset.id === POMODORO_ID && !savedPresets.includes(preset))) {
      madeUpPomodoro = false
      handedPomodoro = null
    }
    savedPresets = presets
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
    const decided: { value?: { readonly change: TagChange; readonly inUse: readonly Tag[]; readonly drop: TagDrop | null } } = {}
    try {
      await target.changeTags((stored) => {
        const checked = checkStoredTags(stored)
        const change = rule(checked.tags, now())
        const saving = change.ok && change.changed
        const inUse = tagsInUse(change.ok ? change.tags : checked.tags)
        const drop = saving ? droppingChosenTag(inUse) : null
        decided.value = { change, inUse, drop }
        return { tag: saving ? change.tag : null, step: drop?.step ?? null }
      })
    } catch {
      return { type: 'failed' } // Nothing was saved, so nothing changes here either.
    }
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
    if (storage === target) {
      const before = timer.getSnapshot().state
      setTagsInUse(inUse)
      if (drop !== null) {
        await savedWithTag(drop, before)
      }
    }
    return { type: 'applied', tag: change.tag }
  }

  /**
   * In the tab running the timer, the timer step that drops a deleted chosen
   * tag, to save in the tag's own transaction (D-103), with every session and
   * preset not saved yet, as saveStep would save it (D-86, D-93). Null when
   * the chosen tag stays, or the timer doesn't run here. Changes nothing:
   * the timer drops the tag only once the transaction has committed.
   */
  function droppingChosenTag(inUse: readonly Tag[]): TagDrop | null {
    const { state, loaded } = timer.getSnapshot()
    if (!loaded) {
      return null
    }
    const dropped = dropMissingTag(state, inUse)
    if (dropped === state) {
      return null
    }
    const presets = state.presets.filter((preset) => !savedPresets.includes(preset))
    return { base: state, dropped, step: { timer: toSavedTimer(dropped, now()), sessions: [...pending], presets } }
  }

  /**
   * A tag delete saved a timer step with it, and the timer store has now
   * dropped the tag too (setTagsInUse). If it dropped it from the very state the
   * step was made from, that is what was saved, so the step isn't saved
   * again; if the timer moved on meanwhile, the next save writes the latest
   * state. Either way the sessions and presets saved with it are saved.
   */
  async function savedWithTag(drop: TagDrop, before: TimerState): Promise<void> {
    const { sessions } = drop.step
    lastSaveFailed = false
    timerSaved(drop.dropped)
    presetsSaved(drop.base.presets)
    pending = pending.filter((record) => !sessions.includes(record))
    if (before === drop.base && timer.getSnapshot().state !== before) {
      savedSteps = steps
    }
    update({ unsaved: unsavedNow() })
    if (sessions.length > 0) {
      tabCoordinator.sessionSaved()
      await refreshSessions()
      await requestPersistence()
    }
  }

  /**
   * Changes a finished session in one transaction (D-148): changedSession runs
   * against the record stored at that moment. Once saved, the other tabs are
   * told that the saved sessions changed, in the message a new session sends
   * (it carries nothing), and this tab reads them again too.
   */
  async function runSessionChange(sessionId: string, change: SessionChange): Promise<SessionChangeResult> {
    const target = storage
    if (target === null) {
      return { type: 'failed' }
    }
    const decided: { value?: ChangedSession | null } = {}
    try {
      await target.changeSession(sessionId, (stored) => {
        const value = stored === undefined ? null : changedSession(stored, change, now())
        decided.value = value
        return value?.ok === true ? value.record : null
      })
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
    tabCoordinator.sessionSaved()
    await refreshSessions()
    return { type: 'applied', session: value.session }
  }

  /** The living notes that pass their checks, or null if they can't be read. The console never says more than that, or a check's name. */
  async function checkedNotes(): Promise<readonly LivingNote[] | null> {
    const target = storage
    if (target === null) {
      return null
    }
    let stored: unknown[]
    try {
      stored = await target.readNotes()
    } catch {
      console.warn("Couldn't read the saved notes.")
      return null
    }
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
   * fails, the last list and numbers stay; the next save, message or take-over
   * reads them again. The console says so once, not at each try, and again
   * only after a read that works (D-135, as for the tags).
   */
  async function refreshSessions(): Promise<void> {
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
        // A first read that failed has settled: the Stats page says the sessions can't be read (D-134).
        update({ sessionsPending: false })
      }
      return
    }
    if (storage !== target) {
      return // This tab stopped saving meanwhile, so the sessions stay hidden.
    }
    sessionReadFailed = false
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
   * preset changed since the last save, in one transaction (D-86, D-93), if
   * there is a step not saved yet. On failure nothing is saved, and the next
   * step tries again with whatever it has by then. Settles with false if
   * there was a step to save and it couldn't be saved.
   */
  async function saveStep(): Promise<boolean> {
    const target = storage
    const state = toSave
    const upTo = steps
    if (state === null || upTo === savedSteps) {
      return true
    }
    if (target === null) {
      return false
    }
    const sessions = [...pending]
    const presets = state.presets.filter((preset) => !savedPresets.includes(preset))
    lastSaveFailed = false
    try {
      await target.saveStep({ timer: toSavedTimer(state, now()), sessions, presets })
    } catch {
      lastSaveFailed = true
      update({ unsaved: unsavedNow() })
      return false
    }
    savedSteps = upTo
    timerSaved(state)
    presetsSaved(state.presets)
    pending = pending.filter((record) => !sessions.includes(record))
    update({ unsaved: unsavedNow() })
    if (sessions.length > 0) {
      tabCoordinator.sessionSaved()
      await refreshSessions()
      await requestPersistence()
    }
    return true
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
    const { state, view, records, loaded } = timer.getSnapshot()
    const fresh = records.slice(taken)
    taken = records.length
    // A step is a change of state while the timer runs here. Loading or unloading the timer is not one.
    const stepped = loaded && lastLoaded && state !== lastState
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

    const { mode, countdown } = state.timer
    if (loaded && savedTimerUnread && firstStart === null && mode === 'focus' && countdown.status !== 'idle') {
      firstStart = countdown.startedAt // The saved timer ends then, if this tab never gets to read it (D-172).
    }
    if (stepped) {
      steps += 1
    }
    if (started) {
      // The notice that the last timer couldn't be restored stays until then (spec 3.2, D-87): a letter typed in the task name is a step too.
      update({ restoreFailed: false })
    }
    pending.push(...fresh)
    if (snapshot.status === 'unavailable') {
      return // Nothing tries to save (D-85), and the page says nothing of them: they are kept for Use here (D-172).
    }
    if (hasStoppedSaving(snapshot.status)) {
      // These can't be saved in this tab any more: say so (D-85).
      update({ unsaved: unsavedNow() })
      return
    }
    if (snapshot.status !== 'ready') {
      return // The timer loads only once the database is open, so nothing has run yet.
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
    addTag: (name) => changeTag((tags, at) => addTagRule(tags, name, newId(), at), true),
    renameTag: (tagId, name) => changeTag((tags, at) => renameTagRule(tags, tagId, name, at)),
    deleteTag: (tagId) => changeTag((tags, at) => deleteTagRule(tags, tagId, at)),
    changeSession: (sessionId, change) => queued(() => runSessionChange(sessionId, change)),
    readNotes: () => queued(checkedNotes),
    saveNote: (name, text) => queued(() => saveCheckedNote(name, text)),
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
