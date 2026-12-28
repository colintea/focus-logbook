import type { CSSProperties, ReactNode, Ref } from 'react'
import { PresetChevronIcon } from '../components/icons.tsx'
import { PAPER_ID } from '../pages/NotesPaper.tsx'
import { POP_OUT_WORDS } from '../timer/popOut.ts'
import type { PresetButtonView } from '../timer/presetPanel.ts'
import type { TimerMode } from '../timer/validation.ts'
import { NAMES_ID, PopOutPaper } from './PopOutPapers.tsx'
import { useKeptFocus } from './useKeptFocus.ts'
import { CARD, type PopOutOut, STOOD, usePopOutSize } from './usePopOutSize.ts'
import './PopOut.css'

export interface PopOutPresetProps {
  readonly ref: Ref<HTMLButtonElement>
  readonly view: PresetButtonView
  /** The names are out. */
  readonly open: boolean
  /** Before a session. Once one starts it takes no room, and can't be reached. */
  readonly shown: boolean
  readonly onPress: () => void
}

/** The preset's name beside the dots (handoff 4.12; D-157). It is cut short, unlike the one on the card. */
export function PopOutPreset({ ref, view, open, shown, onPress }: PopOutPresetProps) {
  return (
    <button
      ref={ref}
      type="button"
      className="popout-preset has-tooltip"
      data-shown={shown}
      inert={!shown}
      aria-label={view.name}
      aria-expanded={open}
      aria-controls={NAMES_ID}
      data-timer-control=""
      data-preset-control=""
      onClick={onPress}
    >
      <span className="popout-preset-face">
        <span className="popout-preset-text" data-may-be-cut="">
          {view.text}
        </span>
        <PresetChevronIcon className="popout-preset-chevron" />
      </span>
      <span className="tooltip" aria-hidden="true">
        {view.text}
      </span>
    </button>
  )
}

export interface PopOutCardProps {
  readonly own: Window
  readonly mode: TimerMode
  readonly name: ReactNode
  readonly clock: ReactNode
  /** The dots and the preset's name, or "Not saved" and Undo. */
  readonly sessions: ReactNode
  readonly buttons: ReactNode
  readonly bar: ReactNode
  /** What is open under it, and what each of the two holds. */
  readonly out: PopOutOut
  readonly names: ReactNode
  readonly note: ReactNode
}

/**
 * The card in the pop-out (handoff 4.12, spec 6.5; D-157, D-189), where the
 * parts of the timer go: in its two rows, or, in a window that is dragged
 * tall, one under the other. TimerScreen makes them, with every rule for what
 * they do; this is only where they are. Which of them there is room for, and
 * how large the clock is, is in PopOut.css, by the size of the window alone.
 *
 * While something is open, and until the window is back at its own size, it
 * is the small one, at the top, as high as it was (data-rest="false").
 */
export function PopOutCard({ own, mode, name, clock, sessions, buttons, bar, out, names, note }: PopOutCardProps) {
  const { root, card, area, atRest, slidesOut, ownHeight, cardHeight, scrolls } = usePopOutSize(own, out)
  useKeptFocus(own, root)

  return (
    // It takes focus itself only where the main button has no room (useKeptFocus.ts), so it has no ring.
    <section
      ref={root}
      className="popout"
      data-mode={mode}
      data-rest={atRest && out === null}
      data-scrolls={scrolls}
      style={atRest ? undefined : ({ [STOOD]: `${ownHeight}px`, [CARD]: `${cardHeight}px` } as CSSProperties)}
      aria-label={POP_OUT_WORDS.cardLabel}
      tabIndex={-1}
    >
      <div ref={card} className="popout-card">
        <div className="popout-face">
          <div className="popout-top">
            {name}
            {clock}
          </div>
          <div className="popout-foot">
            <div className="popout-sessions">{sessions}</div>
            <div className="popout-buttons">{buttons}</div>
          </div>
        </div>
        {bar}
      </div>
      <div ref={area} className="popout-area">
        <PopOutPaper id={NAMES_ID} open={out === 'names'} out={slidesOut}>
          {names}
        </PopOutPaper>
        <PopOutPaper id={PAPER_ID} open={out === 'notes'} out={slidesOut}>
          {note}
        </PopOutPaper>
      </div>
    </section>
  )
}
