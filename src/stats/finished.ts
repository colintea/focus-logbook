/**
 * The Finished list on the Today page (spec 6.2; handoff 4.5; D-175): today's
 * sessions as rows of words, and which of them have just joined. Pure
 * functions: the sessions, today's date, the tags and the locale are passed
 * in, so every rule is tested here and the page only renders the rows (D-69).
 *
 * The sessions are the ones Today's total is worked out from, by the same
 * stored local date (D-135), so the list and the total always tell the same
 * story.
 */

import { modeName } from '../timer/display.ts'
import { clockTimeIn } from '../timer/localTime.ts'
import type { SessionRecord } from '../timer/session.ts'
import { chosenTagName } from '../timer/tagPicker.ts'
import { type Tag, tagInUse } from '../timer/tags.ts'
import { formatTotal, spokenTotal } from './today.ts'

/** The list's words. */
export const FINISHED_WORDS = {
  heading: 'Finished',
  /** The section's accessible name. */
  section: 'Finished today',
} as const

/** What the list is worked out from: when one of these changes, and at no other time (never each second). */
export interface FinishedFrom {
  /** The checked sessions, of every date (usableSessions, D-127). */
  readonly sessions: readonly SessionRecord[]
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
  readonly tag: string | null
  /** "1:40 PM", in the time zone the session started in (D-10). */
  readonly start: string
  /** "25m", "1h 30m", as every total is written. */
  readonly length: string
  /** The row as screen readers hear it: "Choose the tag colors, Wellspent app, 1:10 PM, 25 minutes". */
  readonly spoken: string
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

/**
 * A finished session's tag as its row says it, or null for none: its name now,
 * and nothing once it is deleted. While the tags can't be read, the name last
 * read, or "Tag" if it never was (D-106), as on the card.
 */
function rowTag(tagId: string | null, { tags, lastReadTags }: Pick<FinishedFrom, 'tags' | 'lastReadTags'>): string | null {
  return tags === null ? chosenTagName(tagId, tags, lastReadTags) : (tagInUse(tags, tagId)?.name ?? null)
}

function finishedRow(session: SessionRecord, from: FinishedFrom): FinishedRow {
  const name = session.taskName === '' ? modeName('focus') : session.taskName
  const tag = rowTag(session.tagId, from)
  const start = clockTimeIn(Date.parse(session.startedAt), session.timeZone, from.locale)
  return {
    id: session.id,
    name,
    tag,
    start,
    length: formatTotal(session.focusedSeconds),
    spoken: [name, tag, start, spokenTotal(session.focusedSeconds)].filter((part) => part !== null).join(', '),
  }
}

/**
 * The rows that weren't in the last list for the same date. None without a
 * last list, since the page has just opened, and none when the date changed.
 * With nothing new, whatever had just joined still has: at every start-up a
 * second read of the same sessions comes right after the first.
 */
function justJoined(last: FinishedList | null, today: string, rows: readonly FinishedRow[]): ReadonlySet<string> {
  if (last === null || last.from.today !== today) {
    return NONE
  }
  const before = new Set(last.rows.map((row) => row.id))
  const added = rows.filter((row) => !before.has(row.id)).map((row) => row.id)
  return added.length === 0 ? last.joined : new Set(added)
}

/**
 * The list after `last`, or null while there is nothing to make one from
 * (`from` null: the sessions can't be read). The same list if nothing it is
 * worked out from changed, so a tick of the clock costs nothing.
 *
 * It holds the sessions with today's stored local date: a session belongs to
 * the day it started (D-11), so one that crossed midnight isn't in the new
 * day's list. They are in order of the real moment they started, whatever
 * their time zones.
 */
export function finishedList(last: FinishedList | null, from: FinishedFrom | null): FinishedList | null {
  if (from === null) {
    return null
  }
  if (last !== null && (Object.keys(from) as (keyof FinishedFrom)[]).every((key) => from[key] === last.from[key])) {
    return last
  }
  const todays = from.sessions
    .filter((session) => session.localDate === from.today)
    .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))
  const rows = todays.map((session) => finishedRow(session, from))
  return {
    from,
    rows,
    hasHours: todays.some((session) => session.focusedSeconds >= AN_HOUR),
    joined: justJoined(last, from.today, rows),
  }
}

/** The list once a row that joined has dropped in, so it never does again, even if the list leaves the page and comes back. */
export function rowDropped(list: FinishedList, id: string): FinishedList {
  return list.joined.has(id) ? { ...list, joined: new Set([...list.joined].filter((joined) => joined !== id)) } : list
}
