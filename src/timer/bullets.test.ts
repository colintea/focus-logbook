import { describe, expect, it } from 'vitest'
import { bulletAfter } from './bullets.ts'

// Handoff 4.4 and D-178: bullets in a note, slice R6a's checks L1 to L6. The
// texts have "|" where the cursor is. That typing and Undo reach this in a
// real browser, a phone's keyboard included, is in the browser check.

/** What the note says after `typed` was put in at the cursor, the bullet's own change included, with the cursor in it. */
function after(note: string, typed: ' ' | '\n'): string {
  const at = note.indexOf('|')
  const text = note.slice(0, at) + typed + note.slice(at + 1)
  const caret = at + 1
  const change = bulletAfter(text, caret)
  if (change === null) {
    return `${text.slice(0, caret)}|${text.slice(caret)}`
  }
  return `${text.slice(0, change.start)}${change.text}|${text.slice(change.end)}`
}

describe('bullets', () => {
  it.each([
    ['at the start of the note', '-|', '• |'],
    ['at the start of a line', 'Slides\n-|', 'Slides\n• |'],
    ['in front of a text', 'Slides\n-|check them', 'Slides\n• |check them'],
    ['between two lines', 'one\n-|\ntwo', 'one\n• |\ntwo'],
  ])('"- " becomes one %s (L1)', (_where, note, expected) => {
    expect(after(note, ' ')).toBe(expected)
  })

  it.each([
    ['in the middle of a line', 'one -|', 'one - |'],
    ['after a space', ' -|', ' - |'],
    ['after two', '--|', '-- |'],
    ['after a bullet', '• -|', '• - |'],
  ])('but not %s', (_where, note, expected) => {
    expect(after(note, ' ')).toBe(expected)
  })

  it.each([
    ['at its end', '• one|', '• one\n• |'],
    ['at the end of a later one', 'x\n• one\n• two|', 'x\n• one\n• two\n• |'],
    ['in its text: the rest goes along', '• one|two', '• one\n• |two'],
    ['in front of its text, which stays (L2)', '• |one', '• \n• |one'],
    ['the same, with more lines after it (L2)', '• |one\n• two', '• \n• |one\n• two'],
  ])('Enter in a bullet starts the next one: %s (L1)', (_where, note, expected) => {
    expect(after(note, '\n')).toBe(expected)
  })

  it.each([
    ['the only one', '• |', '|'],
    ['the last one', '• one\n• |', '• one\n|'],
    ['one with only spaces', '• one\n•   |', '• one\n|'],
    ['one between two others', '• one\n• |\n• two', '• one\n|\n• two'],
  ])('Enter on an empty one ends the list: %s (L1)', (_where, note, expected) => {
    expect(after(note, '\n')).toBe(expected)
  })

  it.each([
    ['in a line without one', 'one|', 'one\n|'],
    ['in an empty note', '|', '\n|'],
    ['on an empty line', 'one\n|', 'one\n\n|'],
    ['on an empty first line', '|\none', '\n|\none'],
    ['in front of the bullet itself', '|• one', '\n|• one'],
  ])('Enter %s is only a line break', (_where, note, expected) => {
    expect(after(note, '\n')).toBe(expected)
  })

  it('none is added that doesn’t fit in 5,000 characters (L6)', () => {
    /** A note whose last line is a bullet, `length` long once Enter was typed. */
    const note = (length: number) => `• ${'a'.repeat(length - 3)}\n`
    expect(bulletAfter(note(4998), 4998)).toEqual({ start: 4998, end: 4998, text: '• ' })
    expect(bulletAfter(note(4999), 4999)).toBeNull()
    expect(bulletAfter(note(5000), 5000)).toBeNull()
    // Ending a list only makes it shorter.
    const full = `${'a'.repeat(4996)}\n• \n`
    expect(bulletAfter(full, full.length)).toEqual({ start: 4997, end: 5000, text: '' })
    // And an emoji counts as one character.
    const emoji = `• ${'📚'.repeat(4995)}\n`
    expect(bulletAfter(emoji, emoji.length)).toEqual({ start: emoji.length, end: emoji.length, text: '• ' })
  })
})
