/**
 * The message at the bottom of the page and its Undo (spec 3.8, handoff 4.11;
 * D-149, D-152): what it says, how long it stays, and how long Undo works.
 *
 * A pure reducer over what happened and when, like panel.ts, so the rules are
 * tested here and the shell stays thin (D-69). Two clocks run apart:
 * - The message shows for 7 seconds. While the pointer or keyboard focus is
 *   on it the countdown stops, then goes on with what was left.
 * - Undo, by its button or Ctrl+Z, works as long as the message shows. Once
 *   it has gone, Ctrl+Z works until your next change.
 *
 * One message at a time. Each kind has its own words and its own Undo here.
 * One that says a name is taken, that there are 30 tags, or that a change
 * couldn't be saved, has no Undo, and while it is the last one Ctrl+Z does
 * nothing: it took the place of the one before, whose Undo went with it (D-177).
 *
 * Undo of a deleted or moved session, or of a deleted tag, has to be saved, so
 * it takes a moment (D-179, D-186): until then the message stays, and pressing
 * again does nothing. If it can't be saved, the next message says so and has an Undo of
 * its own.
 */

import type { RowEditsSnapshot } from '../storage/rowEdits.ts'
import type { SessionLogSnapshot } from '../storage/sessionLog.ts'
import type { SettingEditsSnapshot } from '../storage/settingEdits.ts'
import type { TagEditsSnapshot } from '../storage/tagEdits.ts'
import { TAG_WORDS } from '../timer/tags.ts'
import type { TimerSnapshot, TimerStore } from '../timer/timerStore.ts'

/** The messages, by what they are about. */
export type MessageKind =
  | 'stopped_early'
  | 'preset_deleted'
  | 'name_taken'
  /** A finished session was deleted. */
  | 'session_deleted'
  /** On a tag's page it was given another tag, called `name`, so it left the page. */
  | 'session_moved'
  /** There its tag was taken off, with the same result. */
  | 'tag_removed'
  /** Undo of one of these three couldn't be saved. */
  | 'undo_failed'
  /** A tag was deleted. */
  | 'tag_deleted'
  /** Bringing it back couldn't be saved. */
  | 'tag_undo_failed'
  /** Another tag has the name a tag was given. */
  | 'tag_name_taken'
  /** A tag was added or brought back with 30 in use. */
  | 'tags_full'
  /** Any other change that couldn't be saved. */
  | 'save_failed'

const COULD_NOT_SAVE = "Couldn't save that. Try again."

/** Each message's words, with the name it is about, for those that name something. */
const MESSAGE_TEXTS: { readonly [K in MessageKind]: (name: string) => string } = {
  stopped_early: () => "Sessions under 15 minutes aren't saved.",
  preset_deleted: (name) => `Deleted ${name}.`,
  name_taken: (name) => `You already have a preset called ${name}.`,
  session_deleted: (name) => `Deleted ${name}.`,
  session_moved: (name) => `Moved to ${name}.`,
  tag_removed: () => 'Tag removed.',
  undo_failed: () => COULD_NOT_SAVE,
  tag_deleted: (name) => `Deleted ${name}. Its sessions stay in History.`,
  tag_undo_failed: () => COULD_NOT_SAVE,
  tag_name_taken: (name) => `You already have a tag called ${name}.`,
  tags_full: () => TAG_WORDS.tooMany,
  save_failed: () => COULD_NOT_SAVE,
}

/** The ones there is nothing to undo after. */
const WITHOUT_UNDO: ReadonlySet<MessageKind> = new Set(['name_taken', 'tag_name_taken', 'tags_full', 'save_failed'])

export const UNDO_WORD = 'Undo'

/** How long a message shows, not counting the time it is held. */
export const MESSAGE_MS = 7_000

/**
 * What can hold a message: the pointer on it, or keyboard focus on its Undo.
 * The pop-out shows an early stop too, and is a window of its own, with a
 * focus of its own: what holds it there is told apart, so letting go in one
 * window never lets go for the other (D-189).
 */
export type Holder = 'pointer' | 'focus' | 'popout_pointer' | 'popout_focus'

export interface Message {
  /** The last message, shown or gone, as long as it can still be undone; null for none. */
  readonly kind: MessageKind | null
  /** The preset, the session or the tag it names, as that is written; empty for one that names nothing. */
  readonly name: string
  readonly shown: boolean
  /** What holds it now. */
  readonly held: readonly Holder[]
  /** How much of its time was left at `since`. */
  readonly left: number
  /** When its countdown last went on, or null while it is held or gone. */
  readonly since: number | null
  /** Something has changed since it came, so once it goes, Undo goes with it. */
  readonly changed: boolean
  /** One more with each message, so the same words are read out again (D-109) and an old countdown is ignored. */
  readonly count: number
}

export const NO_MESSAGE: Message = { kind: null, name: '', shown: false, held: [], left: 0, since: null, changed: false, count: 0 }

/** Times (`at`) are in milliseconds, from a clock that only goes forward. */
export type MessageEvent =
  | { readonly type: 'say'; readonly kind: MessageKind; readonly name?: string; readonly at: number }
  | { readonly type: 'hold'; readonly by: Holder; readonly at: number }
  | { readonly type: 'let_go'; readonly by: Holder; readonly at: number }
  /** Its countdown ran out: the one of message number `count`, at `at`. */
  | { readonly type: 'time_up'; readonly count: number; readonly at: number }
  /** Your next change: any timer step, a letter in the task name included, a finished session or a tag changed in this tab. */
  | { readonly type: 'changed' }
  /** Undo was used, whether it brought anything back or not. */
  | { readonly type: 'used' }
  /** A preset or a tag was added, which leaves nothing to undo (spec 3.8). */
  | { readonly type: 'cleared' }

/** Nothing to show and nothing to undo; the count goes on. */
function over({ count }: Message): Message {
  return { ...NO_MESSAGE, count }
}

/** What it says, or nothing once it has gone. */
export function messageText({ kind, name, shown }: Pick<Message, 'kind' | 'name' | 'shown'>): string {
  return shown && kind !== null ? MESSAGE_TEXTS[kind](name) : ''
}

/** It names a task, which can have 120 letters, so it stops after two lines (D-179). Every other message shows whole. */
export function namesTask({ kind }: Pick<Message, 'kind'>): boolean {
  return kind === 'session_deleted'
}

/** There is something for its Undo and Ctrl+Z to bring back, whether it still shows or not. */
export function offersUndo({ kind }: Pick<Message, 'kind'>): boolean {
  return kind !== null && !WITHOUT_UNDO.has(kind)
}

/** Its Undo brings back a finished session, deleted or moved away from a tag's page, which has to be saved first (D-179, D-186). */
export function undoesDelete({ kind }: Pick<Message, 'kind'>): boolean {
  return kind === 'session_deleted' || kind === 'session_moved' || kind === 'tag_removed' || kind === 'undo_failed'
}

/** The same for a tag (D-186). */
export function undoesTagDelete({ kind }: Pick<Message, 'kind'>): boolean {
  return kind === 'tag_deleted' || kind === 'tag_undo_failed'
}

/** What Undo brought back: a stopped session, which is on Today's card, or a preset, which leaves you on the page you're on (D-177). */
export type BroughtBack = 'session' | 'preset'

/** Runs the message's own Undo on the timer, at once. Null when nothing came back. Not for a finished session or a tag (undoesDelete, undoesTagDelete). */
export function undoMessage({ kind }: Pick<Message, 'kind'>, store: Pick<TimerStore, 'undoStop' | 'undoDelete'>): BroughtBack | null {
  if (kind === 'stopped_early') {
    return store.undoStop() ? 'session' : null
  }
  if (kind === 'preset_deleted') {
    return store.undoDelete() ? 'preset' : null
  }
  return null
}

/**
 * Does the pop-out show "Not saved" and Undo in place of its dots (D-149,
 * D-189)? As long as the message about an early stop shows at the bottom of the
 * main window: it is the same message. Every other one shows only there.
 */
export function showsInPopOut({ kind, shown }: Pick<Message, 'kind' | 'shown'>): boolean {
  return shown && kind === 'stopped_early'
}

/** What is left of the countdown at `at`. */
export function timeLeft({ left, since }: Pick<Message, 'left' | 'since'>, at: number): number {
  return since === null ? left : Math.max(0, left - (at - since))
}

/** The message after something happened; the same object when nothing changes. */
export function messageStep(message: Message, event: MessageEvent): Message {
  switch (event.type) {
    case 'say': {
      // One that takes another's place is already under the pointer or has focus, so it is held as that one was.
      const held = message.shown ? message.held : []
      return { kind: event.kind, name: event.name ?? '', shown: true, held, left: MESSAGE_MS, since: held.length === 0 ? event.at : null, changed: false, count: message.count + 1 }
    }
    case 'hold':
      return !message.shown || message.held.includes(event.by)
        ? message
        : { ...message, held: [...message.held, event.by], left: timeLeft(message, event.at), since: null }
    case 'let_go': {
      if (!message.shown || !message.held.includes(event.by)) {
        return message
      }
      const held = message.held.filter((holder) => holder !== event.by)
      return { ...message, held, since: held.length === 0 ? event.at : null }
    }
    case 'time_up':
      if (!message.shown || message.since === null || event.count !== message.count || timeLeft(message, event.at) > 0) {
        return message
      }
      return message.changed ? over(message) : { ...message, shown: false, held: [], left: 0, since: null }
    case 'changed':
      if (message.kind === null || message.changed) {
        return message
      }
      return message.shown ? { ...message, changed: true } : over(message)
    case 'used':
    case 'cleared':
      return message.kind === null ? message : over(message)
  }
}

// --- What the stores say -----------------------------------------------------

/**
 * What a change of the timer store means for the message: Stop threw a
 * session away, a preset was deleted or can't have the name it was given, one
 * was added, or any other timer step. Null for a tick, which changes only
 * what the clock shows, and for notes, or the tag on the card, that only follow
 * what is stored.
 */
export function messageFromTimer(
  before: Pick<TimerSnapshot, 'state' | 'undoableStops' | 'presetNews' | 'notesInStep' | 'tagInStep'>,
  after: Pick<TimerSnapshot, 'state' | 'undoableStops' | 'presetNews' | 'notesInStep' | 'tagInStep'>,
  at: number,
): MessageEvent | null {
  if (after.undoableStops > before.undoableStops) {
    return { type: 'say', kind: 'stopped_early', at }
  }
  if (after.presetNews !== null && after.presetNews !== before.presetNews) {
    return { type: 'say', kind: after.presetNews.kind, name: after.presetNews.name, at }
  }
  if (after.state === before.state || after.notesInStep > before.notesInStep || after.tagInStep > before.tagInStep) {
    return null
  }
  return after.state.presets.length > before.state.presets.length ? { type: 'cleared' } : { type: 'changed' }
}

/**
 * What a change in the finished rows means for the message (D-179, D-186): a
 * session was deleted or left a tag's page, something couldn't be saved, or a
 * name, a tag or a note was changed, which is your next change.
 */
export function messageFromRows(before: Pick<RowEditsSnapshot, 'news' | 'changes'>, after: Pick<RowEditsSnapshot, 'news' | 'changes'>, at: number): MessageEvent | null {
  if (after.news !== null && after.news.count !== before.news?.count) {
    return { type: 'say', kind: after.news.kind, name: after.news.name, at }
  }
  return after.changes > before.changes ? { type: 'changed' } : null
}

/** What a tag's delete, its Undo or a new name says (tagEdits.ts). */
export function messageFromTagEdits(before: Pick<TagEditsSnapshot, 'news'>, after: Pick<TagEditsSnapshot, 'news'>, at: number): MessageEvent | null {
  return after.news === null || after.news.count === before.news?.count ? null : { type: 'say', kind: after.news.kind, name: after.news.name, at }
}

/** What a change of the session log means for the message: a tag added, or changed in another way, in this tab. */
export function messageFromTags(before: Pick<SessionLogSnapshot, 'tagChanges'>, after: Pick<SessionLogSnapshot, 'tagChanges'>): MessageEvent | null {
  if (after.tagChanges.added > before.tagChanges.added) {
    return { type: 'cleared' }
  }
  return after.tagChanges.made > before.tagChanges.made ? { type: 'changed' } : null
}

/** What a switch in Settings says: only that a change couldn't be saved. One that is saved isn't your next change, so an Undo that waits goes on (D-187). */
export function messageFromSettings(before: Pick<SettingEditsSnapshot, 'news'>, after: Pick<SettingEditsSnapshot, 'news'>, at: number): MessageEvent | null {
  return after.news === null || after.news.count === before.news?.count ? null : { type: 'say', kind: 'save_failed', at }
}
