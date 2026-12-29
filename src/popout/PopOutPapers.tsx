import type { ReactNode, RefObject } from 'react'
import { PresetRow } from '../pages/PresetRow.tsx'
import { moveOverRows } from '../pages/presetRows.ts'
import { PRESET_LIST_WORDS, type PresetRow as RowView } from '../timer/presetList.ts'

/** The presets' paper, for the aria-controls of the preset's name. The note's is PAPER_ID (NotesPaper.tsx). */
export const NAMES_ID = 'names'

export interface PopOutPaperProps {
  readonly id: string
  /** This one is open. */
  readonly open: boolean
  /** It slides out now, and not only once the window has grown for it. */
  readonly out: boolean
  readonly children: ReactNode
}

/**
 * What slides out from under the pop-out's card (handoff 4.12, spec 6.5): the
 * presets or the note. It uncovers what is in it, which has its full
 * height from the start (handoff 3.4). As under the card in the main window it
 * is in the page while it is closed too, so it can slide back in; closed,
 * nothing in it can be focused or read out (inert). Open, it can take focus at
 * once, before it has slid out: the note's cursor is there for the next letter.
 */
export function PopOutPaper({ id, open, out, children }: PopOutPaperProps) {
  return (
    <div id={id} className="popout-paper" data-open={open} data-out={open && out} inert={!open}>
      <div className="popout-uncovered">
        <div className="popout-scroller">
          <div className="popout-inside">{children}</div>
        </div>
      </div>
    </div>
  )
}

/** The one line there is while the presets can't be read. */
const UNREAD_ID = 'names-unread'

export interface PopOutNamesProps {
  readonly ref: RefObject<HTMLDivElement | null>
  /** Null while the presets can't be read: then one line takes their place (D-177). */
  readonly rows: readonly RowView[] | null
  readonly onPick: (presetId: string) => void
}

/** The presets: a press on one uses it (D-157, D-189, D-195). The rows of the list on the card, without pencils. What they do is in popOutNames.ts. */
export function PopOutNames({ ref, rows, onPick }: PopOutNamesProps) {
  return (
    <div
      ref={ref}
      className="popout-names"
      role="group"
      aria-label={PRESET_LIST_WORDS.names}
      aria-describedby={rows === null ? UNREAD_ID : undefined}
      // With only the one line, focus rests here.
      tabIndex={-1}
      data-timer-control=""
      data-preset-control=""
      onKeyDown={(event) => moveOverRows(ref.current, event)}
    >
      {rows === null ? (
        <p id={UNREAD_ID} className="popout-unread">
          {PRESET_LIST_WORDS.unread}
        </p>
      ) : (
        <div className="presets-rows">
          {rows.map((row) => (
            <PresetRow key={row.id} row={row} onPick={() => onPick(row.id)} />
          ))}
        </div>
      )}
    </div>
  )
}
