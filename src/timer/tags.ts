/**
 * Tags (spec 3.6; D-09, D-42, D-102): the tag record and its rules, the
 * words about tags, and the check for tags read from storage.
 *
 * Pure functions over plain data, like the rest of src/timer: no storage and
 * no clock. The changes return a new list or a message; src/storage runs them
 * inside the database transaction that saves them, against the stored tags
 * read again there, so two tabs can't both get past a rule (D-103).
 */

import type { Instant } from './countdown.ts'
import { NAME_MAX_CHARACTERS, nameLength, sameName, trimName } from './names.ts'
import { freeName } from './presets.ts'
import { isUuid, parseUtcSecond, toUtcSecond } from './validation.ts'

/** A tag on this device: the spec 10.1 shape (the user ID comes with accounts in phase 3). No default tags (D-102). */
export interface Tag {
  /** A UUID. */
  readonly id: string
  /** 1–24 characters with no spaces at the ends, unique among tags not deleted, ignoring case (D-42, D-102). */
  readonly name: string
  /** A deleted tag is kept with this flag set, hidden and not counted, so the deletion can sync in phase 3 (D-16, D-102). */
  readonly deleted: boolean
  /** When it last changed, UTC, ISO 8601, whole seconds, by this device's clock for now. */
  readonly updatedAt: string
}

/** At most this many tags that aren't deleted (D-42). */
export const MAX_TAGS = 30

/** The words about tags (spec 6.6, D-102). The screen shows them as they are. */
export const TAG_WORDS = {
  enterName: 'Enter a name',
  nameTooLong: 'At most 24 characters',
  nameTaken: 'You already have a tag with this name',
  tooMany: 'You can have up to 30 tags.',
  /** A change that couldn't be saved, in the picker's Create row (D-105). In the sidebar and on a tag's page the message at the bottom says it (shell/message.ts). */
  saveFailed: "Couldn't save the tag. Try again.",
  /** Not worded in the spec: the screen only ever names tags in use. */
  unknownTag: "That tag doesn't exist.",
} as const

// --- Order (spec 3.6, D-101, D-102) ---------------------------------------

/**
 * Tags are listed A–Z: upper and lower case and accents count as the same
 * letter, and numbers in order ("AZ-104" before "AZ-900", "Week 2" before
 * "Week 10"). Equal names are settled by ID, so the order is always the same.
 * `locale` is the device's (undefined) in the app; tests pin one.
 */
export function orderTags(tags: readonly Tag[], locale?: string): Tag[] {
  const collator = new Intl.Collator(locale, { sensitivity: 'base', numeric: true })
  return [...tags].sort((a, b) => collator.compare(a.name, b.name) || compareText(a.id, b.id))
}

/** The tags in use (not deleted), A–Z: the picker's rows and the sidebar's. */
export function tagsInUse(tags: readonly Tag[], locale?: string): Tag[] {
  return orderTags(
    tags.filter((tag) => !tag.deleted),
    locale,
  )
}

/**
 * The tag in use with this ID, or undefined if there is none: no ID, a
 * deleted tag or an unknown one. Anything that reads a session's tag ID uses
 * this, so a session saved with a tag deleted since reads as no tag (D-102).
 */
export function tagInUse(tags: readonly Tag[], id: string | null): Tag | undefined {
  return id === null ? undefined : tags.find((tag) => tag.id === id && !tag.deleted)
}

// --- Changes (D-102) ------------------------------------------------------

/**
 * A change that was applied: the whole list after it (deleted tags
 * included), the tag as it is now, and whether anything changed (a rename to
 * the same name changes nothing). Or why it was refused, in the words the
 * screen shows.
 */
export type TagChange =
  | { readonly ok: true; readonly tags: readonly Tag[]; readonly tag: Tag; readonly changed: boolean }
  | { readonly ok: false; readonly error: string }

/**
 * How to fix a name, or null if it can be saved: 1–24 characters once the
 * spaces at the ends are removed, and not the name of another tag in use,
 * ignoring case (names.ts, as for presets). A deleted tag's name is free
 * again. `renaming` is the tag being renamed, which may keep its own name in
 * another letter case ("az-104 study" to "AZ-104 Study", D-110). The Tags
 * page uses it to say what's wrong before saving; the changes below run it
 * again inside the database transaction (D-103).
 */
export function tagNameError(name: string, tags: readonly Tag[], renaming: string | null): string | null {
  const trimmed = trimName(name)
  if (trimmed === '') {
    return TAG_WORDS.enterName
  }
  if (nameLength(trimmed) > NAME_MAX_CHARACTERS) {
    return TAG_WORDS.nameTooLong
  }
  const taken = tags.some((tag) => !tag.deleted && tag.id !== renaming && sameName(tag.name, trimmed))
  return taken ? TAG_WORDS.nameTaken : null
}

/**
 * Adds a tag named `name` (the spaces at its ends removed) with the ID `id`,
 * at `now`. Refused with 30 tags in use, or a name that breaks a rule. `tags`
 * is every tag, deleted ones included.
 */
export function addTag(tags: readonly Tag[], name: string, id: string, now: Instant): TagChange {
  if (tags.filter((tag) => !tag.deleted).length >= MAX_TAGS) {
    return { ok: false, error: TAG_WORDS.tooMany }
  }
  const error = tagNameError(name, tags, null)
  if (error !== null) {
    return { ok: false, error }
  }
  if (!isUuid(id) || tags.some((tag) => tag.id === id)) {
    throw new Error('A new tag needs an unused ID in UUID format.')
  }
  const tag: Tag = { id, name: trimName(name), deleted: false, updatedAt: toUtcSecond(now) }
  return { ok: true, tags: [...tags, tag], tag, changed: true }
}

/**
 * Renames a tag in use, keeping its ID, so sessions saved with it keep it.
 * Renaming it to exactly the name it has changes nothing, its time included.
 */
export function renameTag(tags: readonly Tag[], id: string, name: string, now: Instant): TagChange {
  const current = tagInUse(tags, id)
  if (current === undefined) {
    return { ok: false, error: TAG_WORDS.unknownTag }
  }
  const error = tagNameError(name, tags, id)
  if (error !== null) {
    return { ok: false, error }
  }
  const trimmed = trimName(name)
  if (trimmed === current.name) {
    return { ok: true, tags, tag: current, changed: false }
  }
  const tag: Tag = { ...current, name: trimmed, updatedAt: toUtcSecond(now) }
  return { ok: true, tags: tags.map((item) => (item.id === id ? tag : item)), tag, changed: true }
}

/**
 * Deletes a tag in use: it is kept with its deleted flag set and a new time
 * (a tombstone), hidden and not counted, so the deletion can sync and its
 * name is free again. Sessions saved with it are never rewritten (D-08).
 */
export function deleteTag(tags: readonly Tag[], id: string, now: Instant): TagChange {
  const current = tagInUse(tags, id)
  if (current === undefined) {
    return { ok: false, error: TAG_WORDS.unknownTag }
  }
  const tag: Tag = { ...current, deleted: true, updatedAt: toUtcSecond(now) }
  return { ok: true, tags: tags.map((item) => (item.id === id ? tag : item)), tag, changed: true }
}

/**
 * Undo of a delete (D-152, D-186): the tag `id` is in use again, with the same
 * ID, so its sessions have it again, and changed now, so it doesn't tuck away.
 * If its name was taken meanwhile it comes back with a number, "Reading 2".
 * Refused with 30 others in use. One that is in use already stays as it is.
 */
export function undeleteTag(tags: readonly Tag[], id: string, now: Instant): TagChange {
  const stored = tags.find((tag) => tag.id === id)
  if (stored === undefined) {
    return { ok: false, error: TAG_WORDS.unknownTag }
  }
  if (!stored.deleted) {
    return { ok: true, tags, tag: stored, changed: false }
  }
  if (tags.filter((tag) => !tag.deleted).length >= MAX_TAGS) {
    return { ok: false, error: TAG_WORDS.tooMany }
  }
  const tag: Tag = { ...stored, name: freeName(stored.name, tags), deleted: false, updatedAt: toUtcSecond(now) }
  return { ok: true, tags: tags.map((item) => (item.id === id ? tag : item)), tag, changed: true }
}

// --- Tags read from storage (spec 9, D-102) -------------------------------

/**
 * The checks a tag read from storage must pass, in the order they run. The
 * console names the one that failed, never the record.
 */
export type TagCheck =
  /** Not a plain object, or a field is missing or has the wrong type. */
  | 'fields'
  /** The ID isn't in UUID format, or an earlier record has the same one. */
  | 'id'
  /** The name is empty, over 24 characters, or has spaces at its ends. */
  | 'name'
  /** The time isn't an exact UTC time in whole seconds. */
  | 'timestamps'
  /** It would be a 31st tag in use. */
  | 'limit'
  /** A tag in use that changed earlier has the same name, ignoring case. */
  | 'name_taken'

export type TagRecordCheck = { readonly ok: true; readonly value: Tag } | { readonly ok: false; readonly check: TagCheck }

/** Thrown inside checkTagRecord at the first failed check, and caught there. */
class TagCheckFailed {
  readonly check: TagCheck
  constructor(check: TagCheck) {
    this.check = check
  }
}

function fail(check: TagCheck): never {
  throw new TagCheckFailed(check)
}

type Fields = Readonly<Record<string, unknown>>

/** A field the record must have as its own property, of the type `is` accepts; anything else fails 'fields'. */
function own<T>(fields: Fields, name: string, is: (value: unknown) => value is T): T {
  const value = Object.hasOwn(fields, name) ? fields[name] : undefined
  if (!is(value)) {
    fail('fields')
  }
  return value
}

const isString = (value: unknown): value is string => typeof value === 'string'
const isBoolean = (value: unknown): value is boolean => typeof value === 'boolean'

/**
 * Checks one tag record read from storage (spec 9). Returns a record built
 * from the checked fields only, or the first check that failed. The rules
 * between tags (the limit, unique names) are checkStoredTags's.
 */
export function checkTagRecord(input: unknown): TagRecordCheck {
  try {
    if (typeof input !== 'object' || input === null || Array.isArray(input)) {
      fail('fields')
    }
    const fields = input as Fields
    const id = own(fields, 'id', isString)
    const name = own(fields, 'name', isString)
    const deleted = own(fields, 'deleted', isBoolean)
    const updatedAt = own(fields, 'updatedAt', isString)

    if (!isUuid(id)) {
      fail('id')
    }
    // Stored exactly as the rules keep it: trimmed, 1–24 characters.
    if (name === '' || trimName(name) !== name || nameLength(name) > NAME_MAX_CHARACTERS) {
      fail('name')
    }
    if (parseUtcSecond(updatedAt) === null) {
      fail('timestamps')
    }
    return { ok: true, value: { id, name, deleted, updatedAt } }
  } catch (error) {
    if (error instanceof TagCheckFailed) {
      return { ok: false, check: error.check }
    }
    throw error
  }
}

export interface CheckedTags {
  /** The tags that passed, deleted ones included, in no particular order. */
  readonly tags: readonly Tag[]
  /** Each record left out: its position in the input and the check it failed. Never the record itself. */
  readonly leftOut: readonly { readonly index: number; readonly check: TagCheck }[]
}

/**
 * Checks the tags read from storage before use (spec 9, D-102): each record
 * with checkTagRecord, then the rules between them: at most 30 in use, and no
 * two in use with the same name. Those are applied in the order the tags last
 * changed (then by ID), so of a clashing pair, or past the 30th, the tag that
 * changed later is left out. A record that fails is left out; it stays stored.
 * Deleted tags are kept, but neither counted nor compared. There are no
 * default tags, so an empty list is fine.
 */
export function checkStoredTags(records: readonly unknown[]): CheckedTags {
  const leftOut: { index: number; check: TagCheck }[] = []
  const passed: { readonly index: number; readonly tag: Tag }[] = []
  const ids = new Set<string>()
  records.forEach((record, index) => {
    const checked = checkTagRecord(record)
    if (!checked.ok) {
      leftOut.push({ index, check: checked.check })
    } else if (ids.has(checked.value.id)) {
      leftOut.push({ index, check: 'id' })
    } else {
      ids.add(checked.value.id)
      passed.push({ index, tag: checked.value })
    }
  })

  passed.sort((a, b) => compareText(a.tag.updatedAt, b.tag.updatedAt) || compareText(a.tag.id, b.tag.id))
  const kept: Tag[] = []
  let inUse = 0
  for (const { index, tag } of passed) {
    if (!tag.deleted) {
      if (inUse >= MAX_TAGS) {
        leftOut.push({ index, check: 'limit' })
        continue
      }
      if (kept.some((other) => !other.deleted && sameName(other.name, tag.name))) {
        leftOut.push({ index, check: 'name_taken' })
        continue
      }
      inUse += 1
    }
    kept.push(tag)
  }
  leftOut.sort((a, b) => a.index - b.index)
  return { tags: kept, leftOut }
}

/** Orders stored times and IDs: whole-second UTC times in this exact form sort in time order as text. */
function compareText(a: string, b: string): number {
  if (a === b) {
    return 0
  }
  return a < b ? -1 : 1
}
