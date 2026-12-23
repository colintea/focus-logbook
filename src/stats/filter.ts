/**
 * The Stats tag filter (spec 5, D-125): All tags, one tag in use, or No tag.
 * It applies to every stat on the page, streaks included; the total on the
 * Today page and the pop-out always use all sessions.
 */

import type { SessionRecord } from '../timer/session.ts'

export type TagFilter =
  | { readonly kind: 'all' }
  | { readonly kind: 'tag'; readonly tagId: string }
  /** Sessions with no tag, or whose tag ID names a deleted or unknown tag (D-102). */
  | { readonly kind: 'none' }

export const ALL_TAGS: TagFilter = { kind: 'all' }

/**
 * The sessions a filter keeps. `tagsInUse` holds the IDs of the tags that
 * aren't deleted. With one tag, only sessions saved with exactly that tag ID;
 * pass a filter through resolveTagFilter first, so a deleted tag's filter is
 * already back to All tags.
 */
export function filterSessions<S extends Pick<SessionRecord, 'tagId'>>(
  sessions: readonly S[],
  filter: TagFilter,
  tagsInUse: ReadonlySet<string>,
): readonly S[] {
  switch (filter.kind) {
    case 'all':
      return sessions
    case 'tag':
      return sessions.filter((session) => session.tagId === filter.tagId)
    case 'none':
      return sessions.filter((session) => session.tagId === null || !tagsInUse.has(session.tagId))
  }
}

/** A filter naming a tag that is no longer in use (deleted here or in another tab) goes back to All tags (D-125). */
export function resolveTagFilter(filter: TagFilter, tagsInUse: ReadonlySet<string>): TagFilter {
  return filter.kind === 'tag' && !tagsInUse.has(filter.tagId) ? ALL_TAGS : filter
}
