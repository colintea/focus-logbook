import { type ChangeEvent, type FocusEvent, type KeyboardEvent, memo, type MouseEvent, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { NotesIcon, TrashIcon } from '../components/icons.tsx'
import type { FinishedRow as FinishedRowView } from '../stats/finished.ts'
import type { TypedInRow } from '../storage/rowEdits.ts'
import { useRowEditsSource } from '../storage/useRowEdits.ts'
import { useSessionLogSource } from '../storage/useSessionLog.ts'
import { isWritten } from '../timer/noteText.ts'
import { takeTaskName } from '../timer/typedText.ts'
import { keepToLimit } from './fieldTyping.ts'
import { type FieldNote, NoteField } from './NoteField.tsx'
import { canWorkOnAgain, type CardForRows, ROW_WORDS, rowShown, trashTakesPress } from './openRow.ts'
import { RowTag } from './RowTag.tsx'
import type { RowActions } from './useOpenRow.ts'

/** The check before a finished session: filled, with the card's color for the tick (handoff 3.5). */
function DoneIcon() {
  return (
    <svg className="finished-check" width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
      <circle cx="9" cy="9" r="8.4" />
      <path d="M5.6 9.3l2.3 2.3 4.5-4.9" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export interface FinishedRowProps extends RowActions {
  readonly row: FinishedRowView
  /** What is typed in it and not saved yet. */
  readonly typed: TypedInRow | undefined
  readonly open: boolean
  /** It has just joined the list, and drops in. */
  readonly joined: boolean
  readonly card: CardForRows
  readonly onDropped: (id: string) => void
}

/** The paper leaves the page once it has slid back in: a moment after the 400 ms that takes (FinishedList.css). */
const PAPER_GONE_MS = 500

/** The paper under a row is in the page while the row is open, and until it has slid back in. */
function usePaper(open: boolean): boolean {
  const [isThere, setIsThere] = useState(open)
  if (open && !isThere) {
    setIsThere(true)
  }
  useEffect(() => {
    if (open || !isThere) {
      return undefined
    }
    const timeout = window.setTimeout(() => setIsThere(false), PAPER_GONE_MS)
    return () => window.clearTimeout(timeout)
  }, [open, isThere])
  return open || isThere
}

/** The row would say the same: a closed one says nothing about the card (P1). */
function isSameRow(before: FinishedRowProps, now: FinishedRowProps): boolean {
  return (Object.keys(now) as (keyof FinishedRowProps)[]).every((key) => before[key] === now[key] || (key === 'card' && !before.open && !now.open))
}

/**
 * One finished session (handoff 4.5; D-179, D-186): a row that opens in place,
 * with its name and its note to write in, its tag to change (RowTag.tsx),
 * Delete on its own line (D-198), and Work on this again under the note. What its fields do and when that is saved
 * comes from storage/rowEdits.ts, its words from openRow.ts.
 *
 * The button lies under the whole row, so a press anywhere but on the name, the
 * tag and the trash can opens or closes it, and it says all of the row at once: what you see
 * is hidden from screen readers. A closed row has nothing under it. The paper
 * comes into the page when the row opens, and slides out from the start
 * (@starting-style, FinishedList.css); while it slides back in, nothing in it
 * can be focused or read out (inert).
 *
 * A list can have thousands of rows, so one draws again only when it says
 * something else, and only an open one listens to its note and to the tags.
 *
 * While the cursor is in one of its fields the row is held (RowEdits.hold), so
 * it stays in the list, also when its session has to go (F4). Its own tag,
 * Delete and Work on this again don't end that: a press on them still does
 * something. While its tag list is open it is held too.
 */
export const FinishedRow = memo(function FinishedRow({ row, typed, open, joined, card, onToggle, onBackToRow, onDelete, onAgain, onDropped }: FinishedRowProps) {
  const { id } = row
  const rows = useRowEditsSource()
  const { subscribe } = useSessionLogSource()
  const paperId = useId()
  const hasPaper = usePaper(open)
  const shown = rowShown(row, typed)

  const note = useMemo<FieldNote>(
    () => ({
      now: () => rows.noteOf(id),
      write: (text) => rows.writeNote(id, text),
      subscribe: (listener) => {
        const ends = [rows.subscribe(listener), subscribe(listener)]
        return () => ends.forEach((end) => end())
      },
    }),
    [rows, id, subscribe],
  )

  /** When the press came that opened the row, on the clock of the events themselves (D-201). */
  const openedAt = useRef(-Infinity)

  function onPress(event: MouseEvent): void {
    if (!open) {
      openedAt.current = event.timeStamp
    }
    onToggle(id)
  }

  const takesPress = ({ detail, timeStamp }: MouseEvent): boolean => trashTakesPress({ detail, msOpen: timeStamp - openedAt.current })

  /** A press that does nothing doesn't take focus either: Space after a double-click would delete the session. */
  function onTrashDown(event: MouseEvent): void {
    if (!takesPress(event)) {
      event.preventDefault()
    }
  }

  function onTrash(event: MouseEvent): void {
    if (takesPress(event)) {
      onDelete(id)
    }
  }

  /** The page goes with the cursor still in the row. The name is saved first: the session may only be known by being held. */
  const leaveWithPage = useCallback(() => {
    if (rows.getSnapshot().held?.id === id) {
      rows.finishName(id)
      rows.leaveNote(id)
      rows.hold(null)
    }
  }, [rows, id])
  useEffect(() => leaveWithPage, [leaveWithPage])
  useEffect(() => {
    if (!open) {
      return undefined
    }
    // A reload in the middle of a new name keeps it if the new page takes a moment to come, which gives the
    // save its time. By the time the page goes (pagehide) it would start too late. Closing the tab in the
    // middle of a name loses it, which is accepted (D-190).
    const keepName = (): void => rows.finishName(id)
    window.addEventListener('beforeunload', keepName)
    return () => window.removeEventListener('beforeunload', keepName)
  }, [open, rows, id])

  // A full name takes no more, and keeps its end (D-178): asked before the browser changes the field.
  const attachName = useCallback((field: HTMLTextAreaElement) => keepToLimit(field, takeTaskName), [])

  function onNameChange({ target }: ChangeEvent<HTMLTextAreaElement>): void {
    const { text, caret } = takeTaskName(shown.nameTyped, target.value, target.selectionStart)
    if (text !== target.value) {
      // Where the field couldn't ask before, a word that was composed, say: cut to its length here, with the cursor where it was.
      target.value = text
      target.setSelectionRange(caret, caret)
    }
    rows.typeName(id, text)
  }

  function onNameKey(event: KeyboardEvent<HTMLTextAreaElement>): void {
    if (event.nativeEvent.isComposing || (event.key !== 'Enter' && event.key !== 'Escape')) {
      return
    }
    event.preventDefault()
    event.stopPropagation()
    if (event.key === 'Escape') {
      rows.dropName(id)
    }
    onBackToRow(id) // Which leaves the field, and so finishes the name.
  }

  function onFocus({ target }: FocusEvent<HTMLElement>): void {
    if (target instanceof HTMLTextAreaElement) {
      rows.hold(id)
    }
  }

  function onBlur({ target, relatedTarget, currentTarget }: FocusEvent<HTMLElement>): void {
    if (document.activeElement === target) {
      return // Another window came to the front: this is still where the cursor is.
    }
    const staysInside = relatedTarget instanceof Element && currentTarget.contains(relatedTarget) && !relatedTarget.matches('.finished-hit')
    if (!staysInside && rows.getSnapshot().held?.id === id) {
      rows.hold(null)
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLElement>): void {
    // An Enter still held down from the name's field, or from the row before, presses nothing (D-174).
    if (event.key === 'Enter' && event.repeat && event.target instanceof HTMLButtonElement) {
      event.preventDefault()
    }
  }

  return (
    // The drop is the row's only animation. Once it has run, the row is like any other, so nothing can start it again.
    <li className="finished-row" data-joined={joined} data-open={open} onAnimationEnd={() => onDropped(id)} onFocus={onFocus} onBlur={onBlur} onKeyDown={onKeyDown}>
      <div className="finished-top">
        {/* data-session: focus finds the row by it, here and after Undo (Shell.tsx). */}
        <button type="button" className="finished-hit" data-session={id} aria-expanded={open} aria-controls={hasPaper ? paperId : undefined} aria-label={shown.spoken} onClick={onPress} />
        <DoneIcon />
        <span className="finished-words" aria-hidden={open ? undefined : true} data-wraps={open || row.tag !== null}>
          {open ? (
            <span className="finished-name finished-name-field" data-text={shown.nameTyped || ' '}>
              <textarea
                ref={attachName}
                rows={1}
                aria-label={ROW_WORDS.name}
                autoComplete="off"
                enterKeyHint="done"
                value={shown.nameTyped}
                onChange={onNameChange}
                onKeyDown={onNameKey}
                onBlur={() => rows.finishName(id)}
              />
            </span>
          ) : (
            <span className="finished-name">{shown.name}</span>
          )}
          {(open || row.tag !== null || isWritten(shown.note)) && (
            <span className="finished-meta">
              {open ? <RowTag id={id} /> : row.tag !== null && <span className="finished-tag">{row.tag}</span>}
              {/* Not while the note itself is under it (D-198). */}
              {!open && isWritten(shown.note) && <NotesIcon className="finished-note-icon" size={15} />}
            </span>
          )}
        </span>
        {/* Here in the page too, so Tab goes from the tag to it, and then to the note. */}
        {open && (
          <button type="button" className="finished-delete has-tooltip" aria-label={ROW_WORDS.delete} onMouseDown={onTrashDown} onClick={onTrash}>
            <TrashIcon />
            <span className="tooltip tooltip-end" aria-hidden="true">
              {ROW_WORDS.delete}
            </span>
          </button>
        )}
        <span className="finished-start tabular-nums" aria-hidden="true">
          {row.start}
        </span>
        <span className="finished-length tabular-nums" aria-hidden="true">
          {row.length}
        </span>
      </div>
      {hasPaper && (
        <div id={paperId} className="finished-paper" inert={!open}>
          <div className="finished-roll">
            <div className="finished-content">
              <NoteField
                note={note}
                text={shown.note}
                label={ROW_WORDS.noteOf(shown.name)}
                hint={ROW_WORDS.noteHint}
                rows={1}
                onEnter={() => undefined}
                onLeave={(event) => (event === undefined ? leaveWithPage() : rows.leaveNote(id))}
                onEscape={() => onBackToRow(id)}
              />
              {canWorkOnAgain(shown, card) && (
                <div className="finished-buttons">
                  <button type="button" className="finished-button" onClick={() => onAgain(id)}>
                    {ROW_WORDS.again}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </li>
  )
}, isSameRow)
