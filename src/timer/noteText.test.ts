import { describe, expect, it } from 'vitest'
import { nameLength } from './names.ts'
import { holdsWords, isWritten, joinedNote, movedCaret, movedCursor, noteBeforeWaiting, rebasedNote, typedAtCursor, writtenSince } from './noteText.ts'

// Spec 3.7 and 14, "Task names and notes" (D-147, D-172, D-178): two notes
// kept as one, what was written since a moment, and where the cursor goes.
// The numbers are slice R6a's checks.

describe('isWritten', () => {
  it('a note of only spaces and empty lines is no note (C1)', () => {
    expect(['', ' ', '\n \n\t'].map(isWritten)).toEqual([false, false, false])
    expect(isWritten('\n a ')).toBe(true)
  })
})

describe('a note that is still being typed (N7, N8, W6)', () => {
  it.each(['a', 'see', ' ', '\n', 'see a doc'])('with %j so far, it goes under the other one, which may have the same words', (typed) => {
    expect(joinedNote('see a doc', typed, true)).toBe(`see a doc\n\n${typed}`)
    expect(joinedNote('see a doc \n', typed, true)).toBe(`see a doc\n\n${typed}`)
    expect(rebasedNote('see a doc', '', typed, true)).toBe(`see a doc\n\n${typed}`)
    expect(rebasedNote('see a doc\n\n ', ' ', ` ${typed}`, true)).toBe(`see a doc\n\n ${typed}`)
  })

  it('with nothing typed, or nothing to go under, nothing is added', () => {
    expect(joinedNote('see a doc', '', true)).toBe('see a doc')
    expect(joinedNote(' ', 'a', true)).toBe('a')
  })

  it.each(['see a doc', ' see a doc', ''])('the cursor goes behind it, with %j above it', (above) => {
    for (const typed of ['a', 'see', ' ', '\n', ' a ']) {
      const joined = joinedNote(above, typed, true)
      expect(movedCaret(typed, joined, typed.length)).toBe(joined.length)
    }
    expect(movedCaret('  ', joinedNote(above, '  ', true), 1)).toBe(joinedNote(above, '  ', true).length - 1)
  })

  it('in an empty note that gets another text, the cursor goes to its end', () => {
    expect(movedCaret('', 'see a doc', 0)).toBe(9)
    expect(movedCaret(' ', 'see a doc', 1)).toBe(9)
  })
})

describe('movedCursor, typedAtCursor (N8, W3)', () => {
  // The cursor is where the | is.
  it.each([
    ['Slides |', 'Ask Dana', 'Ask Dana x'],
    ['Slides\n|', 'Ask Dana', 'Ask Dana x'],
    ['Slides\n| new', 'new', 'x new'],
    ['one | two', 'one two', 'one x two'],
    ['|', 'Ask Dana', 'Ask Dana x'],
    ['Slides ne|', 'ne', 'nex'],
    ['Slid|es', 'Ask Dana\n\nSlides', 'Ask Dana\n\nSlidxes'],
    ['Slides |', 'Ask Dana\n\nSlides ', 'Ask Dana\n\nSlides x'],
    ['Slides |', '', 'x'],
  ])('at %j, and then it says %j: a letter gives %j', (shown, after, typed) => {
    const cursor = movedCursor(shown.replace('|', ''), { at: shown.indexOf('|'), front: '', behind: '' }, after)
    const put = typedAtCursor(cursor, 'x')
    expect(after.slice(0, cursor.at) + put.text + after.slice(cursor.at)).toBe(typed)
    expect(typed[put.cursor.at - 1]).toBe('x')
    expect(put.cursor).toMatchObject({ front: '', behind: '' })
  })

  it('a space or a line break typed first is that space, on its side', () => {
    const cursor = movedCursor('Slides\n new', { at: 7, front: '', behind: '' }, 'new')
    expect(cursor).toEqual({ at: 0, front: '', behind: ' ' })
    const first = typedAtCursor(cursor, '\n')
    expect(first).toEqual({ text: '\n', cursor: { at: 1, front: '', behind: ' ' } })
    expect(typedAtCursor(first.cursor, 'x')).toEqual({ text: 'x ', cursor: { at: 2, front: '', behind: '' } })
    expect(typedAtCursor({ at: 3, front: ' ', behind: ' ' }, ' ')).toEqual({ text: ' ', cursor: { at: 4, front: '', behind: ' ' } })
  })

  it('stays so when the text changes again before anything is typed', () => {
    const once = movedCursor('Slides ', { at: 7, front: '', behind: '' }, 'Ask')
    expect(movedCursor('Ask', once, 'Ask Dana')).toMatchObject({ front: ' ' })
    expect(movedCursor('Ask', once, '')).toEqual({ at: 0, front: '', behind: '' })
  })
})

describe('joinedNote (N4, N7)', () => {
  it('puts the later one under the earlier one, after an empty line', () => {
    expect(joinedNote('Ask Dana', 'Slides')).toBe('Ask Dana\n\nSlides')
    expect(joinedNote('Ask Dana\n\n', 'Slides ')).toBe('Ask Dana\n\nSlides ')
  })

  it('with nothing written in one of them, it is the other one as it is', () => {
    expect(joinedNote(' \n', 'Slides\n')).toBe('Slides\n')
    expect(joinedNote('Ask Dana\n', ' ')).toBe('Ask Dana\n')
    expect(joinedNote('', '')).toBe('')
  })

  it('if one holds all of the other, only the longer one stays, and never a text twice', () => {
    expect(joinedNote('Ask Dana', 'Ask Dana')).toBe('Ask Dana')
    expect(joinedNote('Ask Dana', 'Ask Dana\nSlides')).toBe('Ask Dana\nSlides')
    expect(joinedNote('Call Bo\nAsk Dana\nSlides', ' Ask Dana ')).toBe('Call Bo\nAsk Dana\nSlides')
    const once = joinedNote('Ask Dana', 'Slides')
    expect(joinedNote(once, 'Slides')).toBe(once)
    expect(joinedNote('Ask Dana', once)).toBe(once)
  })

  it('goes by whole words: "Ann" is not in "Call Annabelle"', () => {
    expect(joinedNote('Call Annabelle', 'Ann')).toBe('Call Annabelle\n\nAnn')
    expect(joinedNote('Ann', 'Call Annabelle')).toBe('Ann\n\nCall Annabelle')
    expect(joinedNote('Annabelle, then Ann', 'Ann')).toBe('Annabelle, then Ann')
  })

  it('keeps both in full over 5,000 characters, and cuts only past 100,000, counted in characters (D-178)', () => {
    const joined = joinedNote('a'.repeat(5000), 'b'.repeat(5000))
    expect(joined).toBe(`${'a'.repeat(5000)}\n\n${'b'.repeat(5000)}`)
    const most = joinedNote('📚'.repeat(60_000), '🎧'.repeat(60_000))
    expect(nameLength(most)).toBe(100_000)
    expect(most.startsWith(`${'📚'.repeat(60_000)}\n\n🎧`)).toBe(true)
    expect(most.endsWith('🎧')).toBe(true)
  })
})

describe('writtenSince (W3)', () => {
  it('nothing, when nothing changed or something was only taken out', () => {
    expect(writtenSince('Ask Dana\nSlides', 'Ask Dana\nSlides')).toBe('')
    expect(writtenSince('Ask Dana\nSlides', 'Slides')).toBe('')
    expect(writtenSince('Ask Dana', '')).toBe('')
  })

  it('new lines whole, wherever they are', () => {
    expect(writtenSince('One\nTwo', 'One\nTwo\nThree')).toBe('Three')
    expect(writtenSince('One\nTwo', 'Zero\nOne\nOne and a half\nTwo\n\nThree\n')).toBe('Zero\nOne and a half\nThree')
    expect(writtenSince('', '  One\n Two')).toBe('  One\n Two')
  })

  it('only the new words of a line that was changed; a word that was changed is a new word', () => {
    expect(writtenSince('Ask Dana', 'Ask Dana about Friday')).toBe('about Friday')
    expect(writtenSince('Ask Dana today', 'Ask Dana and Bo today please')).toBe('and Bo\nplease')
    expect(writtenSince('Ask Dan', 'Ask Dana')).toBe('Dana')
  })

  it('two long notes with nothing in common are compared quickly, and nothing is left out', () => {
    const before = Array.from({ length: 2500 }, (_, index) => `a${index}`).join('\n')
    const after = Array.from({ length: 2500 }, (_, index) => `b${index}`).join('\n')
    expect(writtenSince(before, after)).toBe(after)
  })
})

describe('rebasedNote (N8)', () => {
  it('typing goes on in a note that was joined with another one', () => {
    expect(rebasedNote('Stored\n\nMine', 'Mine', 'Mine and more')).toBe('Stored\n\nMine and more')
    expect(rebasedNote('Stored\n\nMine ', 'Mine ', 'Mine x')).toBe('Stored\n\nMine x')
    expect(rebasedNote('One\nMine\nTwo', 'Mine', 'Mine!')).toBe('One\nMine!\nTwo')
  })

  it('with nothing typed since, or nothing joined, it is the one that changed', () => {
    expect(rebasedNote('Stored\n\nMine', 'Mine', 'Mine')).toBe('Stored\n\nMine')
    expect(rebasedNote('Mine', 'Mine', 'Mine and more')).toBe('Mine and more')
    expect(rebasedNote('Stored', '', 'Mine')).toBe('Stored\n\nMine')
  })

  it('finds the old text as whole words, the last place first: a "w" typed so far is not the one in "wait"', () => {
    expect(rebasedNote('wait for Bo\n\nw', 'w', 'wo')).toBe('wait for Bo\n\nwo')
    expect(rebasedNote('w\n\nx\n\nw', 'w', 'wo')).toBe('w\n\nx\n\nwo')
  })

  it('if the old text is no longer in there, what was written goes under it', () => {
    expect(rebasedNote('Something else', 'Mine', 'Mine and more')).toBe('Something else\n\nand more')
  })
})

describe('holdsWords', () => {
  it('every word, in the same order, whatever is in between', () => {
    expect(holdsWords('Ask Dana about Friday, then slides', 'Ask\nDana slides')).toBe(true)
    expect(holdsWords('Ask Dana', '')).toBe(true)
    expect(holdsWords('Ask Dana', 'Dana Ask')).toBe(false)
    expect(holdsWords('Ask Dana', 'Ask Dan')).toBe(false)
    expect(holdsWords('Ask Dana', 'Dana Dana')).toBe(false)
  })
})

describe('noteBeforeWaiting (W2, W3)', () => {
  it('it was all of the stored note', () => {
    expect(noteBeforeWaiting('Stored', 'Stored and more', false)).toBe('Stored')
    expect(noteBeforeWaiting('Stored', 'Something else', false)).toBe('Stored')
  })

  it('in a tab that could not read the notes, only the part written there, which was added at the end', () => {
    expect(noteBeforeWaiting('Stored\n\nMine', 'Mine and more', true)).toBe('Mine')
    expect(noteBeforeWaiting('Stored\n\nMine\nToo', 'Mine\nnow\nToo', true)).toBe('Mine\nToo')
    expect(noteBeforeWaiting('Mine', 'Mine and more', true)).toBe('Mine')
    // Changed in the middle of the stored note, which that tab had by then.
    expect(noteBeforeWaiting('Stored note', 'Stored long note', true)).toBe('Stored note')
  })

  it('if it can not be told, nothing: all of it counts as written since', () => {
    expect(noteBeforeWaiting('Stored\n\nMine', 'Yours', true)).toBe('')
    expect(noteBeforeWaiting('', 'Mine', true)).toBe('')
    expect(noteBeforeWaiting('Annabelle', 'belle', true)).toBe('')
  })
})

describe('movedCaret (N8)', () => {
  const at = (text: string): readonly [string, number] => [text.replace('|', ''), text.indexOf('|')]
  const moved = (before: string, after: string): string => {
    const [text, caret] = at(before)
    const place = movedCaret(text, after, caret)
    return `${after.slice(0, place)}|${after.slice(place)}`
  }

  it('stays where the typing was when another note is put above it', () => {
    expect(moved('Mi|ne', 'Stored\n\nMine')).toBe('Stored\n\nMi|ne')
    expect(moved('w|', 'wait\n\nw')).toBe('wait\n\nw|')
    expect(moved('Mine |', 'Stored\n\nMine ')).toBe('Stored\n\nMine |')
  })

  it('stays where it was when something changes behind it, and by the end when something changes before it', () => {
    expect(moved('Ask| Dana', 'Ask Bo')).toBe('Ask| Bo')
    expect(moved('Ask Da|na', 'Tell Dana')).toBe('Tell Da|na')
  })

  it('goes behind the whole word when the word before it was still being written elsewhere', () => {
    expect(moved('Ask Da|', 'Ask Dana')).toBe('Ask Dana|')
    expect(moved('Ask Da|', 'Ask Dana and Bo')).toBe('Ask Dana| and Bo')
    // Not when it stands in the middle of the text.
    expect(moved('Ask Da| Bo', 'Ask Dana Bo')).toBe('Ask Da|na Bo')
  })

  it('is never outside the text', () => {
    expect(moved('Ask Dana|', '')).toBe('|')
  })
})
