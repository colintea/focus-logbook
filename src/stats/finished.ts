/**
 * The Finished list on the Focus page (spec 6.2; handoff 4.5; D-175): today's
 * sessions as rows of words, and which of them have just joined. History's
 * list by day (sessionDays.ts) has the same rows. Pure functions: the
 * sessions, today's date, the tags and the locale are passed in, so every rule
 * is tested here and the page only renders the rows (D-69).
 *
 * The sessions are the ones Today's total is worked out from, by the same
 * stored local date (D-135), so the list and the total always tell the same
 * story.
 */

import { modeName } from '../timer/display.ts'
import { clockTimeIn } from '../timer/localTime.ts'
import { isWritten } from '../timer/noteText.ts'
import type { SessionRecord } from '../timer/session.ts'
import { chosenTagName } from '../timer/tagPicker.ts'
import { type Tag, tagInUse } from '../timer/tags.ts'
import { formatTotal, spokenTotal } from './today.ts'

/** The list's words. */
export const FINISHED_WORDS = {
  /** The list's heading, which is the section's accessible name too (D-193). */
  heading: 'Finished today',
  /** The end of what a row with a note says to a screen reader. The icon says it on screen. */
  hasNote: 'has a note',
} as const

/** What the list is worked out from: when one of these changes, and at no other time (never each second). */
export interface FinishedFrom {
  /** The checked sessions, of every date (usableSessions, D-127), or null while they can't be read. */
  readonly sessions: readonly SessionRecord[] | null
  /**
   * The session whose row you are typing in, as it was last known: it stays in
   * the list, also when it has to go, until you leave its field (D-179). At
   * midnight, after a delete in another tab, or when the sessions can't be read.
   */
  readonly held?: SessionRecord | null
  /** The device's current local date. */
  readonly today: string
  /** The tags in use, or null while they can't be read; then the names come from the last ones read. */
  readonly tags: readonly Tag[] | null
  readonly lastReadTags: readonly Tag[] | null
  /** How start times are written. Undefined: as the browser does. */
  readonly locale: string | undefined
}

/** One finished session. */
export interface FinishedRow {
  readonly id: string
  /** The task's name, or "Focus" without one. */
  readonly name: string
  /** It has a task: "Focus" can be a name too. */
  readonly hasName: boolean
  /** What its note says; '' for none. */
  readonly note: string
  readonly tag: string | null
  /** "1:40 PM", in the time zone the session started in (D-10). */
  readonly start: string
  /** "25m", "1h 30m", as every total is written. */
  readonly length: string
  /** The same for a screen reader: "25 minutes". */
  readonly spokenLength: string
  /** The row as screen readers hear it: "Choose the tag colors, Wellspent app, 1:10 PM, 25 minutes, has a note". */
  readonly spoken: string
}

/** A finished session as its row names it: its task, or "Focus" without one. */
export function shownName(taskName: string): string {
  return taskName === '' ? modeName('focus') : taskName
}

/** A row in words, once (spec 6.2). */
export function spokenRow({ name, tag, start, spokenLength, note }: Pick<FinishedRow, 'name' | 'tag' | 'start' | 'spokenLength' | 'note'>): string {
  return [name, tag, start, spokenLength, isWritten(note) ? FINISHED_WORDS.hasNote : null].filter((part) => part !== null).join(', ')
}

export interface FinishedList {
  readonly from: FinishedFrom
  /** The newest start first. */
  readonly rows: readonly FinishedRow[]
  /** A session of an hour or more is among them, which needs a wider column for the lengths. */
  readonly hasHours: boolean
  /** The IDs of the rows that have just joined, and drop in from the card. */
  readonly joined: ReadonlySet<string>
}

const NONE: ReadonlySet<string> = new Set()
const AN_HOUR = 60 * 60

/** A session of an hour or more: its length needs a wider column (D-175). */
export const isLong = (session: SessionRecord): boolean => session.focusedSeconds >= AN_HOUR

/** The order of the rows: by the real moment a session started, whatever its time zone. */
export const newestFirst = (a: SessionRecord, b: SessionRecord): number => Date.parse(b.startedAt) - Date.parse(a.startedAt)

/**
 * A finished session's tag as its row says it, or null for none: its name now,
 * and nothing once it is deleted. While the tags can't be read, the name last
 * read, or "Tag" if it never was (D-106), as on the card.
 */
export function rowTag(tagId: string | null, { tags, lastReadTags }: Pick<FinishedFrom, 'tags' | 'lastReadTags'>): string | null {
  return tags === null ? chosenTagName(tagId, tags, lastReadTags) : (tagInUse(tags, tagId)?.name ?? null)
}

/** What a session's row says, on Today and in History. */
export function finishedRow(session: SessionRecord, from: Pick<FinishedFrom, 'tags' | 'lastReadTags' | 'locale'>): FinishedRow {
  const { id, note } = session
  const name = shownName(session.taskName)
  const tag = rowTag(session.tagId, from)
  const start = clockTimeIn(Date.parse(session.startedAt), session.timeZone, from.locale)
  const spokenLength = spokenTotal(session.focusedSeconds)
  return { id, name, hasName: session.taskName !== '', note, tag, start, length: formatTotal(session.focusedSeconds), spokenLength, spoken: spokenRow({ name, tag, start, spokenLength, note }) }
}

/**
 * The sessions that weren't in the last list for the same date, and weren't
 * changed since they were saved: one that comes back with Undo is just there
 * (D-179). None without a last list, since the page has just opened, none
 * after a read that failed, and none when the date changed. With nothing new,
 * whatever had just joined still has: at every start-up a second read of the
 * same sessions comes right after the first.
 */
function justJoined(last: FinishedList | null, today: string, sessions: readonly SessionRecord[]): ReadonlySet<string> {
  if (last === null || last.from.sessions === null || last.from.today !== today) {
    return NONE
  }
  const before = new Set(last.rows.map((row) => row.id))
  const added = sessions.filter(({ id, changedAt }) => changedAt === null && !before.has(id)).map(({ id }) => id)
  return added.length === 0 ? last.joined : new Set(added)
}

/**
 * The list after `last`, or null while there is nothing to make one from
 * (`from` null, or the sessions can't be read and no row is held). The same
 * list if nothing it is worked out from changed, so a tick of the clock costs
 * nothing.
 *
 * It holds the sessions with today's stored local date: a session belongs to
 * the day it started (D-11), so one that crossed midnight isn't in the new
 * day's list. They are in order of the real moment they started, whatever
 * their time zones.
 */
export function finishedList(last: FinishedList | null, from: FinishedFrom | null): FinishedList | null {
  const held = from?.held ?? null
  if (from === null || (from.sessions === null && held === null)) {
    return null
  }
  if (last !== null && (Object.keys(from) as (keyof FinishedFrom)[]).every((key) => from[key] === last.from[key])) {
    return last
  }
  const all = (from.sessions ?? []).filter((session) => session.localDate === from.today)
  if (held !== null && !all.some(({ id }) => id === held.id)) {
    all.push(held)
  }
  const todays = all.sort(newestFirst)
  const rows = todays.map((session) => finishedRow(session, from))
  return {
    from,
    rows,
    hasHours: todays.some(isLong),
    joined: justJoined(last, from.today, todays),
  }
}

/** The list once a row that joined has dropped in, so it never does again, even if the list leaves the page and comes back. */
export function rowDropped(list: FinishedList, id: string): FinishedList {
  return list.joined.has(id) ? { ...list, joined: new Set([...list.joined].filter((joined) => joined !== id)) } : list
}
