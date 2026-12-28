/**
 * What a field with a longest length takes of what is typed or pasted (spec
 * 3.7; D-178): at the limit, only as much as fits, and the end of the text is
 * never cut off to make room.
 *
 * Pure functions, so the limits are tested here and the fields stay thin. The
 * field asks before the browser changes it (`beforeinput`), so its own Undo
 * keeps working; where the browser doesn't let it, it asks afterwards.
 */

import { NAME_MAX_CHARACTERS, nameLength, oneLine } from './names.ts'
import { NOTE_MAX_CHARACTERS, TASK_NAME_MAX_CHARACTERS } from './validation.ts'

/** The text to keep, and where the cursor is in it. */
export interface Taken {
  readonly text: string
  readonly caret: number
}

const LOW_SURROGATE = /^[\uDC00-\uDFFF]/

/** Does the text split at `at` cut a character in two? */
function splitsCharacter(text: string, at: number): boolean {
  return at > 0 && LOW_SURROGATE.test(text.slice(at, at + 1))
}

/** Characters as you see them, so an emoji made of several parts is never cut in half. */
function charactersOf(text: string): readonly string[] {
  return typeof Intl.Segmenter === 'function' ? Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text), ({ segment }) => segment) : [...text]
}

/**
 * The text to keep when a field that said `before` would say `typed`, with
 * the cursor at `caret` (the end of what was put in, if that isn't known).
 * `count` counts its characters.
 *
 * - Up to `max` characters, all of it.
 * - Over that, as much of what was put in as fits, with the text around it as
 *   it was: a letter isn't taken, a paste as far as it fits.
 * - In a text that is over the limit already, only a change that doesn't make
 *   it longer (D-178).
 */
export function takeTyped(before: string, typed: string, max: number, caret?: number, count: (text: string) => number = nameLength): Taken {
  const shorter = Math.min(before.length, typed.length)
  let behind = 0
  const mostBehind = caret === undefined ? shorter : Math.min(shorter, typed.length - caret)
  while (behind < mostBehind && before[before.length - 1 - behind] === typed[typed.length - 1 - behind]) {
    behind += 1
  }
  while (behind > 0 && splitsCharacter(typed, typed.length - behind)) {
    behind -= 1
  }
  if (count(typed) <= max) {
    return { text: typed, caret: caret ?? typed.length - behind }
  }
  let start = 0
  while (start < shorter - behind && before[start] === typed[start]) {
    start += 1
  }
  while (start > 0 && (splitsCharacter(typed, start) || splitsCharacter(before, start))) {
    start -= 1
  }
  if (count(before) > max) {
    return count(typed) <= count(before) ? { text: typed, caret: caret ?? typed.length - behind } : { text: before, caret: before.length - behind }
  }
  const head = typed.slice(0, start)
  const tail = typed.slice(typed.length - behind)
  // In one Unicode form, as the characters are counted.
  const put = charactersOf(typed.slice(start, typed.length - behind).normalize('NFC'))
  const withFirst = (some: number): string => head + put.slice(0, some).join('')
  // The most of what was put in that fits.
  let fits = 0
  let tooMany = put.length
  while (tooMany - fits > 1) {
    const middle = Math.floor((fits + tooMany) / 2)
    if (count(withFirst(middle) + tail) <= max) {
      fits = middle
    } else {
      tooMany = middle
    }
  }
  if (fits === 0) {
    return { text: before, caret: before.length - behind }
  }
  return { text: withFirst(fits) + tail, caret: withFirst(fits).length }
}

/** What the note takes: 5,000 characters, as typed. One that is over that, because two were kept as one, only gets shorter. */
export function takeNote(before: string, typed: string, caret?: number): Taken {
  return takeTyped(before, typed, NOTE_MAX_CHARACTERS, caret)
}

/** What a name's field takes: one line of `max` characters, not counting the spaces before the name. */
function takeLine(before: string, typed: string, max: number, caret?: number): Taken {
  const line = oneLine(typed)
  const at = caret === undefined ? undefined : oneLine(typed.slice(0, caret)).length
  return takeTyped(before, line, max, at, (text) => nameLength(text.trimStart()))
}

/** What the task name's field takes: 120 characters (D-174). */
export function takeTaskName(before: string, typed: string, caret?: number): Taken {
  return takeLine(before, typed, TASK_NAME_MAX_CHARACTERS, caret)
}

/** What the field of a tag's or a preset's name takes, wherever it is: 24 characters (D-91, D-102, D-190). */
export function takeTagName(before: string, typed: string, caret?: number): Taken {
  return takeLine(before, typed, NAME_MAX_CHARACTERS, caret)
}

/** How a field takes text: takeNote, takeTaskName or takeTagName. */
export type Take = (before: string, typed: string, caret?: number) => Taken

/**
 * What a field that says `value`, with `start` to `end` selected, takes of
 * `put`, which is about to be typed or pasted there: null for all of it as it
 * is, else the part to put in instead, '' for nothing.
 */
export function partThatFits(value: string, start: number, end: number, put: string, take: Take): string | null {
  const typed = value.slice(0, start) + put + value.slice(end)
  const { text } = take(value, typed, start + put.length)
  if (text === typed) {
    return null
  }
  return text === value ? '' : text.slice(start, text.length - (value.length - end))
}
