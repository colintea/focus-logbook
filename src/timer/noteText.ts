/**
 * The text of a note (spec 3.7; D-147, D-172, D-178): keeping two as one, what
 * was written since a moment, and where the cursor goes when the text changes
 * around it.
 *
 * Pure functions over strings. None of them ever drops a word that only one of
 * the texts has: where two versions can't be told apart, both are kept.
 */

import { nameLength } from './names.ts'
import { STORED_NOTE_MAX_CHARACTERS } from './validation.ts'

/** Is there anything in the note? One of only spaces and empty lines is no note. */
export function isWritten(text: string): boolean {
  return text.trim() !== ''
}

const isSpace = (character: string | undefined): boolean => character === undefined || /\s/.test(character)

/**
 * Where `longer` holds all of `part`, without the spaces at its ends, as whole
 * words, the last place if there are more; -1 if it doesn't. "Anna" isn't in
 * "Call Annabelle": dropping it would lose a word.
 */
function lastIndexIn(longer: string, part: string): number {
  const words = part.trim()
  for (let at = longer.lastIndexOf(words); at !== -1; at = at === 0 ? -1 : longer.lastIndexOf(words, at - 1)) {
    if (isSpace(longer[at - 1]) && isSpace(longer[at + words.length])) {
      return at
    }
  }
  return -1
}

/**
 * Where a text went that was kept as one with others (joinedNote): at the end,
 * just as it was, or as whole words among the rest. Null if it isn't in there.
 */
function placeOf(part: string, whole: string): { readonly start: number; readonly end: number } | null {
  const atEnd = whole.length - part.length
  if (whole.endsWith(part) && isSpace(whole[atEnd - 1])) {
    return { start: atEnd, end: whole.length }
  }
  const start = lastIndexIn(whole, part)
  return start === -1 ? null : { start, end: start + part.trim().length }
}

/** A note as long as one can be stored: what is over the limit is cut off its end (D-178). It takes twenty full notes in one. */
function storable(text: string): string {
  return nameLength(text) <= STORED_NOTE_MAX_CHARACTERS ? text : [...text.normalize('NFC')].slice(0, STORED_NOTE_MAX_CHARACTERS).join('')
}

/**
 * Two notes of one task, kept as one (D-172, D-178): the earlier one, an empty
 * line, and the later one. If one already holds all of the other, only the
 * longer one stays, so a text is never added to itself.
 *
 * Not while the later one is still being typed (`typing`): its "a" can become
 * any word, so that the earlier one has an "a" too says nothing yet, and what
 * comes behind it, or behind a space, must not run into the earlier one.
 */
export function joinedNote(earlier: string, later: string, typing = false): string {
  if (!isWritten(earlier)) {
    return later
  }
  if (typing && later !== '') {
    return storable(`${earlier.trimEnd()}\n\n${later}`)
  }
  if (!isWritten(later) || lastIndexIn(earlier, later) !== -1) {
    return earlier
  }
  return lastIndexIn(later, earlier) !== -1 ? later : storable(`${earlier.trimEnd()}\n\n${later}`)
}

/**
 * Does `longer` hold every word of `part`, in the same order? Then `part` can
 * be an earlier version of it, with more written in between since.
 */
export function holdsWords(longer: string, part: string): boolean {
  const looked = part.match(/\S+/g) ?? []
  let found = 0
  for (const word of longer.match(/\S+/g) ?? []) {
    found += word === looked[found] ? 1 : 0
  }
  return found === looked.length
}

// --- What was written ----------------------------------------------------------

/** One place where two lists differ: what the first has there, and what the second has instead. */
interface Change {
  readonly removed: readonly string[]
  readonly added: readonly string[]
}

/** The most comparisons one search for equal parts makes. Past it, everything between the equal ends counts as changed. */
const MOST_COMPARISONS = 1_000_000

/** Where `after` differs from `before`, in order, by their longest common part. */
function changesBetween(before: readonly string[], after: readonly string[]): readonly Change[] {
  const shorter = Math.min(before.length, after.length)
  let start = 0
  while (start < shorter && before[start] === after[start]) {
    start += 1
  }
  let end = 0
  while (end < shorter - start && before[before.length - 1 - end] === after[after.length - 1 - end]) {
    end += 1
  }
  const old = before.slice(start, before.length - end)
  const now = after.slice(start, after.length - end)
  if (old.length === 0 || now.length === 0 || old.length * now.length > MOST_COMPARISONS) {
    return old.length + now.length === 0 ? [] : [{ removed: old, added: now }]
  }
  // common[i][j]: how much old from i and now from j have in common, in order.
  const width = now.length + 1
  const common = new Uint32Array((old.length + 1) * width)
  for (let i = old.length - 1; i >= 0; i -= 1) {
    for (let j = now.length - 1; j >= 0; j -= 1) {
      common[i * width + j] = old[i] === now[j] ? common[(i + 1) * width + j + 1] + 1 : Math.max(common[(i + 1) * width + j], common[i * width + j + 1])
    }
  }
  const changes: Change[] = []
  let removed: string[] = []
  let added: string[] = []
  const close = (): void => {
    if (removed.length + added.length > 0) {
      changes.push({ removed, added })
      removed = []
      added = []
    }
  }
  let i = 0
  let j = 0
  while (i < old.length || j < now.length) {
    if (i < old.length && j < now.length && old[i] === now[j]) {
      close()
      i += 1
      j += 1
    } else if (j === now.length || (i < old.length && common[(i + 1) * width + j] >= common[i * width + j + 1])) {
      removed.push(old[i])
      i += 1
    } else {
      added.push(now[j])
      j += 1
    }
  }
  close()
  return changes
}

/** Words, and the spaces between them. */
const words = (text: string): readonly string[] => text.match(/\s+|\S+/g) ?? []

/**
 * What was written in a note since it said `from` (D-178): new lines whole,
 * and the new words of a line that was changed. What was taken out isn't in
 * it. A word that was changed is a new word.
 */
export function writtenSince(from: string, now: string): string {
  const parts = changesBetween(from.split('\n'), now.split('\n')).flatMap(({ removed, added }) => {
    const lines = added.join('\n')
    return removed.every((line) => !isWritten(line))
      ? [lines.replace(/^\s*\n/, '').trimEnd()]
      : changesBetween(words(removed.join('\n')), words(lines)).map((change) => change.added.join('').trim())
  })
  return parts.filter(isWritten).join('\n')
}

/**
 * A note that said `from`, was changed here to `now` and elsewhere to `other`
 * (joined with another, say): what was done here, done to the other one, so
 * typing goes on in it. If the old text isn't in there any more, what was
 * written here goes under it. `typing` as in joinedNote.
 */
export function rebasedNote(other: string, from: string, now: string, typing = false): string {
  if (now === from) {
    return other
  }
  if (other === from) {
    return now
  }
  if (!isWritten(from)) {
    return joinedNote(other, now, typing)
  }
  const place = placeOf(from, other)
  return place === null ? joinedNote(other, writtenSince(from, now), typing) : storable(other.slice(0, place.start) + now + other.slice(place.end))
}

/** The part of `kept` from its start, or from behind an empty line, that `text` holds every word of, in order: the longest there is, or '' for none. */
function partHeldBy(text: string, kept: string): string {
  const words = [...kept.matchAll(/\S+/g)]
  let held = words.length
  for (const word of (text.match(/\S+/g) ?? []).toReversed()) {
    held -= held > 0 && word === words[held - 1][0] ? 1 : 0
  }
  const first = words.slice(held).find(({ index }) => index === words[0].index || kept.endsWith('\n\n', index))
  return first === undefined ? '' : kept.slice(first.index)
}

/**
 * What the note on the card said when a name began to wait (D-178), worked out
 * after a reload from `kept`, the old task's note as stored, and `text`, what
 * is on the card. It was all of the old note, unless the stored notes couldn't
 * be read then: the card may have had only what was written in that tab, which
 * was added at the end of the stored one. If it can't be told, the answer is
 * '': then all of `text` counts as written since, and nothing is lost.
 */
export function noteBeforeWaiting(kept: string, text: string, notesUnread: boolean): string {
  if (!notesUnread) {
    return kept
  }
  const part = partHeldBy(text, kept)
  if (part !== '') {
    return part
  }
  for (let length = Math.min(kept.length, text.length); length > 0; length -= 1) {
    if (isSpace(text[length]) && isSpace(kept[kept.length - length - 1]) && kept.endsWith(text.slice(0, length))) {
      return text.slice(0, length)
    }
  }
  return ''
}

/**
 * Where the cursor goes when the text around it changes from `before` to
 * `after` without being typed (two notes joined, say): it stays where the
 * typing was. With only spaces typed so far, or nothing, that is the end, and
 * so it is in a text that has nothing to do with the one before. At the end of
 * a word that goes on now, because it was still being written elsewhere, it
 * goes behind the whole word.
 */
export function movedCaret(before: string, after: string, caret: number): number {
  if (!isWritten(before)) {
    return after.endsWith(before) ? after.length - (before.length - caret) : after.length
  }
  const place = placeOf(before, after)
  if (place !== null) {
    // Without the spaces in front of it, if those went.
    const gone = before.length - before.trimStart().length - (place.end - place.start === before.length ? before.length - before.trimStart().length : 0)
    return place.start + Math.min(Math.max(caret - gone, 0), place.end - place.start)
  }
  if (after.startsWith(before.slice(0, caret))) {
    const goesOn = caret === before.length && !isSpace(before[caret - 1])
    return goesOn ? caret + (/^\S*/.exec(after.slice(caret))?.[0].length ?? 0) : caret
  }
  const behind = before.slice(caret)
  const rest = after.endsWith(behind) ? behind : behind.trimStart()
  return rest !== '' && after.endsWith(rest) ? after.length - rest.length : after.length
}

/** The cursor in the note's field, and the space that the next thing typed there needs in front of it and behind it, or ''. */
export interface Cursor {
  readonly at: number
  readonly front: string
  readonly behind: string
}

/**
 * The cursor once the text around it changed from `before` to `after` without
 * being typed (movedCaret). If it stood behind a space, or in front of one,
 * and that space is gone, what is typed next must not run into the word there.
 */
export function movedCursor(before: string, { at: caret, front, behind }: Cursor, after: string): Cursor {
  const at = movedCaret(before, after, caret)
  const needed = (now: string | undefined, was: string | undefined, still: string): string => (!isSpace(now) && (still !== '' || isSpace(was)) ? ' ' : '')
  return { at, front: needed(after[at - 1], before[caret - 1], front), behind: needed(after[at], before[caret], behind) }
}

/** What goes in when `typed` is typed at the cursor, and the cursor behind it. */
export function typedAtCursor({ at, front, behind }: Cursor, typed: string): { readonly text: string; readonly cursor: Cursor } {
  const before = isSpace(typed[0]) ? '' : front
  const isApart = isSpace(typed.at(-1))
  return {
    text: `${before}${typed}${isApart ? '' : behind}`,
    cursor: { at: at + before.length + typed.length, front: '', behind: isApart ? behind : '' },
  }
}
