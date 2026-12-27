/**
 * Which tags the sidebar tucks away under "Show 8 more", and when that part is
 * open (spec 3.6, 6.6; handoff 4.7; D-154, D-171, D-184, D-186). Pure
 * functions, so the rules are tested here and the sidebar only renders them
 * (D-69). Nothing of this is stored.
 */

import { addDays } from '../stats/dates.ts'
import { localDateIn } from '../timer/localTime.ts'
import type { SessionRecord } from '../timer/session.ts'
import type { Tag } from '../timer/tags.ts'

/** A tag used or changed this many days ago is still in view; a day more, and it isn't. */
const DAYS_IN_VIEW = 30

export interface TuckedFrom {
  /** Null while they can't be read. */
  readonly sessions: readonly Pick<SessionRecord, 'tagId' | 'localDate'>[] | null
  /** The tags in use, or null while they can't be read. */
  readonly tags: readonly Tag[] | null
  /** The device's local date, YYYY-MM-DD. */
  readonly today: string
  /** The device's time zone, for the local date a tag was last changed on. */
  readonly timeZone: string
}

/** Before anything was read: every tag is in view. */
export const NONE_TUCKED: ReadonlySet<string> = new Set()

/**
 * The IDs of the tags whose last session and last change were both more than
 * 30 days ago, by local dates. A session dated after today counts as recent,
 * however far ahead. While the sessions or the tags can't be read, each tag
 * stays where it was: `last`, which is also returned when nothing moved.
 */
export function tuckedTags(last: ReadonlySet<string>, { sessions, tags, today, timeZone }: TuckedFrom): ReadonlySet<string> {
  if (sessions === null || tags === null) {
    return last
  }
  const oldest = addDays(today, -DAYS_IN_VIEW)
  const used = new Set<string>()
  for (const { tagId, localDate } of sessions) {
    if (tagId !== null && localDate >= oldest) {
      used.add(tagId)
    }
  }
  const tucked = tags.filter(({ id, updatedAt }) => !used.has(id) && localDateIn(Date.parse(updatedAt), timeZone) < oldest).map(({ id }) => id)
  return tucked.length === last.size && tucked.every((id) => last.has(id)) ? last : new Set(tucked)
}

/** "Show 8 more": whether it is open, and the tag whose page opened it by itself. */
export interface MoreTags {
  readonly open: boolean
  readonly openedFor: string | null
}

export const MORE_CLOSED: MoreTags = { open: false, openedFor: null }

/**
 * It opens by itself when you come to the page of a tag in it, by its address
 * too, or when that tag tucks away while you're there: otherwise no row would
 * say where you are. Once: you can close it on that page. `tuckedPage` is that
 * tag, or null on any other page. The same object when nothing changes.
 */
export function moreOnPage(more: MoreTags, tuckedPage: string | null): MoreTags {
  if (more.openedFor === tuckedPage) {
    return more
  }
  return { open: more.open || tuckedPage !== null, openedFor: tuckedPage }
}
