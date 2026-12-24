import { type KeyboardEvent, type Ref, type RefObject, useEffect, useState } from 'react'
import { NotesIcon } from '../components/icons.tsx'
import { noteOnCard } from '../timer/cardNote.ts'
import { NOTES_WORDS, type NotesButtonView, type PaperShows } from '../timer/notesPaper.ts'
import { useTimer } from '../timer/useTimer.ts'
import { noteTyping } from './fieldTyping.ts'
import './NotesPaper.css'

/** The paper's id, for the aria-controls of the Notes button. */
const PAPER_ID = 'notes'

export interface NotesButtonProps {
  readonly ref: Ref<HTMLButtonElement>
  readonly view: NotesButtonView
  readonly open: boolean
  /** There is a note: the icon is blue. */
  readonly written: boolean
  readonly onPress: () => void
}

/**
 * The Notes button on the card (handoff 4.2, 4.4; D-178). It isn't one of the
 * timer's own controls (no data-timer-control): a session that ends leaves
 * focus on it (D-77).
 */
export function NotesButton({ ref, view, open, written, onPress }: NotesButtonProps) {
  return (
    <button
      ref={ref}
      type="button"
      className="card-button card-notes has-tooltip"
      data-written={written}
      aria-label={view.name}
      aria-expanded={open}
      aria-controls={PAPER_ID}
      onClick={onPress}
    >
      <NotesIcon className="card-notes-icon" />
      {NOTES_WORDS.notes}
      <span className="tooltip tooltip-inside" aria-hidden="true">
        {view.tooltip}
      </span>
    </button>
  )
}

export interface NotesPaperProps {
  readonly shows: PaperShows
  readonly field: RefObject<HTMLTextAreaElement | null>
  /** Esc in the note. */
  readonly onEscape: () => void
}

/**
 * The note, on the paper that slides out from under the card (handoff 4.4;
 * D-178). Whose note it is, what is kept of it and when it is saved comes from
 * the timer store; what typing does in the field from fieldTyping.ts.
 *
 * It is in the page while it is closed too, so it can slide back in, and its
 * edge can show; closed, nothing in it can be focused or read out (inert).
 *
 * The field holds its own text, so the browser's Undo works in it. It lies
 * over a hidden copy of that text (data-text, NotesPaper.css), which gives the
 * paper its height: it never scrolls inside.
 */
export function NotesPaper({ shows, field, onEscape }: NotesPaperProps) {
  const { snapshot, store } = useTimer()
  const note = noteOnCard(snapshot.state)
  // What it says when it is first drawn. From then on the field is changed only through fieldTyping.ts.
  const [first] = useState(note)
  const open = shows === 'open'

  useEffect(() => {
    if (field.current === null) {
      return undefined
    }
    const typing = noteTyping(field.current, {
      now: () => noteOnCard(store.getSnapshot().state),
      write: (typed) => store.setNote(typed),
    })
    // Followed as it happens, before React re-renders: the next letter is typed in the note as it is by then.
    const unsubscribe = store.subscribe(typing.follow)
    // Another page opens, or this one is closed or reloaded, with the cursor still in the note: you have left it (D-178).
    const leave = (): void => store.holdNote(false)
    window.addEventListener('pagehide', leave)
    return () => {
      unsubscribe()
      typing.stop()
      window.removeEventListener('pagehide', leave)
      leave()
    }
  }, [store, field])

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
    if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
      event.preventDefault()
      event.stopPropagation()
      onEscape()
    }
  }

  return (
    <div id={PAPER_ID} className="notes" data-shows={shows}>
      <div className="notes-roll" inert={!open}>
        <div className="notes-content">
          <div className="notes-text" data-text={note}>
            <textarea
              ref={field}
              rows={3}
              aria-label={NOTES_WORDS.notes}
              placeholder={NOTES_WORDS.hint}
              defaultValue={first}
              onFocus={() => store.holdNote(true)}
              onBlur={() => store.holdNote(false)}
              onKeyDown={onKeyDown}
            />
          </div>
        </div>
      </div>
    </div>
  )
}
