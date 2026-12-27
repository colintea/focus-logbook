import { type Ref, type RefObject, useMemo } from 'react'
import { NotesIcon } from '../components/icons.tsx'
import { noteOnCard } from '../timer/cardNote.ts'
import { NOTES_WORDS, notesButtonName, type PaperShows } from '../timer/notesPaper.ts'
import { useTimer } from '../timer/useTimer.ts'
import { type FieldNote, NoteField } from './NoteField.tsx'
import './NotesPaper.css'

/** The paper's id, for the aria-controls of the Notes button. */
const PAPER_ID = 'notes'

export interface NotesButtonProps {
  readonly ref: Ref<HTMLButtonElement>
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
export function NotesButton({ ref, open, written, onPress }: NotesButtonProps) {
  return (
    <button
      ref={ref}
      type="button"
      className="card-button card-notes"
      data-written={written}
      aria-label={notesButtonName(written)}
      aria-expanded={open}
      aria-controls={PAPER_ID}
      data-flies="notes"
      onClick={onPress}
    >
      <NotesIcon className="card-notes-icon" />
      {NOTES_WORDS.notes}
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
 * the timer store; its field is NoteField.tsx.
 *
 * It is in the page while it is closed too, so it can slide back in, and its
 * edge can show; closed, nothing in it can be focused or read out (inert).
 */
export function NotesPaper({ shows, field, onEscape }: NotesPaperProps) {
  const { snapshot, store } = useTimer()
  const note = useMemo<FieldNote>(
    () => ({
      now: () => noteOnCard(store.getSnapshot().state),
      write: (typed) => store.setNote(typed),
      subscribe: store.subscribe,
    }),
    [store],
  )
  const open = shows === 'open'

  return (
    <div id={PAPER_ID} className="notes" data-shows={shows}>
      <div className="notes-roll" inert={!open}>
        <div className="notes-content">
          <NoteField
            note={note}
            text={noteOnCard(snapshot.state)}
            label={NOTES_WORDS.notes}
            hint={NOTES_WORDS.hint}
            rows={3}
            field={field}
            onEnter={() => store.holdNote(true)}
            onLeave={() => store.holdNote(false)}
            onEscape={onEscape}
          />
        </div>
      </div>
    </div>
  )
}
