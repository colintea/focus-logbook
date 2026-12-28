/**
 * What the task name's field and the note do while you type, on the elements
 * themselves (D-178): they keep to their longest length, and the note adds its
 * bullets. The rules are pure functions (timer/typedText.ts, timer/bullets.ts);
 * this only carries them out.
 *
 * Every change made here goes through the browser as if it was typed
 * (execCommand), so the field's own Undo takes it back like the rest. Setting
 * the value would lose what Undo knows. It is the field's own page that is
 * asked for that, and for what has focus: the pop-out's fields are in another
 * one, and this one would type into the field you were in here (D-189).
 */

import { bulletAfter } from '../timer/bullets.ts'
import { type Cursor, movedCaret, movedCursor, rebasedNote, typedAtCursor } from '../timer/noteText.ts'
import { partThatFits, type Take, takeNote } from '../timer/typedText.ts'

type TextField = HTMLInputElement | HTMLTextAreaElement

/** Puts `text` in place of what is between `start` and `end`, as if you typed it. */
function putIn(field: TextField, start: number, end: number, text: string): void {
  const page = field.ownerDocument
  field.setSelectionRange(start, end)
  const done = text === '' ? page.execCommand('delete') : page.execCommand('insertText', false, text)
  if (!done) {
    // A browser that can't: the change is made all the same, only Undo doesn't know it.
    const { InputEvent } = page.defaultView ?? window
    field.setRangeText(text, start, end, 'end')
    field.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertReplacementText', data: text }))
  }
}

/** The kinds of input that put text in at the cursor. For any other, the field looks afterwards. */
const PUTS_TEXT_IN = new Set(['insertText', 'insertLineBreak', 'insertParagraph', 'insertFromPaste'])

/** What is about to be put in, or null if that isn't known or can't be stopped. */
function textPut(event: InputEvent): string | null {
  if (!event.cancelable || event.isComposing || !PUTS_TEXT_IN.has(event.inputType)) {
    return null
  }
  const text = event.data ?? event.dataTransfer?.getData('text/plain') ?? (event.inputType === 'insertFromPaste' ? null : '\n')
  return text?.replace(/\r\n?/g, '\n') ?? null
}

/**
 * Keeps a field to its longest length: what is typed or pasted goes in only as
 * far as it fits, and the text around it stays as it is (D-178). It asks
 * before the browser changes anything. Returns what ends it.
 */
export function keepToLimit(field: TextField, take: Take): () => void {
  function onBeforeInput(input: Event): void {
    const event = input as InputEvent
    const put = textPut(event)
    if (put === null) {
      return
    }
    const { value } = field
    const start = field.selectionStart ?? value.length
    const end = field.selectionEnd ?? value.length
    const part = partThatFits(value, start, end, put, take)
    if (part !== null) {
      event.preventDefault()
      if (part !== '') {
        putIn(field, start, end, part)
      }
    }
  }
  field.addEventListener('beforeinput', onBeforeInput)
  return () => field.removeEventListener('beforeinput', onBeforeInput)
}

export interface NoteSource {
  /** What the note on the card says now. */
  readonly now: () => string
  /** The note says something else after typing. */
  readonly write: (text: string) => void
}

export interface NoteTyping {
  /** The note on the card may have changed without being typed: two notes were joined, another task's came. */
  readonly follow: () => void
  readonly stop: () => void
}

/**
 * The note's field (handoff 4.4, D-178). It holds its own text while you type,
 * and `source` the note on the card, which can change in between: then the
 * field gets that text, with the cursor where the typing was.
 *
 * While a word is being composed (as in Japanese, or on a phone) the field is
 * left alone: what is in it is stored, and the two are made the same again
 * once the word is there.
 */
export function noteTyping(field: HTMLTextAreaElement, source: NoteSource): NoteTyping {
  /** What the field said when `source` last heard of it: what is typed next is a change to this. */
  let known = field.value
  let composing = false
  /** Shift was held with the last Enter: a new line, and no bullet. */
  let shiftEnter = false
  /** What was last put in the place of something typed: "- ", say, for a bullet. */
  let replaced = ''
  /** The cursor, while the next thing typed there needs a space around it, because the text changed (movedCursor). */
  let apart: Cursor | null = null

  function follow(): void {
    const now = source.now()
    if (composing || now === field.value) {
      known = composing ? known : now
      return
    }
    const before = field.value
    const { selectionStart, selectionEnd } = field
    field.value = now
    known = now
    if (field === field.ownerDocument.activeElement) {
      const cursor = movedCursor(before, apart?.at === selectionStart ? apart : { at: selectionStart, front: '', behind: '' }, now)
      apart = selectionStart === selectionEnd ? cursor : null
      field.setSelectionRange(cursor.at, movedCaret(before, now, selectionEnd))
    }
  }

  /** What was typed first since the text changed around the cursor doesn't run into the word there. Says whether it did something. */
  function keepApart(typed: string | null): boolean {
    const cursor = apart
    apart = null
    if (cursor === null || typed === null || typed === '' || field.selectionStart !== cursor.at + typed.length) {
      return false
    }
    const next = typedAtCursor(cursor, typed)
    apart = next.cursor.behind === '' ? null : next.cursor
    if (next.text === typed) {
      return false
    }
    replaced = typed
    putIn(field, cursor.at, cursor.at + typed.length, next.text)
    field.setSelectionRange(next.cursor.at, next.cursor.at)
    return true
  }

  /** Stores what the field says. If the note changed meanwhile, what was typed is done to that one. */
  function store(): void {
    const typed = field.value
    const now = source.now()
    const next = now === known ? typed : rebasedNote(now, known, typed, true)
    known = typed
    source.write(next)
    if (next === typed && source.now() !== next) {
      known = source.now() // Not all of a word that is being composed was taken: the note is full.
    }
  }

  /** Where the field couldn't ask before (a word that was composed, a text dropped in), it is cut to its length now. */
  function keepWithin(): void {
    const { text, caret } = takeNote(known, field.value, field.selectionStart)
    if (text !== field.value) {
      field.value = text
      field.setSelectionRange(caret, caret)
    }
  }

  /** Undo selects what a bullet took the place of, and the next letter would replace it. You never selected it. */
  function leaveUnselected(): void {
    const { selectionStart, selectionEnd } = field
    if (selectionStart !== selectionEnd && field.value.slice(selectionStart, selectionEnd) === replaced) {
      field.setSelectionRange(selectionEnd, selectionEnd)
    }
  }

  function onInput(input: Event): void {
    const event = input as InputEvent
    if (composing || event.isComposing) {
      store()
      return
    }
    const isBreak = event.inputType === 'insertLineBreak' || event.inputType === 'insertParagraph' || (event.inputType === 'insertText' && event.data === '\n')
    if (keepApart(isBreak ? '\n' : event.inputType === 'insertText' ? event.data : null)) {
      return // Stored as it was put in.
    }
    keepWithin()
    store()
    follow()
    if (event.inputType === 'historyUndo') {
      leaveUnselected()
      return
    }
    if (isBreak ? !shiftEnter : event.inputType === 'insertText' && event.data?.endsWith(' ') === true) {
      const change = bulletAfter(field.value, field.selectionStart)
      if (change !== null) {
        replaced = field.value.slice(change.start, change.end)
        putIn(field, change.start, change.end, change.text)
      }
    }
  }

  const onStart = (): void => {
    composing = true
  }
  const onEnd = (event: CompositionEvent): void => {
    composing = false
    if (keepApart(event.data)) {
      return
    }
    keepWithin()
    store()
    follow()
  }
  const onKeyDown = (event: KeyboardEvent): void => {
    shiftEnter = event.key === 'Enter' && event.shiftKey
  }

  const stopLimit = keepToLimit(field, takeNote)
  field.addEventListener('input', onInput)
  field.addEventListener('compositionstart', onStart)
  field.addEventListener('compositionend', onEnd)
  field.addEventListener('keydown', onKeyDown)
  follow()
  return {
    follow,
    stop: () => {
      stopLimit()
      field.removeEventListener('input', onInput)
      field.removeEventListener('compositionstart', onStart)
      field.removeEventListener('compositionend', onEnd)
      field.removeEventListener('keydown', onKeyDown)
    },
  }
}
