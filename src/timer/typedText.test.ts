import { describe, expect, it } from 'vitest'
import { NAME_MAX_CHARACTERS, nameLength } from './names.ts'
import { partThatFits, takeNote, takeTagName, takeTaskName } from './typedText.ts'
import { NOTE_MAX_CHARACTERS, STORED_NOTE_MAX_CHARACTERS, TASK_NAME_MAX_CHARACTERS } from './validation.ts'

// Spec 3.7 and 14 (D-178): what a full note or task name takes. The numbers
// are slice R6a's checks (T1 to T4).

/** Puts `text` in at the "|", as typing or a paste does: what the field said, would say, and where the cursor would be. */
function putIn(field: string, text: string): readonly [string, string, number] {
  const [head, tail] = field.split('|')
  return [head + tail, head + text + tail, head.length + text.length]
}

const LIMITS = [
  ['note', takeNote, NOTE_MAX_CHARACTERS],
  ['task name', takeTaskName, TASK_NAME_MAX_CHARACTERS],
  ['tag name', takeTagName, NAME_MAX_CHARACTERS],
] as const

it('the limits: 5,000 typed, 100,000 stored, 120 for a task’s name and 24 for a tag’s (V4, D-102)', () => {
  expect([NOTE_MAX_CHARACTERS, STORED_NOTE_MAX_CHARACTERS, TASK_NAME_MAX_CHARACTERS, NAME_MAX_CHARACTERS]).toEqual([5000, 100_000, 120, 24])
})

describe.each(LIMITS)('a full %s (T1, T2, T4)', (_field, take, max) => {
  it('takes everything up to the limit', () => {
    expect(take('', '')).toEqual({ text: '', caret: 0 })
    expect(take(...putIn(`${'a'.repeat(max - 1)}|`, 'b'))).toEqual({ text: `${'a'.repeat(max - 1)}b`, caret: max })
    expect(take('', '📚'.repeat(max)).text).toBe('📚'.repeat(max))
  })

  it('does not take a letter, wherever it is typed, and keeps its end', () => {
    const full = `${'a'.repeat(max - 5)}WXYZ!`
    expect(take(...putIn(`${full}|`, 'b'))).toEqual({ text: full, caret: max })
    expect(take(...putIn(`|${full}`, 'b'))).toEqual({ text: full, caret: 0 })
    expect(take(...putIn(`aa|${full.slice(2)}`, 'b'))).toEqual({ text: full, caret: 2 })
    // The same letter as the ones around it, so only the cursor tells where it was typed.
    expect(take(...putIn(`aa|${full.slice(2)}`, 'a'))).toEqual({ text: full, caret: 2 })
  })

  it('takes a paste as far as it fits, with the cursor behind it', () => {
    const taken = take(...putIn(`ab|${'c'.repeat(max - 5)}Z`, 'x1y2'))
    expect(taken).toEqual({ text: `abx1${'c'.repeat(max - 5)}Z`, caret: 4 })
    expect(take(...putIn('|', 'p'.repeat(max + 1)))).toEqual({ text: 'p'.repeat(max), caret: max })
  })

  it('takes text in place of other text as far as it fits', () => {
    const before = `ab${'c'.repeat(max - 3)}Z`
    expect(take(before, `aLONG${'c'.repeat(max - 3)}Z`, 5)).toEqual({ text: `aL${'c'.repeat(max - 3)}Z`, caret: 2 })
  })

  it('counts an emoji as one, and cuts none in half', () => {
    const books = '📚'.repeat(max - 1)
    const taken = take(...putIn(`${books}|`, '🎧🎧'))
    expect(taken.text).toBe(`${books}🎧`)
    expect(nameLength(taken.text)).toBe(max)
    expect(take(...putIn(`${'📚'.repeat(max)}|`, '🎧')).text).toBe('📚'.repeat(max))
    // One made of several parts, which needs more room than there is, isn't taken at all.
    expect(take(...putIn(`${books}|`, '👩‍👩‍👧'))).toEqual({ text: books, caret: books.length })
    // Two that share their first half: 📚 and 📙.
    expect(take(...putIn(`📚|${'a'.repeat(max - 1)}`, '📙')).text).toBe(`📚${'a'.repeat(max - 1)}`)
  })

  it('cuts none in half when one with the same second half takes its place: 🔖 and 🤖 (G3)', () => {
    expect('🔖'[1]).toBe('🤖'[1])
    const head = 'a'.repeat(max - 3)
    const taken = { text: `${head}🤖🤖🤖`, caret: max + 3 }
    // Where the field can only look afterwards: the cursor isn't known, or is in front of what was dropped in.
    expect(take(`${head}bb🔖`, `${head}🤖🤖🤖🤖`)).toEqual(taken)
    expect(take(`${head}bb🔖`, `${head}🤖🤖🤖🤖`, head.length)).toEqual(taken)
    // Where it isn't the end of the text.
    expect(take(`bb🔖${head}`, `🤖🤖🤖🤖${head}`, 0)).toEqual({ text: `🤖🤖🤖${head}`, caret: 6 })
  })
})

describe('a note over 5,000, because two were kept as one (T3)', () => {
  const long = `${'a'.repeat(5000)}\n\n${'b'.repeat(4998)}`

  it('takes only a change that does not make it longer', () => {
    expect(take(`${long}|`, 'c')).toEqual({ text: long, caret: long.length })
    expect(take(`|${long}`, 'c')).toEqual({ text: long, caret: 0 })
    expect(takeNote(long, long.slice(1), 0)).toEqual({ text: long.slice(1), caret: 0 })
    expect(takeNote(long, `c${long.slice(1)}`, 1)).toEqual({ text: `c${long.slice(1)}`, caret: 1 })
    expect(takeNote(long, `cc${long.slice(1)}`, 2).text).toBe(long)
  })

  it('takes letters again once it is under 5,000', () => {
    expect(takeNote(long, 'a'.repeat(4999), 4999).text).toBe('a'.repeat(4999))
    expect(takeNote('a'.repeat(4999), `${'a'.repeat(4999)}b`, 5000).text).toBe(`${'a'.repeat(4999)}b`)
  })

  function take(field: string, text: string) {
    return takeNote(...putIn(field, text))
  }
})

describe('the task name (T4)', () => {
  it('stays on one line, and the spaces before it do not count', () => {
    expect(takeTaskName('', 'Write\nthe copy', 14)).toEqual({ text: 'Write the copy', caret: 14 })
    const full = `  ${'a'.repeat(120)}`
    expect(takeTaskName('', full).text).toBe(full)
    expect(takeTaskName(full, `${full}b`, 123).text).toBe(full)
  })
})

describe('what a field puts in instead of what was typed or pasted (T1, T3, T4)', () => {
  const full = 'a'.repeat(4990)

  it('nothing instead while all of it fits', () => {
    expect(partThatFits('Slides', 6, 6, '!', takeNote)).toBeNull()
    expect(partThatFits(full, 10, 20, 'b'.repeat(20), takeNote)).toBeNull()
  })

  it('a paste as far as it fits, in place of what is selected, and nothing in a full note', () => {
    expect(partThatFits(full, 10, 10, 'b'.repeat(6000), takeNote)).toBe('b'.repeat(10))
    expect(partThatFits(full, 10, 15, 'b'.repeat(6000), takeNote)).toBe('b'.repeat(15))
    expect(partThatFits('a'.repeat(5000), 10, 10, 'b', takeNote)).toBe('')
    expect(partThatFits('a'.repeat(5000), 10, 11, 'b', takeNote)).toBeNull()
  })

  it('also when it begins or ends like the text around it, and never half an emoji', () => {
    expect(partThatFits(full, 10, 10, 'a'.repeat(6000), takeNote)).toBe('a'.repeat(10))
    expect(partThatFits('a'.repeat(4999), 4999, 4999, '📚📚', takeNote)).toBe('📚')
    expect(partThatFits('a'.repeat(5000), 5000, 5000, '📚', takeNote)).toBe('')
  })

  it('in a note over 5,000, only what doesn’t make it longer', () => {
    const over = 'a'.repeat(6000)
    expect(partThatFits(over, 10, 10, 'b', takeNote)).toBe('')
    expect(partThatFits(over, 10, 12, 'b', takeNote)).toBeNull()
  })

  it('the name takes one line, and a full one nothing: its end stays', () => {
    const name = `${'n'.repeat(115)}WXYZ!`
    expect(partThatFits(name, 5, 5, 'a', takeTaskName)).toBe('')
    expect(partThatFits('Write', 5, 5, ' the\ncopy', takeTaskName)).toBe(' the copy')
  })
})
