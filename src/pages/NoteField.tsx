import { type FocusEvent, type KeyboardEvent, type RefObject, useEffect, useRef, useState } from 'react'
import { type NoteSource, noteTyping } from './fieldTyping.ts'
import './NoteField.css'

/** The note a field shows, and what is done with it. The same object for as long as it is the same note. */
export interface FieldNote extends NoteSource {
  /** Calls back whenever the note may say something else. */
  readonly subscribe: (listener: () => void) => () => void
}

export interface NoteFieldProps {
  readonly note: FieldNote
  /** What the note says now. */
  readonly text: string
  readonly label: string
  readonly hint: string
  readonly rows: number
  readonly field?: RefObject<HTMLTextAreaElement | null>
  /** The cursor is in it. */
  readonly onEnter: () => void
  /**
   * You left it, also for another window, and when its page opens another one
   * or is closed or reloaded with the cursor still in it: a field that is taken
   * out of the page fires no blur. `event` only when it did.
   */
  readonly onLeave: (event?: FocusEvent<HTMLTextAreaElement>) => void
  /** Esc in the note. */
  readonly onEscape: () => void
}

/**
 * A note you can write in (handoff 4.4, 4.5; D-178): the one under the card,
 * and the ones in the finished rows. What typing does in it comes from
 * fieldTyping.ts.
 *
 * The field holds its own text, so the browser's Undo works in it. It lies
 * over a hidden copy of that text (data-text, NoteField.css), which gives it
 * its height: it never scrolls inside.
 */
export function NoteField({ note, text, label, hint, rows, field: outer, onEnter, onLeave, onEscape }: NoteFieldProps) {
  const own = useRef<HTMLTextAreaElement>(null)
  const field = outer ?? own
  // What it says when it is first drawn. From then on the field is changed only through fieldTyping.ts.
  const [first] = useState(text)
  // The latest one, for a page that goes: an effect would otherwise start over with each render.
  const leaving = useRef(onLeave)
  useEffect(() => {
    leaving.current = onLeave
  })

  useEffect(() => {
    if (field.current === null) {
      return undefined
    }
    const typing = noteTyping(field.current, note)
    // Followed as it happens, before React re-renders: the next letter is typed in the note as it is by then.
    const unsubscribe = note.subscribe(typing.follow)
    // Another page opens, or this one is closed or reloaded, with the cursor still in the note: you have left it (D-178).
    const leave = (): void => leaving.current()
    const own = field.current.ownerDocument.defaultView ?? window
    own.addEventListener('pagehide', leave)
    return () => {
      unsubscribe()
      typing.stop()
      own.removeEventListener('pagehide', leave)
      leave()
    }
  }, [note, field])

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
    if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
      event.preventDefault()
      event.stopPropagation()
      onEscape()
    }
  }

  return (
    <div className="notes-text" data-text={text}>
      <textarea ref={field} rows={rows} aria-label={label} placeholder={hint} defaultValue={first} onFocus={onEnter} onBlur={onLeave} onKeyDown={onKeyDown} />
    </div>
  )
}
