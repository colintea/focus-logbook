/**
 * For tests only (the app never imports it): tag records with fixed IDs and
 * times, so tests can compare lists exactly.
 */

import type { Tag } from '../timer/tags.ts'
import { toUtcSecond } from '../timer/validation.ts'
import { ADDED_AT } from './presets.ts'

/** A tag in use, last changed `order` minutes after ADDED_AT (1 December 2026), with an ID made from `n`. */
export function tagRecord(n: number, name: string, order = n): Tag {
  return { id: tagId(n), name, deleted: false, updatedAt: toUtcSecond(ADDED_AT + order * 60_000) }
}

/** A UUID made from `n`, the same each time: 00000000-0000-4000-8000-0000000000nn. */
export function tagId(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
}

/** AZ-104 study, the spec's example tag. */
export const AZ_104 = tagRecord(1, 'AZ-104 study')

/** Writing. */
export const WRITING = tagRecord(2, 'Writing')

/** Reading, deleted: a tombstone. */
export const READING_DELETED: Tag = { ...tagRecord(3, 'Reading'), deleted: true }
