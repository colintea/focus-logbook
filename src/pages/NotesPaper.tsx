import { type Ref, type RefObject, useMemo } from 'react'
import { NotesIcon } from '../components/icons.tsx'
import { noteOnCard } from '../timer/cardNote.ts'
import { NOTES_WORDS, notesButtonName, type PaperShows } from '../timer/notesPaper.ts'
import type { NoteHolder } from '../timer/timerStore.ts'
import { useTimer } from '../timer/useTimer.ts'
import { type FieldNote, NoteField } from './NoteField.tsx'
import './NotesPaper.css'

/** The paper's id, for the aria-controls of the Notes button. The pop-out's has the same one, in a page of its own. */
export const PAPER_ID = 'notes'

export interface NotesButtonProps {
  readonly ref: Ref<HTMLButtonElement>
  readonly open: boolean
  /** There is a note: the icon is blue. */
  readonly written: boolean
  /** In the pop-out it is only the icon, and this is its tooltip (D-189). */
  readonly tooltip?: string
  readonly onPress: () => void
}

/**
 * The Notes button on the card (handoff 4.2, 4.4; D-178). It isn't one of the
 * timer's own controls (no data-timer-control): a session that ends leaves
 * focus on it (D-77).
 */
export function NotesButton({ ref, open, written, tooltip, onPress }: NotesButtonProps) {
  const hasWord = tooltip === undefined
  return (
    <button
      ref={ref}
      type="button"
      className={hasWord ? 'card-button card-notes' : 'card-button card-notes has-tooltip'}
      data-written={written}
      aria-label={notesButtonName(written)}
      aria-expanded={open}
      aria-controls={PAPER_ID}
      data-flies="notes"
      onClick={onPress}
    >
      <NotesIcon className="card-notes-icon" />
      {hasWord ? (
        NOTES_WORDS.notes
      ) : (
        <span className="tooltip" aria-hidden="true">
          {tooltip}
        </span>
      )}
    </button>
  )
}

export interface CardNoteFieldProps {
  readonly field: RefObject<HTMLTextAreaElement | null>
  /** Which of the two windows it is in: each is left by itself (TimerStore.holdNote). */
  readonly holder: NoteHolder
  /** Esc in the note. */
  readonly onEscape: () => void
}

/** The field of the note on the card, under it here and in the pop-out: the same note, in two fields (D-189). */
export function CardNoteField({ field, holder, onEscape }: CardNoteFieldProps) {
  const { snapshot, store } = useTimer()
  const note = useMemo<FieldNote>(
    () => ({
      now: () => noteOnCard(store.getSnapshot().state),
      write: (typed) => store.setNote(typed),
      subscribe: store.subscribe,
    }),
    [store],
  )
  return (
    <NoteField
      note={note}
      text={noteOnCard(snapshot.state)}
      label={NOTES_WORDS.notes}
      hint={NOTES_WORDS.hint}
      rows={3}
      field={field}
      onEnter={() => store.holdNote(true, holder)}
      onLeave={() => store.holdNote(false, holder)}
      onEscape={onEscape}
    />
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
  return (
    <div id={PAPER_ID} className="notes" data-shows={shows}>
      <div className="notes-roll" inert={shows !== 'open'}>
        <div className="notes-content">
          <CardNoteField field={field} holder="card" onEscape={onEscape} />
        </div>
      </div>
    </div>
  )
}
