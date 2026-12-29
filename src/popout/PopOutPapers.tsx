import type { ReactNode } from 'react'
import { PRESET_LIST_WORDS } from '../timer/presetList.ts'
import type { PopOutName } from '../timer/popOutNames.ts'

/** The names' paper, for the aria-controls of the preset's name. The note's is PAPER_ID (NotesPaper.tsx). */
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
 * presets' names or the note. It uncovers what is in it, which has its full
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

export interface PopOutNamesProps {
  /** Null while the presets can't be read: then one line takes their place (D-177). */
  readonly names: readonly PopOutName[] | null
  readonly onPick: (presetId: string) => void
}

/** The presets' names: a press on one uses it (D-157, D-189). What it does is in popOutNames.ts. */
export function PopOutNames({ names, onPick }: PopOutNamesProps) {
  if (names === null) {
    return <p className="popout-unread">{PRESET_LIST_WORDS.unread}</p>
  }
  return (
    <div className="popout-names" role="group" aria-label={PRESET_LIST_WORDS.names} data-timer-control="" data-preset-control="">
      {names.map(({ id, name, chosen }) => (
        <button key={id} type="button" className="popout-pick has-tooltip" aria-pressed={chosen} onClick={() => onPick(id)}>
          <span className="popout-pick-text" data-may-be-cut="">
            {name}
          </span>
          <span className="tooltip" aria-hidden="true">
            {name}
          </span>
        </button>
      ))}
    </div>
  )
}
