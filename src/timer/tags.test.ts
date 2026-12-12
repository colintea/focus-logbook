import { describe, expect, it } from 'vitest'
import { AZ_104, READING_DELETED, tagId, tagRecord, WRITING } from '../testing/tags.ts'
import {
  addTag,
  checkStoredTags,
  checkTagRecord,
  deleteTag,
  MAX_TAGS,
  orderTags,
  renameTag,
  type Tag,
  TAG_WORDS,
  type TagCheck,
  tagInUse,
  tagsInUse,
} from './tags.ts'

/** The time of a change in these tests: 10 December 2026, 14:00:00.750 UTC. */
const NOW = Date.parse('2026-12-10T14:00:00.750Z')
/** NOW in whole seconds, as a tag keeps it. */
const NOW_SECOND = '2026-12-10T14:00:00.000Z'

/** The ID a new tag gets in these tests. */
const NEW_ID = tagId(99)

/** `count` tags in use, named "Tag 1" onwards. */
const tagsNamed = (count: number, from = 1): Tag[] => Array.from({ length: count }, (_unused, n) => tagRecord(from + n, `Tag ${from + n}`))

/** Two tags in use and a deleted one. */
const TAGS: readonly Tag[] = [AZ_104, WRITING, READING_DELETED]

describe('the words about tags (spec 6.6, D-102, D-105)', () => {
  it('are word for word', () => {
    expect(TAG_WORDS).toEqual({
      enterName: 'Enter a name',
      nameTooLong: 'At most 24 characters',
      nameTaken: 'You already have a tag with this name',
      tooMany: 'You can have up to 30 tags.',
      unknownTag: "That tag doesn't exist.",
      saveFailed: "Couldn't save the tag. Try again.",
    })
    expect(MAX_TAGS).toBe(30)
  })
})

describe('adding a tag (D-102)', () => {
  it('adds a tag in use with the given ID and the time in whole UTC seconds; the list keeps the others, deleted ones included', () => {
    expect(addTag(TAGS, 'Coding', NEW_ID, NOW)).toEqual({
      ok: true,
      tags: [...TAGS, { id: NEW_ID, name: 'Coding', deleted: false, updatedAt: NOW_SECOND }],
      tag: { id: NEW_ID, name: 'Coding', deleted: false, updatedAt: NOW_SECOND },
      changed: true,
    })
  })

  it('there are no default tags: the first tag is added to an empty list', () => {
    expect(addTag([], 'AZ-104 study', NEW_ID, NOW)).toMatchObject({ ok: true, tags: [{ name: 'AZ-104 study' }] })
  })

  it.each([
    ['0 characters', '', TAG_WORDS.enterName],
    ['only spaces', '   ', TAG_WORDS.enterName],
    ['1 character', 'A', null],
    ['24 characters', 'A'.repeat(24), null],
    ['25 characters', 'A'.repeat(25), TAG_WORDS.nameTooLong],
    ['24 characters with spaces at the ends', `  ${'A'.repeat(24)}  `, null],
    ['24 emoji', '📚'.repeat(24), null],
    ['25 emoji', '📚'.repeat(25), TAG_WORDS.nameTooLong],
  ])('a name of %s: %s', (_name, name, error) => {
    const change = addTag(TAGS, name, NEW_ID, NOW)
    expect(change.ok ? null : change.error).toBe(error)
  })

  it('keeps the name without the spaces at its ends', () => {
    expect(addTag(TAGS, '  Coding  ', NEW_ID, NOW)).toMatchObject({ ok: true, tag: { name: 'Coding' } })
  })

  it('refuses the name of another tag in use, ignoring case and the spaces at the ends: "az-104 study" clashes with "AZ-104 study"', () => {
    for (const name of ['az-104 study', 'AZ-104 STUDY', ' AZ-104 Study ', 'writing']) {
      expect(addTag(TAGS, name, NEW_ID, NOW)).toEqual({ ok: false, error: TAG_WORDS.nameTaken })
    }
    expect(addTag(TAGS, 'AZ-104 study 2', NEW_ID, NOW).ok).toBe(true)
  })

  it("frees a deleted tag's name again: a new tag with it gets a new ID, and the tombstone stays", () => {
    const change = addTag(TAGS, 'reading', NEW_ID, NOW)
    expect(change).toMatchObject({ ok: true, tag: { id: NEW_ID, name: 'reading' } })
    expect(change.ok && change.tags.filter((tag) => tag.id === READING_DELETED.id)).toEqual([READING_DELETED])
  })

  it('allows 30 tags in use; a 31st is refused, whatever its name', () => {
    expect(addTag(tagsNamed(MAX_TAGS - 1), 'Thirtieth', NEW_ID, NOW)).toMatchObject({ ok: true })
    expect(addTag(tagsNamed(MAX_TAGS), 'Thirty-first', NEW_ID, NOW)).toEqual({ ok: false, error: TAG_WORDS.tooMany })
    expect(addTag(tagsNamed(MAX_TAGS), '', NEW_ID, NOW)).toEqual({ ok: false, error: TAG_WORDS.tooMany })
  })

  it('deleted tags do not count toward the limit: 30 in use plus tombstones refuses, 29 in use plus tombstones allows one more', () => {
    const tombstones = tagsNamed(10, 100).map((tag) => ({ ...tag, deleted: true }))
    expect(addTag([...tagsNamed(MAX_TAGS - 1), ...tombstones], 'Thirtieth', NEW_ID, NOW)).toMatchObject({ ok: true })
    expect(addTag([...tagsNamed(MAX_TAGS), ...tombstones], 'Thirty-first', NEW_ID, NOW)).toEqual({ ok: false, error: TAG_WORDS.tooMany })
  })

  it('needs an unused UUID as the new ID: anything else is a bug, not a message', () => {
    expect(() => addTag(TAGS, 'Coding', 'coding', NOW)).toThrow()
    expect(() => addTag(TAGS, 'Coding', AZ_104.id, NOW)).toThrow()
    expect(() => addTag(TAGS, 'Coding', READING_DELETED.id, NOW)).toThrow()
  })
})

describe('renaming a tag (D-102)', () => {
  it('keeps its ID and sets a new time, so sessions saved with it keep it', () => {
    const change = renameTag(TAGS, WRITING.id, 'Writing drafts', NOW)
    const renamed = { ...WRITING, name: 'Writing drafts', updatedAt: NOW_SECOND }
    expect(change).toEqual({ ok: true, tags: [AZ_104, renamed, READING_DELETED], tag: renamed, changed: true })
  })

  it('can change only the case of its own name, but not take another tag in use', () => {
    expect(renameTag(TAGS, WRITING.id, 'WRITING', NOW)).toMatchObject({ ok: true, tag: { id: WRITING.id, name: 'WRITING' }, changed: true })
    expect(renameTag(TAGS, WRITING.id, 'az-104 study', NOW)).toEqual({ ok: false, error: TAG_WORDS.nameTaken })
  })

  it("may take a deleted tag's name", () => {
    expect(renameTag(TAGS, WRITING.id, 'Reading', NOW)).toMatchObject({ ok: true, tag: { id: WRITING.id, name: 'Reading' } })
  })

  it('the exact name it has already, spaces at the ends aside, changes nothing, its time included', () => {
    expect(renameTag(TAGS, WRITING.id, ' Writing ', NOW)).toEqual({ ok: true, tags: TAGS, tag: WRITING, changed: false })
  })

  it.each([
    ['an empty name', '', TAG_WORDS.enterName],
    ['25 characters', 'A'.repeat(25), TAG_WORDS.nameTooLong],
  ])('refuses %s', (_name, name, error) => {
    expect(renameTag(TAGS, WRITING.id, name, NOW)).toEqual({ ok: false, error })
  })

  it('is not held back by the limit: with 30 tags in use, a tag can still be renamed', () => {
    const thirty = tagsNamed(MAX_TAGS)
    expect(renameTag(thirty, thirty[0].id, 'Renamed', NOW)).toMatchObject({ ok: true, changed: true })
  })

  it.each([
    ['a deleted tag', READING_DELETED.id],
    ['an unknown ID', NEW_ID],
  ])("refuses %s: that tag doesn't exist", (_name, id) => {
    expect(renameTag(TAGS, id, 'Anything', NOW)).toEqual({ ok: false, error: TAG_WORDS.unknownTag })
  })
})

describe('deleting a tag (D-102)', () => {
  it('keeps it as a tombstone: the deleted flag set and a new time, its name and ID kept', () => {
    const tombstone = { ...AZ_104, deleted: true, updatedAt: NOW_SECOND }
    expect(deleteTag(TAGS, AZ_104.id, NOW)).toEqual({ ok: true, tags: [tombstone, WRITING, READING_DELETED], tag: tombstone, changed: true })
  })

  it('frees a place under the limit and the name', () => {
    const thirty = tagsNamed(MAX_TAGS)
    const deleted = deleteTag(thirty, thirty[0].id, NOW)
    if (!deleted.ok) {
      throw new Error('The delete was refused.')
    }
    expect(addTag(deleted.tags, 'tag 1', NEW_ID, NOW)).toMatchObject({ ok: true, tag: { name: 'tag 1' } })
  })

  it.each([
    ['a deleted tag', READING_DELETED.id],
    ['an unknown ID', NEW_ID],
  ])("refuses %s: that tag doesn't exist", (_name, id) => {
    expect(deleteTag(TAGS, id, NOW)).toEqual({ ok: false, error: TAG_WORDS.unknownTag })
  })
})

describe('the tags in use, A–Z (spec 3.6, D-101, D-102)', () => {
  it('leaves out deleted tags', () => {
    expect(tagsInUse(TAGS, 'en')).toEqual([AZ_104, WRITING])
  })

  it('ignores upper and lower case and accents, and orders numbers by value', () => {
    const names = ['writing', 'AZ-900', 'Week 10', 'az-104 study', 'Écrire', 'Week 2', 'b', 'Apple']
    const tags = names.map((name, n) => tagRecord(n + 1, name))
    expect(tagsInUse(tags, 'en').map((tag) => tag.name)).toEqual(['Apple', 'az-104 study', 'AZ-900', 'b', 'Écrire', 'Week 2', 'Week 10', 'writing'])
  })

  it('a lower-case name is not put after every capital, as a case-sensitive order would', () => {
    const tags = [tagRecord(1, 'zeta'), tagRecord(2, 'alpha'), tagRecord(3, 'Beta')]
    expect(orderTags(tags, 'en').map((tag) => tag.name)).toEqual(['alpha', 'Beta', 'zeta'])
  })

  it('settles names that compare equal by ID, whatever order they come in', () => {
    const first = tagRecord(1, 'Cafe')
    const second = tagRecord(2, 'café')
    expect(orderTags([second, first], 'en')).toEqual([first, second])
    expect(orderTags([first, second], 'en')).toEqual([first, second])
  })
})

describe('tagInUse: how a tag ID reads (D-102)', () => {
  it('is the tag in use with that ID; no ID, a deleted tag or an unknown ID reads as no tag', () => {
    expect(tagInUse(TAGS, AZ_104.id)).toEqual(AZ_104)
    expect(tagInUse(TAGS, null)).toBeUndefined()
    expect(tagInUse(TAGS, READING_DELETED.id)).toBeUndefined()
    expect(tagInUse(TAGS, NEW_ID)).toBeUndefined()
  })
})

/** WRITING, changed by `change`, as a record read from storage. */
function brokenTag(change: (record: Record<string, unknown>) => void): unknown {
  const record: Record<string, unknown> = { ...WRITING }
  change(record)
  return record
}

/** One bad record per individual check, each changing one thing in a record that otherwise passes. */
const BAD_TAGS: readonly [TagCheck, string, (record: Record<string, unknown>) => void][] = [
  ['fields', 'no ID', (r) => { delete r.id }],
  ['fields', 'a name that is a number', (r) => { r.name = 7 }],
  ['fields', 'a deleted flag as text', (r) => { r.deleted = 'false' }],
  ['fields', 'no deleted flag', (r) => { delete r.deleted }],
  ['fields', 'no updatedAt', (r) => { delete r.updatedAt }],
  ['fields', 'a time as a number', (r) => { r.updatedAt = Date.parse('2026-12-01T12:02:00Z') }],
  ['id', 'an ID that is not a UUID', (r) => { r.id = 'writing' }],
  ['id', 'a UUID in braces', (r) => { r.id = `{${WRITING.id}}` }],
  ['name', 'an empty name', (r) => { r.name = '' }],
  ['name', 'a name with a space at the end', (r) => { r.name = 'Writing ' }],
  ['name', 'a name of only spaces', (r) => { r.name = '   ' }],
  ['name', 'a name of 25 characters', (r) => { r.name = 'A'.repeat(25) }],
  ['timestamps', 'a time without milliseconds', (r) => { r.updatedAt = '2026-12-01T12:02:00Z' }],
  ['timestamps', 'a time that is not a whole second', (r) => { r.updatedAt = '2026-12-01T12:02:00.500Z' }],
  ['timestamps', 'a time in words', (r) => { r.updatedAt = 'yesterday' }],
]

describe('checkTagRecord: a stored tag is untrusted input (spec 9, D-102)', () => {
  it('passes the unbroken record, returning only the checked fields', () => {
    expect(checkTagRecord(brokenTag(() => undefined))).toEqual({ ok: true, value: WRITING })
    expect(checkTagRecord(brokenTag((r) => { r.color = 'red' }))).toEqual({ ok: true, value: WRITING })
  })

  it('passes a deleted tag: the tombstone is kept, so the deletion can sync in phase 3', () => {
    expect(checkTagRecord(READING_DELETED)).toEqual({ ok: true, value: READING_DELETED })
  })

  it.each(BAD_TAGS)('fails "%s": %s', (check, _name, change) => {
    expect(checkTagRecord(brokenTag(change))).toEqual({ ok: false, check })
  })

  it.each([
    ['nothing', undefined],
    ['null', null],
    ['text', 'Writing'],
    ['a list', [WRITING]],
  ])('fails "fields" for %s instead of a record', (_name, input) => {
    expect(checkTagRecord(input)).toEqual({ ok: false, check: 'fields' })
  })

  it('reads only its own fields, not inherited ones', () => {
    expect(checkTagRecord(Object.create(WRITING))).toEqual({ ok: false, check: 'fields' })
  })
})

describe('checkStoredTags: the rules between tags, read from storage (D-102)', () => {
  it('keeps the tags that pass, deleted ones included; no tags is fine', () => {
    expect(checkStoredTags([WRITING, READING_DELETED, AZ_104])).toEqual({ tags: [AZ_104, WRITING, READING_DELETED], leftOut: [] })
    expect(checkStoredTags([])).toEqual({ tags: [], leftOut: [] })
  })

  it('leaves out a record that fails a check, naming its position and the check, never the record', () => {
    const checked = checkStoredTags([AZ_104, brokenTag((r) => { r.name = '' }), WRITING])
    expect(checked).toEqual({ tags: [AZ_104, WRITING], leftOut: [{ index: 1, check: 'name' }] })
    expect(JSON.stringify(checked.leftOut)).not.toContain(WRITING.id)
  })

  it('leaves out a second record with the same ID', () => {
    expect(checkStoredTags([WRITING, { ...WRITING, name: 'Other' }])).toEqual({ tags: [WRITING], leftOut: [{ index: 1, check: 'id' }] })
  })

  it('leaves out a 31st tag in use, the one that changed last; deleted tags do not count', () => {
    const thirty = tagsNamed(MAX_TAGS)
    const thirtyFirst = tagRecord(31, 'Tag 31')
    const tombstones = tagsNamed(5, 100).map((tag) => ({ ...tag, deleted: true }))

    const checked = checkStoredTags([thirtyFirst, ...tombstones, ...thirty])
    expect(tagsInUse(checked.tags, 'en')).toEqual(tagsInUse(thirty, 'en'))
    expect(checked.tags).toHaveLength(MAX_TAGS + tombstones.length)
    expect(checked.leftOut).toEqual([{ index: 0, check: 'limit' }])
  })

  it('leaves out the later-changed of two tags in use with the same name, ignoring case; a deleted one does not clash', () => {
    const earlier = tagRecord(5, 'Coding', 1)
    const later = tagRecord(4, 'CODING', 2)
    const deleted = { ...tagRecord(6, 'coding', 0), deleted: true }
    expect(checkStoredTags([later, deleted, earlier])).toEqual({ tags: [deleted, earlier], leftOut: [{ index: 0, check: 'name_taken' }] })
  })

  it('of two that changed in the same second, the one with the later ID is left out', () => {
    const lowId = tagRecord(1, 'Coding', 3)
    const highId = tagRecord(2, 'coding', 3)
    expect(checkStoredTags([highId, lowId])).toEqual({ tags: [lowId], leftOut: [{ index: 0, check: 'name_taken' }] })
  })
})
