/**
 * Bullets in a note (handoff 4.4, D-178): "- " at the start of a line becomes
 * a bullet, Enter in a bullet starts the next one, also in front of its text,
 * and Enter on an empty bullet ends the list.
 *
 * A pure function over the text as it is right after something was typed, so a
 * phone's keyboard, which sends no key events for a space, works like any
 * other. The field makes the change as if you typed it (pages/fieldTyping.ts), so
 * its own Undo takes a bullet back.
 */

import { takeNote } from './typedText.ts'

const BULLET = '• '

/** `text` goes in place of what is between `start` and `end`. */
export interface FieldChange {
  readonly start: number
  readonly end: number
  readonly text: string
}

/** The change itself, without looking at how long the note gets. */
function bulletChange(text: string, caret: number): FieldChange | null {
  if (caret === 0) {
    return null
  }
  const lineStart = text.lastIndexOf('\n', caret - 1) + 1
  if (text.slice(lineStart, caret) === '- ') {
    return { start: lineStart, end: caret, text: BULLET }
  }
  if (lineStart !== caret) {
    return null
  }
  // Right after a line break: was the line before it a bullet?
  const lineEnd = caret - 1
  const start = lineEnd === 0 ? 0 : text.lastIndexOf('\n', lineEnd - 1) + 1
  const line = text.slice(start, lineEnd)
  if (!line.startsWith(BULLET)) {
    return null
  }
  const [behind] = text.slice(caret).split('\n', 1)
  const isEmpty = line.trim() === BULLET.trim() && behind.trim() === ''
  return isEmpty ? { start, end: caret, text: '' } : { start: caret, end: caret, text: BULLET }
}

/**
 * What to change in a note that says `text` after a space or a line break was
 * typed right before `caret`, or null for nothing. A bullet that doesn't fit
 * isn't added (5,000 characters).
 */
export function bulletAfter(text: string, caret: number): FieldChange | null {
  const change = bulletChange(text, caret)
  if (change === null) {
    return null
  }
  const changed = text.slice(0, change.start) + change.text + text.slice(change.end)
  return takeNote(text, changed, change.start + change.text.length).text === changed ? change : null
}
