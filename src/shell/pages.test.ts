import { describe, expect, it } from 'vitest'
import type { StorageStatus } from '../storage/sessionLog.ts'
import { AZ_104, WRITING } from '../testing/tags.ts'
import { addressOf, browserTitle, isSameTagPage, pageAt, pageName, pageShown, pageWithRow, PATHS, type ShownPage, type ShownTagPage } from './pages.ts'

type Log = Parameters<typeof pageAt>[1]

/** The tags have been read. */
const READ: Log = { status: 'ready', tags: [AZ_104, WRITING], lastReadTags: [AZ_104, WRITING], tagsPending: false }
/** The database is still opening. */
const OPENING: Log = { status: 'opening', tags: null, lastReadTags: null, tagsPending: true }
/** It is open, and the tags are being read. */
const READING: Log = { ...OPENING, status: 'ready' }

const at = (path: string, log: Log = READ): ShownPage => pageAt(addressOf(path), log)

describe('addresses (handoff 4.17)', () => {
  it.each([
    ['/', 'today', 'Today'],
    ['/history', 'history', 'History'],
    ['/settings', 'settings', 'Settings'],
  ] as const)('%s is a page of its own, whatever has been read', (path, kind, name) => {
    for (const log of [READ, OPENING, READING]) {
      expect(at(path, log)).toEqual({ kind })
    }
    expect(pageName(at(path))).toBe(name)
    expect(at(`${path}/`.replace('//', '/'))).toEqual({ kind })
  })

  it.each([
    ['/stats', '/history'],
    // There is no page for all tags: each has its own (D-186).
    ['/tags', '/'],
  ])('%s goes to %s, whatever has been read', (path, to) => {
    for (const log of [READ, OPENING, READING]) {
      expect(at(path, log)).toEqual({ kind: 'moved', to })
      expect(at(`${path}/`, log)).toEqual({ kind: 'moved', to })
    }
  })

  it('/tag/ID is that tag’s page, named after it', () => {
    expect(at(PATHS.tag(AZ_104.id))).toEqual({ kind: 'tag', tagId: AZ_104.id, name: 'AZ-104 study', readable: true })
    // Renamed in another tab: the tags are read again, and the title follows.
    const renamed = { ...AZ_104, name: 'AZ-305' }
    expect(at(PATHS.tag(AZ_104.id), { ...READ, tags: [renamed], lastReadTags: [renamed] })).toMatchObject({ name: 'AZ-305' })
  })

  it.each([
    ['a deleted tag', '00000000-0000-4000-8000-000000000003'],
    ['a tag that never was', '00000000-0000-4000-8000-0000000000ff'],
    ['something that isn’t a tag’s ID', 'not-a-uuid'],
    ['something with a slash and spaces in it', 'a%2Fb c'],
    ['an ID with a broken escape', '%E0%A4%A'],
  ])('%s shows "Nothing here" once the tags have been read, and never before', (_name, id) => {
    expect(at(`/tag/${id}`)).toEqual({ kind: 'nothing_here' })
    expect(at(`/tag/${id}`, OPENING)).toEqual({ kind: 'waiting' })
    expect(at(`/tag/${id}`, READING)).toEqual({ kind: 'waiting' })
  })

  it('a tag deleted while you’re on its page: "Nothing here" from the next read', () => {
    expect(at(PATHS.tag(AZ_104.id), { ...READ, tags: [WRITING], lastReadTags: [WRITING] })).toEqual({ kind: 'nothing_here' })
  })

  const CANT_READ: readonly StorageStatus[] = ['unavailable', 'stepped_aside', 'closed_by_browser', 'upgrade_blocked', 'ready']
  it.each(CANT_READ)('tags that can’t be read (%s): the name last read, or "Tag", never "Nothing here"', (status) => {
    const log: Log = { status, tags: null, lastReadTags: [AZ_104], tagsPending: false }
    expect(at(PATHS.tag(AZ_104.id), log)).toEqual({ kind: 'tag', tagId: AZ_104.id, name: 'AZ-104 study', readable: false })
    expect(at(PATHS.tag(WRITING.id), log)).toMatchObject({ name: 'Tag', readable: false })
    expect(at('/tag/not-a-uuid', { ...log, lastReadTags: null })).toMatchObject({ name: 'Tag', readable: false })
  })

  it.each(['/no-such-page', '/privacy', '/tag', '/tag/', `/tag/${AZ_104.id}/more`, '/history/2026'])('%s shows "Nothing here" at once', (path) => {
    for (const log of [READ, OPENING, READING]) {
      expect(at(path, log)).toEqual({ kind: 'nothing_here' })
    }
  })
})

describe('a tag’s page that is held, while you type its name or it is being deleted (P4, P7)', () => {
  const path = PATHS.tag(AZ_104.id)
  const page = at(path)
  const GONE: Log = { ...READ, tags: [WRITING], lastReadTags: [WRITING] }
  const UNREAD: Log = { ...READ, tags: null }

  it('stays when its tag is deleted, or the tags can’t be read any more', () => {
    expect(pageShown(at(path, GONE), page)).toBe(page)
    expect(pageShown(at(path, UNREAD), page)).toBe(page)
  })

  it('without one, or once it is let go, the page is what is true by then', () => {
    expect(pageShown(at(path, GONE), null)).toEqual({ kind: 'nothing_here' })
    expect(pageShown(at(path, UNREAD), null)).toMatchObject({ kind: 'tag', readable: false })
  })

  it('follows the tag while it is there: its new name from another tab', () => {
    const renamed = { ...AZ_104, name: 'AZ-305' }
    expect(pageShown(at(path, { ...READ, tags: [renamed] }), page)).toMatchObject({ name: 'AZ-305', readable: true })
  })
})

// D-186, slice R8b's check R8: on a tag's page you can type in a session's row, or have its tag list open.
describe('a tag’s page with a row on it in use', () => {
  const path = PATHS.tag(AZ_104.id)
  const last = at(path) as ShownTagPage
  const GONE: Log = { ...READ, tags: [WRITING] }

  it('stays as it last was when the tag is deleted in another tab, and goes once you leave the row', () => {
    expect(pageWithRow(at(path, GONE), last, true)).toBe(last)
    expect(pageWithRow(at(path, GONE), last, false)).toEqual({ kind: 'nothing_here' })
  })

  it('is what it is now as long as there is one: a new name, or tags that can’t be read', () => {
    const renamed = at(path, { ...READ, tags: [{ ...AZ_104, name: 'AZ-305' }] })
    expect(pageWithRow(renamed, last, true)).toBe(renamed)
    const unread = at(path, { ...READ, tags: null })
    expect(unread).toMatchObject({ kind: 'tag', readable: false })
    expect(pageWithRow(unread, last, true)).toBe(unread)
  })

  it('is no page that wasn’t there: an address of no tag, or any other page', () => {
    expect(pageWithRow(at(path, GONE), null, true)).toEqual({ kind: 'nothing_here' })
    expect(pageWithRow(at('/history'), null, true)).toEqual({ kind: 'history' })
  })

  it('is remembered anew only when it says something else', () => {
    expect(isSameTagPage(last, at(path) as ShownTagPage)).toBe(true)
    for (const change of [{ name: 'AZ-305' }, { readable: false }, { tagId: WRITING.id }]) {
      expect(isSameTagPage(last, { ...last, ...change })).toBe(false)
    }
  })
})

describe('the browser tab’s title', () => {
  it.each([
    ['/', 'Today · Wellspent'],
    ['/history', 'History · Wellspent'],
    [PATHS.tag(AZ_104.id), 'AZ-104 study · Wellspent'],
    ['/settings', 'Settings · Wellspent'],
    ['/no-such-page', 'Nothing here · Wellspent'],
  ])('%s with no timer running: %s', (path, title) => {
    expect(browserTitle(at(path), null)).toBe(title)
  })

  it('has only the name while a tag’s address waits for the tags, or an old address moves on', () => {
    expect(browserTitle(at(PATHS.tag(AZ_104.id), OPENING), null)).toBe('Wellspent')
    expect(browserTitle(at('/stats'), null)).toBe('Wellspent')
    expect(browserTitle(at('/tags'), null)).toBe('Wellspent')
  })

  it('is the timer’s on every page while a session or break is under way here', () => {
    for (const path of ['/', '/history', PATHS.tag(AZ_104.id), '/settings', '/no-such-page']) {
      expect(browserTitle(at(path), { tabTitle: '24:13 · Focus' })).toBe('24:13 · Focus')
    }
  })
})
