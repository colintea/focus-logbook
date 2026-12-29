/**
 * Which page an address shows, and what the browser tab is called (handoff
 * 4.17). Pure functions, so these rules are tested here and the shell only
 * renders the result (D-69).
 *
 * A tag's page depends on the tags too: they are read a moment after the app
 * opens, and a tag can be renamed or deleted in another tab while its page is
 * open. "Nothing here" is said only once the tags have been read.
 */

import { matchPath } from 'react-router'
import { APP_NAME, pageTitle } from '../appName.ts'
import { STATS_WORDS } from '../stats/statsPage.ts'
import type { SessionLogSnapshot } from '../storage/sessionLog.ts'
import { SETTINGS_PAGE_WORDS } from '../timer/settingsPage.ts'

/** The words of the pages that have no module of their own. The page at `/` is called Focus; in the code it keeps the name it had, today (D-193). */
export const PAGE_WORDS = {
  today: 'Focus',
  /** A tag's page while its name was never read (as the timer's pill says it, D-106). */
  unknownTag: STATS_WORDS.unknownTag,
  nothingHere: 'Nothing here',
  nothingHereLine: "This page doesn't exist. It might be a tag you deleted.",
  goToToday: 'Go to Focus',
} as const

/** The addresses the app links to. */
export const PATHS = {
  today: '/',
  history: '/history',
  settings: '/settings',
  tag: (tagId: string): string => `/tag/${encodeURIComponent(tagId)}`,
} as const

/** What an address names, before the tags are looked at. */
export type Address =
  | { readonly kind: 'today' | 'history' | 'settings' }
  | { readonly kind: 'unknown' }
  | { readonly kind: 'tag'; readonly tagId: string }
  /** An old address, for bookmarks: it goes to `to` and leaves nothing behind in the browser's history. */
  | { readonly kind: 'moved'; readonly to: string }

export function addressOf(pathname: string): Address {
  const isAt = (path: string): boolean => matchPath(path, pathname) !== null
  if (isAt(PATHS.today)) {
    return { kind: 'today' }
  }
  if (isAt(PATHS.history)) {
    return { kind: 'history' }
  }
  if (isAt('/stats')) {
    return { kind: 'moved', to: PATHS.history }
  }
  if (isAt('/tags')) {
    return { kind: 'moved', to: PATHS.today } // Tags are in the sidebar now (D-186).
  }
  if (isAt(PATHS.settings)) {
    return { kind: 'settings' }
  }
  const tagId = matchPath('/tag/:tagId', pathname)?.params.tagId
  return tagId === undefined ? { kind: 'unknown' } : { kind: 'tag', tagId }
}

export type ShownPage =
  | { readonly kind: 'today' | 'history' | 'settings' | 'nothing_here' }
  /** A tag in use, or while the tags can't be read (`readable` false) the name last read, else "Tag". */
  | { readonly kind: 'tag'; readonly tagId: string; readonly name: string; readonly readable: boolean }
  /** A tag's address while the tags are still being read: only the frame shows, and after half a second the line that says so (spec 6.10). */
  | { readonly kind: 'waiting' }
  | { readonly kind: 'moved'; readonly to: string }

/** The tags are being read for the first time: the database opens, or their first read is under way. */
export function tagsAreLoading(log: Pick<SessionLogSnapshot, 'status' | 'tagsPending'>): boolean {
  return log.status === 'opening' || (log.status === 'ready' && log.tagsPending)
}

/** The page an address shows, with the tags as the session log has them now. */
export function pageAt(address: Address, log: Pick<SessionLogSnapshot, 'status' | 'tags' | 'lastReadTags' | 'tagsPending'>): ShownPage {
  if (address.kind === 'unknown') {
    return { kind: 'nothing_here' }
  }
  if (address.kind !== 'tag') {
    return address
  }
  const { tagId } = address
  const nameIn = (tags: SessionLogSnapshot['tags']): string | undefined => tags?.find((tag) => tag.id === tagId)?.name
  if (log.tags !== null) {
    const name = nameIn(log.tags)
    return name === undefined ? { kind: 'nothing_here' } : { kind: 'tag', tagId, name, readable: true }
  }
  if (tagsAreLoading(log)) {
    return { kind: 'waiting' }
  }
  return { kind: 'tag', tagId, name: nameIn(log.lastReadTags) ?? PAGE_WORDS.unknownTag, readable: false }
}

/**
 * The page that shows while one is held (D-186): `held` is a tag's page that
 * stays while you type its name, or while its tag is being deleted. It stays
 * only for as long as the address shows no such page any more: the tag is
 * gone, or the tags can't be read. Null when nothing is held.
 */
export function pageShown(now: ShownPage, held: ShownPage | null): ShownPage {
  return held === null || (now.kind === 'tag' && now.readable) ? now : held
}

/** A tag's page. */
export type ShownTagPage = Extract<ShownPage, { readonly kind: 'tag' }>

/** The page would say the same of its tag. */
export function isSameTagPage(a: ShownTagPage, b: ShownTagPage): boolean {
  return a.tagId === b.tagId && a.name === b.name && a.readable === b.readable
}

/**
 * The same while a finished session's row on a tag's page is in use: you type
 * in it, or its tag list is open. With the tag deleted in another tab the
 * address shows no such page any more, but this one stays, as it last was
 * (`last`), until you leave the row. Otherwise the page shows as ever, also
 * while the tags can't be read.
 */
export function pageWithRow(now: ShownPage, last: ShownTagPage | null, isRowInUse: boolean): ShownPage {
  return isRowInUse && last !== null && now.kind === 'nothing_here' ? last : now
}

/** The page's name, which is its title on the page too; null while there is no page to name yet. */
export function pageName(page: ShownPage): string | null {
  switch (page.kind) {
    case 'today':
      return PAGE_WORDS.today
    case 'history':
      return STATS_WORDS.title
    case 'tag':
      return page.name
    case 'settings':
      return SETTINGS_PAGE_WORDS.title
    case 'nothing_here':
      return PAGE_WORDS.nothingHere
    case 'waiting':
    case 'moved':
      return null
  }
}

/**
 * The browser tab's title. While a session or break is running or paused in
 * this tab, every page has the timer's ("24:13 · Focus", D-68); otherwise it
 * is the page's name.
 */
export function browserTitle(page: ShownPage, clock: { readonly tabTitle: string } | null): string {
  if (clock !== null) {
    return clock.tabTitle
  }
  const name = pageName(page)
  return name === null ? APP_NAME : pageTitle(name)
}
